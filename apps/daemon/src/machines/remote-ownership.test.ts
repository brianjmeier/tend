import { expect, spyOn, test } from "bun:test"
import { randomUUID } from "node:crypto"
import * as fsPromises from "node:fs/promises"
import {
  chmod,
  mkdtemp,
  readdir,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  openRemoteOwnershipLedger,
  type RemoteContextOwnership,
} from "./remote-ownership"

const ownership = (
  contextId = "workers",
): RemoteContextOwnership => ({
  contextId,
  machineId: "brian@dev.internal",
  host: "dev-brian",
  sourceDirectory: `/contexts/${contextId}`,
  sourceName: contextId,
  fingerprint: "fp-1",
  title: "Workers",
  terminalId: "fake",
  confirmed: true,
})

const ledgerPath = async (directory: string): Promise<string> => {
  const name = (await readdir(directory)).find((entry) =>
    entry.endsWith(".json"),
  )
  if (name === undefined) throw new Error("ledger not found")
  return join(directory, name)
}

const failDirectorySyncs = (directory: string, errors: readonly Error[]) => {
  const realOpen = fsPromises.open.bind(fsPromises)
  let failures = 0
  const openSpy = spyOn(fsPromises, "open").mockImplementation(
    async (path, flags, mode) => {
      const handle = await realOpen(path, flags, mode)
      if (
        failures >= errors.length ||
        String(path) !== directory ||
        flags !== "r"
      ) {
        return handle
      }
      return {
        sync: async () => {
          throw errors[failures++]!
        },
        close: () => handle.close(),
      } as unknown as typeof handle
    },
  )
  return {
    failures: () => failures,
    restore: () => openSpy.mockRestore(),
  }
}

const failNextDirectorySync = (directory: string, error: Error) =>
  failDirectorySyncs(directory, [error])

test("remote ownership replaces atomically as a private 0600 file", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-owner-mode-"))
  try {
    const ledger = await openRemoteOwnershipLedger({ stateDirectory })
    await ledger.replace([ownership()])
    const path = await ledgerPath(stateDirectory)
    expect((await stat(path)).mode & 0o777).toBe(0o600)

    await ledger.replace([ownership("reviewers")])
    const reopened = await openRemoteOwnershipLedger({ stateDirectory })
    expect(reopened.entries.map(({ contextId }) => contextId)).toEqual([
      "reviewers",
    ])
    expect(
      (await readdir(stateDirectory)).filter((entry) => entry.endsWith(".tmp")),
    ).toEqual([])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("remote ownership accepts an optional suspended marker without weakening old entries", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-owner-suspended-"))
  try {
    const ledger = await openRemoteOwnershipLedger({ stateDirectory })
    await ledger.replace([{ ...ownership(), suspended: true }])
    expect((await openRemoteOwnershipLedger({ stateDirectory })).entries).toEqual([
      { ...ownership(), suspended: true },
    ])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a rejected directory sync restores the prior durable ownership generation", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-owner-sync-"))
  try {
    const ledger = await openRemoteOwnershipLedger({ stateDirectory })
    await ledger.replace([ownership()])
    const syncFailure = new Error("injected ownership directory sync failure")
    const injected = failNextDirectorySync(stateDirectory, syncFailure)

    try {
      await expect(ledger.replace([ownership("reviewers")])).rejects.toBe(
        syncFailure,
      )
    } finally {
      injected.restore()
    }

    expect(injected.failures()).toBe(1)
    const reopened = await openRemoteOwnershipLedger({ stateDirectory })
    expect(reopened.entries).toEqual([ownership()])
    expect(
      (await readdir(stateDirectory)).filter((entry) => entry.endsWith(".tmp")),
    ).toEqual([])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a rejected first directory sync leaves no durable ownership claim", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-owner-first-sync-"))
  try {
    const ledger = await openRemoteOwnershipLedger({ stateDirectory })
    const syncFailure = new Error("injected first ownership directory sync failure")
    const injected = failNextDirectorySync(stateDirectory, syncFailure)

    try {
      await expect(ledger.replace([ownership()])).rejects.toBe(syncFailure)
    } finally {
      injected.restore()
    }

    expect(injected.failures()).toBe(1)
    const reopened = await openRemoteOwnershipLedger({ stateDirectory })
    expect(reopened.entries).toEqual([])
    expect(await readdir(stateDirectory)).toEqual([])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a failed ownership rollback keeps the primary sync failure first", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-owner-rollback-"))
  try {
    const ledger = await openRemoteOwnershipLedger({ stateDirectory })
    await ledger.replace([ownership()])
    const primary = new Error("injected ownership directory sync failure")
    const rollback = new Error("injected ownership rollback sync failure")
    const injected = failDirectorySyncs(stateDirectory, [primary, rollback])

    let failure: unknown
    try {
      failure = await ledger
        .replace([ownership("reviewers")])
        .catch((error: unknown) => error)
    } finally {
      injected.restore()
    }

    expect(injected.failures()).toBe(2)
    expect(failure).toBeInstanceOf(AggregateError)
    expect((failure as AggregateError).errors).toEqual([primary, rollback])
    const reopened = await openRemoteOwnershipLedger({ stateDirectory })
    expect(reopened.entries).toEqual([ownership()])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("remote ownership refuses two context ids for the same source name", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-owner-source-"))
  try {
    const ledger = await openRemoteOwnershipLedger({ stateDirectory })
    await expect(
      ledger.replace([
        ownership("workers"),
        { ...ownership("reviewers"), sourceName: "workers" },
      ]),
    ).rejects.toThrow("The remote context ownership ledger is invalid.")
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("remote ownership rejects malformed, duplicate, oversized, and non-private custody", async () => {
  const cases: Array<unknown> = [
    { version: 1, contexts: [ownership(), ownership()] },
    { version: 1, contexts: [{ ...ownership(), contextId: "bad.id" }] },
    { version: 1, contexts: [{ ...ownership(), title: "x".repeat(81) }] },
  ]
  for (const value of cases) {
    const stateDirectory = await mkdtemp(join(tmpdir(), "tend-owner-invalid-"))
    try {
      const ledger = await openRemoteOwnershipLedger({ stateDirectory })
      await ledger.replace([ownership()])
      await writeFile(await ledgerPath(stateDirectory), JSON.stringify(value), {
        mode: 0o600,
      })
      await expect(
        openRemoteOwnershipLedger({ stateDirectory }),
      ).rejects.toThrow("The remote context ownership ledger is invalid.")
    } finally {
      await rm(stateDirectory, { recursive: true, force: true })
    }
  }

  const oversized = await mkdtemp(join(tmpdir(), "tend-owner-oversized-"))
  try {
    const ledger = await openRemoteOwnershipLedger({ stateDirectory: oversized })
    await ledger.replace([ownership()])
    await writeFile(await ledgerPath(oversized), " ".repeat(512 * 1024 + 1), {
      mode: 0o600,
    })
    await expect(
      openRemoteOwnershipLedger({ stateDirectory: oversized }),
    ).rejects.toThrow("The remote context ownership ledger is invalid.")
  } finally {
    await rm(oversized, { recursive: true, force: true })
  }

  const publicDirectory = await mkdtemp(join(tmpdir(), "tend-owner-public-"))
  try {
    await chmod(publicDirectory, 0o755)
    await expect(
      openRemoteOwnershipLedger({ stateDirectory: publicDirectory }),
    ).rejects.toThrow("The remote context ownership directory is not private.")
  } finally {
    await chmod(publicDirectory, 0o700)
    await rm(publicDirectory, { recursive: true, force: true })
  }
})

test("an interrupted temporary ledger never replaces last-good and is swept with a bound", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-owner-crash-"))
  try {
    const ledger = await openRemoteOwnershipLedger({ stateDirectory })
    await ledger.replace([ownership()])
    const staleName = `.remote-context-ownership-123-${randomUUID()}.tmp`
    const stale = join(stateDirectory, staleName)
    await writeFile(stale, "interrupted", { mode: 0o600 })

    const reopened = await openRemoteOwnershipLedger({ stateDirectory })
    expect(reopened.entries).toEqual([ownership()])
    expect((await readdir(stateDirectory)).includes(staleName)).toBe(false)

    for (let index = 0; index < 65; index += 1) {
      await writeFile(
        join(
          stateDirectory,
          `.remote-context-ownership-${index}-${randomUUID()}.tmp`,
        ),
        "interrupted",
        { mode: 0o600 },
      )
    }
    await expect(
      openRemoteOwnershipLedger({ stateDirectory }),
    ).rejects.toThrow("Too many interrupted remote ownership writes remain.")
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("remote ownership refuses a pathname replacement after validation", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-owner-swap-"))
  try {
    const ledger = await openRemoteOwnershipLedger({ stateDirectory })
    await ledger.replace([ownership()])
    const path = await ledgerPath(stateDirectory)
    const victim = join(stateDirectory, "replacement.json")
    await writeFile(
      victim,
      JSON.stringify({ version: 1, contexts: [ownership("reviewers")] }),
      { mode: 0o600 },
    )
    const original = path + ".original"
    const realOpen = fsPromises.open.bind(fsPromises)
    let swapped = false
    const openSpy = spyOn(fsPromises, "open").mockImplementation(
      async (candidate, flags, mode) => {
        if (String(candidate) === path && !swapped) {
          await rename(path, original)
          await symlink(victim, path)
          swapped = true
        }
        return realOpen(candidate, flags, mode)
      },
    )

    try {
      await expect(
        openRemoteOwnershipLedger({ stateDirectory }),
      ).rejects.toThrow("The remote context ownership ledger is invalid.")
      expect(swapped).toBe(true)
    } finally {
      openSpy.mockRestore()
    }
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

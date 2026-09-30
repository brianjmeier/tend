import { expect, test } from "bun:test"
import { randomUUID } from "node:crypto"
import {
  chmod,
  mkdtemp,
  open,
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
  type OwnershipFilesystem,
  type RemoteStationOwnership,
} from "./remote-ownership"

const ownership = (
  stationId = "workers",
): RemoteStationOwnership => ({
  stationId,
  machineId: "brian@dev.internal",
  host: "dev-brian",
  sourceDirectory: `/stations/${stationId}`,
  sourceName: stationId,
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

/** Node's own open, handed to the ledger that opens through it. `failNext`
 *  makes the directory's next syncs reject with the given errors, in order.
 *  Only that ledger sees the failure — nothing else in the process opens
 *  through it. */
const interposedDirectorySyncs = (directory: string) => {
  let armed: readonly Error[] = []
  let failures = 0
  const filesystem: OwnershipFilesystem = {
    open: (async (path: Parameters<typeof open>[0], flags?: Parameters<typeof open>[1], mode?: Parameters<typeof open>[2]) => {
      const handle = await open(path, flags, mode)
      if (
        failures >= armed.length ||
        String(path) !== directory ||
        flags !== "r"
      ) {
        return handle
      }
      return {
        sync: async () => {
          throw armed[failures++]!
        },
        close: () => handle.close(),
      } as unknown as typeof handle
    }) as typeof open,
  }
  return {
    filesystem,
    failNext: (errors: readonly Error[]) => { armed = errors; failures = 0 },
    failures: () => failures,
  }
}

test("remote ownership replaces atomically as a private 0600 file", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-owner-mode-"))
  try {
    const ledger = await openRemoteOwnershipLedger({ stateDirectory })
    await ledger.replace([ownership()])
    const path = await ledgerPath(stateDirectory)
    expect((await stat(path)).mode & 0o777).toBe(0o600)

    await ledger.replace([ownership("reviewers")])
    const reopened = await openRemoteOwnershipLedger({ stateDirectory })
    expect(reopened.entries.map(({ stationId }) => stationId)).toEqual([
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
    const injected = interposedDirectorySyncs(stateDirectory)
    const ledger = await openRemoteOwnershipLedger({ stateDirectory, filesystem: injected.filesystem })
    await ledger.replace([ownership()])
    const syncFailure = new Error("injected ownership directory sync failure")
    injected.failNext([syncFailure])
    await expect(ledger.replace([ownership("reviewers")])).rejects.toBe(
      syncFailure,
    )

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
    const injected = interposedDirectorySyncs(stateDirectory)
    const ledger = await openRemoteOwnershipLedger({ stateDirectory, filesystem: injected.filesystem })
    const syncFailure = new Error("injected first ownership directory sync failure")
    injected.failNext([syncFailure])
    await expect(ledger.replace([ownership()])).rejects.toBe(syncFailure)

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
    const injected = interposedDirectorySyncs(stateDirectory)
    const ledger = await openRemoteOwnershipLedger({ stateDirectory, filesystem: injected.filesystem })
    await ledger.replace([ownership()])
    const primary = new Error("injected ownership directory sync failure")
    const rollback = new Error("injected ownership rollback sync failure")
    injected.failNext([primary, rollback])

    const failure = await ledger
      .replace([ownership("reviewers")])
      .catch((error: unknown) => error)

    expect(injected.failures()).toBe(2)
    expect(failure).toBeInstanceOf(AggregateError)
    expect((failure as AggregateError).errors).toEqual([primary, rollback])
    const reopened = await openRemoteOwnershipLedger({ stateDirectory })
    expect(reopened.entries).toEqual([ownership()])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("remote ownership refuses two station ids for the same source name", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-owner-source-"))
  try {
    const ledger = await openRemoteOwnershipLedger({ stateDirectory })
    await expect(
      ledger.replace([
        ownership("workers"),
        { ...ownership("reviewers"), sourceName: "workers" },
      ]),
    ).rejects.toThrow("The remote station ownership ledger is invalid.")
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("remote ownership rejects malformed, duplicate, oversized, and non-private custody", async () => {
  const cases: Array<unknown> = [
    { version: 1, stations: [ownership(), ownership()] },
    { version: 1, stations: [{ ...ownership(), stationId: "bad.id" }] },
    { version: 1, stations: [{ ...ownership(), title: "x".repeat(81) }] },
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
      ).rejects.toThrow("The remote station ownership ledger is invalid.")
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
    ).rejects.toThrow("The remote station ownership ledger is invalid.")
  } finally {
    await rm(oversized, { recursive: true, force: true })
  }

  const publicDirectory = await mkdtemp(join(tmpdir(), "tend-owner-public-"))
  try {
    await chmod(publicDirectory, 0o755)
    await expect(
      openRemoteOwnershipLedger({ stateDirectory: publicDirectory }),
    ).rejects.toThrow("The remote station ownership directory is not private.")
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
    const staleName = `.remote-station-ownership-123-${randomUUID()}.tmp`
    const stale = join(stateDirectory, staleName)
    await writeFile(stale, "interrupted", { mode: 0o600 })

    const reopened = await openRemoteOwnershipLedger({ stateDirectory })
    expect(reopened.entries).toEqual([ownership()])
    expect((await readdir(stateDirectory)).includes(staleName)).toBe(false)

    for (let index = 0; index < 65; index += 1) {
      await writeFile(
        join(
          stateDirectory,
          `.remote-station-ownership-${index}-${randomUUID()}.tmp`,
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
      JSON.stringify({ version: 1, stations: [ownership("reviewers")] }),
      { mode: 0o600 },
    )
    const original = path + ".original"
    let swapped = false
    /* The ledger's own open of its file is where the swap lands: the
       standing file becomes a symlink to another private ledger. */
    const swapping: OwnershipFilesystem = {
      open: (async (candidate: Parameters<typeof open>[0], flags?: Parameters<typeof open>[1], mode?: Parameters<typeof open>[2]) => {
        if (String(candidate) === path && !swapped) {
          await rename(path, original)
          await symlink(victim, path)
          swapped = true
        }
        return open(candidate, flags, mode)
      }) as typeof open,
    }

    await expect(
      openRemoteOwnershipLedger({ stateDirectory, filesystem: swapping }),
    ).rejects.toThrow("The remote station ownership ledger is invalid.")
    expect(swapped).toBe(true)
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

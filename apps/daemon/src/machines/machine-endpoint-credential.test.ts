import { expect, test } from "bun:test"
import {
  chmod,
  link,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  encodeMachineEndpointCredential,
  isPrivateMachineEndpointCredentialFile,
  loadMachineEndpointCredential,
  machineEndpointCredentialPath,
  readMachineEndpointCredential,
} from "./machine-endpoint-credential"
import type { MachineEndpointIntent } from "./machine-endpoint-ledger"
import { writeOwnerFile } from "../state/owner-file"

const INTENT: MachineEndpointIntent = {
  machineId: "brian@dev.internal",
  installationId: "abcdefghijklmnopqrstuvwxyz",
  machineRouteId: "bcdefghijklmnopqrstuvwxyza",
  generation: 0,
  secret: "11".repeat(32),
  enrolled: false,
}

test("a genuinely missing credential means this daemon has no machine endpoint", async () => {
  const stateDirectory = await mkdtemp(
    join(tmpdir(), "tend-machine-credential-"),
  )
  try {
    await expect(loadMachineEndpointCredential({
      stateDirectory,
      expectedMachineId: INTENT.machineId,
    })).resolves.toBeUndefined()
    await expect(readMachineEndpointCredential({
      stateDirectory,
      expectedMachineId: INTENT.machineId,
    })).rejects.toThrow("machine endpoint credential")
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("an exact ledger intent becomes one canonical private devbox credential", async () => {
  const stateDirectory = await mkdtemp(
    join(tmpdir(), "tend-machine-credential-"),
  )
  try {
    const text = encodeMachineEndpointCredential(INTENT)
    expect(encodeMachineEndpointCredential({
      ...INTENT,
      enrolled: true,
    })).toBe(text)
    expect(text).toBe(`${JSON.stringify({
      version: 1,
      machineId: INTENT.machineId,
      installationId: INTENT.installationId,
      machineRouteId: INTENT.machineRouteId,
      generation: 0,
      secret: INTENT.secret,
    })}\n`)
    const path = machineEndpointCredentialPath(stateDirectory)
    await writeOwnerFile(path, text, 0o600)

    expect(await readMachineEndpointCredential({
      stateDirectory,
      expectedMachineId: INTENT.machineId,
    })).toEqual({
      version: 1,
      machineId: INTENT.machineId,
      installationId: INTENT.installationId,
      machineRouteId: INTENT.machineRouteId,
      generation: 0,
      secret: INTENT.secret,
    })
    expect(await readFile(path, "utf8")).toBe(text)
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a credential for another machine is refused without changing it", async () => {
  const stateDirectory = await mkdtemp(
    join(tmpdir(), "tend-machine-credential-"),
  )
  try {
    const text = encodeMachineEndpointCredential(INTENT)
    const path = machineEndpointCredentialPath(stateDirectory)
    await writeOwnerFile(path, text, 0o600)

    await expect(readMachineEndpointCredential({
      stateDirectory,
      expectedMachineId: "brian@another.internal",
    })).rejects.toThrow("machine endpoint credential")
    expect(await readFile(path, "utf8")).toBe(text)
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("unknown, malformed, and oversized credential bytes fail closed", async () => {
  const valid = JSON.parse(encodeMachineEndpointCredential(INTENT))
  const candidates = [
    "not json",
    " ".repeat(4 * 1024 + 1),
    JSON.stringify({ ...valid, unknown: true }),
    JSON.stringify({ ...valid, version: 2 }),
    JSON.stringify({ ...valid, machineId: "local" }),
    JSON.stringify({ ...valid, installationId: "short" }),
    JSON.stringify({ ...valid, machineRouteId: "short" }),
    JSON.stringify({ ...valid, generation: 1 }),
    JSON.stringify({ ...valid, secret: "short" }),
  ]
  for (const contents of candidates) {
    const stateDirectory = await mkdtemp(
      join(tmpdir(), "tend-machine-credential-"),
    )
    try {
      const path = machineEndpointCredentialPath(stateDirectory)
      await writeFile(path, contents, { mode: 0o600 })
      await expect(readMachineEndpointCredential({
        stateDirectory,
        expectedMachineId: INTENT.machineId,
      })).rejects.toThrow("machine endpoint credential")
      expect(await readFile(path, "utf8")).toBe(contents)
    } finally {
      await rm(stateDirectory, { recursive: true, force: true })
    }
  }
})

test("unsafe file and directory custody is refused without replacement", async () => {
  const text = encodeMachineEndpointCredential(INTENT)

  const broadState = await mkdtemp(
    join(tmpdir(), "tend-machine-credential-"),
  )
  try {
    const path = machineEndpointCredentialPath(broadState)
    await writeFile(path, text, { mode: 0o600 })
    await chmod(broadState, 0o755)
    await expect(readMachineEndpointCredential({
      stateDirectory: broadState,
      expectedMachineId: INTENT.machineId,
    })).rejects.toThrow("machine endpoint credential")
    expect(await readFile(path, "utf8")).toBe(text)
  } finally {
    await rm(broadState, { recursive: true, force: true })
  }

  const broadFileState = await mkdtemp(
    join(tmpdir(), "tend-machine-credential-"),
  )
  try {
    const path = machineEndpointCredentialPath(broadFileState)
    await writeFile(path, text, { mode: 0o644 })
    await chmod(path, 0o644)
    await expect(readMachineEndpointCredential({
      stateDirectory: broadFileState,
      expectedMachineId: INTENT.machineId,
    })).rejects.toThrow("machine endpoint credential")
    expect(await readFile(path, "utf8")).toBe(text)
  } finally {
    await rm(broadFileState, { recursive: true, force: true })
  }

  const linkedFileState = await mkdtemp(
    join(tmpdir(), "tend-machine-credential-"),
  )
  try {
    const path = machineEndpointCredentialPath(linkedFileState)
    await writeFile(path, text, { mode: 0o600 })
    await link(path, join(linkedFileState, "second-link"))
    await expect(readMachineEndpointCredential({
      stateDirectory: linkedFileState,
      expectedMachineId: INTENT.machineId,
    })).rejects.toThrow("machine endpoint credential")
    expect(await readFile(path, "utf8")).toBe(text)
  } finally {
    await rm(linkedFileState, { recursive: true, force: true })
  }

  const symlinkedFileState = await mkdtemp(
    join(tmpdir(), "tend-machine-credential-"),
  )
  try {
    const source = join(symlinkedFileState, "credential-source")
    const path = machineEndpointCredentialPath(symlinkedFileState)
    await writeFile(source, text, { mode: 0o600 })
    await symlink(source, path)
    await expect(readMachineEndpointCredential({
      stateDirectory: symlinkedFileState,
      expectedMachineId: INTENT.machineId,
    })).rejects.toThrow("machine endpoint credential")
    expect(await readFile(source, "utf8")).toBe(text)
  } finally {
    await rm(symlinkedFileState, { recursive: true, force: true })
  }

  const linkedDirectory = await mkdtemp(
    join(tmpdir(), "tend-machine-credential-link-"),
  )
  const linkedTarget = await mkdtemp(
    join(tmpdir(), "tend-machine-credential-target-"),
  )
  try {
    const path = machineEndpointCredentialPath(linkedTarget)
    await writeFile(path, text, { mode: 0o600 })
    const stateDirectory = join(linkedDirectory, "state")
    await symlink(linkedTarget, stateDirectory)
    await expect(readMachineEndpointCredential({
      stateDirectory,
      expectedMachineId: INTENT.machineId,
    })).rejects.toThrow("machine endpoint credential")
    expect(await readFile(path, "utf8")).toBe(text)
  } finally {
    await rm(linkedDirectory, { recursive: true, force: true })
    await rm(linkedTarget, { recursive: true, force: true })
  }
})

test("owner mismatch is refused before credential bytes are trusted", async () => {
  const stateDirectory = await mkdtemp(
    join(tmpdir(), "tend-machine-credential-"),
  )
  try {
    const text = encodeMachineEndpointCredential(INTENT)
    const path = machineEndpointCredentialPath(stateDirectory)
    await writeFile(path, text, { mode: 0o600 })
    const actualUid = process.getuid?.() ?? 0

    expect(isPrivateMachineEndpointCredentialFile({
      mode: 0o100600,
      nlink: 1,
      uid: actualUid,
    }, actualUid)).toBe(true)
    expect(isPrivateMachineEndpointCredentialFile({
      mode: 0o100600,
      nlink: 1,
      uid: actualUid + 1,
    }, actualUid)).toBe(false)

    await expect(readMachineEndpointCredential({
      stateDirectory,
      expectedMachineId: INTENT.machineId,
      currentUid: () => actualUid + 1,
    })).rejects.toThrow("machine endpoint credential")
    expect(await readFile(path, "utf8")).toBe(text)
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

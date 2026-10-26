import { rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { expect, test } from "bun:test"

import { encodeMachineGrantAuthority, loadMachineGrantAuthority, machineGrantAuthorityPath } from "./machine-grant-authority"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const authority = { version: 1 as const, machineId: "brian@dev.internal", installationId: "a".repeat(26), capabilityDigest: "f".repeat(64) }

test("machine authority holds only a home capability digest, bound to its installation and actual machine", async () => {
  const directory = await temporary.create("tend-machine-authority-")
  try {
    const encoded = encodeMachineGrantAuthority(authority)
    expect(encoded).toContain(authority.capabilityDigest)
    expect(encoded).not.toContain("token")
    await writeFile(machineGrantAuthorityPath(directory), encoded, { mode: 0o600 })
    expect(await loadMachineGrantAuthority({ installationRoot: directory, expectedMachineId: authority.machineId })).toEqual(authority)
    await expect(loadMachineGrantAuthority({ installationRoot: directory, expectedMachineId: "other@host" })).rejects.toThrow(/authority/)
    await rm(machineGrantAuthorityPath(directory))
    await symlink("elsewhere", machineGrantAuthorityPath(directory))
    await expect(loadMachineGrantAuthority({ installationRoot: directory, expectedMachineId: authority.machineId })).rejects.toThrow(/authority/)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

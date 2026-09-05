import { afterEach, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { chmod, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { openSqliteMachineFenceRegistry } from "./machine-fence-sqlite"

const INSTALLATION = "abcdefghijklmnopqrstuvwxyz"
const MACHINE_A = "bcdefghijklmnopqrstuvwxyza"
const MACHINE_B = "cdefghijklmnopqrstuvwxyzab"
const UNKNOWN_MACHINE = "defghijklmnopqrstuvwxyzabc"

const directories: string[] = []
afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true })
  }
})

const registryPath = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-machine-fence-"))
  directories.push(directory)
  await chmod(directory, 0o700)
  return join(directory, "machine-fences.sqlite")
}

const fence = (
  machineRouteId: string,
  generation: number,
  digest: string,
) => ({
  installationId: INSTALLATION,
  machineRouteId,
  generation,
  secretDigest: digest.repeat(64),
})

test("one machine rotation survives reopen without enrolling or changing peers", async () => {
  const path = await registryPath()
  const machineA = fence(MACHINE_A, 0, "a")
  const machineB = fence(MACHINE_B, 0, "b")
  const successorA = fence(MACHINE_A, 1, "c")
  const first = openSqliteMachineFenceRegistry(path)

  expect(await first.enroll(machineA)).toEqual({
    kind: "accepted",
    fence: machineA,
  })
  expect(await first.enroll(machineB)).toEqual({
    kind: "accepted",
    fence: machineB,
  })
  expect(await first.authenticateExisting(
    fence(UNKNOWN_MACHINE, 0, "d"),
  )).toEqual({ kind: "refused" })
  expect(await first.rotate(machineA, successorA)).toEqual({
    kind: "accepted",
    fence: successorA,
  })
  first.close()

  const reopened = openSqliteMachineFenceRegistry(path)
  expect(await reopened.authenticateExisting(machineA)).toEqual({
    kind: "refused",
  })
  expect(await reopened.authenticateExisting(successorA)).toEqual({
    kind: "accepted",
    fence: successorA,
  })
  expect(await reopened.authenticateExisting(machineB)).toEqual({
    kind: "accepted",
    fence: machineB,
  })
  expect(await reopened.authenticateExisting(
    fence(MACHINE_B, 1, "c"),
  )).toEqual({ kind: "refused" })
  reopened.close()
})

test("conflicting first enrollment persists exactly one tuple owner", async () => {
  const path = await registryPath()
  const first = openSqliteMachineFenceRegistry(path)
  const second = openSqliteMachineFenceRegistry(path)
  const candidateA = fence(MACHINE_A, 0, "a")
  const candidateB = fence(MACHINE_A, 0, "b")

  const claims = await Promise.all([
    first.enroll(candidateA),
    second.enroll(candidateB),
  ])
  expect(claims.filter((claim) => claim.kind === "accepted")).toHaveLength(1)
  expect(claims.filter((claim) => claim.kind === "refused")).toHaveLength(1)
  first.close()
  second.close()

  const reopened = openSqliteMachineFenceRegistry(path)
  const authentications = await Promise.all([
    reopened.authenticateExisting(candidateA),
    reopened.authenticateExisting(candidateB),
  ])
  expect(
    authentications.filter((authentication) => authentication.kind === "accepted"),
  ).toHaveLength(1)
  expect(
    authentications.filter((authentication) => authentication.kind === "refused"),
  ).toHaveLength(1)
  reopened.close()
})

test("a noncanonical machine registry fails closed without being reset", async () => {
  const path = await registryPath()
  openSqliteMachineFenceRegistry(path).close()
  const database = new Database(path, { strict: true })
  database.exec(`
    CREATE TRIGGER discard_machine_fence
    BEFORE INSERT ON machine_fences
    BEGIN
      SELECT RAISE(IGNORE);
    END
  `)
  database.close()
  const before = new Uint8Array(await readFile(path))

  expect(() => openSqliteMachineFenceRegistry(path)).toThrow(
    /noncanonical schema/,
  )
  expect(new Uint8Array(await readFile(path))).toEqual(before)
})

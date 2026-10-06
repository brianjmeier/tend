import { testIds } from "../test-support/ids"
import { afterEach, expect, test } from "bun:test"
import { readdirSync } from "node:fs"
import { lstat, readdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { OwnerFileCommitUncertainError, writeOwnerFile } from "../state/owner-file"
import { openSessionGrantStore } from "./grant-store"

const directories: string[] = []
const setup = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-grants-"))
  directories.push(directory)
  return join(directory, "grants.json")
}
afterEach(async () => { await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))) })

test("mint reuses an identical epoch after retry and a new epoch gets a fresh grant", async () => {
  const path = await setup()
  let n = 0
  const ids = () => `grant-${++n}`
  const store = await openSessionGrantStore({ path, id: ids })
  const first = await store.mint({ issuer: "station-a", sessionId: "session-a", for: "user", resources: ["ticket:7"], operations: ["answer"], epoch: "epoch-1" })
  const second = await store.mint({ issuer: "station-a", sessionId: "session-a", for: "user", resources: ["ticket:7"], operations: ["answer"], epoch: "epoch-1" })
  expect(second.id).toBe(first.id)
  const later = await store.mint({ issuer: "station-a", sessionId: "session-a", for: "user", resources: ["ticket:7"], operations: ["answer"], epoch: "epoch-2" })
  expect(later.id).not.toBe(first.id)
  const restarted = await openSessionGrantStore({ id: testIds(0), path })
  expect(await restarted.resolve({ sessionId: "session-a", issuer: "station-a", operation: "answer", resource: "ticket:7" })).toMatchObject({ id: later.id, epoch: "epoch-2" })
  expect(await restarted.authorize({ sessionId: "session-a", issuer: "station-a", operation: "answer", resource: "ticket:7" })).toBe(true)
  expect(await restarted.authorize({ sessionId: "session-a", issuer: "other", operation: "answer", resource: "ticket:7" })).toBe(false)
  expect(await restarted.authorize({ sessionId: "session-a", issuer: "station-a", operation: "Answer", resource: "ticket:7" })).toBe(false)
  expect(await restarted.authorize({ sessionId: "session-b", issuer: "station-a", operation: "answer", resource: "ticket:7" })).toBe(false)
  await expect(restarted.mint({ issuer: "station-a", sessionId: "session-a", for: "user", resources: ["another"], operations: ["answer"], epoch: "epoch-1" })).rejects.toThrow("different scope")
  await restarted.revoke({ issuer: "station-a", id: first.id })
  expect(await restarted.list()).toMatchObject([{ id: first.id, state: "revoked", epoch: "epoch-1" }, { id: later.id, state: "active", epoch: "epoch-2" }])
  await expect(restarted.mint({ issuer: "station-a", sessionId: "session-a", for: "user", resources: ["ticket:7"], operations: ["answer"], epoch: "epoch-1" })).rejects.toThrow("revoked")
})

test("tool-change listeners hear committed authority changes once and can unsubscribe", async () => {
  const path = await setup()
  let next = 0
  const store = await openSessionGrantStore({ path, id: () => `grant-${++next}` })
  const events: string[][] = []
  const unsubscribe = store.subscribeToolChanges(() => {
    events.push(readdirSync(`${path}.records`).sort())
  })
  const grant = await store.mint({ issuer: "station", sessionId: "agent", for: "session", resources: ["@action"], operations: ["actions.work"], epoch: "one" })
  expect(events).toHaveLength(1)
  expect(events[0]).toEqual([expect.stringMatching(/^0000000000000000-g-/)])
  await store.mint({ issuer: "station", sessionId: "agent", for: "session", resources: ["@action"], operations: ["actions.work"], epoch: "one" })
  await store.revoke({ issuer: "other", id: grant.id })
  await store.revoke({ issuer: "station", id: "unknown" })
  expect(events).toHaveLength(1)
  await store.revoke({ issuer: "station", id: grant.id })
  expect(events).toHaveLength(2)
  unsubscribe()
  await store.mint({ issuer: "station", sessionId: "agent", for: "session", resources: ["@action"], operations: ["actions.work"], epoch: "two" })
  expect(events).toHaveLength(2)
})

test("a failing tool-change listener is reported without changing the committed grant result", async () => {
  const path = await setup()
  const failures: unknown[] = []
  const store = await openSessionGrantStore({ path, id: () => "grant-one", report: (_message, detail) => failures.push(detail) })
  const failure = new Error("subscriber failed")
  store.subscribeToolChanges(() => { throw failure })
  await expect(store.mint({ issuer: "station", sessionId: "agent", for: "session", resources: ["@action"], operations: ["actions.work"], epoch: "one" })).resolves.toEqual({ id: "grant-one" })
  expect(failures).toEqual([failure])
  expect(await store.authorize({ issuer: "station", sessionId: "agent", for: "session", operation: "actions.work", resource: "@action" })).toBe(true)
})

test("a partial revoke fences authority and signals subscribers once", async () => {
  const path = await setup()
  let revokeWrites = 0
  let failSecond = false
  const store = await openSessionGrantStore({ path, id: (() => { let next = 0; return () => `grant-${++next}` })(), write: async (target, contents, mode) => {
    if (failSecond && ++revokeWrites === 2) throw new Error("second revoke could not commit")
    await writeOwnerFile(target, contents, mode)
  } })
  for (const epoch of ["one", "two"]) {
    await store.mint({ issuer: "station", sessionId: "agent", for: "session", resources: ["@action"], operations: [`actions.${epoch}`], epoch })
  }
  let notifications = 0
  store.subscribeToolChanges(() => { notifications += 1 })
  failSecond = true
  await expect(store.revokeSession({ issuer: "station", sessionId: "agent" })).rejects.toThrow("second revoke")
  expect(notifications).toBe(1)
  expect(await store.authorize({ issuer: "station", sessionId: "agent", for: "session", operation: "actions.two", resource: "@action" })).toBe(false)
})

test("session capabilities stay exact, revocable, and separate from user delegation after restart", async () => {
  const path = await setup()
  const store = await openSessionGrantStore({ path, id: () => "session-grant" })
  const grant = await store.mint({ issuer: "workers", sessionId: "agent-one", for: "session",
    resources: ["target-one"], operations: ["sessions.send"], epoch: "mail-one" })
  const restarted = await openSessionGrantStore({ id: testIds(0), path })
  const use = { issuer: "workers", sessionId: "agent-one", for: "session" as const,
    operation: "sessions.send", resource: "target-one" }
  expect(await restarted.resolve(use)).toMatchObject({ id: grant.id, for: "session" })
  expect(await restarted.authorize({ ...use, for: "user" })).toBe(false)
  expect(await restarted.authorize({ ...use, sessionId: "agent-two" })).toBe(false)
  expect(await restarted.authorize({ ...use, issuer: "day" })).toBe(false)
  expect(await restarted.authorize({ ...use, resource: "target-two" })).toBe(false)
  expect(await restarted.authorize({ ...use, operation: "sessions.await" })).toBe(false)
  await restarted.revoke({ issuer: "workers", id: grant.id })
  expect(await restarted.authorize(use)).toBe(false)
  expect(await (await openSessionGrantStore({ id: testIds(0), path })).authorize(use)).toBe(false)
})

test("departing-owner revocation persists for every grant on that session", async () => {
  const path = await setup()
  const store = await openSessionGrantStore({ id: testIds(0), path })
  for (const epoch of ["one", "two"]) {
    await store.mint({ issuer: "workers", sessionId: "agent", for: "session", resources: [epoch],
      operations: ["sessions.send"], epoch })
  }
  await store.mint({ issuer: "workers", sessionId: "other", for: "session", resources: ["one"],
    operations: ["sessions.send"], epoch: "other" })
  await store.revokeSession({ issuer: "workers", sessionId: "agent" })
  const restarted = await openSessionGrantStore({ id: testIds(0), path })
  for (const resource of ["one", "two"]) {
    expect(await restarted.authorize({ issuer: "workers", sessionId: "agent", for: "session", operation: "sessions.send", resource })).toBe(false)
  }
  expect(await restarted.authorize({ issuer: "workers", sessionId: "other", for: "session", operation: "sessions.send", resource: "one" })).toBe(true)
})

test("concurrent mint, authorize, and issuer-scoped revoke have a durable serial order", async () => {
  const path = await setup()
  const store = await openSessionGrantStore({ path, id: () => "g-1" })
  const minting = store.mint({ issuer: "issuer", sessionId: "session", for: "user", resources: ["r"], operations: ["op"], epoch: "e" })
  const use = { sessionId: "session", issuer: "issuer", operation: "op", resource: "r" }
  const reading = store.authorize(use)
  const revoking = store.revoke({ issuer: "other", id: "g-1" })
  await minting
  expect(await reading).toBe(true)
  await revoking
  expect(await store.authorize(use)).toBe(true)
  await store.revoke({ issuer: "issuer", id: "g-1" })
  expect(await store.authorize(use)).toBe(false)
  const restarted = await openSessionGrantStore({ id: testIds(0), path })
  expect(await restarted.authorize(use)).toBe(false)
})

test("Back can close an epoch before its uncertain mint and the closure survives restart", async () => {
  const path = await setup()
  const input = { issuer: "day", sessionId: "double-one", for: "user" as const,
    resources: ["worker-one"], operations: ["actions.workers.answer"], epoch: "afk-one" }
  const store = await openSessionGrantStore({ id: testIds(0), path })
  await store.revokeEpoch({ issuer: "day", sessionId: "double-one", epoch: "afk-one" })
  await expect(store.mint(input)).rejects.toThrow("revoked")
  const restarted = await openSessionGrantStore({ id: testIds(0), path })
  await expect(restarted.mint(input)).rejects.toThrow("revoked")

  const second = await restarted.mint({ ...input, epoch: "afk-two" })
  await restarted.revokeEpoch({ issuer: "day", sessionId: "double-one", epoch: "afk-two" })
  expect(await restarted.resolve({ issuer: "day", sessionId: "double-one", resource: "worker-one", operation: "actions.workers.answer" })).toBeUndefined()
  await expect(restarted.mint({ ...input, epoch: "afk-two" })).rejects.toThrow("revoked")
  expect((await restarted.list()).find((grant) => grant.id === second.id)?.state).toBe("revoked")
})

test("malformed private document is refused", async () => {
  const path = await setup()
  await writeFile(path, JSON.stringify({ version: 1, grants: [], extra: true }), { mode: 0o600 })
  await expect(openSessionGrantStore({ id: testIds(0), path })).rejects.toThrow("invalid or unsafe")
})

test("failed durable replacement fences later authority reads and writes", async () => {
  const path = await setup()
  let fail = true
  const store = await openSessionGrantStore({ path, id: () => "g-1", write: async (target, contents, mode) => {
    if (fail) { fail = false; await writeOwnerFile(target, contents, mode); throw new OwnerFileCommitUncertainError(target, new Error("directory sync failed")) }
    await writeOwnerFile(target, contents, mode)
  } })
  const input = { issuer: "issuer", sessionId: "session", for: "user" as const, resources: ["r"], operations: ["op"], epoch: "e" }
  await expect(store.mint(input)).rejects.toBeInstanceOf(OwnerFileCommitUncertainError)
  expect(await store.authorize({ sessionId: "session", issuer: "issuer", operation: "op", resource: "r" })).toBe(false)
  await expect(store.mint(input)).rejects.toThrow()
  const restarted = await openSessionGrantStore({ id: testIds(0), path })
  expect(await restarted.authorize({ sessionId: "session", issuer: "issuer", operation: "op", resource: "r" })).toBe(true)
})

test("keeps more than 2,000 revoked grants and tombstones after restart", async () => {
  const path = await setup()
  let next = 0
  const unsynced: typeof writeOwnerFile = (target, contents, mode) => writeFile(target, contents, { mode })
  const store = await openSessionGrantStore({ path, write: unsynced, id: () => `grant-${++next}` })
  for (let index = 0; index < 2_001; index++) {
    const grant = await store.mint({ issuer: "issuer", sessionId: "session", for: "user",
      resources: ["resource"], operations: ["operation"], epoch: `grant-epoch-${index}` })
    await store.revoke({ issuer: "issuer", id: grant.id })
    if (index === 0 || index === 2_000) await store.revokeEpoch({ issuer: "issuer", sessionId: "session", epoch: `closed-before-mint-${index}` })
  }
  const restarted = await openSessionGrantStore({ path, id: () => `grant-${++next}` })
  expect(await restarted.list()).toHaveLength(2_001)
  expect((await restarted.list())[0]).toMatchObject({ id: "grant-1", state: "revoked" })
  expect((await restarted.list())[2_000]).toMatchObject({ id: "grant-2001", state: "revoked" })
  expect(await restarted.authorize({ issuer: "issuer", sessionId: "session", operation: "operation", resource: "resource" })).toBe(false)
  await expect(restarted.mint({ issuer: "issuer", sessionId: "session", for: "user",
    resources: ["resource"], operations: ["operation"], epoch: "closed-before-mint-2000" })).rejects.toThrow("revoked")
  const live = await restarted.mint({ issuer: "issuer", sessionId: "session", for: "user",
    resources: ["resource"], operations: ["operation"], epoch: "next-day" })
  expect(live.id).toBe("grant-2002")
  expect(await restarted.authorize({ issuer: "issuer", sessionId: "session", operation: "operation", resource: "resource" })).toBe(true)
  const directory = `${path}.records`
  expect((await lstat(directory)).mode & 0o777).toBe(0o700)
  const firstFile = join(directory, (await readdir(directory))[0]!)
  expect((await lstat(firstFile)).mode & 0o777).toBe(0o600)
}, 30_000)

test("reads legacy grants and tombstones, then appends without changing their document", async () => {
  const path = await setup()
  const legacy = JSON.stringify({ version: 1, grants: [{
    id: "old", issuer: "issuer", sessionId: "session", for: "user",
    resources: ["resource"], operations: ["operation"], epoch: "old-epoch", state: "active",
  }], revokedEpochs: [{ issuer: "issuer", sessionId: "session", epoch: "closed" }] })
  await writeFile(path, legacy, { mode: 0o600 })
  const store = await openSessionGrantStore({ path, id: () => "new" })
  await expect(store.mint({ issuer: "issuer", sessionId: "session", for: "user",
    resources: ["resource"], operations: ["operation"], epoch: "closed" })).rejects.toThrow("revoked")
  await store.mint({ issuer: "issuer", sessionId: "session", for: "user",
    resources: ["resource"], operations: ["operation"], epoch: "new-epoch" })
  expect(await Bun.file(path).text()).toBe(legacy)
  await store.revoke({ issuer: "issuer", id: "old" })
  expect(await Bun.file(path).text()).toBe(legacy)
  const restarted = await openSessionGrantStore({ id: testIds(0), path })
  expect((await restarted.list()).map((grant) => [grant.id, grant.state])).toEqual([["old", "revoked"], ["new", "active"]])
  await expect(restarted.mint({ issuer: "issuer", sessionId: "session", for: "user",
    resources: ["resource"], operations: ["operation"], epoch: "closed" })).rejects.toThrow("revoked")
})

test("revokes a grant in an exact 256 KiB legacy document without enlarging it", async () => {
  const path = await setup()
  const grants: Array<{ id: string; issuer: string; sessionId: string; for: "user"; resources: string[]; operations: string[]; epoch: string; state: "active" }> = []
  const encode = () => JSON.stringify({ version: 1, grants, revokedEpochs: [] })
  while (grants.length < 2_000) {
    const index = grants.length
    const grant = { id: `g-${index}`, issuer: "issuer", sessionId: "session", for: "user" as const,
      resources: ["r"], operations: ["o"], epoch: `epoch-${index}`, state: "active" as const }
    grants.push(grant)
    if (Buffer.byteLength(encode()) > 256 * 1024) { grants.pop(); break }
  }
  const last = grants.at(-1)!
  let gap = 256 * 1024 - Buffer.byteLength(encode())
  const resourceGrowth = Math.min(gap, 127)
  last.resources[0] += "r".repeat(resourceGrowth)
  gap -= resourceGrowth
  last.operations[0] += "o".repeat(gap)
  const original = encode()
  expect(Buffer.byteLength(original)).toBe(256 * 1024)
  await writeFile(path, original, { mode: 0o600 })
  const store = await openSessionGrantStore({ id: testIds(0), path })
  await store.revoke({ issuer: "issuer", id: last.id })
  expect(await Bun.file(path).text()).toBe(original)
  const restarted = await openSessionGrantStore({ id: testIds(0), path })
  expect((await restarted.list()).at(-1)).toMatchObject({ id: last.id, state: "revoked" })
})

test("a reviewed grant keeps its review across restart and gates every call it covers", async () => {
  const path = await setup()
  let n = 0
  const store = await openSessionGrantStore({ path, id: () => `grant-${++n}` })
  const scope = { issuer: "day", sessionId: "double", for: "session" as const, resources: ["worker"], operations: ["sessions.send"] }
  const reviewed = await store.mint({ ...scope, epoch: "afk-one", review: "issuer" })
  expect(await store.mint({ ...scope, epoch: "afk-one", review: "issuer" })).toEqual(reviewed)
  await expect(store.mint({ ...scope, epoch: "afk-one" })).rejects.toThrow("different scope")
  await store.mint({ ...scope, epoch: "declared:later" })
  const use = { issuer: "day", sessionId: "double", for: "session" as const, operation: "sessions.send", resource: "worker" }
  const restarted = await openSessionGrantStore({ id: testIds(0), path })
  expect(await restarted.resolve(use)).toMatchObject({ id: reviewed.id, review: "issuer" })
  expect((await restarted.list()).map((grant) => grant.review)).toEqual(["issuer", undefined])
  await restarted.revoke({ issuer: "day", id: reviewed.id })
  expect(await restarted.resolve(use)).not.toHaveProperty("review")
})

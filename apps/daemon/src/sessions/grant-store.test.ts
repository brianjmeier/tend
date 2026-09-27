import { afterEach, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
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
  const first = await store.mint({ issuer: "context-a", sessionId: "session-a", for: "user", resources: ["ticket:7"], operations: ["answer"], epoch: "epoch-1" })
  const second = await store.mint({ issuer: "context-a", sessionId: "session-a", for: "user", resources: ["ticket:7"], operations: ["answer"], epoch: "epoch-1" })
  expect(second.id).toBe(first.id)
  const later = await store.mint({ issuer: "context-a", sessionId: "session-a", for: "user", resources: ["ticket:7"], operations: ["answer"], epoch: "epoch-2" })
  expect(later.id).not.toBe(first.id)
  const restarted = await openSessionGrantStore({ path })
  expect(await restarted.resolve({ sessionId: "session-a", issuer: "context-a", operation: "answer", resource: "ticket:7" })).toMatchObject({ id: later.id, epoch: "epoch-2" })
  expect(await restarted.authorize({ sessionId: "session-a", issuer: "context-a", operation: "answer", resource: "ticket:7" })).toBe(true)
  expect(await restarted.authorize({ sessionId: "session-a", issuer: "other", operation: "answer", resource: "ticket:7" })).toBe(false)
  expect(await restarted.authorize({ sessionId: "session-a", issuer: "context-a", operation: "Answer", resource: "ticket:7" })).toBe(false)
  expect(await restarted.authorize({ sessionId: "session-b", issuer: "context-a", operation: "answer", resource: "ticket:7" })).toBe(false)
  await expect(restarted.mint({ issuer: "context-a", sessionId: "session-a", for: "user", resources: ["another"], operations: ["answer"], epoch: "epoch-1" })).rejects.toThrow("different scope")
  await restarted.revoke({ issuer: "context-a", id: first.id })
  expect(await restarted.list()).toMatchObject([{ id: first.id, state: "revoked", epoch: "epoch-1" }, { id: later.id, state: "active", epoch: "epoch-2" }])
  await expect(restarted.mint({ issuer: "context-a", sessionId: "session-a", for: "user", resources: ["ticket:7"], operations: ["answer"], epoch: "epoch-1" })).rejects.toThrow("revoked")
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
  const restarted = await openSessionGrantStore({ path })
  expect(await restarted.authorize(use)).toBe(false)
})

test("Back can close an epoch before its uncertain mint and the closure survives restart", async () => {
  const path = await setup()
  const input = { issuer: "day", sessionId: "double-one", for: "user" as const,
    resources: ["worker-one"], operations: ["actions.workers.answer"], epoch: "afk-one" }
  const store = await openSessionGrantStore({ path })
  await store.revokeEpoch({ issuer: "day", sessionId: "double-one", epoch: "afk-one" })
  await expect(store.mint(input)).rejects.toThrow("revoked")
  const restarted = await openSessionGrantStore({ path })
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
  await expect(openSessionGrantStore({ path })).rejects.toThrow("invalid or unsafe")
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
  const restarted = await openSessionGrantStore({ path })
  expect(await restarted.authorize({ sessionId: "session", issuer: "issuer", operation: "op", resource: "r" })).toBe(true)
})

import { afterEach, expect, test } from "bun:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { contextChangeFiles, contextChangeLimits, createContextChangeLog, decodeShippedContextHistory, shippableContextHistory } from "./context-change-log"

const roots: string[] = [], runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose(); for (const root of roots.splice(0)) await rm(root, { recursive: true }) })

const manifest = (...files: [path: string, sha: string][]) => ({ version: 1 as const, files: files.map(([path, sha]) => ({ path, byteLength: 1, sha256: sha.repeat(64) })) })
const reading = (digest: string, ...files: [string, string][]) => ({ sourceDigest: digest.repeat(64), manifest: manifest(...files) })
const open = async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-change-log-")); roots.push(root)
  const runtime = createDaemonRuntime(); runtimes.push(runtime)
  let tick = 0
  const log = createContextChangeLog({ scope: runtime.scope("services"), stateDirectory: root, now: () => new Date(Date.UTC(2026, 8, 18, 12, 0, tick++)).toISOString() })
  return { root, log, reopen: () => createContextChangeLog({ scope: runtime.scope("services"), stateDirectory: root }) }
}
const session = { kind: "session" as const, id: "wf-1", machine: "local" }

test("the file delta reads like git diff --stat and bounds what it lists", () => {
  const from = manifest(["tend.context.ts", "a"], ["lib/asks.ts", "b"], ["gone.ts", "c"])
  const to = manifest(["tend.context.ts", "a"], ["lib/asks.ts", "d"], ["new.ts", "e"])
  expect(contextChangeFiles(from, to)).toEqual({ added: ["new.ts"], changed: ["lib/asks.ts"], removed: ["gone.ts"], omitted: 0 })
  expect(contextChangeFiles(null, to)).toEqual({ added: ["lib/asks.ts", "new.ts", "tend.context.ts"], changed: [], removed: [], omitted: 0 })
  const many = manifest(...Array.from({ length: contextChangeLimits.listedPaths + 5 }, (_, index): [string, string] => [`file-${String(index).padStart(3, "0")}.ts`, "a"]))
  const delta = contextChangeFiles(null, many)
  expect(delta.added).toHaveLength(contextChangeLimits.listedPaths)
  expect(delta.omitted).toBe(5)
})

test("a change is recorded once per request, answers newest first, keeps the tree's reading and survives a reopen", async () => {
  const { log, reopen } = await open()
  expect(await log.history("workers")).toEqual([])
  const first = await log.record({ contextId: "workers", requestId: "replace-1", author: session, subject: "Allow a self review", body: "Why: undrafted too early.",
    from: reading("a", ["tend.context.ts", "1"]), to: reading("b", ["lib/new.ts", "3"], ["tend.context.ts", "2"]) })
  expect(first).toEqual({ at: "2026-09-18T12:00:00.000Z", requestId: "replace-1", contextId: "workers", from: "a".repeat(64), to: "b".repeat(64),
    files: { added: ["lib/new.ts"], changed: ["tend.context.ts"], removed: [], omitted: 0 }, author: session, subject: "Allow a self review", body: "Why: undrafted too early." })
  expect(await log.record({ contextId: "workers", requestId: "replace-1", author: { kind: "user" }, subject: "Other", body: "", from: null, to: null })).toEqual(first)
  expect(await log.reading("workers")).toEqual(reading("b", ["lib/new.ts", "3"], ["tend.context.ts", "2"]))
  const second = await log.record({ contextId: "workers", requestId: "reload-1", author: { kind: "user" }, subject: "Reloaded from disk", body: "",
    from: await log.reading("workers"), to: reading("c", ["tend.context.ts", "2"]) })
  expect(second.files).toEqual({ added: [], changed: [], removed: ["lib/new.ts"], omitted: 0 })
  expect((await log.history("workers")).map(change => change.requestId)).toEqual(["reload-1", "replace-1"])
  expect((await log.history("workers", 1)).map(change => change.requestId)).toEqual(["reload-1"])
  expect(await log.find("workers", "replace-1")).toEqual(first)
  expect(await log.history("prs")).toEqual([])
  expect((await reopen().history("workers")).map(change => change.requestId)).toEqual(["reload-1", "replace-1"])
})

test("the log keeps the first entry and the last two hundred", async () => {
  const { log, root } = await open()
  for (let index = 0; index < contextChangeLimits.recent + 3; index++) {
    await log.record({ contextId: "prs", requestId: `r-${index}`, author: session, subject: `Change ${index}`, body: "", from: null, to: null })
  }
  const history = await log.history("prs")
  expect(history).toHaveLength(contextChangeLimits.recent + 1)
  expect(history[0]!.requestId).toBe(`r-${contextChangeLimits.recent + 2}`)
  expect(history.at(-2)!.requestId).toBe("r-3")
  expect(history.at(-1)!.requestId).toBe("r-0")
  const written = JSON.parse(await readFile(join(root, "context-changes", "prs.json"), "utf8")) as { recent: unknown[]; first: { requestId: string } }
  expect(written.recent).toHaveLength(contextChangeLimits.recent)
  expect(written.first.requestId).toBe("r-0")
})

test("a hosting daemon adopts the owner's shipped history whole and refuses one that names another context", async () => {
  const { log } = await open()
  const owner = (await open()).log
  await owner.record({ contextId: "workers", requestId: "one", author: session, subject: "One", body: "", from: null, to: reading("a", ["tend.context.ts", "1"]) })
  await owner.record({ contextId: "workers", requestId: "two", author: { kind: "user" }, subject: "Reloaded from disk", body: "", from: await owner.reading("workers"), to: reading("b", ["tend.context.ts", "2"]) })
  const shipped = decodeShippedContextHistory(JSON.parse(JSON.stringify(await owner.history("workers"))), "workers")
  await log.receive("workers", shipped)
  expect(await log.history("workers")).toEqual(await owner.history("workers"))
  expect(await log.reading("workers")).toBeNull()
  expect(() => decodeShippedContextHistory(shipped, "prs")).toThrow(/another context/)
  expect(() => decodeShippedContextHistory([{ ...shipped[0], subject: "x".repeat(73) }], "workers")).toThrow(/72 characters/)
  expect(() => decodeShippedContextHistory([{ ...shipped[0], author: { kind: "session", id: "s", machine: "m", extra: true } }], "workers")).toThrow(/author/)
})

test("the owner ships only what the host accepts: a full window of entries within every per-entry bound outweighs the wire cap, so the oldest leave and the first entry stays last", () => {
  const paths = (prefix: string) => Array.from({ length: contextChangeLimits.listedPaths }, (_, index) => `${prefix}/shared-module-with-a-long-descriptive-name-${String(index).padStart(3, "0")}.ts`)
  const history = Array.from({ length: contextChangeLimits.recent + 1 }, (_, index) => ({
    at: new Date(Date.UTC(2026, 8, 18, 12, 0, 0) - index * 60_000).toISOString(), requestId: `replace-${index}`, contextId: "workers",
    from: "a".repeat(64), to: "b".repeat(64), files: { added: paths("added"), changed: paths("changed"), removed: paths("removed"), omitted: 3 },
    author: session, subject: `Change ${index}`, body: "w".repeat(contextChangeLimits.bodyBytes),
  }))
  expect(Buffer.byteLength(JSON.stringify(history))).toBeGreaterThan(contextChangeLimits.shippedBytes)
  expect(() => decodeShippedContextHistory(history, "workers")).toThrow(/too large/)
  const shipped = shippableContextHistory(history)
  expect(Buffer.byteLength(JSON.stringify(shipped))).toBeLessThanOrEqual(contextChangeLimits.shippedBytes)
  expect(Buffer.byteLength(JSON.stringify([...shipped.slice(0, -1), history[shipped.length - 1], shipped.at(-1)]))).toBeGreaterThan(contextChangeLimits.shippedBytes)
  expect(shipped.length).toBeLessThan(history.length)
  expect(shipped.slice(0, -1)).toEqual(history.slice(0, shipped.length - 1))
  expect(shipped.at(-1)).toEqual(history.at(-1))
  expect(decodeShippedContextHistory(shipped, "workers")).toEqual(shipped)
  expect(shippableContextHistory(history.slice(0, 3))).toEqual(history.slice(0, 3))
})

/**
 * The ledger keeps every landing and hold an agent decided, one line per
 * record under the state root, and reads them back for the retrospective:
 * two contexts' files together, oldest first, from a moment on — a context
 * that never wrote reads as none.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { appendLedger, decodeLedger, ledgerPath, readLedger, type LedgerRecord } from "./ledger"

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})
const stateHome = async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-ledger-"))
  roots.push(root)
  return { XDG_STATE_HOME: root }
}

const record = (context: string, at: number, over: Partial<LedgerRecord> = {}): LedgerRecord =>
  ({ at, context, lane: "fix", subject: { id: "#212", url: "https://github.com/acme/repo/pull/212", title: "One-line version bump" }, stamp: "a".repeat(40), land: true, why: "one-line version bump, tests green", session: "sess-1", ...over })

describe("the ledger", () => {
  test("a record is one line under the context's file, and the file grows by one line per landing or hold", async () => {
    const environment = await stateHome()
    const path = ledgerPath(environment, "prs")
    expect(path).toBe(join(environment.XDG_STATE_HOME, "tend", "ledger", "prs.jsonl"))
    await appendLedger(path, record("prs", 1))
    await appendLedger(path, record("prs", 2, { lane: "review", land: false, why: "it posts a change request to a reviewer I have not seen land before" }))
    const text = await readFile(path, "utf8")
    expect(text.split("\n").filter((line) => line !== "")).toHaveLength(2)
    expect(decodeLedger(text)).toMatchObject([{ at: 1, land: true }, { at: 2, lane: "review", land: false }])
  })

  test("the last week of two contexts reads back together, oldest first, and nothing older than the moment asked", async () => {
    const environment = await stateHome()
    await appendLedger(ledgerPath(environment, "prs"), record("prs", 30))
    await appendLedger(ledgerPath(environment, "prs"), record("prs", 5))
    await appendLedger(ledgerPath(environment, "backlog"), record("backlog", 20, { lane: "spec", subject: { id: "THE-1", url: "https://linear.app/the/issue/THE-1", title: "Emit Deadline events" } }))
    const read = await readLedger(["prs", "backlog", "retrospective"], 10, environment)
    expect(read.map((entry) => [entry.context, entry.at])).toEqual([["backlog", 20], ["prs", 30]])
    expect(read[0]!.subject.id).toBe("THE-1")
  })

  test("a context that never landed anything reads as none", async () => {
    const environment = await stateHome()
    expect(await readLedger(["prs"], 0, environment)).toEqual([])
  })
})

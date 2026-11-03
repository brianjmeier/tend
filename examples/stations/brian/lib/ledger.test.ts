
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

const record = (station: string, at: number, over: Partial<LedgerRecord> = {}): LedgerRecord =>
  ({ at, station, lane: "fix", subject: { id: "#212", url: "https://github.com/acme/repo/pull/212", title: "One-line version bump" }, stamp: "a".repeat(40), land: true, why: "one-line version bump, tests green", session: "sess-1", ...over })

describe("the ledger", () => {
  test("a record is one line under the station's file, and the file grows by one line per landing or hold", async () => {
    const environment = await stateHome()
    const path = ledgerPath(environment, "fixers")
    expect(path).toBe(join(environment.XDG_STATE_HOME, "tend", "ledger", "fixers.jsonl"))
    await appendLedger(path, record("fixers", 1))
    await appendLedger(path, record("fixers", 2, { lane: "review", land: false, why: "it posts a change request to a reviewer I have not seen land before" }))
    const text = await readFile(path, "utf8")
    expect(text.split("\n").filter((line) => line !== "")).toHaveLength(2)
    expect(decodeLedger(text)).toMatchObject([{ at: 1, land: true }, { at: 2, lane: "review", land: false }])
  })

  test("a line of NUL bytes and a half line from a cut-off write are skipped, and every whole record reads back", () => {
    const text = `${JSON.stringify(record("fixers", 1))}\n${"\u0000".repeat(40)}\n${JSON.stringify(record("fixers", 2))}\n{"at":3,"sta`
    expect(decodeLedger(text).map((entry) => entry.at)).toEqual([1, 2])
  })

  test("the last week of two stations reads back together, oldest first, and nothing older than the moment asked", async () => {
    const environment = await stateHome()
    await appendLedger(ledgerPath(environment, "fixers"), record("fixers", 30))
    await appendLedger(ledgerPath(environment, "fixers"), record("fixers", 5))
    await appendLedger(ledgerPath(environment, "backlog"), record("backlog", 20, { lane: "spec", subject: { id: "THE-1", url: "https://linear.app/the/issue/THE-1", title: "Emit Deadline events" } }))
    const read = await readLedger(["fixers", "backlog", "retrospective"], 10, environment)
    expect(read.map((entry) => [entry.station, entry.at])).toEqual([["backlog", 20], ["fixers", 30]])
    expect(read[0]!.subject.id).toBe("THE-1")
  })

  test("a line written twice, because the first write landed but reported a failure, reads back once", async () => {
    const environment = await stateHome()
    const path = ledgerPath(environment, "fixers")
    await appendLedger(path, record("fixers", 7))
    await appendLedger(path, record("fixers", 7))
    await appendLedger(path, record("fixers", 8))
    expect((await readLedger(["fixers"], 0, environment)).map((entry) => entry.at)).toEqual([7, 8])
  })

  test("a station that never landed anything reads as none", async () => {
    const environment = await stateHome()
    expect(await readLedger(["fixers"], 0, environment)).toEqual([])
  })
})

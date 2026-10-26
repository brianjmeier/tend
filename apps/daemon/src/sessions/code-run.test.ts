import { describe, expect, test } from "bun:test"

import { testClock, type TestClock } from "../../../../packages/protocol/src/test-clock"
import type { IsolateAnswer } from "../../../../packages/tend/src/isolate"
import type { SavedCode } from "../../../../packages/tend/src/saved-code"
import { createIsolateRunner, spawnIsolate, type IsolateRunner } from "../isolate/isolate-runner"
import { isolateCommand } from "../isolate/isolate-command"
import { createCodeRun, type CodeRunDoor } from "./code-run"
import type { SavedCodeRunNote } from "./saved-code"

const gather: SavedCode = {
  name: "gather",
  kind: "program",
  source: "async () => 1",
  sha256: "a".repeat(64),
  revision: 1,
  savedBy: { session: "sess-a", callsign: "called-a" },
  savedAt: "2026-10-25T09:00:00.000Z",
}

const isolateAnswering = (answer: IsolateAnswer, clock: TestClock): IsolateRunner => ({
  start: () => ({ answer: clock.advance(40).then(() => answer), stop: async () => {} }),
})

const world = (answer: IsolateAnswer, noteRun: (note: SavedCodeRunNote) => Promise<void>) => {
  const reported: string[] = []
  const clock = testClock({ startsAt: 5_000 })
  const run = createCodeRun({ isolate: isolateAnswering(answer, clock), clock, report: (message) => { reported.push(message) } })
  const door: CodeRunDoor = { session: "sess-a", record: async () => gather, call: async () => ({}), noteRun }
  return { reported, go: () => run({ name: "gather" }, door, undefined) }
}

describe("a run whose ledger cannot be written", () => {
  test("still answers the program's result, and the run is noted once", async () => {
    const notes: SavedCodeRunNote[] = []
    const { reported, go } = world({ kind: "returned", value: { n: 1 } }, async (note) => { notes.push(note); throw new Error("The document writer is closed.") })
    expect(await go()).toEqual({ result: { n: 1 }, log: [], ms: 40 })
    expect(notes).toEqual([{ name: "gather", revision: 1, savedAt: gather.savedAt, sha256: gather.sha256, run: { at: "1970-01-01T00:00:05.000Z", ms: 40, ok: true } }])
    expect(reported).toEqual([`[tend] the run of saved program "gather" was not noted on its ledger:`])
  })

  test("still surfaces the program's own error, and the run is noted once as that error", async () => {
    const notes: SavedCodeRunNote[] = []
    const { go } = world({ kind: "threw", message: "no such pr" }, async (note) => { notes.push(note); throw new Error("The document writer is closed.") })
    await expect(go()).rejects.toThrow(`The saved program "gather" threw: no such pr`)
    expect(notes.map((note) => note.run)).toEqual([{ at: "1970-01-01T00:00:05.000Z", ms: 40, ok: false, error: `The saved program "gather" threw: no such pr` }])
  })
})

describe("the tool names a program calls", () => {
  test("a Tend tool's MCP name and its plain name reach the same tool", async () => {
    const clock = testClock({ startsAt: 5_000 })
    const run = createCodeRun({ isolate: createIsolateRunner({ spawn: spawnIsolate, command: isolateCommand(), timers: clock.timers }), clock, report: () => {} })
    const called: string[] = []
    const record: SavedCode = { ...gather, source: "async (tools) => [await tools.board_read({}), await tools.mcp__tend__board_read({}), await tools.mcp__other__board_read({})]" }
    const door: CodeRunDoor = { session: "sess-a", record: async () => record, call: async (tool) => { called.push(tool); return { pages: [] } }, noteRun: async () => {} }
    const answer = await run({ name: "gather" }, door, undefined)
    expect(called).toEqual(["board.read", "board.read"])
    expect(answer.log).toEqual([{ tool: "board.read", isError: false }, { tool: "board.read", isError: false }, { tool: "(not a Tend tool)", isError: true }])
  })
})

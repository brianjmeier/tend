import { describe, expect, test } from "bun:test"
import { CODE_MODE_RUNNING, codeModeRunOf, countedCallsOf, type CodeModeRun } from "./code-mode-run"

describe("a code mode run on a tool part's detail", () => {
  test("reads whole: running, returned or failed, with its log lines, counted calls and time", () => {
    expect(codeModeRunOf({ codeMode: CODE_MODE_RUNNING })).toEqual({ outcome: { kind: "running" }, logs: [], calls: [], elapsedMs: null })
    const returned: CodeModeRun = { outcome: { kind: "returned", text: "ok" }, logs: ["one"], calls: [{ tool: "Read", count: 2 }], elapsedMs: 120 }
    expect(codeModeRunOf({ codeMode: returned, nestedCalls: {} })).toEqual(returned)
    const failed: CodeModeRun = { outcome: { kind: "failed", reason: "Error: no" }, logs: [], calls: [], elapsedMs: null }
    expect(codeModeRunOf({ codeMode: failed })).toEqual(failed)
  })

  test("anything that is not a whole run is none", () => {
    for (const detail of [
      null, "text", { raw: true },
      { codeMode: { outcome: { kind: "returned" }, logs: [], calls: [], elapsedMs: null } },
      { codeMode: { outcome: { kind: "running" }, logs: [1], calls: [], elapsedMs: null } },
      { codeMode: { outcome: { kind: "running" }, logs: [], calls: [{ tool: "a" }], elapsedMs: null } },
      { codeMode: { outcome: { kind: "running" }, logs: [], calls: [] } },
      { codeMode: { outcome: { kind: "invented" }, logs: [], calls: [], elapsedMs: null } },
    ]) expect(codeModeRunOf(detail)).toBeNull()
  })

  test("calls count by tool in the order each was first made", () => {
    expect(countedCallsOf(["b", "a", "b", "b"])).toEqual([{ tool: "b", count: 3 }, { tool: "a", count: 1 }])
    expect(countedCallsOf([])).toEqual([])
  })
})

import { describe, expect, test } from "bun:test"
import { readCodemodeCalls, readCodemodeOutcome, readCodemodeResult } from "./codemode-result"

describe("reading a codemode result", () => {
  test("the completed preamble becomes facts and the output stands alone", () => {
    expect(readCodemodeResult("Script completed\nWall time 0.1 seconds\nOutput:\n{\"messages\":[]}")).toEqual({ failed: false, wallTime: "0.1s", output: "{\"messages\":[]}" })
  })

  test("output on the marker's own line is kept", () => {
    expect(readCodemodeResult("Script completed\nWall time 2 seconds\nOutput: done")).toEqual({ failed: false, wallTime: "2s", output: "done" })
  })

  test("a failed script is failed and keeps its message", () => {
    expect(readCodemodeResult("Script failed\nWall time 0.3 seconds\nError: tools.read_log is not a function")).toEqual({ failed: true, wallTime: "0.3s", output: "Error: tools.read_log is not a function" })
    expect(readCodemodeResult("Script timed out\nWall time 30 seconds")).toEqual({ failed: true, wallTime: "30s", output: "" })
  })

  test("milliseconds keep their unit and a missing wall time is absent", () => {
    expect(readCodemodeResult("Script completed\nWall time 85 ms\nOutput:\nok").wallTime).toBe("85ms")
    expect(readCodemodeResult("Script completed\nOutput:\nok")).toEqual({ failed: false, wallTime: null, output: "ok" })
  })

  test("text without the preamble is the output whole", () => {
    const text = "Reading both sources…\nWall time is not a preamble here"
    expect(readCodemodeResult(text)).toEqual({ failed: false, wallTime: null, output: text })
    expect(readCodemodeResult("Script completed")).toEqual({ failed: false, wallTime: null, output: "" })
  })
})

describe("reading a run the program decoded", () => {
  test("a decoded outcome reads its log lines then its value; anything else is not one", () => {
    expect(readCodemodeOutcome({ codeMode: { outcome: { kind: "returned", text: "ok" }, logs: ["one", "two"], calls: [] } })).toEqual({ failed: false, wallTime: null, output: "one\ntwo\nok" })
    expect(readCodemodeOutcome({ codeMode: { outcome: { kind: "failed", reason: "Error: no" }, logs: [], calls: [] } })).toEqual({ failed: true, wallTime: null, output: "Error: no" })
    for (const details of [null, { raw: true }, { codeMode: { outcome: { kind: "returned" } } }, "text"]) expect(readCodemodeOutcome(details)).toBeNull()
  })

  test("calls come counted from a decoded run, or counted by name from pi's nested calls, else none", () => {
    expect(readCodemodeCalls({ codeMode: { calls: [{ tool: "Read", count: 3 }, { tool: 4 }] } })).toEqual([{ tool: "Read", count: 3 }])
    expect(readCodemodeCalls({ nestedCalls: { calls: [{ name: "a" }, { name: "b" }, { name: "a" }, { nope: 1 }] } })).toEqual([{ tool: "a", count: 2 }, { tool: "b", count: 1 }])
    expect(readCodemodeCalls(null)).toEqual([])
    expect(readCodemodeCalls({ nestedCalls: "x" })).toEqual([])
  })
})

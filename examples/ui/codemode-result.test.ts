import { describe, expect, test } from "bun:test"
import { readCodemodeResult } from "./codemode-result"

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

/**
 * What a worker's last word decodes to, and what is refused by name: a spec
 * without its body, a done without its summary, a nothing or failed without
 * its reason, an unclear without a question.
 */

import { describe, expect, test } from "bun:test"

import { reportInput, reportOf } from "./report"

describe("a worker's report", () => {
  test("each kind decodes to the report the lane settles", () => {
    expect(reportOf({ kind: "spec", body: "## What\n…" })).toEqual({ kind: "spec", body: "## What\n…" })
    expect(reportOf({ kind: "done", summary: "PR open", pr: "#212" })).toEqual({ kind: "done", summary: "PR open", pr: "#212" })
    expect(reportOf({ kind: "done", summary: "PR open" })).toEqual({ kind: "done", summary: "PR open" })
    expect(reportOf({ kind: "nothing", reason: "already done in #199" })).toEqual({ kind: "nothing", reason: "already done in #199" })
    expect(reportOf({ kind: "failed", reason: "the clone is broken" })).toEqual({ kind: "failed", reason: "the clone is broken" })
    expect(reportOf({ kind: "unclear", questions: ["which database?", " emit only? "] })).toEqual({ kind: "unclear", questions: ["which database?", "emit only?"] })
  })

  test("a missing required field is refused by name", () => {
    expect(() => reportOf({ kind: "spec" })).toThrow("needs `body`")
    expect(() => reportOf({ kind: "spec", body: "  " })).toThrow("needs `body`")
    expect(() => reportOf({ kind: "done" })).toThrow("needs `summary`")
    expect(() => reportOf({ kind: "nothing" })).toThrow("needs `reason`")
    expect(() => reportOf({ kind: "failed" })).toThrow("needs `reason`")
    expect(() => reportOf({ kind: "unclear" })).toThrow("needs `questions`")
    expect(() => reportOf({ kind: "unclear", questions: [" "] })).toThrow("needs `questions`")
    expect(() => reportOf({ kind: "question" } as never)).toThrow("spec, done, nothing, failed, unclear")
  })

  test("the schema the tool is served names the five kinds and every field a kind needs", () => {
    expect([...reportInput.kind.enum]).toEqual(["spec", "done", "nothing", "failed", "unclear"])
    expect(Object.keys(reportInput)).toEqual(["kind", "body", "summary", "pr", "reason", "questions"])
  })
})

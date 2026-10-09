
import { describe, expect, test } from "bun:test"

import { reportInput, reportOf } from "./report"

describe("a worker's report", () => {
  test("each kind decodes to the report the lane settles", () => {
    expect(reportOf({ kind: "spec", body: "## What\n…", land: true, why: "the ticket names the file and the approach" })).toEqual({ kind: "spec", body: "## What\n…", land: true, why: "the ticket names the file and the approach" })
    expect(reportOf({ kind: "spec", body: "## What\n…", land: false, why: "it splits the ticket in two" })).toEqual({ kind: "spec", body: "## What\n…", land: false, why: "it splits the ticket in two" })
    expect(reportOf({ kind: "done", summary: "PR open", pr: "#212", why: "one file, tests green" })).toEqual({ kind: "done", summary: "PR open", pr: "#212", why: "one file, tests green" })
    expect(reportOf({ kind: "done", summary: "PR open", why: "one file, tests green" })).toEqual({ kind: "done", summary: "PR open", why: "one file, tests green" })
    expect(reportOf({ kind: "ready", summary: "branch pushed", branch: "brian/the-1", why: "touches the auth middleware" })).toEqual({ kind: "ready", summary: "branch pushed", branch: "brian/the-1", why: "touches the auth middleware" })
    expect(reportOf({ kind: "nothing", reason: "already done in #199" })).toEqual({ kind: "nothing", reason: "already done in #199" })
    expect(reportOf({ kind: "failed", reason: "the clone is broken" })).toEqual({ kind: "failed", reason: "the clone is broken" })
    expect(reportOf({ kind: "unclear", questions: ["which database?", " emit only? "] })).toEqual({ kind: "unclear", questions: ["which database?", "emit only?"] })
  })

  test("a missing required field is refused by name", () => {
    expect(() => reportOf({ kind: "spec" })).toThrow("needs `body`")
    expect(() => reportOf({ kind: "spec", body: "  " })).toThrow("needs `body`")
    expect(() => reportOf({ kind: "spec", body: "the spec" })).toThrow("needs `land`")
    expect(() => reportOf({ kind: "spec", body: "the spec", land: true })).toThrow("needs `why`")
    expect(() => reportOf({ kind: "done" })).toThrow("needs `summary`")
    expect(() => reportOf({ kind: "done", summary: "PR open" })).toThrow("needs `why`")
    expect(() => reportOf({ kind: "ready", summary: "pushed", why: "touches auth" })).toThrow("needs `branch`")
    expect(() => reportOf({ kind: "nothing" })).toThrow("needs `reason`")
    expect(() => reportOf({ kind: "failed" })).toThrow("needs `reason`")
    expect(() => reportOf({ kind: "unclear" })).toThrow("needs `questions`")
    expect(() => reportOf({ kind: "unclear", questions: [" "] })).toThrow("needs `questions`")
    expect(() => reportOf({ kind: "question" } as never)).toThrow("spec, done, ready, nothing, failed, unclear")
  })

  test("the schema the tool is served names the six kinds and every field a kind needs", () => {
    expect([...reportInput.kind.enum]).toEqual(["spec", "done", "ready", "nothing", "failed", "unclear"])
    expect(Object.keys(reportInput)).toEqual(["assignmentId", "kind", "body", "land", "why", "summary", "pr", "branch", "reason", "questions"])
  })

  test("an assignment ID survives decoding and empty IDs are refused", () => {
    expect(reportOf({ kind: "done", summary: "PR open", why: "one file", assignmentId: "42" })).toEqual({ kind: "done", summary: "PR open", why: "one file", assignmentId: "42" })
    expect(() => reportOf({ kind: "failed", reason: "clone failed", assignmentId: " " })).toThrow("needs `assignmentId`")
  })
})

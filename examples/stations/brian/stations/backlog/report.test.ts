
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
    expect(() => reportOf({ kind: "blocked", reason: "needs #212" })).toThrow("needs `waitsOn`")
    expect(() => reportOf({ kind: "blocked", reason: "needs #212", waitsOn: { kind: "pr-merged" } })).toThrow("needs `waitsOn`")
    expect(reportOf({ kind: "blocked", reason: "needs #212", waitsOn: { kind: "pr-merged", pr: 212 } })).toEqual({ kind: "blocked", reason: "needs #212", waitsOn: { kind: "pr-merged", pr: 212 } })
    expect(() => reportOf({ kind: "unclear" })).toThrow("needs `questions`")
    expect(() => reportOf({ kind: "unclear", questions: [" "] })).toThrow("needs `questions`")
    expect(() => reportOf({ kind: "question" } as never)).toThrow("spec, done, ready, nothing, failed, blocked, unclear")
  })

  test("a review decodes to its verdict and findings, and changes need a finding", () => {
    expect(reportOf({ kind: "reviewed", verdict: "approved", why: "a builder could start from it" })).toEqual({ kind: "reviewed", verdict: "approved", findings: [], why: "a builder could start from it" })
    expect(reportOf({ kind: "reviewed", verdict: "changes", findings: [" no file is named ", ""], why: "the approach has no files" })).toEqual({ kind: "reviewed", verdict: "changes", findings: ["no file is named"], why: "the approach has no files" })
    expect(() => reportOf({ kind: "reviewed", verdict: "changes", why: "x" })).toThrow("needs `findings`")
    expect(() => reportOf({ kind: "reviewed", why: "x" })).toThrow("needs `verdict`")
    expect(() => reportOf({ kind: "reviewed", verdict: "maybe", why: "x" })).toThrow("approved, changes")
    expect(() => reportOf({ kind: "reviewed", verdict: "approved" })).toThrow("needs `why`")
  })

  test("the schema the tool is served names the eight kinds and every field a kind needs", () => {
    expect([...reportInput.kind.enum]).toEqual(["spec", "done", "ready", "nothing", "failed", "blocked", "unclear", "reviewed"])
    expect(Object.keys(reportInput)).toEqual(["kind", "body", "land", "why", "summary", "pr", "branch", "reason", "waitsOn", "questions", "verdict", "findings", "ticket", "skipped", "left"])
  })
})

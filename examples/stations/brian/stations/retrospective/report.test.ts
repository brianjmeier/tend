/**
 * What the retrospective worker's last word decodes to, and what is refused
 * by name: a report without one of its three lists, a finding without its
 * question, subject, what, since or severity, an edit without its
 * criterion, current, proposed or cases, a fact without its tags or its
 * sentence. Three empty lists are a report: there was nothing to find.
 */

import { describe, expect, test } from "bun:test"

import { frictionReportOf, reportOf } from "./report"

const finding = { question: 2, subject: "#5190", what: "The bump broke the relay handshake", since: "Reverted in #5203 a day later", severity: "high" } as const
const edit = { criterion: "The evidence is thin.", current: "- The evidence is thin. Tests do not cover what you changed, CI has not spoken, or you could not verify it.", proposed: "- The evidence is thin. Tests do not cover what you changed, CI has not spoken on main, or you could not verify it.", cases: ["#5190", "#5172"] }
const fact = { tags: ["acme/repo", "relay"], sentence: "The relay's handshake test is skipped on CI; a green run says nothing about it." }

describe("the retrospective's report", () => {
  test("three lists decode as filed, and three empty lists say there was nothing to find", () => {
    expect(reportOf({ findings: [finding], edits: [edit], facts: [fact] })).toEqual({ findings: [finding], edits: [edit], facts: [fact] })
    expect(reportOf({ findings: [], edits: [], facts: [] })).toEqual({ findings: [], edits: [], facts: [] })
  })

  test("a report missing a list is refused by the list's name", () => {
    expect(() => reportOf({ edits: [], facts: [] })).toThrow("The report needs `findings`")
    expect(() => reportOf({ findings: [], facts: [] })).toThrow("The report needs `edits`")
    expect(() => reportOf({ findings: [], edits: [] })).toThrow("The report needs `facts`")
  })

  test("a finding missing a field is refused by its number and the field's name", () => {
    const { question: _q, ...noQuestion } = finding
    expect(() => reportOf({ findings: [noQuestion], edits: [], facts: [] })).toThrow("Finding 1 needs `question`: 1 to 7.")
    expect(() => reportOf({ findings: [{ ...finding, question: 8 as never }], edits: [], facts: [] })).toThrow("Finding 1 needs `question`")
    expect(() => reportOf({ findings: [finding, { ...finding, subject: " " }], edits: [], facts: [] })).toThrow("Finding 2 needs `subject`.")
    expect(() => reportOf({ findings: [{ ...finding, what: undefined }], edits: [], facts: [] })).toThrow("Finding 1 needs `what`.")
    expect(() => reportOf({ findings: [{ ...finding, since: "" }], edits: [], facts: [] })).toThrow("Finding 1 needs `since`.")
    expect(() => reportOf({ findings: [{ ...finding, severity: "worst" as never }], edits: [], facts: [] })).toThrow("Finding 1 needs `severity`: low, medium, high.")
  })

  test("an edit or a fact missing a field is refused the same way", () => {
    expect(() => reportOf({ findings: [], edits: [{ ...edit, criterion: "" }], facts: [] })).toThrow("Edit 1 needs `criterion`.")
    expect(() => reportOf({ findings: [], edits: [{ ...edit, current: undefined }], facts: [] })).toThrow("Edit 1 needs `current`.")
    expect(() => reportOf({ findings: [], edits: [{ ...edit, proposed: "  " }], facts: [] })).toThrow("Edit 1 needs `proposed`.")
    expect(() => reportOf({ findings: [], edits: [{ ...edit, cases: undefined }], facts: [] })).toThrow("Edit 1 needs `cases`.")
    expect(() => reportOf({ findings: [], edits: [], facts: [{ sentence: "A sentence." }] })).toThrow("Fact 1 needs `tags`.")
    expect(() => reportOf({ findings: [], edits: [], facts: [fact, { tags: ["acme/repo"], sentence: "" }] })).toThrow("Fact 2 needs `sentence`.")
  })
})

describe("a friction run's report (DAY-06)", () => {
  const friction = { flow: "Night · start", what: "Two starts were refused for a missing repository", since: "fr-1, fr-2: Workers refused twice", severity: "medium" } as const
  const improvement = { askId: "ask:1", contextId: "day", subject: "Ask for a repository before Night starts", why: "Answers finding 1; day tests pass" }

  test("each finding is the eighth question, its flow the subject; the improvements it staged are kept beside the report; no edit is ever filed", () => {
    expect(frictionReportOf({ findings: [friction], improvements: [improvement], facts: [fact] })).toEqual({
      report: { findings: [{ question: 8, subject: "Night · start", what: friction.what, since: friction.since, severity: "medium" }], edits: [], facts: [fact] },
      improvements: [improvement],
    })
  })

  test("a missing list or field is refused by name", () => {
    expect(() => frictionReportOf({ findings: [], facts: [] })).toThrow("The report needs `improvements`")
    expect(() => frictionReportOf({ findings: [{ ...friction, flow: "" }], improvements: [], facts: [] })).toThrow("Finding 1 needs `flow`.")
    expect(() => frictionReportOf({ findings: [], improvements: [{ ...improvement, askId: undefined }], facts: [] })).toThrow("Improvement 1 needs `askId`.")
  })
})

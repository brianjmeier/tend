import { describe, expect, test } from "bun:test"

import { writtenOf } from "./written"

const written = (status: string | null): string => {
  const read = writtenOf(status)
  return read.kind === "written" ? read.written : `unreadable: ${read.status}`
}

describe("one closed table turns every spelling of Status the backlog holds into the tracker's words", () => {
  test("each spelling, with words after it in brackets or after a dash, reads as its word", () => {
    const spellings = [
      "done",
      "done (built on o/shed)",
      "wontfix",
      "wontfix (for now)",
      "ready-for-agent",
      "ready-for-agent (after the sensor)",
      "ready-for-agent — the first half is built",
      "ready-for-human",
      "ready-for-human (Fern picks the stain)",
      "in-review",
      "built — evidence below",
      "built, on branch",
      "built, on branch; superseded by the shelf's own ticket",
      "needs-info",
      "needs-triage",
      "needs-triage (after the demo)",
      "todo",
      "proposed",
      "doc fixes applied on Monday. Rows 1 to 4 are in the docs.",
      null,
    ]
    expect(spellings.map(written)).toEqual(["done", "done", "wontfix", "wontfix", "ready-for-agent", "ready-for-agent", "ready-for-agent", "ready-for-human", "ready-for-human", "in-review", "in-review", "in-review", "in-review", "needs-info", "needs-triage", "needs-triage", "needs-triage", "needs-triage", "needs-triage", "needs-triage"])
  })

  test("doing and in-progress are built on a branch and not landed, so they read as in review, never as ready", () => {
    expect(["doing", "doing (the guard is on main)", "in-progress"].map(written)).toEqual(["in-review", "in-review", "in-review"])
  })

  test("a spelling the table does not hold is never guessed, nor is a known word with more glued on", () => {
    expect(["sleeping", "donee", "done badly", "Ready"].map(written)).toEqual(["unreadable: sleeping", "unreadable: donee", "unreadable: done badly", "unreadable: Ready"])
  })
})

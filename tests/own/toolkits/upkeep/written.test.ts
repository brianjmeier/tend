import { describe, expect, test } from "bun:test"

import { headerOf } from "./parse"
import { writtenOf } from "./written"

const written = (status: string | null): string => {
  const read = writtenOf(status)
  return read.kind === "written" ? read.written : `unreadable: ${read.status}`
}

describe("a ticket's Status is one of the tracker's seven words, and anything else is named, never guessed", () => {
  test("each of the seven words reads as itself", () => {
    const seven = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "in-review", "done", "wontfix"]
    expect(seven.map(written)).toEqual(seven)
  })

  test("a ticket with no Status line is new and reads as needs-triage", () => {
    expect(written(null)).toBe("needs-triage")
  })

  test("an older spelling, or one of the seven with words after it, reads as unreadable and names the status as written", () => {
    const older = ["todo", "doing", "doing (the guard is on main)", "in-progress", "proposed", "built — evidence below", "built, on branch", "done (see below)", "ready-for-agent — the first half is built", "wontfix (for now)", "needs-triage; after the demo", "doc fixes applied on Monday."]
    expect(older.map(written)).toEqual(older.map((status) => `unreadable: ${status}`))
  })

  test("a word near one of the seven is not taken for it", () => {
    expect(["sleeping", "donee", "Done", "ready for agent", ""].map(written)).toEqual(["unreadable: sleeping", "unreadable: donee", "unreadable: Done", "unreadable: ready for agent", "unreadable: "])
  })

  test("a Status was line under the Status line is not read as the status", () => {
    expect(written(headerOf("ID: SHL-02\nStatus: done\nStatus was: done (built on o/shed)\nCreated: 2025-11-02\n\n# The shelf lights are warm white\n").status)).toBe("done")
  })
})

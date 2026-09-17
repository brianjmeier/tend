import { describe, expect, test } from "bun:test"
import { readWidgetHeading, readWidgetLine } from "./widget-lines"

const readWidgetLines = (lines: readonly string[]) => {
  const { heading, body } = readWidgetHeading(lines)
  return { heading, lines: body.map(readWidgetLine) }
}

describe("readWidgetLines", () => {
  test("a first line with a count is the heading, state glyphs become dots with their word, and the overflow line stays faint", () => {
    expect(readWidgetLines([
      "Tasks (3 pending)",
      "◉ active Slice 3: processing_unit_documents linkage seam",
      "○ queued Final: glossary check, full gates",
      "… +2 more (/session-tasks)",
    ])).toEqual({
      heading: { title: "Tasks", facts: [{ word: "pending", count: 3 }] },
      lines: [
        { kind: "state", state: "working", word: "active", text: "Slice 3: processing_unit_documents linkage seam" },
        { kind: "state", state: "queued", word: "queued", text: "Final: glossary check, full gates" },
        { kind: "more", text: "+2 more (/session-tasks)" },
      ],
    })
  })

  test("a clock before an event is a stamp", () => {
    expect(readWidgetLines(["12:14:01 task:task-fba85881:added", "13:12 job:abc:running"]).lines).toEqual([
      { kind: "stamped", time: "12:14:01", text: "task:task-fba85881:added" },
      { kind: "stamped", time: "13:12", text: "job:abc:running" },
    ])
  })

  test("a lone line is never a heading, and a line that fits nothing prints as it came", () => {
    expect(readWidgetLines(["Tasks (3 pending)"])).toEqual({ heading: null, lines: [{ kind: "plain", text: "Tasks (3 pending)" }] })
    expect(readWidgetLines(["Extension text above the composer", "  indented (not a count)"])).toEqual({
      heading: null,
      lines: [
        { kind: "plain", text: "Extension text above the composer" },
        { kind: "plain", text: "  indented (not a count)" },
      ],
    })
    expect(readWidgetLines([])).toEqual({ heading: null, lines: [] })
    expect(readWidgetHeading([`${" ".repeat(600)}(3 pending)`, "○ queued x"]).heading).toBeNull()
  })

  test("the check and warning marks carry their own dots", () => {
    expect(readWidgetLines(["✓ done", "⚠ warning poller stalled", "✗ failed"]).lines.map(line => line.kind === "state" ? [line.state, line.word, line.text] : line.kind)).toEqual([
      ["returned", "done", ""],
      ["needs", "warning", "poller stalled"],
      ["broken", "failed", ""],
    ])
  })
})

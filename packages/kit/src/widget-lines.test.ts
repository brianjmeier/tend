import { describe, expect, test } from "bun:test"
import { readWidgetLines } from "./widget-lines"

describe("readWidgetLines", () => {
  test("a heading with a count leads, state glyphs become dots with their word, and the overflow line stays faint", () => {
    expect(readWidgetLines([
      "Tasks (3 pending)",
      "◉ active Slice 3: processing_unit_documents linkage seam",
      "○ queued Final: glossary check, full gates",
      "… +2 more (/session-tasks)",
    ])).toEqual([
      { kind: "heading", title: "Tasks", count: "3 pending" },
      { kind: "state", state: "working", word: "Active", text: "Slice 3: processing_unit_documents linkage seam" },
      { kind: "state", state: "queued", word: "Queued", text: "Final: glossary check, full gates" },
      { kind: "more", text: "+2 more (/session-tasks)" },
    ])
  })

  test("a clock before an event is a stamp", () => {
    expect(readWidgetLines(["12:14:01 task:task-fba85881:added", "13:12 job:abc:running"])).toEqual([
      { kind: "stamped", time: "12:14:01", text: "task:task-fba85881:added" },
      { kind: "stamped", time: "13:12", text: "job:abc:running" },
    ])
  })

  test("a lone line is never a heading, and a line that fits nothing prints as it came", () => {
    expect(readWidgetLines(["Tasks (3 pending)"])).toEqual([{ kind: "plain", text: "Tasks (3 pending)" }])
    expect(readWidgetLines(["Extension text above the composer", "  indented (not a count)"])).toEqual([
      { kind: "plain", text: "Extension text above the composer" },
      { kind: "plain", text: "  indented (not a count)" },
    ])
  })

  test("the check and warning marks carry their own dots", () => {
    expect(readWidgetLines(["✓ done", "⚠ warning poller stalled", "✗ failed"]).map(line => line.kind === "state" ? [line.state, line.word, line.text] : line.kind)).toEqual([
      ["returned", "Done", ""],
      ["needs", "Warning", "poller stalled"],
      ["broken", "Failed", ""],
    ])
  })
})

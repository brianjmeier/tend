import { describe, expect, test } from "bun:test";

import { readWidgetHeading, readWidgetLine } from "./widgets";

describe("a widget's lines, read as the old kit read them", () => {
  test("a glyph and a word read as a state, a clock time as a stamp, an elided tail as more, and anything else as it is", () => {
    expect(
      [
        "◉ running the tests",
        "✓ done read the shelf",
        "✘ failed  the jar",
        "⚠ needs an answer",
        "○ next stock",
        "09:12 tick",
        "09:12:30 tock",
        "… +3 more steps",
        "just words",
      ].map(readWidgetLine),
    ).toEqual([
      { kind: "state", state: "working", word: "running", text: "the tests" },
      {
        kind: "state",
        state: "returned",
        word: "done",
        text: "read the shelf",
      },
      { kind: "state", state: "broken", word: "failed", text: "the jar" },
      { kind: "state", state: "warns", word: "needs", text: "an answer" },
      { kind: "state", state: "queued", word: "next", text: "stock" },
      { kind: "stamped", time: "09:12", text: "tick" },
      { kind: "stamped", time: "09:12:30", text: "tock" },
      { kind: "more", text: "+3 more steps" },
      { kind: "plain", text: "just words" },
    ]);
  });

  test("a heading is only the first line, only when lines follow it, and gives the fold its title and count", () => {
    expect([
      readWidgetHeading(["Tasks (3 pending)", "○ next a"]),
      readWidgetHeading(["Tasks (3 pending)"]),
      readWidgetHeading(["plain first", "Tasks (3 pending)"]).heading,
    ]).toEqual([
      {
        heading: { title: "Tasks", word: "pending", count: 3 },
        body: ["○ next a"],
      },
      { heading: null, body: ["Tasks (3 pending)"] },
      null,
    ]);
  });
});

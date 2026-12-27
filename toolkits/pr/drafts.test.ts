import { expect, test } from "bun:test";

import type { Drafts } from "../github/facts";
import { draftBy, type DraftBy, type DraftMark, type Maker } from "./drafts";

const logOf = (events: string, whole = true): Drafts => ({
  log: [...events].map((event, at) => ({
    id: `E${at + 1}`,
    ready: event === "r",
  })),
  whole,
});

const after = (at: number, by: Maker): DraftMark => ({
  after: at === 0 ? null : `E${at}`,
  by,
});

const CASES: readonly (readonly [string, string, DraftMark | null, DraftBy])[] =
  [
    ["Tend's draft", "d", after(0, "tend"), "tend"],
    ["Tend's, not logged yet", "", after(0, "tend"), "tend"],
    ["readied, then drafted on GitHub", "drd", after(0, "tend"), "hand"],
    ["Tend's second draft", "drd", after(2, "tend"), "tend"],
    ["a Tendy's draft", "rd", after(1, "tendy"), "tendy"],
    [
      "a Tendy's, readied, then drafted on GitHub",
      "rdrd",
      after(1, "tendy"),
      "hand",
    ],
    ["the person's press", "rd", after(1, "person"), "hand"],
    [
      "the person's press on a draft of Tend's",
      "d",
      after(1, "person"),
      "hand",
    ],
    ["opened as a draft", "", null, "opened"],
    ["opened ready, then drafted on GitHub", "d", null, "hand"],
    ["readied and drafted again on GitHub", "drd", null, "hand"],
    ["readied, and GitHub's log is behind", "dr", after(0, "tend"), "unread"],
  ];

test.each(CASES)(
  "%s (d a draft, r a ready)",
  (_name, events, made, expected) => {
    expect(
      draftBy(
        { draft: true, drafts: logOf(events) },
        made,
        false,
        { last: null },
        false,
      ),
    ).toBe(expected);
  },
);

test("a draft an earlier version made is Tend's only where GitHub logged no other", () => {
  expect(
    ["d", "rd", "drd"].map((events) =>
      draftBy({ draft: true, drafts: logOf(events) }, null, true, null, false),
    ),
  ).toEqual(["tend", "tend", "unknown"]);
});

test("a draft with no mark is by hand only where GitHub logged it after Tend first looked", () => {
  const by = (events: string, last: string | null, whole = true) =>
    draftBy(
      { draft: true, drafts: logOf(events, whole) },
      null,
      false,
      { last },
      false,
    );
  expect([
    draftBy({ draft: true, drafts: logOf("d") }, null, false, null, false),
    by("d", "E1"),
    by("drd", "E3"),
    by("drd", "E1"),
    by("rd", "E0", false),
  ]).toEqual(["unknown", "unknown", "unknown", "hand", "hand"]);
});

test("with no log nothing is told, and where the log does not reach back to the mark it is by hand", () => {
  const at = (events: string) =>
    draftBy(
      { draft: true, drafts: logOf(events, false) },
      { after: "E0", by: "tend" },
      true,
      null,
      false,
    );
  expect([at(""), at("d")]).toEqual(["unread", "hand"]);
});

test("one Tend had out of draft was not opened as a draft: GitHub's log is behind", () => {
  const by = (wasReady: boolean) =>
    draftBy({ draft: true, drafts: logOf("") }, null, false, null, wasReady);
  expect([by(false), by(true)]).toEqual(["opened", "unread"]);
});

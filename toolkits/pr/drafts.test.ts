import { describe, expect, test } from "bun:test";

import type { Drafts } from "../github/facts";
import { tendsDraft, type DraftMark } from "./drafts";

const logOf = (events: string, whole = true): Drafts => ({
  log: [...events].map((event, at) => ({
    id: `E${at + 1}`,
    ready: event === "r",
  })),
  whole,
});

const FIRST: DraftMark = { after: null };

const AFTER_TWO: DraftMark = { after: "E2" };

describe("a draft is Tend's only until it is marked ready (d a draft, r a ready)", () => {
  test.each([
    ["Tend's draft", "d", FIRST, true],
    ["Tend's draft GitHub has not logged yet", "", FIRST, true],
    ["Tend's draft, marked ready", "dr", FIRST, false],
    ["marked ready, then a draft by hand", "drd", FIRST, false],
    ["Tend's second draft", "drd", AFTER_TWO, true],
    [
      "its second, marked ready, then a draft by hand",
      "drdrd",
      AFTER_TWO,
      false,
    ],
    ["an earlier version's only draft", "d", null, true],
    ["an earlier version's, once ready and drafted", "rd", null, true],
    [
      "an earlier version's or one by hand, nobody can tell",
      "drd",
      null,
      false,
    ],
    ["an earlier version's, marked ready", "dr", null, false],
  ])("%s", (_name, events, mark, tends) => {
    expect(tendsDraft(logOf(events), mark)).toBe(tends);
  });

  test("a log that does not reach back to it tells nothing, so it is not Tend's", () => {
    expect([
      tendsDraft(logOf("d", false), FIRST),
      tendsDraft(logOf("d", false), { after: "E0" }),
      tendsDraft(logOf("d", false), null),
    ]).toEqual([false, false, false]);
  });
});

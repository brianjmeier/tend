import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import { snoozing, untilOf, whenWords, wokeQuestion, zoneOr } from "./snooze";

const MONDAY_NINE = "2026-01-05T09:00:00.000Z";

describe("a preset becomes one instant in the person's zone", () => {
  test("Later today is 18:00 before 15:00, and three hours on after it", () => {
    expect([
      untilOf("laterToday", MONDAY_NINE, "UTC"),
      untilOf("laterToday", "2026-01-05T16:20:00.000Z", "UTC"),
    ]).toEqual(["2026-01-05T18:00:00.000Z", "2026-01-05T19:20:00.000Z"]);
  });

  test("Tomorrow morning and Next Monday are at 9:00, and Next Monday from a Monday is the one after", () => {
    expect([
      untilOf("tomorrowMorning", MONDAY_NINE, "UTC"),
      untilOf("nextMonday", MONDAY_NINE, "UTC"),
      untilOf("nextMonday", "2026-01-11T22:00:00.000Z", "UTC"),
    ]).toEqual([
      "2026-01-06T09:00:00.000Z",
      "2026-01-12T09:00:00.000Z",
      "2026-01-12T09:00:00.000Z",
    ]);
  });

  test("the hours are the person's own: 18:00 in Berlin is 17:00 in winter, and In a week keeps 9:00 across a change of the clocks", () => {
    expect([
      untilOf("laterToday", MONDAY_NINE, "Europe/Berlin"),
      untilOf("inAWeek", "2026-03-05T14:00:00.000Z", "America/New_York"),
    ]).toEqual(["2026-01-05T17:00:00.000Z", "2026-03-12T13:00:00.000Z"]);
  });

  test("the words of a time: today's by its hour, this week's by its day, later ones by their date", () => {
    expect([
      whenWords("2026-01-05T18:00:00.000Z", MONDAY_NINE, "UTC"),
      whenWords("2026-01-09T09:00:00.000Z", MONDAY_NINE, "UTC"),
      whenWords("2026-01-12T09:05:00.000Z", MONDAY_NINE, "UTC"),
      whenWords("2027-02-01T09:00:00.000Z", MONDAY_NINE, "UTC"),
    ]).toEqual(["18:00", "Fri 9:00", "12 Jan 9:05", "1 Feb 2027 9:00"]);
  });

  test("a zone the page never told, or one no clock knows, falls back to the machine's, then to UTC", () => {
    expect([
      zoneOr("Europe/Berlin", "UTC"),
      zoneOr(null, "Asia/Tokyo"),
      zoneOr("Mars/Olympus", "Mars/Olympus"),
    ]).toEqual(["Europe/Berlin", "Asia/Tokyo", "UTC"]);
  });

  test("a moment carries its zone, so a wall clock time alone is refused", () => {
    expect(
      decodeWith(snoozing, {
        of: "t-a",
        until: { kind: "at", at: "2026-01-06T09:00:00" },
        why: "",
      }).kind,
    ).toBe("refused");
    expect(
      decodeWith(snoozing, {
        of: "t-a",
        until: { kind: "at", at: "2026-01-06T09:00:00+01:00" },
        why: "",
      }).kind,
    ).toBe("decoded");
  });
});

describe("the wake notice counts in words", () => {
  test("none, one and several each read as words, never as a bare 0", () => {
    expect([
      wokeQuestion({ alone: 0, waiting: 0 }),
      wokeQuestion({ alone: 1, waiting: 3 }),
    ]).toEqual([
      "Back from the Backyard: no decisions made alone, no questions waiting.",
      "Back from the Backyard: 1 decision made alone, 3 questions waiting.",
    ]);
  });
});

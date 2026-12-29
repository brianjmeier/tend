import { describe, test, expect } from "bun:test";
import { limitOf, limitsReportedBy } from "./usage-limits";
describe("what a usage limit's window reads as", () => {
  test("five hours, weekly or seven days, a budget, and anything else as a usage limit", () => {
    expect(
      [
        "five_hour",
        "5_hour",
        "seven_day",
        "7_day",
        "weekly",
        "seven_day_opus",
        "budget",
        "usage",
        "primary",
        "1_day",
      ].map(limitOf),
    ).toEqual([
      "five-hour",
      "five-hour",
      "weekly",
      "weekly",
      "weekly",
      "weekly",
      "budget",
      "usage",
      "usage",
      "usage",
    ]);
  });
});

describe("the usage limits a program reports, by its kind", () => {
  test("are its adapter's, and a kind Tend has no adapter for reports none", () => {
    expect(
      ["claude-code", "pi", "opencode", "my-own-agent", "constructor"].map(
        limitsReportedBy,
      ),
    ).toEqual([
      ["five-hour", "weekly", "usage"],
      ["budget", "usage"],
      [],
      [],
      [],
    ]);
  });
});

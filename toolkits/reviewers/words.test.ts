import { describe, expect, test } from "bun:test";

import { conflictLine, failingLine, heldLine } from "./words";

const HEAD = "abc1234def5678";

describe("the fixed lines an author reads say each thing once, as Tendy saying I (AFTER-220)", () => {
  test("conflicts name the base", () => {
    expect(conflictLine("main")).toBe(
      "This pull request conflicts with `main`, so I'll review it once the conflicts are resolved.",
    );
  });

  test("several failing checks are named, at the head's short commit", () => {
    expect(failingLine(["lint", "unit"], HEAD)).toBe(
      "The checks lint and unit fail at `abc1234`, so I'll review this pull request once they pass.",
    );
    expect(failingLine(["docs", "lint", "unit"], HEAD)).toBe(
      "The checks docs, lint and unit fail at `abc1234`, so I'll review this pull request once they pass.",
    );
  });

  test("one failing check is named alone", () => {
    expect(failingLine(["unit"], HEAD)).toBe(
      "The check unit fails at `abc1234`, so I'll review this pull request once it passes.",
    );
  });

  test("failing checks GitHub names none of", () => {
    expect(failingLine([], HEAD)).toBe(
      "This pull request's checks fail at `abc1234`, so I'll review it once they pass.",
    );
  });

  test("a held review says it waits on a person", () => {
    expect(heldLine(HEAD)).toBe(
      "I reviewed this pull request at `abc1234`, and I'll post the review once a person has read it: nothing is needed from you until then.",
    );
  });
});

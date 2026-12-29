import { describe, expect, test } from "bun:test";

import { titled, unnamedReference, unnamedWords } from "./references";

const ADR = "https://github.com/acme/shelf/pull/5153";

describe("unnamedReference", () => {
  test.each([
    [`Should Tend merge the ADR ${ADR}?`, ADR],
    ["Merge #41 now, or wait?", "#41"],
    ["Approve acme/shelf#41?", "acme/shelf#41"],
    ["Is PR 5153 ready to land?", "PR 5153"],
    ["Should pull request 5153 land?", "pull request 5153"],
    ["What becomes of SHELF-4325?", "SHELF-4325"],
    [
      "Close https://linear.app/acme/issue/SHELF-4325/lids?",
      "https://linear.app/acme/issue/SHELF-4325/lids",
    ],
    ["Merge “PR 5153” (#5153)?", "PR 5153"],
    ["Merge [#5153](https://github.com/acme/shelf/pull/5153)?", "#5153"],
    ["Merge the lids (#41)?", "#41"],
    ["Land PRs 41 and 42?", "PRs 41"],
    ["Is PR no. 41 ready?", "PR no. 41"],
    ["Is PR #7 ready?", "PR #7"],
    ["Start on ticket AB-7?", "AB-7"],
    ["Merge `#41` now?", "#41"],
    ["Start on `SHELF-12`?", "SHELF-12"],
  ])("%s names nothing the person knows", (question, reference) => {
    expect(unnamedReference([question])).toBe(reference);
  });

  test.each([
    `Should Tend merge the ADR “Keep lids shut” (${ADR})?`,
    'Merge "Keep lids shut" (#41) now, or wait?',
    `Merge [Keep lids shut](${ADR})?`,
    "Start on “Lids: tables, unread index” (SHELF-4325)?",
    "Does “Index lids” (SHELF-4325) depend on “Close jars” (#41)?",
    "Merge “fix(lids): follow SHELF-4325 (#40)” (#41)?",
    "Is “Keep lids shut” (PR 41) ready, and does #41 wait?",
    "Save it as UTF-8, hashed with SHA-256, for GPT-5?",
    "Paint it #111827?",
    "Read docs/adr/SHELF-12.md?",
    "Ship the refunds page nightly?",
    "Is this still your #1 priority?",
    "Take option #2, or step #12?",
    "Option #12 or Step #13?",
    "Paint it the colour #333?",
    "Plan Q3-2026 or FY-2027?",
    "Speak HTTP-2, or target ES-2022?",
    "Follow PEP-8 and PEP-484 in EU-1?",
    "Silence `TS-2345` at `step #31`?",
    "Merge “`lids` stay shut” (#41)?",
  ])("%s is plain", (question) => {
    expect(unnamedReference([question])).toBeNull();
  });

  test("a title said first names the same work in every later text, however it is written there", () => {
    expect([
      unnamedReference([`Merge “Keep lids shut” (${ADR})?`, "#5153 is green"]),
      unnamedReference(["Merge it?", `“Keep lids shut” (${ADR})`, "#5153"]),
    ]).toEqual([null, null]);
  });

  test("a title that itself holds a reference is known when it is said again alone", () => {
    expect(
      unnamedReference([
        "Merge “Follow SHELF-9” (#41)?",
        "“Follow SHELF-9” is green",
      ]),
    ).toBeNull();
  });

  test("a title said only after the question leaves the question without one", () => {
    expect(
      unnamedReference(["Merge #5153?", `“Keep lids shut” (${ADR})`]),
    ).toBe("#5153");
  });

  test("one title uses the ticket alone even when the change is also known", () => {
    expect(unnamedReference(["Start on “Lids” (SHELF-4325, #41)?"])).toBe(
      "#41",
    );
    expect(unnamedReference(["Start on “Lids” (#41, SHELF-4325)?"])).toBe(
      "#41",
    );
    expect(unnamedWords("#41")).toContain("ticket");
  });

  test("the refusal shows how to write the very reference it refuses", () => {
    expect(unnamedWords("#41")).toContain("“its title” (#41)");
  });
});

describe("titled", () => {
  test.each(["Keep lids shut", "Say “shut” (#40), not SHELF-9", 'A "lid"'])(
    "names the work whatever its title holds: %s",
    (title) => {
      const named = titled(title, ADR);
      expect([named.includes(ADR), unnamedReference([named])]).toEqual([
        true,
        null,
      ]);
    },
  );
});

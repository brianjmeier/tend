import { describe, expect, test } from "bun:test";

import {
  TendyId,
  type Published,
} from "../../../../packages/protocol/src/index";
import { knownByIn } from "./known-by";

const ASH = TendyId.spelled("t-ash");
const FERN = TendyId.spelled("t-fern");
const AT = "2026-12-09T10:00:00.000Z";

const published: readonly Published[] = [
  {
    name: "pr.knownBy",
    value: [
      { tendy: ASH, knownBy: ["Holds o/r #1"] },
      { tendy: FERN, knownBy: ["Holds o/r #2"] },
    ],
    at: AT,
  },
  {
    name: "tickets.knownBy",
    value: [{ tendy: ASH, knownBy: ["Works on Billing retries"] }],
    at: AT,
  },
  {
    name: "pr.pipeline",
    value: [{ tendy: ASH, knownBy: ["never read"] }],
    at: AT,
  },
];

describe("what a Tendy is known by", () => {
  test("is every known-by value's words for that Tendy, from each toolkit, and nothing from a source of another kind", () => {
    const of = knownByIn(published, new Set(["pr.knownBy", "tickets.knownBy"]));
    expect([of(ASH), of(FERN), of(TendyId.spelled("t-moss"))]).toEqual([
      ["Holds o/r #1", "Works on Billing retries"],
      ["Holds o/r #2"],
      [],
    ]);
  });
});

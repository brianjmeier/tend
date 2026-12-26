import { describe, expect, test } from "bun:test";

import type { PrFacts } from "../github/facts";
import {
  handFacts as handed,
  HEAD,
  person,
  reviewed,
  TEND,
} from "../github/fixtures";
import { NONE } from "./asking";
import type { Names } from "./blocks";
import { botLookAt } from "./nudge";
import { EMPTY } from "./record";
import { DEFAULT_RULINGS } from "./rulings";
import { waitsOf, type Looks } from "./waits";

const handFacts = (changes: Partial<PrFacts>): PrFacts =>
  handed({ checks: [], ...changes });
const NOW = Date.parse("2026-01-04T09:00:00Z");
const AFTER = 15 * 60_000;
const RABBIT = "coderabbitai[bot]";
const NAMES: Names = (hand) => (hand === "person" ? "the person" : "Fern");
const looking = (facts: PrFacts): Looks => ({
  own: [],
  tendsDraft: false,
  bot: botLookAt(facts, EMPTY, RABBIT, null, NOW, AFTER, ""),
  asked: NONE,
});
const shorts = (facts: PrFacts): readonly string[] =>
  waitsOf(facts, EMPTY, DEFAULT_RULINGS, looking(facts), NOW, AFTER, NAMES).map(
    (one) => one.short,
  );

describe("a review GitHub asks of a bot is no reviewer wait", () => {
  test("control: with nothing asked, a pull request a bot approved still needs a person's approval", () => {
    expect(
      shorts(
        handFacts({
          reviews: [
            reviewed(
              "R1",
              { login: "coderabbitai", bot: true },
              "APPROVED",
              HEAD,
            ),
          ],
        }),
      ),
    ).toContain("needs approval");
  });

  test("a Copilot review asked on GitHub does not hide that a person must still approve", () => {
    const facts = handFacts({
      requestedReviewers: ["copilot-pull-request-reviewer[bot]"],
      reviews: [
        reviewed("R1", { login: "coderabbitai", bot: true }, "APPROVED", HEAD),
      ],
    });
    expect(shorts(facts)).toContain("needs approval");
  });

  test("a CodeRabbit asked on GitHub is one wait, the bot wait, not that and a reviewer wait", () => {
    const facts = handFacts({
      author: person(TEND),
      requestedReviewers: [RABBIT],
      reviews: [reviewed("R1", person("ana"), "APPROVED", HEAD)],
    });
    expect(
      shorts(facts).filter((one) => one.toLowerCase().includes("coderabbitai"))
        .length,
    ).toBe(1);
  });
});

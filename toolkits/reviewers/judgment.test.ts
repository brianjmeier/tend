import { describe, expect, test } from "bun:test";

import reviewApproval, { POST_OR_HOLD } from "../review-approval/index";

const KEPT = [
  'A request for changes always posts. If anything must change before this merges, post "changes" with `review.post`. Never hold it.',
  "An approval posts by itself unless one of these is true: 1. You could not convince yourself it is safe.",
  "2. It touches very critical code: money, sign-in and permissions, deleting or migrating stored data, secrets, or code every request passes through.",
  "3. Deploying it is a hazard or needs a step first: an order of steps that matters, a backfill, a setting or secret to add, another change that must land first.",
  "If a risk is something the author must change, it is not a hold: ask for changes.",
  "When your brief says the author gets the closer look, code holds your approval; that is not a reason to call `review-approval.hold`.",
];

const spaced = (text: string): string => text.replace(/\s+/g, " ").trim();

describe("the Reviewer's judgment skill", () => {
  test("keeps the trialled judgment rules and requires a comparison, checks and public request when holding", () => {
    const skill = spaced(POST_OR_HOLD);
    for (const rule of KEPT) expect(skill).toContain(rule);
    expect(skill).not.toContain("a test you did not run: approve and post");
    for (const word of [
      "risks",
      "explain",
      "before",
      "after",
      "checked",
      "request",
    ])
      expect(skill).toContain(`\`${word}\``);
  });

  test("is carried by the Reviewer through review-approval, as post-or-hold", () => {
    expect(
      reviewApproval.skills
        .filter((skill) => String(skill.body).endsWith(POST_OR_HOLD))
        .map((skill) => String(skill.name)),
    ).toEqual(["post-or-hold"]);
  });
});

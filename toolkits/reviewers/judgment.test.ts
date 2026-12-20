import { describe, expect, test } from "bun:test";

import reviewApproval, { POST_OR_HOLD } from "../review-approval/index";

const TRIALLED = `You decide this yourself. No code decides it for you.

A request for changes always posts. If anything must change before this merges,
post "changes" with \`review.post\`. Never hold it.

An approval posts by itself unless one of these is true:

1. You could not convince yourself it is safe. You read the change and its tests, and
   something stays unproven. Name the one thing you could not show.
2. It touches very critical code: money, sign-in and permissions, deleting or
   migrating stored data, secrets, or code every request passes through.
3. Deploying it is a hazard or needs a step first: an order of steps that matters, a
   backfill, a setting or secret to add, another change that must land first.

Being extra careful is not a reason. A large change, a new author, a style you would
not choose, a doubt you checked away, or a test you did not run: approve and post.

To hold, first call \`review-approval.hold\` with the reasons that apply and each weak spot as
one numbered line: what could go wrong, and what you could not show. Then post
"approve" with \`review.post\`. It is kept for the person instead of posted.

If a weak spot is something the author must change, it is not a hold: ask for changes.

When your brief says the author gets the closer look, code holds your approval; that
is not a reason to call \`review-approval.hold\`. Review as closely as the brief says, and post
as usual.`;

const spaced = (text: string): string => text.replace(/\s+/g, " ").trim();

describe("the Reviewer's judgment skill", () => {
  test("is the text that passed the weak-model trial, word for word", () => {
    expect([
      spaced(POST_OR_HOLD),
      POST_OR_HOLD.split(/\s+/).filter((word) => word !== "").length,
    ]).toEqual([spaced(TRIALLED), 249] as never);
  });

  test("is carried by the Reviewer through review-approval, as post-or-hold", () => {
    expect(
      reviewApproval.skills
        .filter((skill) => String(skill.body).endsWith(POST_OR_HOLD))
        .map((skill) => String(skill.name)),
    ).toEqual(["post-or-hold"]);
  });
});

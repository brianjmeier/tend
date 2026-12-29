import { defineToolkit, getTendy, outcomeOf } from "tend";

import { INPUT, PROGRESS } from "../reviewers/checklist";
import { reporting } from "./reporting";
import { HOLD_INPUT } from "../reviewers/hold";

export const POST_OR_HOLD = `You decide this yourself. No code decides it for you.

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

To hold, first call \`review-approval.hold\`. Give the reasons, each weak spot as one
numbered line, and \`explain\` for the decision card:
- \`before\` and \`after\`: what changes for people, in up to eight words each.
- \`checked\`: what you tried and learned, including what you could not verify.
- \`request\`: the exact words the person could send the author to ask for the missing
  proof or a fix. Name the gap; leave out private notes.
Then leave "approve" with \`review.post\`. It is kept for the person instead of posted.

If a weak spot is something the author must change, it is not a hold: ask for changes.

When your brief says the author gets the closer look, code holds your approval; that
is not a reason to call \`review-approval.hold\`. Review as closely as the brief says, and post
as usual.`;

export const CHECKED_MS = 30_000;

export default defineToolkit({
  id: "review-approval",
  name: "Review approval",
  jobs: [],
  needs:
    "For the Reviewer in a garden that reviews other people's pull requests. Reviewers sets this up.",
  settings: [],
  secrets: [],
  tools: {
    progress: {
      says: PROGRESS,
      input: INPUT,
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => tend.call("reviewers.progress", { ...input }),
    },
    hold: {
      says: "When post-or-hold calls for a decision, give the reasons, weak spots and explain. Tend shows the change and the proposed public request before asking. Then leave the approval with review.post.",
      input: HOLD_INPUT,
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) =>
        tend.call("reviewers.hold", {
          reasons: [...input.reasons],
          weakSpots: [...input.weakSpots],
          explain: input.explain,
        }),
    },
  },
  listens: [
    {
      id: "checked",
      every: CHECKED_MS,
      when: async (tend) => {
        if (tend.caller.kind !== "tendy") return null;
        const entry = getTendy(tend.roster(), tend.caller.who.tendy);
        return entry !== null && entry.role === "reviewer" ? entry.id : null;
      },
      then: async (tend) =>
        outcomeOf(await tend.call("reviewers.finishCheck", {})),
    },
  ],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [
    reporting,
    {
      name: "post-or-hold",
      description:
        "When your pull request assignment names post-or-hold, read this before leaving the review.",
      body: POST_OR_HOLD,
    },
  ],
  components: {},
  results: [],
  ended: async () => {},
});

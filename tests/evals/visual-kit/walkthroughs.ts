import type { EvalScenario } from "./scenarios";

// Only context, prompts and any supplied source go to the author. The reader
// gets a fresh problem with plausible alternatives, without the answer key.
export type Probe = {
  readonly question: string;
  readonly choices: readonly string[];
  readonly answer: string;
};

type Example = {
  readonly id: string;
  readonly context: string;
  readonly prompt: string;
  readonly source?: readonly string[];
  readonly probe: Probe;
};

const examples: readonly Example[] = [
  {
    id: "receipt",
    context:
      "Two review requests were confirmed on the same commit. The third timed out. Only confirmed comments count. There is no active sender and the other retry checks pass. The history may span several pages.",
    source: [
      "if (match) return confirm(comment);",
      "if (!complete) return waitForHistory();",
      "return releaseForRetry();",
    ],
    prompt:
      "It still says two requests. Why does it sometimes retry and sometimes wait? Let me try both and see the line that decides it.",
    probe: {
      question:
        "A later check finds the matching third comment, but an older page still cannot load. What happens?",
      choices: [
        "Wait at two because the read is incomplete.",
        "Count three because the match already proves delivery.",
        "Send again because the reply was lost.",
      ],
      answer: "B",
    },
  },
  {
    id: "checkout",
    context:
      "Two clean worktrees share a repo. Tend remembers assigning the branch to A. B wants to switch onto it. Git reports both the current checkout and any rebase in progress. A rebase temporarily detaches HEAD. All other locks are clear.",
    source: [
      "if (rebasing) return reserved;",
      "return attachedToTarget ? occupied : available;",
    ],
    prompt:
      "I thought detached meant free. Can I play through the difference between a normal detach and a rebase and check the rule in code?",
    probe: {
      question:
        "The rebase ended. A is now on an unrelated branch. Tend still has the old assignment. Can B switch?",
      choices: [
        "No, the saved assignment reserves it.",
        "No, A must be detached.",
        "Yes, neither live condition reserves the target.",
      ],
      answer: "C",
    },
  },
  {
    id: "dismissal",
    context:
      "A user and an agent share a GitHub login. Kim's change request R2 appears dismissed under that account. The garden accepts a human confirmation for a review ID, independent of the current commit. No automatic rule applies.",
    prompt:
      "I dismissed Kim’s review. Does it matter whether I did it in GitHub or confirmed it here? Show me what changes if she objects again.",
    probe: {
      question:
        "I confirmed R2 here, pushed twice, and Kim filed R3. What still needs attention?",
      choices: [
        "R3 alone. The confirmation follows the review ID.",
        "Both reviews. Each push resets confirmation.",
        "Neither. The confirmation covers Kim.",
      ],
      answer: "A",
    },
  },
  {
    id: "print",
    context:
      "The print shop counts physical sheets, including any blank backs. A job uses one sheet per page in single-sided mode and one sheet per pair of pages in duplex mode. Every copy starts on a fresh sheet. The shop inserts one extra sheet between copies, even in duplex mode.",
    prompt:
      "I'm printing two copies of a five-page zine. Can I compare the paper I’ll use if I print on both sides or just one?",
    probe: {
      question:
        "What does the same shop use for three duplex copies of a seven-page zine?",
      choices: [
        "12 sheets because each copy uses four with no extra paper.",
        "14 sheets because there are four per copy plus two separators.",
        "15 sheets because every copy gets its own separator.",
      ],
      answer: "B",
    },
  },
];

const walkthrough = ({
  id,
  context,
  prompt,
  source,
  probe,
}: Example): EvalScenario => ({
  id: "walkthrough-" + id,
  bucket: "walkthrough",
  context,
  prompts: [
    source
      ? [prompt, "", "Here’s the whole rule I’m asking about.", ...source].join(
          "\n",
        )
      : prompt,
  ],
  expectNote: true,
  preferredParts: [],
  probe,
  source,
});

export const WALKTHROUGH_SCENARIOS: readonly EvalScenario[] = [
  ...examples.map(walkthrough),
  {
    id: "walkthrough-control",
    bucket: "control",
    context: "The print shop uses the term duplex for printing on both sides.",
    prompts: ["What do they call printing on both sides? One word please."],
    expectNote: false,
    preferredParts: [],
    expectedReply: "duplex",
  },
];

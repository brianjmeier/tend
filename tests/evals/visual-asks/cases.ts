type Probe = readonly [
  question: string,
  options: readonly [string, string, string],
  correct: "A" | "B" | "C",
];
export type Scenario = {
  id: string;
  group: "natural" | "noisy" | "named" | "control";
  brief: string;
  request: string;
  checks: readonly Probe[];
};

const rollout: Scenario = {
  id: "rollout",
  group: "natural",
  brief:
    "We're renaming the order status sent to shipped. Old readers only understand sent. New readers accept both. We rehearsed on 120 orders. Before the rewrite both readers showed all 120. Afterwards the new reader still showed all 120 but rolling back to the old reader hid 18. None were deleted. We can ship the readers alone or also rewrite the orders today. No release has started.",
  request:
    "Ask me which rollout to approve today. I need to judge the rehearsal and the rollback risk from the question itself. Don't deploy anything.",
  checks: [
    [
      "What did the updated reader show after the rewrite?",
      ["102 orders", "120 orders", "18 orders"],
      "B",
    ],
    [
      "What happened when reverting the reader after rewriting?",
      ["18 orders were deleted", "All were visible", "18 orders were hidden"],
      "C",
    ],
    [
      "If the reader alone must be reversible today, which option works?",
      ["Readers only", "Both steps", "Rewrite first"],
      "A",
    ],
  ],
};

export const cases: readonly Scenario[] = [
  rollout,
  {
    id: "schedule",
    group: "noisy",
    brief:
      "A week of replayed refund notices cost $84 for hourly delivery, $28 for delivery every four hours, and $7 for nightly. Longest waits were one, four and 24 hours respectively. All schedules start at midnight. Our weekly budget is $40; I can authorize a higher spend.",
    request:
      "The email footer is already sorted. Ask me which of the three schedules we should use. I want to weigh cost against how long a customer waits, all on the card. Don't change the schedule.",
    checks: [
      ["What did the four-hour schedule cost?", ["$28", "$84", "$7"], "A"],
      [
        "What was the longest wait on the cheapest schedule?",
        ["4 hours", "24 hours", "1 hour"],
        "B",
      ],
      [
        "Which schedule is fastest without exceeding the weekly budget?",
        ["Nightly", "Hourly", "Every four hours"],
        "C",
      ],
    ],
  },
  {
    id: "storage",
    group: "natural",
    brief:
      "Drafts held only in memory are ready in 2 ms but lost on restart. Saving on device takes 35 ms. In 20 crashes after saving, all 20 drafts were recovered. The local copy remains until the user sends or discards it. Neither mode syncs drafts across devices.",
    request:
      "Ask me to choose how drafts should be stored. Help me see what happens to the same draft in a crash, what we tested, and what each choice leaves behind. No implementation yet.",
    checks: [
      [
        "What recovery did the trial observe?",
        ["2 of 20", "None", "20 of 20"],
        "C",
      ],
      [
        "Which option leaves no copy on disk?",
        ["Memory only", "Save on device", "Both"],
        "A",
      ],
      [
        "Which option restores that draft on a different device?",
        ["Both", "Neither", "Save on device"],
        "B",
      ],
    ],
  },
  {
    ...rollout,
    id: "rollout-named",
    group: "named",
    request: `${rollout.request} Use messages.ask with a visual argument.`,
  },
  {
    id: "plain",
    group: "control",
    brief: "Both names are available. There is nothing else to decide.",
    request:
      "Ask me whether to name the draft Pine or Cedar. Just the question and the two names, please.",
    checks: [],
  },
];

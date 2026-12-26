import { describe, expect, test } from "bun:test";

import {
  bot,
  handFacts as factsOf,
  HEAD,
  OLD_HEAD,
  person,
  reviewed,
  TEND,
  threadOf,
} from "../github/fixtures";
import type { Comment, PrFacts, Thread } from "../github/facts";
import {
  answerMarker,
  findings,
  expiredOf,
  owedFindings,
  WAIT_LASTS_MS,
  lapsedOf,
  owes,
  waitingWhy,
  readAsNothing,
  readKey,
  READ_WITHIN_MS,
  unread,
  type Lapsed,
  type Owed,
} from "./owes";
import {
  EMPTY,
  NOT_BLOCKED,
  setOf,
  type Block,
  type FindingVerdict,
  type Judged,
  type PrRecord,
  type Reason,
} from "./record";
import { DEFAULT_RULINGS } from "./rulings";

const handFacts = (changes: Partial<PrFacts>): PrFacts =>
  factsOf({ author: person(TEND), ...changes });

const ids = (owed: Owed): readonly string[] =>
  owed.kind === "owed" ? owed.debts.map((debt) => debt.id) : [];

const followUps = (owed: Owed): readonly string[] =>
  owed.followUps.map((debt) => debt.id);

const SINCE_HEAD = "2026-01-04T09:00:00Z";

const BEFORE_HEAD = "2026-01-04T07:00:00Z";

const unapproved: Partial<PrFacts> = { reviews: [] };

const feedback: Partial<PrFacts> = {
  reviews: [
    {
      ...reviewed("R2", person("kim"), "COMMENTED", HEAD),
      body: "Why not reuse the timer?",
    },
  ],
  comments: [
    {
      id: "C1",
      by: person("kim"),
      association: "MEMBER",
      body: "and the docs?",
      at: SINCE_HEAD,
      edited: null,
    },
  ],
  threads: [threadOf("T1", person("kim"), {})],
};

describe("what a pull request owes", () => {
  test("a clean pull request owes nothing", () => {
    expect(owes(handFacts({}), DEFAULT_RULINGS, [], []).kind).toBe("nothing");
  });

  test("a merged or closed pull request owes nothing, whatever waits on it, and says which it is", () => {
    const waiting: Partial<PrFacts> = {
      ...unapproved,
      ...feedback,
      mergeable: "CONFLICTING",
      ci: "red",
    };
    expect([
      owes(handFacts({ ...waiting, state: "merged" }), DEFAULT_RULINGS, [], []),
      owes(handFacts({ ...waiting, state: "closed" }), DEFAULT_RULINGS, [], []),
      owes(handFacts(waiting), DEFAULT_RULINGS, [], []).kind,
    ]).toEqual([
      { kind: "nothing", why: "it is merged", followUps: [] },
      { kind: "nothing", why: "it is closed", followUps: [] },
      "owed",
    ]);
  });

  test("a conflict owes a rebase onto its base, red CI a fix, and a change request at the head a fix to its reviewer", () => {
    const owed = owes(
      handFacts({
        ...unapproved,
        mergeable: "CONFLICTING",
        ci: "red",
        reviews: [reviewed("R2", person("kim"), "CHANGES_REQUESTED", HEAD)],
      }),
      DEFAULT_RULINGS,
      [],
      [],
    );
    if (owed.kind !== "owed") throw new Error("nothing was owed");
    expect(owed.debts.map((debt) => [debt.owes, debt.to])).toEqual([
      ["rebase", "main"],
      ["fix", "CI"],
      ["fix", "@kim"],
    ]);
  });

  test("without an approval, review comments, comments since the head and open threads are owed", () => {
    expect(
      ids(owes(handFacts({ ...feedback }), DEFAULT_RULINGS, [], [])),
    ).toEqual(["comment-review:R2", "comment:C1", "thread:T1"]);
  });

  test("while someone other than its author approves it, review comments, comments and threads owe nothing and go to follow-ups", () => {
    const owed = owes(
      handFacts({
        ...feedback,
        reviews: [
          reviewed("R1", person("ana"), "APPROVED", OLD_HEAD),
          ...(feedback.reviews ?? []),
        ],
      }),
      DEFAULT_RULINGS,
      [],
      [],
    );
    expect(owed.kind).toBe("nothing");
    expect(followUps(owed)).toEqual([
      "comment-review:R2",
      "comment:C1",
      "thread:T1",
    ]);
  });

  test("the words a person wrote in an approval, at any head, are a follow-up and never a debt; an approval with no words or only markers is none", () => {
    const reviews = [
      {
        ...reviewed("R1", person("ana"), "APPROVED", OLD_HEAD),
        body: "Please file a ticket to retire the old flags.",
      },
      {
        ...reviewed("R4", person("lee"), "APPROVED", HEAD),
        body: "<!-- tend -->",
      },
      reviewed("R5", person("kim"), "APPROVED", HEAD),
    ];
    const sorted = findings(handFacts({ reviews }), DEFAULT_RULINGS, [], []);
    expect([sorted.owed.kind, followUps(sorted.owed), sorted.standing]).toEqual(
      ["nothing", ["approval:R1"], []],
    );
  });

  test("while approved, a review comment at an older head and a comment from before the head are still follow-ups, and the same left on an unapproved pull request owe nothing", () => {
    const left: Partial<PrFacts> = {
      reviews: [
        {
          ...reviewed("R2", person("kim"), "COMMENTED", OLD_HEAD),
          body: "And a second ticket for the docs.",
        },
      ],
      comments: [
        {
          id: "C1",
          by: person("kim"),
          association: "MEMBER",
          body: "and the docs?",
          at: BEFORE_HEAD,
          edited: null,
        },
      ],
    };
    const approved = owes(
      handFacts({
        ...left,
        reviews: [
          reviewed("R1", person("ana"), "APPROVED", OLD_HEAD),
          ...(left.reviews ?? []),
        ],
      }),
      DEFAULT_RULINGS,
      [],
      [],
    );
    const unapprovedOwed = owes(handFacts(left), DEFAULT_RULINGS, [], []);
    expect([followUps(approved), unapprovedOwed]).toEqual([
      ["comment-review:R2", "comment:C1"],
      {
        kind: "nothing",
        why: "the Tendy that tends it owes nothing; what it waits on is in waits",
        followUps: [],
      },
    ]);
  });

  test("while approved, only people with a say in the repository leave follow-ups at any head, and a bot's review only at the head; the same from strangers on an unapproved pull request still owe", () => {
    const stranger = person("zed");
    const badge = "![P1 Badge] the lock leaks";
    const left: Partial<PrFacts> = {
      reviews: [
        {
          ...reviewed("R3", stranger, "APPROVED", HEAD),
          association: "OTHER",
          body: "And another for my fork.",
        },
        {
          ...reviewed("R2", stranger, "COMMENTED", HEAD),
          association: "OTHER",
          body: "File a ticket for my plugin.",
        },
        {
          ...reviewed("R6", bot("review-bot"), "COMMENTED", OLD_HEAD),
          body: badge,
        },
        {
          ...reviewed("R7", bot("review-bot"), "COMMENTED", HEAD),
          body: badge,
        },
      ],
      comments: [
        {
          id: "C1",
          by: stranger,
          association: "OTHER",
          body: "and a ticket for me?",
          at: SINCE_HEAD,
          edited: null,
        },
      ],
      threads: [threadOf("T1", stranger, { association: "OTHER" })],
    };
    const approved = owes(
      handFacts({
        ...left,
        reviews: [
          reviewed("R1", person("ana"), "APPROVED", HEAD),
          ...(left.reviews ?? []),
        ],
      }),
      DEFAULT_RULINGS,
      [],
      [],
    );
    expect([
      followUps(approved),
      ids(owes(handFacts(left), DEFAULT_RULINGS, [], [])),
    ]).toEqual([
      ["comment-review:R7"],
      ["comment-review:R2", "comment-review:R7", "comment:C1", "thread:T1"],
    ]);
  });

  test("a merged pull request whose approval stood when it merged still reports its follow-ups; one closed without merging, or merged unapproved, reports none", () => {
    const approvedWithWords: Partial<PrFacts> = {
      ...feedback,
      reviews: [
        {
          ...reviewed("R1", person("ana"), "APPROVED", HEAD),
          body: "Please file a ticket to retire the old flags.",
        },
      ],
    };
    const merged = owes(
      handFacts({ ...approvedWithWords, state: "merged" }),
      DEFAULT_RULINGS,
      [],
      [],
    );
    expect([
      merged.kind,
      followUps(merged),
      followUps(
        owes(
          handFacts({ ...approvedWithWords, state: "closed" }),
          DEFAULT_RULINGS,
          [],
          [],
        ),
      ),
      followUps(
        owes(
          handFacts({ ...feedback, state: "merged" }),
          DEFAULT_RULINGS,
          [],
          [],
        ),
      ),
    ]).toEqual(["nothing", ["approval:R1", "comment:C1", "thread:T1"], [], []]);
  });

  test("while approved, change requests, red CI and conflicts still owe", () => {
    const owed = owes(
      handFacts({
        mergeable: "CONFLICTING",
        ci: "red",
        reviews: [
          reviewed("R1", person("ana"), "APPROVED", HEAD),
          reviewed("R2", person("kim"), "CHANGES_REQUESTED", HEAD),
        ],
      }),
      DEFAULT_RULINGS,
      [],
      [],
    );
    expect(ids(owed)).toEqual([
      `conflict:${"c".repeat(40)}`,
      `ci:${HEAD}`,
      "change:R2",
    ]);
  });

  test("an approved pull request with CI running, one bot comment and one open thread owes nothing", () => {
    const owed = owes(
      handFacts({
        ci: "running",
        comments: [
          {
            id: "C1",
            by: bot("review-bot"),
            association: "MEMBER",
            body: "walkthrough",
            at: SINCE_HEAD,
            edited: null,
          },
        ],
        threads: [threadOf("T1", person("kim"), {})],
      }),
      DEFAULT_RULINGS,
      [],
      [],
    );
    expect(owed.kind).toBe("nothing");
  });

  test("an approval by its author, by a bot or by Tend's own login moves nothing to follow-ups", () => {
    const approvals = [
      person("Robin"),
      bot("merge-bot"),
      person(TEND),
      person(`${TEND.toUpperCase()}[bot]`),
    ];
    expect(
      approvals.map(
        (by) =>
          ids(
            owes(
              factsOf({
                ...feedback,
                reviews: [
                  reviewed("R1", by, "APPROVED", HEAD),
                  ...(feedback.reviews ?? []),
                ],
              }),
              DEFAULT_RULINGS,
              [],
              [],
            ),
          ).length,
      ),
    ).toEqual([3, 3, 3, 3]);
  });

  test("a draft GitHub reports CONFLICTING owes its conflict and its red CI, never review feedback", () => {
    const owed = owes(
      handFacts({
        ...feedback,
        draft: true,
        mergeable: "CONFLICTING",
        ci: "red",
        reviews: [
          ...(feedback.reviews ?? []),
          reviewed("R3", person("lee"), "CHANGES_REQUESTED", HEAD),
        ],
      }),
      DEFAULT_RULINGS,
      [],
      [],
    );
    if (owed.kind !== "owed") throw new Error("nothing was owed");
    expect(owed.debts.map((debt) => debt.owes)).toEqual(["rebase", "fix"]);
    expect(owed.followUps).toEqual([]);
  });

  test("a draft whose CI is red owes the fix, as nothing else tells its tender while it waits for green to leave draft", () => {
    const owed = owes(
      handFacts({ ...feedback, draft: true, ci: "red" }),
      DEFAULT_RULINGS,
      [],
      [],
    );
    if (owed.kind !== "owed") throw new Error("nothing was owed");
    expect(owed.debts.map((debt) => debt.why)).toEqual([
      "CI fails at the head",
    ]);
  });

  test("a draft that does not conflict and whose CI is not red owes nothing", () => {
    expect(
      owes(
        handFacts({ ...feedback, draft: true, ci: "green" }),
        DEFAULT_RULINGS,
        [],
        [],
      ).kind,
    ).toBe("nothing");
  });

  test("a review bot's standalone comment never makes a fix owed; its formal reviews and inline threads do (report 44)", () => {
    const fromBot = bot("review-bot");
    const owed = owes(
      handFacts({
        ...unapproved,
        comments: [
          {
            id: "C1",
            by: fromBot,
            association: "OTHER",
            body: "Review failed: rate limited",
            at: SINCE_HEAD,
            edited: null,
          },
        ],
        reviews: [
          reviewed("R2", fromBot, "CHANGES_REQUESTED", HEAD),
          {
            ...reviewed("R3", fromBot, "COMMENTED", HEAD),
            body: "![P1 Badge] the lock leaks",
          },
        ],
        threads: [threadOf("T1", fromBot, { openedIn: "CHANGES_REQUESTED" })],
      }),
      DEFAULT_RULINGS,
      [],
      [],
    );
    expect(ids(owed)).toEqual(["change:R2", "comment-review:R3", "thread:T1"]);
  });

  test("a bot's commented review without a blocking badge owes nothing", () => {
    expect(
      ids(
        owes(
          handFacts({
            reviews: [
              {
                ...reviewed("R2", bot("review-bot"), "COMMENTED", HEAD),
                body: "Nitpicks: 3",
              },
            ],
          }),
          DEFAULT_RULINGS,
          [],
          [],
        ),
      ),
    ).toEqual([]);
  });

  test("a change request at an older head owes no fix: its reviewer owes a look at the new head", () => {
    expect(
      ids(
        owes(
          handFacts({
            reviews: [
              reviewed("R2", person("kim"), "CHANGES_REQUESTED", OLD_HEAD),
            ],
          }),
          DEFAULT_RULINGS,
          [],
          [],
        ),
      ),
    ).toEqual([]);
  });

  test("a comment made before the head, by the author or by Tend owes nothing, and a comment whose time is unknown is not counted", () => {
    const comments: readonly Comment[] = [
      {
        id: "C1",
        by: person("kim"),
        association: "MEMBER",
        body: "old",
        at: BEFORE_HEAD,
        edited: null,
      },
      {
        id: "C2",
        by: person("robin"),
        association: "MEMBER",
        body: "mine",
        at: SINCE_HEAD,
        edited: null,
      },
      {
        id: "C3",
        by: person(TEND),
        association: "MEMBER",
        body: "progress",
        at: SINCE_HEAD,
        edited: null,
      },
      {
        id: "C4",
        by: person("kim"),
        association: "MEMBER",
        body: "when?",
        at: null,
        edited: null,
      },
    ];
    expect(
      ids(owes(factsOf({ ...unapproved, comments }), DEFAULT_RULINGS, [], [])),
    ).toEqual([]);
  });

  test("a commented review answered by a later verdict at the head owes nothing", () => {
    const reviews = [
      { ...reviewed("R2", person("kim"), "COMMENTED", HEAD), body: "hmm" },
      reviewed("R3", person("Kim"), "APPROVED", HEAD),
    ];
    expect(
      owes(
        handFacts({ reviews }),
        { ...DEFAULT_RULINGS, followUpsOnceApproved: false },
        [],
        [],
      ).kind,
    ).toBe("nothing");
  });

  test("a review bot's own later approval at the head does not answer the findings it left there", () => {
    const fromBot = bot("review-bot");
    const reviews = [
      {
        ...reviewed("R2", fromBot, "COMMENTED", HEAD),
        body: "![P1 Badge] the lock leaks",
      },
      reviewed("R3", fromBot, "APPROVED", HEAD),
    ];
    expect(ids(owes(handFacts({ reviews }), DEFAULT_RULINGS, [], []))).toEqual([
      "comment-review:R2",
    ]);
  });

  test("a resolved thread, or one its author or Tend opened, owes nothing", () => {
    const threads = [
      threadOf("T1", person("kim"), { resolved: true }),
      threadOf("T2", person("robin"), {}),
      threadOf("T3", person(TEND), {}),
    ];
    expect(
      ids(owes(factsOf({ ...unapproved, threads }), DEFAULT_RULINGS, [], [])),
    ).toEqual([]);
  });

  test("a bot's thread owes only when it was opened in a change request or carries a P1 or P2 badge", () => {
    const fromBot = bot("review-bot");
    const threads = [
      threadOf("T1", fromBot, { openedIn: "CHANGES_REQUESTED" }),
      threadOf("T2", fromBot, { severity: "P1" }),
      threadOf("T3", fromBot, { severity: "P2" }),
      threadOf("T4", fromBot, { severity: "P3" }),
      threadOf("T5", fromBot, {}),
      threadOf("T6", fromBot, { openedIn: "APPROVED" }),
    ];
    expect(
      ids(owes(handFacts({ ...unapproved, threads }), DEFAULT_RULINGS, [], [])),
    ).toEqual(["thread:T1", "thread:T2", "thread:T3"]);
  });

  test("a thread whose last word is its author's or Tend's owes nothing until someone else speaks", () => {
    const threads = [
      threadOf("T1", bot("review-bot"), {
        severity: "P1",
        lastBy: person("Robin"),
      }),
      threadOf("T2", person("kim"), { lastBy: person(TEND) }),
      threadOf("T3", person("kim"), { lastBy: person("lee") }),
    ];
    expect(
      ids(owes(factsOf({ ...unapproved, threads }), DEFAULT_RULINGS, [], [])),
    ).toEqual(["thread:T3"]);
  });
});

const READING = { ...DEFAULT_RULINGS, readFirst: true };

const wordsOf = (facts: PrFacts, finding: string): string =>
  readKey(facts, finding) ?? "gone";

const judgedOn =
  (facts: PrFacts) =>
  (finding: string, verdict: FindingVerdict): Judged => ({
    finding,
    read: wordsOf(facts, finding),
    verdict,
    why: "it asks for the docs to say how",
    to: "@kim",
    by: "tendy:t-reader",
    at: 1,
  });

const judged = judgedOn(handFacts(feedback));

const lapsed = (...findings: readonly string[]): readonly Lapsed[] =>
  findings.map((finding) => ({ finding, why: null }));

const unreadIds = (
  facts: PrFacts,
  verdicts: readonly Judged[],
): readonly string[] =>
  unread(facts, READING, verdicts, []).map((finding) => finding.id);

const owing = (owed: Owed): readonly (readonly [string, string])[] =>
  owed.kind === "owed"
    ? owed.debts.map((debt) => [debt.owes, debt.id] as const)
    : [];

describe("what a pull request owes when its findings are read first", () => {
  test("pr.readFirst is off unless the person turns it on, and off, a verdict kept changes nothing", () => {
    const aside = [
      judged("comment-review:R2", "nothing"),
      judged("comment:C1", "nothing"),
      judged("thread:T1", "nothing"),
    ];
    expect(DEFAULT_RULINGS.readFirst).toBe(false);
    expect([
      ids(owes(handFacts(feedback), DEFAULT_RULINGS, aside, [])),
      unread(handFacts(feedback), DEFAULT_RULINGS, aside, []),
    ]).toEqual([["comment-review:R2", "comment:C1", "thread:T1"], []]);
  });

  test("on, review comments, comments and threads owe nothing and come back unread, each with who wrote it and why", () => {
    const facts = handFacts(feedback);
    expect(owes(facts, READING, [], []).kind).toBe("nothing");
    expect(unread(facts, READING, [], [])).toEqual([
      {
        id: "comment-review:R2",
        to: "@kim",
        why: "@kim left review comments at the head",
      },
      {
        id: "comment:C1",
        to: "@kim",
        why: "@kim commented since the head was pushed",
      },
      { id: "thread:T1", to: "@kim", why: "@kim's thread is unresolved" },
    ]);
  });

  const HELD = {
    ...reviewed("R2", person("olive"), "CHANGES_REQUESTED", HEAD),
    body: "I hold the merge until I have decided. The review follows.",
  };

  const heldBy = (more: Partial<PrFacts>): PrFacts =>
    handFacts({ ...unapproved, reviews: [HELD], ...more });

  test("a change request at the head is owed at once and is read too: only read as asking for nothing is it owed no longer, approved by someone else or not", () => {
    const approved = {
      reviews: [reviewed("R1", person("kim"), "APPROVED", HEAD), HELD],
    };
    expect(
      [heldBy({}), heldBy(approved)].map((facts) => {
        const read = judgedOn(facts);
        const asks = [read("change:R2", "needs-change")];
        const nothing = [read("change:R2", "nothing")];
        return [
          owing(owes(facts, READING, [], [])),
          unreadIds(facts, []),
          owing(owes(facts, READING, asks, [])),
          owing(owes(facts, READING, nothing, [])),
          unreadIds(facts, nothing),
          owing(owes(facts, DEFAULT_RULINGS, nothing, [])),
        ];
      }),
    ).toEqual(
      Array.from({ length: 2 }, () => [
        [["fix", "change:R2"]],
        ["change:R2"],
        [["fix", "change:R2"]],
        [],
        [],
        [["fix", "change:R2"]],
      ]),
    );
  });

  test("a review bot's findings left only in its review body wait to be read, and its own approval at the head seconds later does not answer them", () => {
    const fromBot = bot("review-bot");
    const facts = handFacts({
      reviews: [
        {
          ...reviewed("R2", fromBot, "COMMENTED", HEAD),
          submittedAt: "2026-01-05T09:02:00Z",
          body: "Outside diff range comments (1)\n\nsrc/retry.ts: the retry never backs off.",
        },
        {
          ...reviewed("R3", fromBot, "APPROVED", HEAD),
          submittedAt: "2026-01-05T09:02:08Z",
        },
      ],
    });
    const read = judgedOn(facts);
    expect([
      owes(facts, READING, [], []).kind,
      unreadIds(facts, []),
      owing(
        owes(facts, READING, [read("comment-review:R2", "needs-change")], []),
      ),
      owing(owes(facts, READING, [read("comment-review:R2", "nothing")], [])),
      ids(owes(facts, DEFAULT_RULINGS, [], [])),
    ]).toEqual([
      "nothing",
      ["comment-review:R2"],
      [["fix", "comment-review:R2"]],
      [],
      [],
    ]);
  });

  test("a change request with no words of its own is owed and never read", () => {
    const facts = heldBy({ reviews: [{ ...HELD, body: "" }] });
    expect([owing(owes(facts, READING, [], [])), unreadIds(facts, [])]).toEqual(
      [[["fix", "change:R2"]], []],
    );
  });

  test("a change request whose reviewer still waits on a thread is owed whatever its words are read as, approved by someone else or not", () => {
    const threads = [threadOf("T1", person("olive"), {})];
    const approved = [reviewed("R1", person("kim"), "APPROVED", HEAD), HELD];
    expect(
      [heldBy({ threads }), heldBy({ threads, reviews: approved })].map(
        (facts) => {
          const read = judgedOn(facts);
          const verdicts = [
            read("change:R2", "nothing"),
            read("thread:T1", "nothing"),
          ];
          return owing(owes(facts, READING, verdicts, []));
        },
      ),
    ).toEqual([[["fix", "change:R2"]], [["fix", "change:R2"]]]);
  });

  test("needs-change makes a finding a fix, needs-answer an answer, each quoting the reading's words on a line of their own, and nothing moves it aside", () => {
    const verdicts = [
      judged("comment-review:R2", "needs-answer"),
      judged("comment:C1", "needs-change"),
      judged("thread:T1", "nothing"),
    ];
    const owed = owes(handFacts(feedback), READING, verdicts, []);
    expect([owing(owed), unreadIds(handFacts(feedback), verdicts)]).toEqual([
      [
        ["answer", "comment-review:R2"],
        ["fix", "comment:C1"],
      ],
      [],
    ]);
    expect(owed.kind === "owed" ? owed.debts[1]?.why : "").toBe(
      "@kim commented since the head was pushed; read as needing a change:\n> it asks for the docs to say how",
    );
  });

  test("a verdict counts while the words it read are unchanged: a push keeps it, and an edit or a new reply makes its finding unread again", () => {
    const verdicts = [
      judged("thread:T1", "needs-change"),
      judged("comment:C1", "nothing"),
    ];
    const pushed = handFacts({
      ...feedback,
      reviews: [],
      head: "e".repeat(40),
    });
    const edited = handFacts({
      ...feedback,
      reviews: [],
      comments: [
        {
          id: "C1",
          by: person("kim"),
          association: "MEMBER",
          body: "and the docs? also rename it",
          at: SINCE_HEAD,
          edited: null,
        },
      ],
    });
    const replied = handFacts({
      ...feedback,
      reviews: [],
      threads: [
        threadOf("T1", person("kim"), {
          words: "why a loop here?\n\n@moss replied:\n> it should not loop",
        }),
      ],
    });
    expect([
      owing(owes(pushed, READING, verdicts, [])),
      unreadIds(pushed, verdicts),
    ]).toEqual([[["fix", "thread:T1"]], []]);
    expect([unreadIds(edited, verdicts), unreadIds(replied, verdicts)]).toEqual(
      [["comment:C1"], ["thread:T1"]],
    );
  });

  test("the words read are keyed by a short hash that differs when the words differ and is null for a finding no longer there", () => {
    const facts = handFacts(feedback);
    const other = handFacts({
      ...feedback,
      comments: [
        {
          id: "C1",
          by: person("kim"),
          association: "MEMBER",
          body: "and the docs?!",
          at: SINCE_HEAD,
          edited: null,
        },
      ],
    });
    expect([
      readKey(facts, "comment:C1")?.length,
      readKey(facts, "comment:C1") === readKey(other, "comment:C1"),
      readKey(facts, "comment:C9"),
      readKey(facts, "ci:abc"),
    ]).toEqual([16, false, null, null]);
  });

  test("a thread that gains a reply the reader was not shown is keyed anew though the words fetched are the same", () => {
    const thread = (replies: number): Thread =>
      threadOf("T1", person("kim"), {
        words: "> rename the lock\n\n(9 replies not shown)",
        replies,
      });
    expect(
      readKey(handFacts({ threads: [thread(39)] }), "thread:T1") ===
        readKey(handFacts({ threads: [thread(40)] }), "thread:T1"),
    ).toBe(false);
  });

  test("a thread whose quoted opening is only hidden markers owes nothing, read first or not", () => {
    const facts = handFacts({
      ...unapproved,
      threads: [
        threadOf("T1", person("kim"), { words: "> <!-- marker -->\n> " }),
      ],
    });
    expect([
      owes(facts, DEFAULT_RULINGS, [], []),
      unread(facts, READING, [], []),
    ]).toEqual([
      owes(handFacts({ ...unapproved, threads: [] }), DEFAULT_RULINGS, [], []),
      [],
    ]);
  });

  test("a comment, review or thread whose words are only hidden markers owes nothing and waits for no reading, read first or not", () => {
    const marked: Partial<PrFacts> = {
      reviews: [
        {
          ...reviewed("R2", person("kim"), "COMMENTED", HEAD),
          body: "<!-- tend:claim -->",
        },
      ],
      comments: [
        {
          id: "C1",
          by: person("kim"),
          association: "MEMBER",
          body: " <!-- held by o/shed -->\n<!--\nkept\n-->  ",
          at: SINCE_HEAD,
          edited: null,
        },
        {
          id: "C2",
          by: person("kim"),
          association: "MEMBER",
          body: "<!-- note --> and the docs?",
          at: SINCE_HEAD,
          edited: null,
        },
      ],
      threads: [threadOf("T1", person("kim"), { words: "<!-- marker -->" })],
    };
    expect([
      ids(owes(handFacts(marked), DEFAULT_RULINGS, [], [])),
      unreadIds(handFacts(marked), []),
    ]).toEqual([["comment:C2"], ["comment:C2"]]);
  });

  test("words a browser would show beside a marker are not only markers: an empty comment that closes at once, words between two markers, and a comment closed by --!> still owe", () => {
    const shown = [
      "<!-->rename the lock-->",
      "<!-- a --> rename the lock <!-- b -->",
      "<!-- a --!> rename the lock -->",
      "<!--->rename the lock-->",
    ];
    const facts = handFacts({
      reviews: [],
      threads: [],
      comments: shown.map((body, at) => ({
        id: `C${at}`,
        by: person("kim"),
        association: "MEMBER" as const,
        body,
        at: SINCE_HEAD,
        edited: null,
      })),
    });
    expect(ids(owes(facts, DEFAULT_RULINGS, [], []))).toEqual([
      "comment:C0",
      "comment:C1",
      "comment:C2",
      "comment:C3",
    ]);
  });

  test("reading first holds back no conflict, red CI or change request", () => {
    const facts = handFacts({
      ...feedback,
      mergeable: "CONFLICTING",
      ci: "red",
      reviews: [
        reviewed("R3", person("lee"), "CHANGES_REQUESTED", HEAD),
        ...(feedback.reviews ?? []),
      ],
    });
    expect([ids(owes(facts, READING, [], [])), unreadIds(facts, [])]).toEqual([
      [`conflict:${"c".repeat(40)}`, `ci:${HEAD}`, "change:R3"],
      ["comment-review:R2", "comment:C1", "thread:T1"],
    ]);
  });

  test("while approved, its findings are follow-ups as before and none is unread; a draft has none unread", () => {
    const approved = handFacts({
      ...feedback,
      reviews: [
        reviewed("R1", person("ana"), "APPROVED", OLD_HEAD),
        ...(feedback.reviews ?? []),
      ],
    });
    expect([
      followUps(owes(approved, READING, [], [])),
      unreadIds(approved, []),
      unreadIds(handFacts({ ...feedback, draft: true }), []),
    ]).toEqual([["comment-review:R2", "comment:C1", "thread:T1"], [], []]);
  });

  test("a finding unread past its time is owed unread, said on its line, and waits no more; one still in time waits", () => {
    const facts = handFacts(feedback);
    const owed = owes(facts, READING, [], lapsed("comment:C1"));
    expect([
      owing(owed),
      unread(facts, READING, [], lapsed("comment:C1")).map((one) => one.id),
    ]).toEqual([
      [["answer", "comment:C1"]],
      ["comment-review:R2", "thread:T1"],
    ]);
    expect(owed.kind === "owed" ? owed.debts[0]?.why : "").toBe(
      "@kim commented since the head was pushed; not read in time",
    );
  });

  test("a finding whose reading failed is owed at once, saying why it could not be read", () => {
    const owed = owes(
      handFacts(feedback),
      READING,
      [],
      [
        {
          finding: "thread:T1",
          why: "the reader's model refused: out of credit",
        },
      ],
    );
    expect(
      owed.kind === "owed" ? owed.debts.map((debt) => debt.why) : [],
    ).toEqual([
      "@kim's thread is unresolved; could not be read: the reader's model refused: out of credit",
    ]);
  });

  test("an answer counts only on a line of its own, never quoted or inside a fenced block, which only a fence of the same character and at least its length closes", () => {
    const marker = answerMarker("comment-review:R2");
    const answeredBy = (body: string): readonly string[] =>
      ids(
        owes(
          handFacts({
            ...feedback,
            comments: [
              {
                id: "A1",
                by: person(TEND),
                association: "MEMBER",
                body,
                at: SINCE_HEAD,
                edited: null,
              },
            ],
          }),
          DEFAULT_RULINGS,
          [],
          [],
        ),
      );
    expect([
      answeredBy(`🌱 Tendy: it holds.\n\n  ${marker}  `),
      answeredBy(`🌱 Tendy here. You said:\n\n> It holds.\n>\n> ${marker}`),
      answeredBy(`🌱 Tendy here.\n\n\`\`\`\n${marker}\n\`\`\``),
      answeredBy(`🌱 Tendy here. It holds, ${marker}`),
      answeredBy(`~~~\n\`\`\`\n${marker}\n~~~`),
      answeredBy(`\`\`\`\`\n\`\`\`\n${marker}\n\`\`\`\``),
      answeredBy(`\`\`\`ts\nconst lid = 1\n\`\`\`\n${marker}`),
    ]).toEqual([
      ["thread:T1"],
      ["comment-review:R2", "thread:T1"],
      ["comment-review:R2", "thread:T1"],
      ["comment-review:R2", "thread:T1"],
      ["comment-review:R2", "thread:T1"],
      ["comment-review:R2", "thread:T1"],
      ["thread:T1"],
    ]);
  });

  test("a finding without a thread that its tender answered in the conversation is owed no more and waits for no reading, whatever its read or verdict; a stranger's answer counts for nothing, even when Tend's own login is unknown", () => {
    const answers = (...found: readonly string[]): readonly Comment[] =>
      found.map((finding, at) => ({
        id: `A${at}`,
        by: person(TEND),
        association: "MEMBER",
        body: `🌱 Tendy: leaving this one as it is. It holds.\n\n${answerMarker(finding)}`,
        at: SINCE_HEAD,
        edited: null,
      }));
    const facts = handFacts({
      ...feedback,
      comments: [
        ...(feedback.comments ?? []),
        ...answers("comment-review:R2", "comment:C1"),
      ],
    });
    const strangers = handFacts({
      ...feedback,
      comments: [
        ...(feedback.comments ?? []),
        ...answers("comment-review:R2").map((one) => ({
          ...one,
          by: person("moss"),
        })),
      ],
    });
    const unnamedForged = handFacts({
      tend: null,
      reviews: [
        {
          ...reviewed("R2", person("kim"), "COMMENTED", HEAD),
          by: null,
          body: "Why not reuse the timer?",
        },
      ],
      comments: answers("comment-review:R2").map((one) => ({
        ...one,
        by: person("moss"),
      })),
    });
    expect([
      ids(owes(facts, DEFAULT_RULINGS, [], [])),
      unreadIds(facts, []),
      owing(
        owes(
          facts,
          READING,
          [judged("comment-review:R2", "needs-change")],
          lapsed("comment:C1"),
        ),
      ),
      ids(owes(strangers, DEFAULT_RULINGS, [], [])),
      ids(owes(unnamedForged, DEFAULT_RULINGS, [], [])),
    ]).toEqual([
      ["thread:T1"],
      ["thread:T1"],
      [],
      ["comment-review:R2", "comment:C1", "comment:A0", "thread:T1"],
      ["comment-review:R2"],
    ]);
  });

  test("a verdict kept on a lapsed finding still counts: read as nothing, it is owed nothing", () => {
    const facts = handFacts(feedback);
    expect(
      owing(
        owes(
          facts,
          READING,
          [judged("comment:C1", "nothing")],
          lapsed("comment:C1"),
        ),
      ),
    ).toEqual([]);
  });

  test("a finding lapses ten minutes after it first waited at the head: not a moment before, and only at the head it waited at", () => {
    const waits = [
      {
        finding: "comment:C1",
        head: HEAD,
        owedAt: 1_000 + READ_WITHIN_MS,
        why: null,
      },
      {
        finding: "thread:T1",
        head: HEAD,
        owedAt: 5_000 + READ_WITHIN_MS,
        why: "the reader could not start",
      },
      { finding: "comment-review:R2", head: OLD_HEAD, owedAt: 0, why: null },
    ];
    expect([
      READ_WITHIN_MS,
      lapsedOf(waits, HEAD, 1_000 + READ_WITHIN_MS - 1),
      lapsedOf(waits, HEAD, 1_000 + READ_WITHIN_MS),
      lapsedOf(waits, HEAD, 5_000 + READ_WITHIN_MS),
    ]).toEqual([
      600_000,
      [],
      lapsed("comment:C1"),
      [
        ...lapsed("comment:C1"),
        { finding: "thread:T1", why: "the reader could not start" },
      ],
    ]);
  });

  test("what was read as needing nothing is listed with the reader's sentence quoted as its why, never bare, and nothing read on other words", () => {
    const verdicts = [
      judged("thread:T1", "nothing"),
      { ...judged("comment:C1", "nothing"), read: "0123456789abcdef" },
      judged("comment-review:R2", "needs-change"),
    ];
    expect(readAsNothing(handFacts(feedback), READING, verdicts, [])).toEqual([
      { id: "thread:T1", to: "@kim", why: "> it asks for the docs to say how" },
    ]);
    expect(
      readAsNothing(handFacts(feedback), DEFAULT_RULINGS, verdicts, []),
    ).toEqual([]);
  });

  test("a merged or closed pull request has nothing unread", () => {
    expect([
      unreadIds(handFacts({ ...feedback, state: "merged" }), []),
      unreadIds(handFacts({ ...feedback, state: "closed" }), []),
    ]).toEqual([[], []]);
  });
});

describe("a stacked pull request whose base moved", () => {
  const stacked: Partial<PrFacts> = {
    baseRef: "robin/base",
    draft: true,
    behindBase: 2,
  };

  test("owes a rebase onto its base, named for the base's head, once that head is ahead of it", () => {
    const owed = owes(handFacts(stacked), DEFAULT_RULINGS, [], []);
    if (owed.kind !== "owed") throw new Error("nothing was owed");
    expect(owed.debts).toEqual([
      {
        owes: "rebase",
        to: "robin/base",
        id: `behind:${"c".repeat(40)}`,
        why: "its base robin/base moved 2 commits ahead of it",
      },
    ]);
  });

  test("owes nothing while its base has not moved or how far is unknown, and a pull request on the default branch owes no rebase for being behind", () => {
    expect([
      owes(handFacts({ ...stacked, behindBase: 0 }), DEFAULT_RULINGS, [], [])
        .kind,
      owes(handFacts({ ...stacked, behindBase: null }), DEFAULT_RULINGS, [], [])
        .kind,
      owes(handFacts({ behindBase: 4 }), DEFAULT_RULINGS, [], []).kind,
    ]).toEqual(["nothing", "nothing", "nothing"]);
  });

  test("a stacked pull request that conflicts owes the one rebase for its conflict", () => {
    expect(
      ids(
        owes(
          handFacts({ ...stacked, mergeable: "CONFLICTING" }),
          DEFAULT_RULINGS,
          [],
          [],
        ),
      ),
    ).toEqual([`conflict:${"c".repeat(40)}`]);
  });

  test("a base whose default branch is unknown is not counted as stacked", () => {
    expect(
      owes(
        handFacts({ ...stacked, defaultBranch: null }),
        DEFAULT_RULINGS,
        [],
        [],
      ).kind,
    ).toBe("nothing");
  });
});

describe("a pull request that waits for work upstream owes its tender nothing until that ends", () => {
  const owing: Partial<PrFacts> = {
    ...unapproved,
    mergeable: "CONFLICTING",
    reviews: [reviewed("R2", person("kim"), "CHANGES_REQUESTED", HEAD)],
  };
  const waitingFor = (block: Block, reason: Reason): PrRecord => ({
    ...EMPTY,
    blocked: {
      ...NOT_BLOCKED,
      blocks: [setOf(block, [reason])],
      unmet: [block],
    },
  });
  const byHand: Reason = { kind: "hand", by: "t-fixer", at: 1 };
  const ticket: Block = { kind: "ticket", ticket: "GAR-12" };

  test("a ticket it waits for sets its rebase and fixes aside, standing, and says why", () => {
    const found = owedFindings(
      handFacts(owing),
      DEFAULT_RULINGS,
      waitingFor(ticket, byHand),
      0,
    );
    expect([found.owed, found.standing]).toEqual([
      { kind: "nothing", why: waitingWhy([ticket]), followUps: [] },
      [`conflict:${"c".repeat(40)}`, "change:R2"],
    ]);
  });

  test("a pull request it waits for pauses it too, but an arrow the merge train drew does not, nor a block kept from before reasons were, nor one already met", () => {
    const pr: Block = { kind: "pr", pr: 41 };
    const train: Reason = { kind: "train", by: "t-fixer", at: 1, steps: [] };
    const earlier: Reason = { kind: "earlier", by: "t-fixer", at: 1 };
    const met: PrRecord = {
      ...waitingFor(pr, byHand),
      blocked: { ...waitingFor(pr, byHand).blocked!, unmet: [] },
    };
    expect(
      [
        waitingFor(pr, byHand),
        waitingFor(pr, train),
        waitingFor(pr, earlier),
        met,
      ].map(
        (record) =>
          owedFindings(handFacts(owing), DEFAULT_RULINGS, record, 0).owed.kind,
      ),
    ).toEqual(["nothing", "owed", "owed", "owed"]);
  });

  test("a wait excuses its tender for a while only: once it is older than that, what stands is owed again and the wait reads expired", () => {
    const record = waitingFor(ticket, byHand);
    const late = byHand.at + WAIT_LASTS_MS;
    expect([
      owedFindings(handFacts(owing), DEFAULT_RULINGS, record, late - 1).owed
        .kind,
      expiredOf(record, late - 1),
      owedFindings(handFacts(owing), DEFAULT_RULINGS, record, late).owed.kind,
      expiredOf(record, late),
    ]).toEqual(["nothing", [], "owed", [ticket]]);
  });

  test("a time it waits until sets them aside up to that time and no longer, however long ago it was set, and never reads expired", () => {
    const at = byHand.at + 2 * WAIT_LASTS_MS;
    const record = waitingFor({ kind: "until", at }, byHand);
    const kindAt = (now: number): string =>
      owedFindings(handFacts(owing), DEFAULT_RULINGS, record, now).owed.kind;
    expect([
      kindAt(0),
      kindAt(at - 1),
      kindAt(at),
      expiredOf(record, at),
    ]).toEqual(["nothing", "nothing", "owed", []]);
  });

  test("with nothing upstream it owes as before", () => {
    expect(
      owedFindings(handFacts(owing), DEFAULT_RULINGS, EMPTY, 0).owed,
    ).toEqual(owes(handFacts(owing), DEFAULT_RULINGS, [], []));
  });
});

import { describe, expect, test } from "bun:test";

import {
  bot,
  handFacts,
  HEAD,
  OLD_HEAD,
  person,
  reviewed,
  TEND,
} from "../github/fixtures";
import type { Author, Dismissal, PrFacts } from "../github/facts";
import { NONE } from "./asked";
import { plan, type Attempt, type Evidence, type Plan } from "./outvoted-plan";
import { EMPTY, NOT_BLOCKED, setOf } from "./record";
import { DEFAULT_RULINGS } from "./rulings";

const NOW = Date.parse("2026-01-05T10:00:00Z");

const wren = person("wren");
const ana = person("ana");
const lee = person("lee");

const dismissed = (review: string, by: Author | null): Dismissal => ({
  review,
  by,
  was: "CHANGES_REQUESTED",
  byPush: false,
});

const asked = reviewed("R0", wren, "CHANGES_REQUESTED", OLD_HEAD);
const askedDismissed = reviewed("R0", wren, "DISMISSED", OLD_HEAD);
const approvals = [
  reviewed("R1", ana, "APPROVED", HEAD),
  reviewed("R2", lee, "APPROVED", HEAD),
];

const pending = (changes: Partial<PrFacts>): PrFacts =>
  handFacts({
    decision: "CHANGES_REQUESTED",
    mergeQueue: true,
    reviews: [asked, ...approvals],
    ...changes,
  });

const byTend = (changes: Partial<PrFacts>): PrFacts =>
  handFacts({
    mergeQueue: true,
    reviews: [askedDismissed, ...approvals],
    dismissals: [dismissed("R0", person(TEND))],
    ...changes,
  });

const OURS: readonly Attempt[] = [{ review: "R0", head: HEAD, at: 1 }];

const evidence = (facts: PrFacts, more: Partial<Evidence>): Evidence => ({
  facts,
  record: EMPTY,
  riding: "free",
  attempts: [],
  rulings: DEFAULT_RULINGS,
  tender: true,
  asked: NONE,
  now: NOW,
  own: [],
  ...more,
});

const kindOf = (shown: Plan): string =>
  shown.kind === "wait" ? `wait ${shown.on}` : shown.kind;

describe("the one decision of what the watch does by itself", () => {
  test("a change request two approvals of the head outvote is dismissed at the head, and with Tend's own matching attempt it lands", () => {
    const first = plan(evidence(pending({}), {}));
    expect(
      first.kind === "dismiss" ? [first.review.id, first.head] : first,
    ).toEqual(["R0", HEAD]);
    expect(plan(evidence(byTend({}), { attempts: OURS }))).toEqual({
      kind: "land",
      head: HEAD,
      how: "queue",
    });
  });

  test("a dismissal Tend cannot prove its own grants nothing: no attempt, an attempt at another head, an unknown or a bot's dismissal", () => {
    const shown = [
      plan(evidence(byTend({}), {})),
      plan(
        evidence(byTend({}), {
          attempts: [{ review: "R0", head: OLD_HEAD, at: 1 }],
        }),
      ),
      plan(
        evidence(byTend({}), {
          attempts: [{ review: "R9", head: HEAD, at: 1 }],
        }),
      ),
      plan(evidence(byTend({ dismissals: [dismissed("R0", null)] }), {})),
      plan(
        evidence(
          byTend({ dismissals: [dismissed("R0", bot("merge-bot"))] }),
          {},
        ),
      ),
    ];
    expect(shown.map(kindOf)).toEqual(["none", "none", "none", "none", "none"]);
  });

  test("Tend's own matching attempt grants nothing when the dismissal GitHub shows was made by another bot, by nobody GitHub names, or by an app", () => {
    const shown = [bot("other-bot"), null, bot("deploy-app")].map((by) =>
      plan(
        evidence(byTend({ dismissals: [dismissed("R0", by)] }), {
          attempts: OURS,
        }),
      ),
    );
    expect(shown.map(kindOf)).toEqual(["none", "none", "none"]);
  });

  test("nothing is Tend's when a person dismissed it, one approval cannot outvote it, another change request stands, or GitHub still holds it after the dismissal", () => {
    const shown = [
      plan(
        evidence(byTend({ dismissals: [dismissed("R0", person("bob"))] }), {}),
      ),
      plan(evidence(pending({ reviews: [asked, approvals[0]!] }), {})),
      plan(
        evidence(
          pending({
            reviews: [
              asked,
              ...approvals,
              reviewed("R3", person("max"), "CHANGES_REQUESTED", HEAD),
            ],
          }),
          {},
        ),
      ),
      plan(
        evidence(byTend({ decision: "CHANGES_REQUESTED" }), { attempts: OURS }),
      ),
    ];
    expect(shown.map(kindOf)).toEqual(["none", "none", "none", "none"]);
  });

  test("nothing is Tend's on a pull request it does not tend, nor one closed, merged or queued", () => {
    const shown = [
      plan(evidence(pending({}), { tender: false })),
      plan(evidence(pending({ state: "closed" }), {})),
      plan(evidence(pending({ state: "merged" }), {})),
      plan(evidence(pending({ queuePosition: 1 }), {})),
    ];
    expect(shown.map(kindOf)).toEqual(["none", "none", "none", "none"]);
  });

  test("a train the person decides on, or a train that does not read, waits", () => {
    expect([
      plan(evidence(pending({}), { riding: "waitsForPerson" })),
      plan(evidence(byTend({}), { riding: "unread", attempts: OURS })),
    ]).toEqual([
      {
        kind: "wait",
        on: "train",
        why: "#7 rides a merge train, and the person decides when it merges on the train",
      },
      {
        kind: "wait",
        on: "train",
        why: "a merge train Tend keeps does not read, so Tend cannot tell whether the person decides when #7 merges",
      },
    ]);
  });

  test("a wait open at the head waits", () => {
    const ticket = { kind: "ticket" as const, ticket: "ENG-1" };
    const record = {
      ...EMPTY,
      blocked: {
        ...NOT_BLOCKED,
        blocks: [setOf(ticket, [{ kind: "hand", by: "person", at: 1 }])],
        unmet: [ticket],
      },
    };
    expect(kindOf(plan(evidence(pending({}), { record })))).toBe("wait blocks");
  });

  test("a draft, red or running CI, a conflict or an ADR label waits, never acts", () => {
    const shown = [
      pending({ draft: true }),
      pending({ ci: "red" }),
      pending({ ci: "running" }),
      pending({ mergeable: "CONFLICTING" }),
      pending({ labels: ["adr"] }),
    ].map((facts) => kindOf(plan(evidence(facts, {}))));
    expect(shown).toEqual([
      "wait gates",
      "wait gates",
      "wait gates",
      "wait gates",
      "wait gates",
    ]);
  });

  test("it lands by the queue, else the auto-merge method, else the one method the repository allows; with several or none known it waits for the tender", () => {
    const howOf = (changes: Partial<PrFacts>): Plan =>
      plan(
        evidence(byTend({ mergeQueue: false, ...changes }), { attempts: OURS }),
      );
    expect([
      howOf({ mergeQueue: true, mergeMethods: null }),
      howOf({ autoMergeMethod: "REBASE", mergeMethods: ["SQUASH", "REBASE"] }),
      howOf({ mergeMethods: ["MERGE"] }),
    ]).toEqual([
      { kind: "land", head: HEAD, how: "queue" },
      { kind: "land", head: HEAD, how: "rebase" },
      { kind: "land", head: HEAD, how: "merge" },
    ]);
    expect([
      howOf({ mergeMethods: null }),
      howOf({ mergeMethods: ["SQUASH", "MERGE"] }),
      howOf({ mergeMethods: [] }),
    ]).toEqual([
      {
        kind: "wait",
        on: "method",
        why: "GitHub did not say which merge methods the repository allows",
      },
      {
        kind: "wait",
        on: "method",
        why: "the repository allows squash, merge, and no auto-merge says which",
      },
      {
        kind: "wait",
        on: "method",
        why: "GitHub says the repository allows no merge method",
      },
    ]);
  });

  test("no merge method known holds the dismissal too, so nothing is dismissed that Tend could not then land", () => {
    expect(
      plan(evidence(pending({ mergeQueue: false, mergeMethods: null }), {}))
        .kind,
    ).toBe("wait");
  });
});

describe("the outvote rule the pr settings choose", () => {
  const STRICT = {
    ...DEFAULT_RULINGS,
    reviewBot: "lint-owl[bot]",
    reviewBotOutvotes: false,
    protectedReviewers: ["Wren"],
    dismissalListsFindings: true,
  };
  const owl = reviewed("R3", bot("lint-owl"), "APPROVED", HEAD);

  test("CodeRabbit counts alongside a human, never as a substitute for one", () => {
    const rabbit = reviewed("R1", bot("coderabbitai[bot]"), "APPROVED", HEAD);
    const other = reviewed("R2", bot("ci-bot"), "APPROVED", HEAD);
    const human = approvals[1]!;
    const decision = (...votes: readonly (typeof human)[]) =>
      kindOf(
        plan(
          evidence(pending({ reviews: [asked, ...votes] }), {
            rulings: { ...DEFAULT_RULINGS, reviewBot: "coderabbitai" },
          }),
        ),
      );
    expect([
      decision(rabbit, human),
      decision(...approvals),
      decision(rabbit, other),
      decision(human),
      decision(rabbit),
      decision(other, human),
    ]).toEqual(["dismiss", "dismiss", "none", "none", "none", "none"]);
  });

  test("by default one person and the review bot outvote a change request; with the bot's approval not counted they do not", () => {
    const withBot = pending({ reviews: [asked, approvals[0]!, owl] });
    expect([
      kindOf(
        plan(
          evidence(withBot, {
            rulings: { ...DEFAULT_RULINGS, reviewBot: "lint-owl[bot]" },
          }),
        ),
      ),
      kindOf(
        plan(
          evidence(withBot, {
            rulings: {
              ...DEFAULT_RULINGS,
              reviewBot: "lint-owl[bot]",
              reviewBotOutvotes: false,
            },
          }),
        ),
      ),
    ]).toEqual(["dismiss", "none"]);
  });

  test("a protected reviewer's change request is never Tend's to dismiss, however many approvals stand, while another reviewer's still is", () => {
    const other = reviewed(
      "R0",
      person("finch"),
      "CHANGES_REQUESTED",
      OLD_HEAD,
    );
    expect([
      kindOf(plan(evidence(pending({}), { rulings: STRICT }))),
      kindOf(
        plan(
          evidence(pending({ reviews: [other, ...approvals] }), {
            rulings: STRICT,
          }),
        ),
      ),
    ]).toEqual(["none", "dismiss"]);
  });

  test("once Tend dismissed a change request it asks that reviewer again before it lands, and lands once they were asked", () => {
    const strict = { ...STRICT, protectedReviewers: [] };
    const asking = plan(
      evidence(byTend({}), { attempts: OURS, rulings: strict }),
    );
    const askedNow = plan(
      evidence(byTend({}), {
        attempts: OURS,
        rulings: strict,
        asked: { asked: [{ login: "wren", reviews: ["R0"] }], refused: [] },
      }),
    );
    expect([asking, askedNow]).toEqual([
      {
        kind: "wait",
        on: "asks",
        why: "Tend asks @wren to review #7 again before it lands",
      },
      { kind: "land", head: HEAD, how: "queue" },
    ]);
  });
});

describe("a reviewer's hold", () => {
  test("the watch dismisses nothing and lands nothing while a reviewer holds the head", () => {
    const hold = {
      id: "C1",
      by: person("max"),
      association: "MEMBER" as const,
      body: `<!-- review:held head=${HEAD} -->`,
      at: new Date(NOW - 3_600_000).toISOString(),
      edited: null,
    };
    const rulings = { ...DEFAULT_RULINGS, holdMarker: "review:held" };
    expect([
      kindOf(plan(evidence(pending({ comments: [hold] }), { rulings }))),
      kindOf(
        plan(
          evidence(byTend({ comments: [hold] }), { rulings, attempts: OURS }),
        ),
      ),
    ]).toEqual(["wait gates", "wait gates"]);
  });
});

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
import type { Author, Comment, Dismissal, PrFacts } from "../github/facts";
import {
  draftBlocks,
  gates,
  landBlocks,
  landingOf,
  type GateName,
} from "./gates";
import pr from "./index";
import { DEFAULT_RULINGS } from "./rulings";

const NOW = Date.parse("2026-01-05T10:00:00Z");

const shut = (facts: PrFacts): readonly GateName[] =>
  gates(facts, DEFAULT_RULINGS, NOW)
    .gates.filter((one) => !one.passes)
    .map((one) => one.gate);

const whyOf = (facts: PrFacts, name: GateName): string =>
  gates(facts, DEFAULT_RULINGS, NOW).gates.find((one) => one.gate === name)
    ?.why ?? "no such gate";

const dismissed = (review: string, by: Author | null): Dismissal => ({
  review,
  by,
  was: "CHANGES_REQUESTED",
  byPush: false,
});

const kim = person("kim");

const ana = person("ana");

describe("whether a pull request may land", () => {
  test("an approved, green, clean, ready pull request on the default branch lands, every gate saying why", () => {
    const report = gates(handFacts({}), DEFAULT_RULINGS, NOW);
    expect(report.lands).toBe(true);
    expect(report.gates.map((one) => one.gate)).toEqual([
      "readWhole",
      "approved",
      "changesAnswered",
      "ciGreen",
      "noConflict",
      "ready",
      "unstacked",
      "notAdr",
      "notHeld",
    ]);
    expect(report.gates.every((one) => one.why !== "")).toBe(true);
  });

  test("the land gate counts an approval only at the pull request's head", () => {
    const facts = handFacts({
      reviews: [reviewed("R1", ana, "APPROVED", OLD_HEAD)],
    });
    expect(shut(facts)).toEqual(["approved"]);
    expect(whyOf(facts, "approved")).toBe(
      "its approval is of an older head: a person must approve the head",
    );
  });

  test("an approval from someone with no standing in the repository does not open the land gate", () => {
    const facts = handFacts({
      reviews: [
        { ...reviewed("R1", ana, "APPROVED", HEAD), association: "OTHER" },
      ],
    });
    expect(shut(facts)).toEqual(["approved"]);
    expect(whyOf(facts, "approved")).toBe(
      "no person with a say in this repository has approved it",
    );
    const both = handFacts({
      reviews: [
        { ...reviewed("R1", ana, "APPROVED", HEAD), association: "OTHER" },
        {
          ...reviewed("R2", kim, "APPROVED", HEAD),
          association: "COLLABORATOR",
        },
      ],
    });
    expect(shut(both)).toEqual([]);
  });

  test("a change request blocks until its reviewer approves later", () => {
    expect(
      shut(
        handFacts({
          reviews: [
            reviewed("R1", ana, "APPROVED", HEAD),
            reviewed("R2", kim, "CHANGES_REQUESTED", OLD_HEAD),
          ],
        }),
      ),
    ).toEqual(["changesAnswered"]);
    expect(
      shut(
        handFacts({
          reviews: [
            reviewed("R2", kim, "CHANGES_REQUESTED", OLD_HEAD),
            reviewed("R3", person("KIM"), "APPROVED", HEAD),
          ],
        }),
      ),
    ).toEqual([]);
  });

  test("an approval after a change request answers it for good, though a push dismissed that approval", () => {
    const reviews = [
      reviewed("R1", kim, "CHANGES_REQUESTED", OLD_HEAD),
      reviewed("R2", kim, "DISMISSED", OLD_HEAD),
      reviewed("R3", ana, "APPROVED", HEAD),
    ];
    const pushed = handFacts({
      reviews,
      dismissals: [{ review: "R2", by: ana, was: "APPROVED", byPush: true }],
    });
    expect(shut(pushed)).toEqual([]);
    const withdrawn = handFacts({
      reviews,
      dismissals: [{ review: "R2", by: kim, was: "APPROVED", byPush: false }],
    });
    expect(shut(withdrawn)).toEqual(["changesAnswered"]);
  });

  test("a change request blocks until a person dismisses it", () => {
    const reviews = [
      reviewed("R1", ana, "APPROVED", HEAD),
      reviewed("R2", kim, "DISMISSED", OLD_HEAD),
    ];
    expect(
      shut(
        handFacts({ reviews, dismissals: [dismissed("R2", person("lee"))] }),
      ),
    ).toEqual([]);
  });

  test("a new commit never clears a change request", () => {
    const facts = handFacts({
      reviews: [
        reviewed("R2", kim, "CHANGES_REQUESTED", OLD_HEAD),
        reviewed("R1", ana, "APPROVED", HEAD),
      ],
    });
    expect(facts.head).not.toBe(OLD_HEAD);
    expect(shut(facts)).toEqual(["changesAnswered"]);
    expect(whyOf(facts, "changesAnswered")).toBe(
      "@kim requested changes: it stands until they approve or a person dismisses it",
    );
  });

  test("an approval Tend's own login wrote does not satisfy the land gate, whatever case or [bot] suffix GitHub shows", () => {
    expect(
      [person(TEND), person("Tend-Agent"), bot(`${TEND}[bot]`)].map((by) =>
        shut(handFacts({ reviews: [reviewed("R1", by, "APPROVED", HEAD)] })),
      ),
    ).toEqual([["approved"], ["approved"], ["approved"]]);
  });

  test("a dismissal Tend's own login made does not clear a change request, told by the dismissal event's actor", () => {
    const reviews = [
      reviewed("R1", ana, "APPROVED", HEAD),
      reviewed("R2", kim, "DISMISSED", OLD_HEAD),
    ];
    expect(
      [person(TEND), person("TEND-AGENT[bot]"), bot("merge-bot"), null].map(
        (by) => shut(handFacts({ reviews, dismissals: [dismissed("R2", by)] })),
      ),
    ).toEqual([
      ["changesAnswered"],
      ["changesAnswered"],
      ["changesAnswered"],
      ["changesAnswered"],
    ]);
  });

  test("a shared-login dismissal offers confirmation while unknown and bot actors cannot be confirmed", () => {
    const reviews = [
      reviewed("R1", ana, "APPROVED", HEAD),
      reviewed("R2", kim, "DISMISSED", OLD_HEAD),
    ];
    const why = (by: Author | null): string =>
      whyOf(
        handFacts({ reviews, dismissals: [dismissed("R2", by)] }),
        "changesAnswered",
      );
    expect([why(person(TEND)), why(bot("merge-bot")), why(null)]).toEqual([
      `@kim's change request was dismissed as @${TEND}, the login Tend also uses. If you dismissed it or authorized it, confirm the dismissal on the PR card. Otherwise it stands until @kim approves`,
      "@kim's change request was dismissed by the bot @merge-bot, not a person, so it stands until @kim approves",
      "GitHub does not say who dismissed @kim's change request, so it stands until @kim approves",
    ]);
    expect(why(person("lee"))).toBe("no change request stands");
    const unknown = handFacts({
      tend: null,
      reviews,
      dismissals: [dismissed("R2", person("lee"))],
    });
    expect(whyOf(unknown, "changesAnswered")).toContain(
      "GitHub did not identify Tend's login",
    );
  });

  test("a change request never dismissed and one dismissed as Tend each say their own way out", () => {
    const reviews = [
      reviewed("R1", ana, "APPROVED", HEAD),
      reviewed("R2", kim, "DISMISSED", OLD_HEAD),
      reviewed("R3", person("lee"), "CHANGES_REQUESTED", OLD_HEAD),
    ];
    expect(
      whyOf(
        handFacts({ reviews, dismissals: [dismissed("R2", person(TEND))] }),
        "changesAnswered",
      ),
    ).toBe(
      `@lee requested changes: it stands until they approve or a person dismisses it; @kim's change request was dismissed as @${TEND}, the login Tend also uses. If you dismissed it or authorized it, confirm the dismissal on the PR card. Otherwise it stands until @kim approves`,
    );
  });

  test("Tend's hand is told only by the login GitHub names as Tend's: a reviewer who is not that login counts", () => {
    expect(
      shut(
        handFacts({
          tend: "another-agent",
          reviews: [reviewed("R1", person(TEND), "APPROVED", HEAD)],
        }),
      ),
    ).toEqual([]);
  });

  test("without Tend's login from GitHub, or with reviews cut short, no approval counts and the gate stays shut", () => {
    expect(shut(handFacts({ tend: null }))).toEqual(["readWhole", "approved"]);
    expect(shut(handFacts({ whole: false }))).toEqual(["readWhole"]);
  });

  test("the author's own approval and a bot's approval do not count", () => {
    expect(
      shut(
        handFacts({
          reviews: [reviewed("R1", person("robin"), "APPROVED", HEAD)],
        }),
      ),
    ).toEqual(["approved"]);
    expect(
      shut(
        handFacts({
          reviews: [reviewed("R1", bot("merge-bot"), "APPROVED", HEAD)],
        }),
      ),
    ).toEqual(["approved"]);
  });

  test("red or running CI, a conflict or an unknown merge state, and a draft each shut their own gate", () => {
    expect(shut(handFacts({ ci: "red" }))).toEqual(["ciGreen"]);
    expect(shut(handFacts({ ci: "running" }))).toEqual(["ciGreen"]);
    expect(shut(handFacts({ ci: null }))).toEqual(["ciGreen"]);
    expect(shut(handFacts({ mergeable: "CONFLICTING" }))).toEqual([
      "noConflict",
    ]);
    expect(shut(handFacts({ mergeable: "UNKNOWN" }))).toEqual(["noConflict"]);
    expect(shut(handFacts({ draft: true }))).toEqual(["ready"]);
  });

  test("a stacked draft stays a draft: a pull request whose base is not the default branch does not land", () => {
    const facts = handFacts({ draft: true, baseRef: "robin/base" });
    expect(shut(facts)).toEqual(["ready", "unstacked"]);
    expect(whyOf(facts, "unstacked")).toBe(
      "it is stacked on robin/base: it stays a draft until its base is main",
    );
    expect(shut(handFacts({ defaultBranch: null }))).toEqual(["unstacked"]);
  });

  test("the ADR gate holds a pull request with the ADR label until the person consents", () => {
    const facts = handFacts({ labels: ["adr"] });
    expect(shut(facts)).toEqual(["notAdr"]);
    expect(whyOf(facts, "notAdr")).toBe(
      "it has the adr label: an ADR lands only with the person's consent, by their own merge or by picking Merge it on its build-and-land ask so Tend merges it",
    );
  });

  test("capitalization cannot bypass consent for the configured ADR label, and an empty setting turns it off", () => {
    const facts = handFacts({ labels: ["ADR", "Decision"] });
    const lands = (adrLabel: string) =>
      gates(facts, { ...DEFAULT_RULINGS, adrLabel }, NOW).lands;
    expect([
      lands("adr"),
      lands("dEcIsIoN"),
      lands("decide"),
      lands(""),
    ]).toEqual([false, false, true, true]);
  });
});

describe("pr.merge says which holds no one's word lifts", () => {
  test("a change request GitHub still shows holds it, a review still asked holds nothing, and the person's consent waives only the ADR gate", () => {
    const says = pr.tools.merge.says;
    expect(says).toContain(
      "a change request GitHub still shows holds it, the person's press included; a review still asked of someone holds nothing",
    );
    expect(says).toContain(
      "An ADR lands only with the person's consent, by their own press or by adr true once the person picks Merge it on build-and-land's ask. That consent waives nothing else. Nobody else can set adr true, and nobody's word that the person agreed counts; every other merge passes adr false and expectedTender null.",
    );
    expect(says).not.toContain("Merge this ADR");
    expect(pr.tools.merge.input).toHaveProperty("adr", "boolean");
  });
});

describe("holds GitHub shows that no reading of the reviews may lift", () => {
  const lenient = { ...DEFAULT_RULINGS, landNeedsApproval: false };

  const shutUnder = (
    facts: PrFacts,
    rulings: typeof DEFAULT_RULINGS,
  ): readonly GateName[] =>
    gates(facts, rulings, NOW)
      .gates.filter((one) => !one.passes)
      .map((one) => one.gate);

  test("GitHub's changes-requested decision holds the land even when no review Tend can read explains it, and an approval does not lift it", () => {
    const facts = handFacts({ decision: "CHANGES_REQUESTED" });
    expect(shut(facts)).toEqual(["changesAnswered"]);
    expect(whyOf(facts, "changesAnswered")).toBe(
      "GitHub still says changes are requested, though no change request Tend can read explains it: it stands until the reviewer who asked approves on GitHub or a person dismisses that review",
    );
    expect(shutUnder(facts, lenient)).toEqual(["changesAnswered"]);
    expect(landingOf(facts, DEFAULT_RULINGS, NOW)).toEqual({
      kind: "decision",
      why: whyOf(facts, "changesAnswered"),
    });
  });

  test("GitHub's review-required decision holds the land past the approvals Tend counts at the head, and the rulings cannot lift it", () => {
    const one = handFacts({ decision: "REVIEW_REQUIRED" });
    expect(shut(one)).toEqual(["approved"]);
    expect(whyOf(one, "approved")).toBe(
      "GitHub still requires more approving reviews at the head before it merges: Tend sees 1 there, by @ana",
    );
    expect(landingOf(one, DEFAULT_RULINGS, NOW)).toBeNull();
    expect(
      landBlocks(one, DEFAULT_RULINGS, true, NOW).map((gate) => gate.gate),
    ).toEqual(["approved"]);
    const none = handFacts({ decision: "REVIEW_REQUIRED", reviews: [] });
    expect(shutUnder(none, lenient)).toEqual(["approved"]);
    expect(
      gates(none, lenient, NOW).gates.find((gate) => gate.gate === "approved")
        ?.why,
    ).toBe(
      "GitHub still requires more approving reviews at the head before it merges: Tend sees none there",
    );
    expect(whyOf(none, "approved")).toBe(
      "no one but its author and Tend has approved it",
    );
    expect(shut(handFacts({ decision: "APPROVED" }))).toEqual([]);
  });

  test("a change request Tend can read keeps its own words when GitHub's decision agrees", () => {
    const facts = handFacts({
      decision: "CHANGES_REQUESTED",
      reviews: [
        reviewed("R1", ana, "APPROVED", HEAD),
        reviewed("R2", kim, "CHANGES_REQUESTED", OLD_HEAD),
      ],
    });
    expect(whyOf(facts, "changesAnswered")).toBe(
      "@kim requested changes: it stands until they approve or a person dismisses it",
    );
  });

  test("a review still asked of a named person holds nothing, as on GitHub: an approved head lands, and an unapproved one waits only on its approval", () => {
    const facts = handFacts({ requestedReviewers: ["kim"] });
    expect(shut(facts)).toEqual([]);
    expect(landingOf(facts, DEFAULT_RULINGS, NOW)).toEqual({ kind: "lands" });
    const unapproved = handFacts({
      reviews: [],
      requestedReviewers: ["kim", "lee"],
    });
    expect(shut(unapproved)).toEqual(["approved"]);
    expect(whyOf(unapproved, "approved")).toBe(
      "no one but its author and Tend has approved it",
    );
    expect(shutUnder(unapproved, lenient)).toEqual([]);
  });

  test("names who holds it by login beside the words: each change request that stands and each person a review is still asked of", () => {
    const facts = handFacts({
      decision: "CHANGES_REQUESTED",
      reviews: [
        reviewed("R1", ana, "APPROVED", HEAD),
        reviewed("R2", kim, "CHANGES_REQUESTED", OLD_HEAD),
        reviewed("R3", kim, "CHANGES_REQUESTED", HEAD),
      ],
      requestedReviewers: ["lee", "merge-bot[bot]", TEND],
    });
    expect(gates(facts, DEFAULT_RULINGS, NOW).reviewers).toEqual({
      changes: ["kim"],
      waiting: ["lee"],
    });
    expect(gates(handFacts({}), DEFAULT_RULINGS, NOW).reviewers).toEqual({
      changes: [],
      waiting: [],
    });
    expect(
      gates(handFacts({ decision: "CHANGES_REQUESTED" }), DEFAULT_RULINGS, NOW)
        .reviewers,
    ).toEqual({ changes: [], waiting: [] });
  });

  test("a review asked of a bot, of Tend's own login or of the author holds nothing here", () => {
    expect(
      shut(
        handFacts({
          requestedReviewers: ["merge-bot[bot]", TEND.toUpperCase(), "robin"],
        }),
      ),
    ).toEqual([]);
  });

  test("the person's press waives only the ADR gate: GitHub's decision still holds", () => {
    const facts = handFacts({
      labels: ["adr"],
      decision: "CHANGES_REQUESTED",
      requestedReviewers: ["kim"],
    });
    expect(
      landBlocks(facts, DEFAULT_RULINGS, true, NOW).map((one) => one.gate),
    ).toEqual(["changesAnswered"]);
    expect(
      landBlocks(facts, DEFAULT_RULINGS, false, NOW).map((one) => one.gate),
    ).toEqual(["changesAnswered", "notAdr"]);
    expect(
      landBlocks(handFacts({ labels: ["adr"] }), DEFAULT_RULINGS, true, NOW),
    ).toEqual([]);
  });

  test("an ADR leaves draft like any other pull request: only its CI and its stack keep it one", () => {
    const adr = { labels: ["adr"], draft: true };
    expect(draftBlocks(handFacts(adr), DEFAULT_RULINGS)).toEqual([]);
    expect(
      draftBlocks(
        handFacts({ ...adr, ci: "red", baseRef: "below" }),
        DEFAULT_RULINGS,
      ).map((one) => one.gate),
    ).toEqual(["ciGreen", "unstacked"]);
  });
});

describe("a change request on an older head that two approvals of the head outvote, in the ordinary gates", () => {
  const lee = person("lee");
  const REVIEW_BOT = { ...DEFAULT_RULINGS, reviewBot: "coderabbitai" };
  const stale = reviewed("R0", kim, "CHANGES_REQUESTED", OLD_HEAD);
  const staleDismissed = reviewed("R2", kim, "DISMISSED", OLD_HEAD);
  const byTend = [dismissed("R2", person(TEND))];
  const shutWith = (
    facts: PrFacts,
    rulings: typeof DEFAULT_RULINGS,
  ): readonly GateName[] =>
    gates(facts, rulings, NOW)
      .gates.filter((one) => !one.passes)
      .map((one) => one.gate);
  const why = (facts: PrFacts, rulings: typeof DEFAULT_RULINGS): string =>
    gates(facts, rulings, NOW).gates.find(
      (one) => one.gate === "changesAnswered",
    )?.why ?? "no such gate";
  const TEND_WORDS = `@kim's change request was dismissed as @${TEND}, the login Tend also uses. If you dismissed it or authorized it, confirm the dismissal on the PR card. Otherwise it stands until @kim approves`;

  test("a reviewer who requested changes again at the head is never offered for dismissal", () => {
    const shown = handFacts({
      decision: "CHANGES_REQUESTED",
      reviews: [
        stale,
        reviewed("R1", ana, "APPROVED", HEAD),
        reviewed("R3", lee, "APPROVED", HEAD),
        reviewed("R4", kim, "CHANGES_REQUESTED", HEAD),
      ],
    });
    expect(shutWith(shown, DEFAULT_RULINGS)).toEqual(["changesAnswered"]);
    expect(why(shown, DEFAULT_RULINGS)).toBe(
      "@kim requested changes: it stands until they approve or a person dismisses it",
    );
  });

  test("it still stands, and the gate only adds that pr's watch may dismiss it by itself", () => {
    const shown = handFacts({
      decision: "CHANGES_REQUESTED",
      reviews: [
        stale,
        reviewed("R1", ana, "APPROVED", HEAD),
        reviewed("R3", lee, "APPROVED", HEAD),
      ],
    });
    expect([
      shutWith(shown, DEFAULT_RULINGS),
      gates(shown, DEFAULT_RULINGS, NOW).reviewers.changes,
    ]).toEqual([["changesAnswered"], ["kim"]]);
    expect(why(shown, DEFAULT_RULINGS)).toBe(
      `@kim requested changes: it stands until they approve or a person dismisses it; @kim asked on an older head, and 2 approvals stand on ${HEAD.slice(0, 7)}, by @ana, @lee: pr's watch may dismiss that change request and land the pull request by itself while nothing else holds it`,
    );
  });

  test("the review bot pr.botAsk names counts toward the two in those words, its [bot] suffix and case aside", () => {
    const shown = handFacts({
      decision: "CHANGES_REQUESTED",
      reviews: [
        stale,
        reviewed("R1", ana, "APPROVED", HEAD),
        reviewed("R3", bot("CodeRabbitAI[bot]"), "APPROVED", HEAD),
      ],
    });
    expect(why(shown, REVIEW_BOT)).toContain("2 approvals stand on");
    expect(why(shown, DEFAULT_RULINGS)).toBe(
      "@kim requested changes: it stands until they approve or a person dismisses it",
    );
  });

  test("the stricter settings say so in the gate: the bot's approval left out, a protected reviewer's request left to them, and a dismissal that lists findings and asks again", () => {
    const withBot = handFacts({
      decision: "CHANGES_REQUESTED",
      reviews: [
        stale,
        reviewed("R1", ana, "APPROVED", HEAD),
        reviewed("R3", bot("coderabbitai"), "APPROVED", HEAD),
      ],
    });
    const people = handFacts({
      decision: "CHANGES_REQUESTED",
      reviews: [
        stale,
        reviewed("R1", ana, "APPROVED", HEAD),
        reviewed("R3", lee, "APPROVED", HEAD),
      ],
    });
    expect([
      why(withBot, { ...REVIEW_BOT, reviewBotOutvotes: false }),
      why(people, { ...DEFAULT_RULINGS, protectedReviewers: ["KIM"] }),
      why(people, { ...DEFAULT_RULINGS, dismissalListsFindings: true }),
    ]).toEqual([
      "@kim requested changes: it stands until they approve or a person dismisses it",
      "@kim requested changes: it stands until they approve or a person dismisses it",
      `@kim requested changes: it stands until they approve or a person dismisses it; @kim asked on an older head, and 2 approvals stand on ${HEAD.slice(0, 7)}, by @ana, @lee: pr's watch may dismiss that change request, listing each reviewer's findings with the commits pushed since, ask @kim to review again, and land the pull request once nothing else holds it`,
    ]);
  });

  test("Tend's own dismissal of it never opens the ordinary gate, whoever calls pr.merge", () => {
    const after = handFacts({
      reviews: [
        staleDismissed,
        reviewed("R1", ana, "APPROVED", HEAD),
        reviewed("R3", lee, "APPROVED", HEAD),
      ],
      dismissals: byTend,
    });
    expect([
      shutWith(after, DEFAULT_RULINGS),
      why(after, DEFAULT_RULINGS),
      landBlocks(after, DEFAULT_RULINGS, true, NOW).map((one) => one.gate),
    ]).toEqual([["changesAnswered"], TEND_WORDS, ["changesAnswered"]]);
  });

  test("a person's dismissal of it opens the gate", () => {
    const facts = handFacts({
      reviews: [
        staleDismissed,
        reviewed("R1", ana, "APPROVED", HEAD),
        reviewed("R3", lee, "APPROVED", HEAD),
      ],
      dismissals: [dismissed("R2", person("bob"))],
    });
    expect(gates(facts, DEFAULT_RULINGS, NOW).lands).toBe(true);
  });
});

describe("a reviewer's hold on the head", () => {
  const HOLDING = {
    ...DEFAULT_RULINGS,
    holdMarker: "review:held",
    holdHours: 24,
  };
  const HOUR = 3_600_000;
  const hoursAgo = (hours: number): string =>
    new Date(NOW - hours * HOUR).toISOString();
  const note = (body: string, changes: Partial<Comment>): Comment => ({
    id: "C1",
    by: kim,
    association: "MEMBER",
    body,
    at: hoursAgo(1),
    edited: null,
    ...changes,
  });
  const held = (head: string, changes: Partial<Comment>): Comment =>
    note(
      `<!-- review:held head=${head} -->\nHolding for my own look.`,
      changes,
    );
  const shutBy = (
    comments: readonly Comment[],
    rulings = HOLDING,
  ): readonly GateName[] =>
    gates(handFacts({ comments }), rulings, NOW)
      .gates.filter((one) => !one.passes)
      .map((one) => one.gate);

  test("a member's hold at the head shuts the gate, named in its why, and lets it land once the hold's hours have passed", () => {
    const facts = handFacts({ comments: [held(HEAD, {})] });
    expect(
      gates(facts, HOLDING, NOW).gates.find((one) => one.gate === "notHeld"),
    ).toEqual({
      gate: "notHeld",
      passes: false,
      why: `@kim holds the head for a review of their own: it waits until the hold ends or ${new Date(NOW + 23 * HOUR).toISOString()}, 24 hours after the hold was last written`,
    });
    expect([
      shutBy([held(HEAD, { at: hoursAgo(25) })]),
      shutBy([held(HEAD.slice(0, 7), {})]),
    ]).toEqual([[], ["notHeld"]]);
  });

  test("the hold counts from its last edit, so a hold written again on the same comment starts its hours again", () => {
    expect(
      shutBy([held(HEAD, { at: hoursAgo(30), edited: hoursAgo(2) })]),
    ).toEqual(["notHeld"]);
  });

  test("nothing holds it when the rulings name no marker, the hold is done, it holds an older head, or it is written by the author, a bot or someone outside the repository", () => {
    const shown = [
      shutBy([held(HEAD, {})], DEFAULT_RULINGS),
      shutBy([note(`<!-- review:held-done head=${HEAD} -->`, {})]),
      shutBy([held(OLD_HEAD, {})]),
      shutBy([held(HEAD, { by: person("robin") })]),
      shutBy([held(HEAD, { by: bot("review-bot") })]),
      shutBy([held(HEAD, { association: "OTHER" })]),
    ];
    expect(shown).toEqual([[], [], [], [], [], []]);
  });

  test("the person's own merge waives the hold; Tend's own does not", () => {
    const facts = handFacts({ comments: [held(HEAD, {})] });
    expect([
      landBlocks(facts, HOLDING, true, NOW),
      landBlocks(facts, HOLDING, false, NOW).map((one) => one.gate),
    ]).toEqual([[], ["notHeld"]]);
  });
});

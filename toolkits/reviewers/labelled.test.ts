import { describe, expect, test } from "bun:test";

import { questionsOf, type Answer, type Json, type Tend } from "tend";
import type { Garden } from "tend/testing";

import { RegionId } from "../../packages/protocol/src/index";
import { drive, ends, startOf, TEND } from "../github/fixtures";
import { GROUPS } from "./board";
import reviewers, {
  adrWhy,
  AUTO_REVIEW,
  CLEAR_LETTER,
  LOOK_MS,
  NOT_WANTED,
  TAKE_MS,
  waitLetter,
  waitsWords,
  WATCH,
} from "./index";
import {
  asksForChanges,
  deskRows,
  headOf,
  idOf,
  KIM,
  leave,
  lettersTo,
  LINK,
  LOOKED,
  opened,
  passing,
  planted,
  plantedOn,
  plantedWith,
  refusal,
  REPOSITORY,
  reviewerOn,
  reviewsSent,
  settingsFor,
  shownAtWith,
  shownWith,
  type Shown,
} from "./fixtures";
import { BACK_TO_REVIEWED } from "./words";

type Fields = { readonly [field: string]: Json };

const labelled = (label: string): Fields => ({
  labels: { nodes: [{ name: label }] },
});

const ADR = labelled("adr");

const UNASKED: Fields = { reviewRequests: { nodes: [] } };

const ours = (
  g: Garden,
  ...given: readonly (readonly [state: string, version: number])[]
): Fields => ({
  reviews: startOf(
    given.map(([state, version], at) => ({
      id: `R-ours-${at}`,
      author: { __typename: "User", login: TEND },
      authorAssociation: "MEMBER",
      state,
      submittedAt: `2026-01-04T0${at + 1}:00:00Z`,
      body: "",
      commit: { oid: headOf(g, 7, version) },
    })),
  ),
});

const seven = (version: number, ...facts: readonly Fields[]): Shown =>
  facts.reduce<Shown>(
    (shown, more) => shownWith(shown, more),
    opened(7, version, KIM),
  );

const open = (as: Tend): number => {
  const read = as.openAsks();
  return read.kind === "asks" ? read.asks.length : -1;
};

const cards = (g: Garden, tendy: string) =>
  g.record().asks.filter((one) => one.from === tendy);

const labelsOf = (card: ReturnType<typeof cards>[number]) =>
  questionsOf(card)[0]!.options.map((one) => one.label);

const MINE = "I review it";

const FINDING = "Fix it.\nsrc/kettle.ts:1 boils dry.";

// Our change request stands at an older head than the labelled pull request shows.
const heldIn = (g: Garden): Shown =>
  seven(2, ADR, UNASKED, ours(g, ["CHANGES_REQUESTED", 1]));

const holding = async () => {
  const planting = planted(true);
  const held = heldIn(planting.g);
  await planting.look([held]);
  return { ...planting, held, lead: idOf(planting.head) };
};

// Tend stops once, right before or right after that act of a look.
const stopping = (
  g: Garden,
  act: "trouble" | "withdraw",
  when: "before" | "after",
): void => {
  const stop = { due: true };
  const stopped = async (acted: () => Promise<Answer>): Promise<Answer> => {
    if (!stop.due) return acted();
    stop.due = false;
    if (when === "after") await acted();
    throw new Error("Tend stopped");
  };
  const look = reviewers.listens.find((one) => String(one.id) === "look")!;
  const then: typeof look.then = (tend, seen) =>
    look.then(
      act === "trouble"
        ? { ...tend, trouble: (card) => stopped(() => tend.trouble(card)) }
        : {
            ...tend,
            withdraw: (ask, why) => stopped(() => tend.withdraw(ask, why)),
          },
      seen,
    );
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...reviewers,
      listens: reviewers.listens.map((one) =>
        one === look ? { ...one, then } : one,
      ),
    },
  });
};

describe("a pull request its label leaves to the person tells them that it waits", () => {
  test("its Reviewer asked for changes, it was labelled and pushed to since: one card says what holds it, however often Tend looks", async () => {
    const { g, head, look, lookStarting, starts } = planted(true);
    await lookStarting([seven(1)], [seven(1)]);
    await asksForChanges(g, g.tendOf(starts()[0]!.tendy), FINDING);
    expect(reviewsSent(g).map(([event]) => event)).toEqual(["REQUEST_CHANGES"]);
    const held = seven(2, ADR, UNASKED, ours(g, ["CHANGES_REQUESTED", 1]));
    await look([held]);
    await look([held]);
    const all = cards(g, idOf(head));
    expect(all).toHaveLength(1);
    expect(all[0]!.context.split("\n\n")).toEqual([
      LINK,
      "“PR 7” (#7) waits on your review.",
      "Your change request holds it.",
      "Tend leaves it to you: it carries the label adr, which marks a decision record.",
    ]);
    expect(labelsOf(all[0]!)).toEqual([MINE]);
    expect([open(head), starts().length, reviewsSent(g).length]).toEqual([
      1, 1, 1,
    ]);
  });

  test("two that wait at once keep a card each", async () => {
    const { head, look, g } = planted(true);
    const both = [seven(1, ADR), shownWith(opened(8, 1, KIM), ADR)];
    await look(both);
    await look(both);
    expect([open(head), cards(g, idOf(head)).length]).toEqual([2, 2]);
  });

  test("asked for a review with none of theirs standing, the card does not say they hold it", async () => {
    const { g, head, look, starts } = planted(true);
    await look([seven(1, ADR)]);
    const [card] = cards(g, idOf(head));
    expect(card!.context).toContain("waits on your review");
    expect(card!.context).not.toContain("holds it");
    expect(starts()).toEqual([]);
  });

  test("with no review of theirs and no request to them, it stays out and asks nobody", async () => {
    const { g, head, look, starts } = planted(true);
    await look([seven(1, ADR, UNASKED, { reviewDecision: "REVIEW_REQUIRED" })]);
    expect([cards(g, idOf(head)), starts()]).toEqual([[], []]);
  });

  test("a review just posted at this head, which GitHub does not list yet, raises none", async () => {
    const { g, head, look, lookStarting, starts } = planted(true);
    await lookStarting([seven(1)], [seven(1)]);
    await asksForChanges(g, g.tendOf(starts()[0]!.tendy), FINDING);
    await look([seven(1, ADR)]);
    expect(cards(g, idOf(head))).toEqual([]);
  });

  test("a Reviewer reading it when the label comes is told once to wait, and is not resumed while the label stays", async () => {
    const { g, look, reviewer } = await reviewerOn();
    await look([seven(1, ADR)]);
    await look([seven(1, ADR)]);
    await look([seven(1, ADR, UNASKED)]);
    expect(lettersTo(g, reviewer)).toEqual([waitLetter(adrWhy("adr"))]);
    await look([seven(1)]);
    expect(lettersTo(g, reviewer)).toEqual([
      waitLetter(adrWhy("adr")),
      CLEAR_LETTER,
    ]);
  });

  const over: readonly (readonly [string, (g: Garden) => readonly Shown[]])[] =
    [
      [
        "the label is gone and another reviewer is asked",
        (g) => [seven(2, UNASKED, ours(g, ["CHANGES_REQUESTED", 2]))],
      ],
      [
        "they approved it",
        (g) => [
          seven(
            2,
            ADR,
            UNASKED,
            ours(g, ["CHANGES_REQUESTED", 1], ["APPROVED", 2]),
          ),
        ],
      ],
      [
        "their change request is dismissed",
        (g) => [seven(2, ADR, UNASKED, ours(g, ["DISMISSED", 1]))],
      ],
      [
        "it is a draft again",
        (g) => [
          seven(2, ADR, UNASKED, ours(g, ["CHANGES_REQUESTED", 1]), {
            isDraft: true,
          }),
        ],
      ],
      ["it is closed", () => []],
    ];
  for (const [when, shown] of over)
    test(`the card closes once ${when}`, async () => {
      const { g, head, look } = await holding();
      expect(open(head)).toBe(1);
      await look(shown(g));
      expect([open(head), cards(g, idOf(head)).length]).toEqual([0, 1]);
    });

  test("the label gone with their change request still standing, the card closes and Tend reviews it as any other", async () => {
    const { g, head, lookStarting, starts } = await holding();
    const free = seven(2, UNASKED, ours(g, ["CHANGES_REQUESTED", 1]));
    await lookStarting([free], [free]);
    expect([open(head), starts().length]).toEqual([0, 1]);
  });

  test("a card nobody answered comes back when a draft is ready again at the same head", async () => {
    const { g, head, look, held } = await holding();
    await look([shownWith(held, { isDraft: true })]);
    await look([held]);
    expect([open(head), cards(g, idOf(head)).length]).toEqual([1, 2]);
  });

  test("with Auto Review turned off the card closes, and the garden's row says why, with no press that starts a review", async () => {
    const { g, head, look } = plantedOn(true, "reviewers.desk");
    await look([seven(1, ADR)]);
    expect(open(head)).toBe(1);
    g.choose(AUTO_REVIEW, "off");
    await look([seven(1, ADR)]);
    expect(open(head)).toBe(0);
    expect(
      (await deskRows(g, head)).map(({ group, word, press }) => [
        group,
        word,
        press,
      ]),
    ).toEqual([
      [
        GROUPS.notStarted,
        "It carries the label adr, so Tend leaves its review to you.",
        null,
      ],
    ]);
  });

  test("with Watch turned off the card closes, though GitHub could not be reached since Auto Review went off", async () => {
    for (const off of [[WATCH], [AUTO_REVIEW, WATCH]]) {
      const { g, head } = await holding();
      for (const setting of off) {
        expect(open(head)).toBe(1);
        g.choose(setting, setting === AUTO_REVIEW ? "off" : false);
        await passing(g, LOOK_MS);
      }
      expect(open(head)).toBe(0);
    }
  });

  test("a look whose repository folder git is slow to name leaves the card alone, and choosing no repository closes it", async () => {
    const { g, head, lead, look, held } = await holding();
    const args = ["-C", "/source", "remote", "get-url", "origin"];
    g.choose("repository", "/source");
    g.world.processes.scriptOnce("git", args, { kind: "runs" });
    await drive(g, g.advance(LOOK_MS), 500, 19_500);
    expect([open(head), cards(g, lead).length]).toEqual([1, 1]);
    g.world.processes.scriptArgs("git", args, ends(0, REPOSITORY));
    await look([held]);
    expect([open(head), cards(g, lead).length]).toEqual([1, 1]);
    g.choose("repository", "");
    await passing(g, LOOK_MS);
    expect(open(head)).toBe(0);
  });

  test("a round took the author's ask in a comment and never ended: labelled and pushed to since, it still waits on them", async () => {
    const { head, look, lookStarting, starts } = planted(true);
    const asked = seven(1, UNASKED, {
      comments: {
        nodes: [
          {
            id: "C-again",
            author: KIM,
            body: `@${TEND} please re-review`,
            createdAt: "2026-01-04T09:00:00Z",
          },
        ],
      },
    });
    await look([seven(1, UNASKED)]);
    await lookStarting([asked], [asked]);
    expect(starts()).toHaveLength(1);
    await look([
      seven(2, UNASKED, ADR, { comments: asked.facts["comments"]! }),
    ]);
    expect(open(head)).toBe(1);
  });

  test("a Reviewer of a newer head whose pull request went back to a reviewed one, labelled and asked again, is not sent there", async () => {
    const { g, head, look, lookStarting, reviewer, as } = await reviewerOn();
    await asksForChanges(g, as, FINDING);
    const second = seven(2, ours(g, ["CHANGES_REQUESTED", 1]));
    await lookStarting([second], [second]);
    const letters = lettersTo(g, reviewer).length;
    const back = { ...ADR, ...ours(g, ["CHANGES_REQUESTED", 1]) };
    shownAtWith(g, 1, back);
    const left = await leave(g, as, 2, "approve", "Fine.");
    expect(refusal(left)).toBe(`invalid: ${waitsWords(BACK_TO_REVIEWED)}`);
    await look([seven(1, back)]);
    expect([
      open(head),
      lettersTo(g, reviewer).length,
      reviewsSent(g).length,
    ]).toEqual([1, letters, 1]);
  });

  test("a start press drawn before its label counted starts nothing", async () => {
    const { g, head, look } = plantedOn(false, "reviewers.desk");
    await look([seven(1, labelled("decision"))]);
    await g.advance(LOOKED);
    g.choose("pr.adrLabel", "decision");
    const pressed = await g.pressOn(idOf(head), {
      region: RegionId.spelled("pulls"),
      at: 0,
      label: "Start its review",
      tool: "reviewers.start",
      input: { pullRequest: LINK },
    });
    expect(refusal(pressed)).toBe(`invalid: ${NOT_WANTED}`);
  });

  test("a request the label overtakes before its review starts, starts none", async () => {
    const { g, head, starts, detailed } = plantedOn(true, "reviewers.desk");
    detailed(seven(1));
    await g.advance(LOOKED);
    const pressed = await g.pressOn(idOf(head), {
      region: RegionId.spelled("manual"),
      at: 0,
      label: "Review PR",
      tool: "reviewers.request",
      input: { pr: "#7" },
    });
    for (let read = 0; read < 2; read += 1) detailed(seven(1, ADR));
    await g.advance(TAKE_MS);
    await g.acted();
    expect([refusal(pressed), starts()]).toEqual(["done", []] as never);
  });

  test("the person's own request is refused with the label's reason, and starts nothing", async () => {
    const { g, head, starts, detailed } = plantedOn(true, "reviewers.desk");
    detailed(seven(1, ADR));
    await g.advance(LOOKED);
    const pressed = await g.pressOn(idOf(head), {
      region: RegionId.spelled("manual"),
      at: 0,
      label: "Review PR",
      tool: "reviewers.request",
      input: { pr: "#7" },
    });
    expect([refusal(pressed), starts()]).toEqual([
      `invalid: ${adrWhy("adr")}`,
      [],
    ] as never);
  });
});

describe("once the person answered that card", () => {
  test("they are asked again only at a new head, or once asked after their next review", async () => {
    const { g, head, look, held, starts, lead } = await holding();
    const answer = () => g.answer(cards(g, lead).at(-1)!.id, MINE);
    expect((await answer()).kind).toBe("done");
    await look([held]);
    expect(cards(g, lead)).toHaveLength(1);
    const reviewed = ours(
      g,
      ["CHANGES_REQUESTED", 1],
      ["CHANGES_REQUESTED", 2],
    );
    await look([seven(2, ADR, UNASKED, reviewed)]);
    expect([open(head), cards(g, lead).length]).toEqual([0, 1]);
    await look([seven(2, ADR, reviewed)]);
    expect(cards(g, lead)).toHaveLength(2);
    await answer();
    await look([seven(3, ADR, UNASKED, reviewed)]);
    expect([cards(g, lead).length, starts()]).toEqual([3, []]);
  });

  test("a comment of theirs is no verdict: their change request still holds it, and they are not asked twice at that head", async () => {
    const { g, head, look, lead } = await holding();
    const commented = seven(
      2,
      ADR,
      UNASKED,
      ours(g, ["CHANGES_REQUESTED", 1], ["COMMENTED", 2]),
    );
    await look([commented]);
    expect([open(head), cards(g, lead).length]).toEqual([1, 1]);
    expect(cards(g, lead)[0]!.context).toContain("holds it");
    await g.answer(cards(g, lead)[0]!.id, MINE);
    await look([commented]);
    expect([open(head), cards(g, lead).length]).toEqual([0, 1]);
  });

  test("a push while the card is open asks at the new head, and leaves no card for the old one", async () => {
    const { g, head, look, lead } = await holding();
    await look([seven(3, ADR, UNASKED, ours(g, ["CHANGES_REQUESTED", 1]))]);
    expect([open(head), cards(g, lead).length]).toEqual([1, 2]);
  });

  test("what was kept of it goes with the pull request", async () => {
    const { g, look, lead } = await holding();
    await g.answer(cards(g, lead)[0]!.id, MINE);
    const kept = async () =>
      (await g.keys("reviewers")).filter((key) => key.includes("#7"));
    expect(await kept()).not.toEqual([]);
    await look([]);
    expect(await kept()).toEqual([]);
  });
});

describe("Tend stopping in the middle of a look never silences a head", () => {
  for (const when of ["before", "after"] as const)
    test(`stopped right ${when} the card is raised, one card is open after the next look, and its answer stands`, async () => {
      const { g, head, look } = planted(true);
      stopping(g, "trouble", when);
      const held = heldIn(g);
      await look([held]);
      await look([held]);
      expect(open(head)).toBe(1);
      await g.answer(cards(g, idOf(head)).at(-1)!.id, MINE);
      await look([held]);
      expect([open(head), cards(g, idOf(head)).length]).toEqual([0, 1]);
    });

  test("stopped right after the card is closed, it comes back when the head waits again", async () => {
    const { g, head, look, held } = await holding();
    stopping(g, "withdraw", "after");
    await look([shownWith(held, { isDraft: true })]);
    expect(open(head)).toBe(0);
    await look([held]);
    expect(open(head)).toBe(1);
  });
});

describe("the label is the pull request toolkit's ruling", () => {
  test("another label chosen there leaves its pull requests to the person, and adr marks nothing", async () => {
    const { g, head, look, lookStarting, starts } = planted(true);
    g.choose("pr.adrLabel", "decision");
    await look([seven(1, labelled("Decision"))]);
    expect(cards(g, idOf(head))[0]!.context).toContain(
      "it carries the label decision",
    );
    expect(starts()).toEqual([]);
    await lookStarting([seven(1, ADR)], [seven(1, ADR)]);
    expect([open(head), starts().length]).toEqual([0, 1]);
  });

  test("the garden's own choice counts, not the one above it", async () => {
    const { g, head, look, starts } = plantedWith(
      true,
      "board.garden",
      settingsFor((_garden, id, now) => {
        const value = id === "pr.adrLabel" ? "decision" : now;
        return { here: value, now: value };
      }),
    );
    await look([seven(1, labelled("decision"))]);
    expect([cards(g, idOf(head)).length, starts()]).toEqual([1, []]);
  });

  test("a Reviewer reading when that label comes posts nothing", async () => {
    const { g, as } = await reviewerOn();
    g.choose("pr.adrLabel", "decision");
    shownAtWith(g, 1, labelled("decision"));
    expect(refusal(await leave(g, as, 1, "approve", "Fine."))).toBe(
      `invalid: ${waitsWords(adrWhy("decision"))}`,
    );
    expect(reviewsSent(g)).toEqual([]);
  });

  test("an empty one marks none, so Tend reviews every pull request by itself", async () => {
    const { g, head, lookStarting, starts } = planted(true);
    g.choose("pr.adrLabel", "");
    await lookStarting([seven(1, ADR)], [seven(1, ADR)]);
    expect([cards(g, idOf(head)), starts().length]).toEqual([[], 1]);
  });
});

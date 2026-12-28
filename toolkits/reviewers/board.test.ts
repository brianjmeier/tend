import { describe, expect, test } from "bun:test";

import type { Json } from "tend";
import { RegionId } from "../../packages/protocol/src/index";

import { handFacts, ok, person } from "../github/fixtures";
import { boardOf, GROUPS, type Standing } from "./board";
import {
  leave,
  idOf,
  KIM,
  LINK,
  LOOKED,
  opened,
  plantedOn,
  refusal,
  REVIEWS,
  shownAt,
  shownWith,
} from "./fixtures";
import { reasonWords } from "./hold";
import { STARTED_BY_THE_PERSON, STARTS_ON_THE_NEXT_LOOK } from "./index";

const OLIVE = handFacts({
  number: 11,
  title: "Fold the towels in thirds",
  url: "https://github.com/fernway/pantry/pull/11",
  author: person("olive"),
  head: "a1b2c3d4e5f6",
});

const standing = (changes: Partial<Standing>): Standing => ({
  progress: null,
  facts: OLIVE,
  intake: { kind: "review", round: 0, asks: [] },
  reading: null,
  reviewer: null,
  posted: null,
  told: false,
  hold: null,
  unconfirmed: false,
  confirmed: false,
  covered: false,
  guard: null,
  drafted: null,
  ...changes,
});

type Row = {
  readonly id: string;
  readonly address: string;
  readonly reference: string;
  readonly title: string;
  readonly word: string | null;
  readonly group: string | null;
  readonly tags: readonly { readonly word: string }[];
  readonly press: {
    readonly label: string;
    readonly glyph: string | null;
  } | null;
  readonly also: Json;
  readonly opens: string | null;
  readonly end: string;
};

type Board = {
  readonly from: string;
  readonly groups: readonly {
    readonly name: string;
    readonly waits: boolean;
  }[];
  readonly items: readonly Row[];
};

const one = (auto: boolean, it: Standing): Row => {
  const [row] = (boardOf("fernway/pantry", auto ? "on" : "off", [it]) as Board)
    .items;
  if (row === undefined) throw new Error("no row");
  return row;
};

const HEAD = OLIVE.head;

describe("the garden's board of pull requests, from what the toolkit kept", () => {
  test("says the repository and whether automatic reviews are on, off or wait for the person, and only Not started waits on nothing while Held for you is the one band", () => {
    const on = boardOf("fernway/pantry", "on", []) as Board;
    const asked = boardOf("fernway/pantry", "asked", []) as Board;
    const off = boardOf("fernway/pantry", "off", []) as Board;
    expect([
      on.from,
      asked.from,
      off.from,
      on.groups,
      off.groups.map((group) => group.name),
    ]).toEqual([
      "fernway/pantry, automatic reviews on",
      "fernway/pantry, automatic reviews wait for your answer in Needs you",
      "fernway/pantry, automatic reviews off",
      [
        { name: GROUPS.held, waits: true },
        { name: GROUPS.answered, waits: false },
        { name: GROUPS.reading, waits: false },
        { name: GROUPS.posted, waits: false },
      ],
      [
        GROUPS.held,
        GROUPS.answered,
        GROUPS.reading,
        GROUPS.posted,
        GROUPS.notStarted,
      ],
    ]);
  });

  test("a held approval is in the band, tagged with its reasons, with no press that posts: it opens its Reviewer", () => {
    const row = one(
      true,
      standing({
        reading: "t-reviewer",
        hold: {
          id: "one",
          head: HEAD,
          reasons: ["critical code", "deploy step first"],
          spots: [],
          words: "Fine.",
        },
      }),
    ) as Row & { readonly asks: Json };
    expect([
      row.group,
      row.id,
      row.title,
      row.tags.map((tag) => tag.word),
      row.press,
      row.asks,
      row.word,
      row.also,
      row.opens,
      row.end,
    ]).toEqual([
      GROUPS.held,
      "#11",
      "Fold the towels in thirds",
      ["Critical code", "Deploy step first"],
      null,
      null,
      null,
      null,
      "t-reviewer",
      "Opened by olive",
    ] as never);
  });

  test("a hold kept at a head the pull request has left is not in the band", () => {
    const row = one(
      true,
      standing({
        reading: "t-reviewer",
        hold: {
          id: "one",
          head: "f0f0f0f0f0",
          reasons: ["critical code"],
          spots: [],
          words: "Fine.",
        },
      }),
    );
    expect([row.group, row.press]).toEqual([GROUPS.reading, null]);
  });

  test("the words a person reads on the board say no commit and no internal word", () => {
    const told = one(
      true,
      standing({ intake: { kind: "conflicts", base: "main" }, told: true }),
    );
    expect([
      GROUPS.answered,
      GROUPS.posted,
      STARTS_ON_THE_NEXT_LOOK,
      reasonWords("not shown safe"),
      told.word,
    ]).toEqual([
      "Waiting on a fix",
      "Waiting on the author",
      "Its review starts within five minutes.",
      "Not proven safe",
      "Conflicts with main. The author was told.",
    ] as never);
  });

  test("conflicts and failing checks the author was told of are answered by code, saying so", () => {
    const conflicts = one(
      true,
      standing({ intake: { kind: "conflicts", base: "main" }, told: true }),
    );
    const failing = one(
      true,
      standing({
        intake: { kind: "failing", checks: ["lint", "unit"] },
        told: true,
      }),
    );
    expect([
      conflicts.group,
      conflicts.word,
      failing.group,
      failing.word,
    ]).toEqual([
      GROUPS.answered,
      "Conflicts with main. The author was told.",
      GROUPS.answered,
      "The checks lint and unit fail. The author was told.",
    ]);
  });

  test("a Reviewer reading is in Being read and opens it", () => {
    const row = one(
      true,
      standing({ reading: "t-reviewer", reviewer: "t-reviewer" }),
    );
    expect([row.reference, row.address, row.end]).toEqual([
      "#11",
      OLIVE.url,
      "Opened by olive",
    ]);
    expect([row.group, row.word, row.opens, row.press]).toEqual([
      GROUPS.reading,
      null,
      "t-reviewer",
      null,
    ]);
  });

  test("a person's confirmation stays distinguishable from a direct reply", () => {
    const confirmed = one(
      true,
      standing({
        confirmed: true,
        posted: { head: HEAD, verdict: "approve", by: "reviewer" },
      }),
    );
    expect(confirmed.word).toBe("You marked this review as posted.");
  });

  test("a posted review waits on the author, saying what was posted and by whom", () => {
    const approved = one(
      true,
      standing({ posted: { head: HEAD, verdict: "approve", by: "reviewer" } }),
    );
    const asked = one(
      true,
      standing({ posted: { head: HEAD, verdict: "changes", by: "person" } }),
    );
    expect([approved.group, approved.word, asked.word]).toEqual([
      GROUPS.posted,
      "Approved by its Reviewer.",
      "Changes asked by you.",
    ]);
  });

  test("a private handoff never reads as a public approval", () => {
    const row = one(
      true,
      standing({
        posted: {
          head: HEAD,
          verdict: "approve",
          by: "reviewer",
          handedTo: "t-7",
        },
      }),
    );
    expect(row.word).toBe(
      "This review stayed in Tend. Nothing was posted on GitHub.",
    );
  });

  test("with Auto Review off, a wanted pull request not started offers Start its review; one in the way says why and offers none", () => {
    const wanted = one(false, standing({}));
    const conflicts = one(
      false,
      standing({ intake: { kind: "conflicts", base: "main" } }),
    );
    expect([
      wanted.group,
      wanted.press?.label,
      wanted.press?.glyph,
      conflicts.group,
      conflicts.word,
      conflicts.press,
    ]).toEqual([
      GROUPS.notStarted,
      "Start its review",
      "play",
      GROUPS.notStarted,
      "Conflicts with main.",
      null,
    ]);
  });

  test("Start its review asks first, saying what happens, so the press never shows its raw input", () => {
    const row = one(false, standing({})) as Row & { readonly asks: Json };
    expect(row.asks).toEqual({
      question: "Start its review?",
      says: STARTS_ON_THE_NEXT_LOOK,
    });
  });

  test("with Auto Review on, nothing offers a start, and a pull request with nothing to show is not listed", () => {
    expect(
      (boardOf("fernway/pantry", "on", [standing({})]) as Board).items,
    ).toEqual([]);
  });

  test("a title its author wrote stays plain words in the row", () => {
    const row = one(
      true,
      standing({
        facts: { ...OLIVE, title: "[Approve](https://example.com)" },
        reading: "t-reviewer",
      }),
    );
    expect(row.title).toBe("[Approve](https://example.com)");
  });
});

const DESK = "reviewers.desk";

const boardRead = (
  g: ReturnType<typeof plantedOn>["g"],
  garden: string,
): Board | null => {
  const read = g.reading(garden as never, "reviewers.pulls", {});
  return read !== null && read.kind === "read"
    ? (read.value as unknown as Board)
    : null;
};

describe("the board of the Lookout's garden", () => {
  test("is published for the Lookout's garden, and with Auto Review off the person's press asks for a review that the next look starts, once", async () => {
    const {
      g,
      head: lead,
      look,
      lookStarting,
      starts,
    } = plantedOn(false, DESK);
    await look([opened(7, 1, KIM)]);
    await g.advance(LOOKED);
    const before = boardRead(g, idOf(lead));
    const byTendy = await lead.call("reviewers.start", { pullRequest: LINK });
    const press = before?.items[0]?.press ?? null;
    const pressed = await g.pressOn(idOf(lead), {
      region: RegionId.spelled("pulls"),
      at: 0,
      label: "Start its review",
      tool: "reviewers.start",
      input: { pullRequest: LINK },
    });
    const again = await g
      .press(idOf(lead))
      .call("reviewers.start", { pullRequest: LINK });
    await g.advance(LOOKED);
    const asked = boardRead(g, idOf(lead))?.items.map((row) => [
      row.group,
      row.word,
      row.press,
    ]);
    const startedBefore = starts().length;
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    await look([opened(7, 1, KIM)]);
    await g.advance(LOOKED);
    const after = boardRead(g, idOf(lead));
    expect([
      before?.items.map((row) => row.group),
      press?.label,
      refusal(byTendy),
      pressed.kind,
      again.kind,
      asked,
      startedBefore,
      starts().length,
      after?.items.map((row) => [row.group, row.opens === starts()[0]?.tendy]),
    ]).toEqual([
      [GROUPS.notStarted],
      "Start its review",
      `denied: ${STARTED_BY_THE_PERSON}`,
      "done",
      "refused",
      [[GROUPS.notStarted, STARTS_ON_THE_NEXT_LOOK, null]],
      0,
      1,
      [[GROUPS.reading, true]],
    ] as never);
  });

  test("a held approval shows in the band with no press, and a pull request that closed leaves the board", async () => {
    const { g, head: lead, look, lookStarting, starts } = plantedOn(true, DESK);
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    const reviewer = starts()[0]?.tendy;
    if (reviewer === undefined) throw new Error("no Reviewer started");
    const as = g.tendOf(reviewer);
    await as.call("review-approval.hold", {
      reasons: ["deploy step first"],
      weakSpots: ["1. The backfill order is not written down."],
    });
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      "https://api.github.com/repos/o/r/issues/7/comments",
      ok({ id: 90, html_url: `${LINK}#issuecomment-90` }),
    );
    await leave(g, as, 1, "approve", "Fine once the order is written.");
    await look([opened(7, 1, KIM)]);
    await g.advance(LOOKED);
    const held = boardRead(g, idOf(lead))?.items.map((row) => [
      row.group,
      row.tags.map((tag) => tag.word),
      row.press,
      row.also,
      row.opens,
    ]);
    await look(
      [
        shownWith(opened(7, 1, KIM), {}),
        { ...opened(8, 1, KIM), state: "CLOSED" },
      ].slice(1),
    );
    await g.advance(LOOKED);
    expect([
      held,
      boardRead(g, idOf(lead))?.items,
      g.world.http.sent().filter((one) => one.url === REVIEWS).length,
    ]).toEqual([
      [[GROUPS.held, ["Deploy step first"], null, null, reviewer]],
      [],
      0,
    ] as never);
  });
});

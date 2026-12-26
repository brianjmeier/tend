import { describe, expect, test } from "bun:test";

import {
  bot,
  handFacts as handed,
  HEAD,
  OLD_HEAD,
  person,
  reviewed,
  TEND,
} from "../github/fixtures";
import type { PrFacts } from "../github/facts";
import { dueOf, NONE, type Asked } from "./asking";
import { botLookAt, type Asks } from "./nudge";
import type { Names } from "./blocks";
import { EMPTY, NOT_BLOCKED, setOf, type Block, type PrRecord } from "./record";
import { DEFAULT_RULINGS } from "./rulings";
import { READY, waitsOf, type Looks } from "./waits";

const handFacts = (changes: Partial<PrFacts>): PrFacts =>
  handed({ checks: [], ...changes });

const NOW = Date.parse("2026-01-04T09:00:00Z");
const AFTER = 15 * 60_000;
const RABBIT = "coderabbitai[bot]";
const RESOLVE = "@coderabbitai resolve";
const NAMES: Names = (hand) => (hand === "person" ? "the person" : "Fern");

const blockedBy = (block: Block): PrRecord => ({
  ...EMPTY,
  blocked: {
    ...NOT_BLOCKED,
    blocks: [setOf(block, [{ kind: "hand", by: "tendy:t-fern", at: 1 }])],
    unmet: [block],
  },
});

const looking = (
  facts: PrFacts,
  asks: Asks | null,
  asked: Asked = NONE,
  resolve = "",
  record = EMPTY,
): Looks => ({
  bot: botLookAt(facts, record, RABBIT, asks, NOW, AFTER, resolve),
  asked,
  own: [],
  tendsDraft: false,
});

const sentAt = (head: string, times: number): Asks => ({
  head,
  slots: Array.from({ length: times }, (_, at) => ({
    at: NOW - (times - at) * 20 * 60_000,
    sent: true,
    uncertain: null,
    limited: null,
  })),
});

const shorts = (
  facts: PrFacts,
  looks: Looks,
  record = EMPTY,
): readonly string[] =>
  waitsOf(facts, record, DEFAULT_RULINGS, looks, NOW, AFTER, NAMES).map(
    (one) => one.short,
  );

describe("what a pull request waits on, at its head", () => {
  test("a push after the bot approved waits on the bot first, with Tend asking, and never on approval before it", () => {
    const facts = handFacts({
      reviews: [
        reviewed("R1", person("ana"), "APPROVED", HEAD),
        reviewed("R2", bot(RABBIT), "APPROVED", OLD_HEAD),
      ],
    });
    const waits = waitsOf(
      facts,
      EMPTY,
      DEFAULT_RULINGS,
      looking(facts, null),
      NOW,
      AFTER,
      NAMES,
    );
    expect(waits[0]).toMatchObject({
      who: "tend",
      short: "Tend asks coderabbitai",
    });
    expect(waits[0]?.line).toContain("has not reviewed aaaaaaa");
  });

  test("once Tend asked, it says so and that no one else should ask", () => {
    const facts = handFacts({
      reviews: [reviewed("R1", person("ana"), "APPROVED", HEAD)],
    });
    const [first] = waitsOf(
      facts,
      EMPTY,
      DEFAULT_RULINGS,
      looking(facts, sentAt(HEAD, 1)),
      NOW,
      AFTER,
      NAMES,
    );
    expect(first).toMatchObject({
      who: "tend",
      short: "Tend asked coderabbitai",
    });
    expect(first?.then).toContain("Do not ask it yourself");
  });

  test("with its three asks used up, the bot that has not reviewed is the person's to unstick", () => {
    const facts = handFacts({});
    const [first] = waitsOf(
      facts,
      EMPTY,
      DEFAULT_RULINGS,
      looking(facts, sentAt(HEAD, 3)),
      NOW,
      AFTER,
      NAMES,
    );
    expect(first).toMatchObject({
      who: "you",
      tone: "waits",
      short: "coderabbitai stuck: yours",
    });
  });

  test("asks at an older head do not count at the new one", () => {
    const facts = handFacts({});
    expect(shorts(facts, looking(facts, sentAt(OLD_HEAD, 3)))[0]).toBe(
      "Tend asks coderabbitai",
    );
  });

  test("a bot that reviewed the head waits on nothing, so it is ready to merge", () => {
    const facts = handFacts({
      reviews: [
        reviewed("R1", person("ana"), "APPROVED", HEAD),
        reviewed("R2", bot(RABBIT), "APPROVED", HEAD),
      ],
    });
    expect(
      waitsOf(
        facts,
        EMPTY,
        DEFAULT_RULINGS,
        looking(facts, null),
        NOW,
        AFTER,
        NAMES,
      ),
    ).toEqual([READY]);
  });

  test("a person whose review is at an older head is requested again by Tend, then awaited once requested", () => {
    const before = handFacts({
      author: person(TEND),
      reviews: [
        reviewed("R1", person("ana"), "CHANGES_REQUESTED", OLD_HEAD),
        reviewed("R2", bot(RABBIT), "APPROVED", HEAD),
      ],
    });
    expect(
      waitsOf(
        before,
        EMPTY,
        DEFAULT_RULINGS,
        looking(before, null),
        NOW,
        AFTER,
        NAMES,
      )[0],
    ).toMatchObject({ who: "tend", short: "Tend re-requests ana" });
    const after = handFacts({
      requestedReviewers: ["ana"],
      reviews: before.reviews,
    });
    expect(
      waitsOf(
        after,
        EMPTY,
        DEFAULT_RULINGS,
        looking(after, null),
        NOW,
        AFTER,
        NAMES,
      )[0],
    ).toMatchObject({ who: "reviewer", short: "ana re-requested" });
  });

  test("a person asked for a review who has not given one is awaited", () => {
    const facts = handFacts({
      requestedReviewers: ["marco"],
      reviews: [reviewed("R2", bot(RABBIT), "APPROVED", HEAD)],
    });
    expect(shorts(facts, looking(facts, null))).toEqual(["marco requested"]);
  });

  test("once approved, a review still asked of someone holds nothing, so the pull request is ready to merge", () => {
    const facts = handFacts({
      requestedReviewers: ["marco"],
      reviews: [
        reviewed("R1", person("ana"), "APPROVED", HEAD),
        reviewed("R2", bot(RABBIT), "APPROVED", HEAD),
      ],
    });
    expect(
      waitsOf(
        facts,
        EMPTY,
        DEFAULT_RULINGS,
        looking(facts, null),
        NOW,
        AFTER,
        NAMES,
      ),
    ).toEqual([READY]);
  });

  test("the gates follow: red CI, a conflict, a draft", () => {
    const red = handFacts({
      ci: "red",
      reviews: [
        reviewed("R1", person("ana"), "APPROVED", HEAD),
        reviewed("R2", bot(RABBIT), "APPROVED", HEAD),
      ],
    });
    expect(shorts(red, looking(red, null))).toEqual(["CI red"]);
    const conflict = handFacts({
      mergeable: "CONFLICTING",
      reviews: red.reviews,
    });
    expect(shorts(conflict, looking(conflict, null))).toEqual([
      "conflicts with main",
    ]);
    const draft = handFacts({ draft: true, reviews: red.reviews });
    expect(shorts(draft, looking(draft, null))).toEqual(["draft"]);
  });

  test("a head a reviewer holds is that reviewer's to end, so it is said plainly and never in the tone that waits on the person", () => {
    const held = handFacts({
      comments: [
        {
          id: "C1",
          by: person("kim"),
          association: "MEMBER",
          body: `<!-- review:held head=${HEAD} -->`,
          at: new Date(NOW - 3_600_000).toISOString(),
          edited: null,
        },
      ],
      reviews: [
        reviewed("R1", person("ana"), "APPROVED", HEAD),
        reviewed("R2", bot(RABBIT), "APPROVED", HEAD),
      ],
    });
    expect(
      waitsOf(
        held,
        EMPTY,
        { ...DEFAULT_RULINGS, holdMarker: "review:held", holdHours: 24 },
        looking(held, null),
        NOW,
        AFTER,
        NAMES,
      ).map((one) => [one.who, one.short, one.tone]),
    ).toEqual([["reviewer", "held by a reviewer", "plain"]]);
  });

  test("a pull request in the merge queue waits only on the queue", () => {
    const facts = handFacts({
      queuePosition: 2,
      reviews: [
        reviewed("R1", person("ana"), "APPROVED", HEAD),
        reviewed("R2", bot(RABBIT), "APPROVED", HEAD),
      ],
    });
    expect(
      waitsOf(
        facts,
        EMPTY,
        DEFAULT_RULINGS,
        looking(facts, null),
        NOW,
        AFTER,
        NAMES,
      ),
    ).toEqual([
      expect.objectContaining({
        who: "queue",
        tone: "ok",
        short: "2nd in queue",
      }),
    ]);
  });

  test("what blocks it comes before everything, one wait for each", () => {
    const facts = handFacts({ ci: "red" });
    expect(
      waitsOf(
        facts,
        blockedBy({ kind: "pr", pr: 41 }),
        DEFAULT_RULINGS,
        looking(facts, null),
        NOW,
        AFTER,
        NAMES,
      )[0],
    ).toMatchObject({ who: "tend", short: "waits for #41" });
  });

  test("with no bot ask set, no bot wait is invented", () => {
    const facts = handFacts({});
    expect(
      shorts(facts, { bot: null, asked: NONE, own: [], tendsDraft: false }),
    ).toEqual(["ready to merge"]);
  });

  test("a wait under a minute says one minute", () => {
    const facts = handFacts({});
    const last: Asks = {
      head: HEAD,
      slots: [
        {
          at: NOW - 14 * 60_000 - 30_000,
          sent: true,
          uncertain: null,
          limited: null,
        },
      ],
    };
    expect(
      waitsOf(
        facts,
        EMPTY,
        DEFAULT_RULINGS,
        looking(facts, last),
        NOW,
        AFTER,
        NAMES,
      )[0]?.then,
    ).toContain("waits 1 more minute for");
  });

  test("an ask the bot answered with its review limit reached counts as none, and waits until the time the bot named", () => {
    const facts = handFacts({});
    const last: Asks = {
      head: HEAD,
      slots: [
        { at: NOW - 40 * 60_000, sent: true, uncertain: null, limited: null },
        {
          at: NOW - 20 * 60_000,
          sent: true,
          uncertain: null,
          limited: NOW + 21 * 60_000,
        },
      ],
    };
    const [first] = waitsOf(
      facts,
      EMPTY,
      DEFAULT_RULINGS,
      looking(facts, last),
      NOW,
      AFTER,
      NAMES,
    );
    expect([first?.short, first?.line, first?.then]).toEqual([
      "Tend asked coderabbitai",
      "coderabbitai has not reviewed aaaaaaa. Tend has spent 1 of its 3 asks at this head.",
      "It said its review limit was reached, so Tend asks it again in 21 more minutes. Do not ask it yourself.",
    ]);
  });

  test("a block stands in for ready", () => {
    const facts = handFacts({});
    expect(
      shorts(
        facts,
        { bot: null, asked: NONE, own: [], tendsDraft: false },
        blockedBy({ kind: "approvals", count: 9 }),
      ),
    ).toEqual(["needs 9 approvals"]);
  });

  test("every short is at most three words", () => {
    const facts = handFacts({
      ci: "running",
      requestedReviewers: ["marco"],
      reviews: [reviewed("R1", person("ana"), "APPROVED", OLD_HEAD)],
    });
    for (const one of waitsOf(
      facts,
      EMPTY,
      DEFAULT_RULINGS,
      looking(facts, sentAt(HEAD, 2)),
      NOW,
      AFTER,
      NAMES,
    ))
      expect(one.short.split(/\s+/).length).toBeLessThanOrEqual(3);
  });

  test("red CI comes before the bot Tend is still to ask, since nothing is asked while it is red", () => {
    const facts = handFacts({
      ci: "red",
      reviews: [reviewed("R1", person("ana"), "APPROVED", HEAD)],
    });
    expect(shorts(facts, looking(facts, null))).toEqual([
      "CI red",
      "Tend asks coderabbitai",
    ]);
  });

  test("right after Tend's third ask, the bot is still Tend's to wait on, not the person's", () => {
    const facts = handFacts({});
    const third: Asks = {
      head: HEAD,
      slots: [
        { at: NOW - 40 * 60_000, sent: true, uncertain: null, limited: null },
        { at: NOW - 20 * 60_000, sent: true, uncertain: null, limited: null },
        { at: NOW - 60_000, sent: true, uncertain: null, limited: null },
      ],
    };
    expect(
      waitsOf(
        facts,
        EMPTY,
        DEFAULT_RULINGS,
        looking(facts, third),
        NOW,
        AFTER,
        NAMES,
      )[0],
    ).toMatchObject({ who: "tend", short: "Tend asked coderabbitai" });
  });

  test("with its asks used up and a resolve comment set, Tend resolves the bot itself, and once it did, the bot waits on no one", () => {
    const facts = handFacts({});
    const resolving = waitsOf(
      facts,
      EMPTY,
      DEFAULT_RULINGS,
      looking(facts, sentAt(HEAD, 3), NONE, RESOLVE),
      NOW,
      AFTER,
      NAMES,
    )[0];
    const nudged = { ...EMPTY, nudged: HEAD };
    expect([
      resolving?.who,
      resolving?.short,
      shorts(
        facts,
        looking(facts, sentAt(HEAD, 3), NONE, RESOLVE, nudged),
        nudged,
      ),
    ]).toEqual(["tend", "Tend resolves coderabbitai", ["ready to merge"]]);
  });

  test("an abandoned claim never tells the board that three asks were sent", () => {
    const facts = handFacts({});
    const lost: Asks = {
      head: HEAD,
      slots: [
        { at: NOW - 60 * 60_000, sent: true, uncertain: null, limited: null },
        { at: NOW - 40 * 60_000, sent: true, uncertain: null, limited: null },
        { at: NOW - 20 * 60_000, sent: false, uncertain: null, limited: null },
      ],
    };
    const [first] = waitsOf(
      facts,
      EMPTY,
      DEFAULT_RULINGS,
      looking(facts, lost),
      NOW,
      AFTER,
      NAMES,
    );
    expect(first?.line).toContain("2 of its 3");
    expect(first?.who).toBe("tend");
  });

  test("a reviewer Tend asked once, whose request was taken off with no newer review, is not said to be asked: it is the person's to ask", () => {
    const facts = handFacts({
      author: person(TEND),
      reviews: [
        reviewed("R1", person("ana"), "CHANGES_REQUESTED", OLD_HEAD),
        reviewed("R2", bot(RABBIT), "APPROVED", HEAD),
      ],
    });
    const [first] = waitsOf(
      facts,
      EMPTY,
      DEFAULT_RULINGS,
      looking(facts, null, {
        asked: [{ login: "ana", reviews: ["R1"] }],
        refused: [],
      }),
      NOW,
      AFTER,
      NAMES,
    );
    expect(first).toMatchObject({
      who: "you",
      short: "ana: ask yourself",
      line: "ana reviewed an older head, not aaaaaaa. Tend asked ana once, the request was taken off and ana has not reviewed since, so Tend does not ask again.",
    });
  });

  test("on a pull request Tend's login did not open, Tend never asks a reviewer again, and says so", () => {
    const facts = handFacts({
      reviews: [
        reviewed("R1", person("ana"), "CHANGES_REQUESTED", OLD_HEAD),
        reviewed("R2", bot(RABBIT), "APPROVED", HEAD),
      ],
    });
    const [first] = waitsOf(
      facts,
      EMPTY,
      DEFAULT_RULINGS,
      looking(facts, null),
      NOW,
      AFTER,
      NAMES,
    );
    expect(first).toMatchObject({
      who: "you",
      short: "ana: ask yourself",
      line: "ana reviewed an older head, not aaaaaaa. Tend asks again only on pull requests its own login opened.",
    });
  });

  test("whom Tend asks again: a newer review after its old request makes one due once more; a pending request, a mere comment, a refusal or a bot never do", () => {
    const MID = "d".repeat(40);
    const once = { asked: [{ login: "ana", reviews: ["R1"] }], refused: [] };
    const old = reviewed("R1", person("ana"), "CHANGES_REQUESTED", OLD_HEAD);
    const facts = (changes: Partial<PrFacts>): PrFacts =>
      handFacts({ author: person(TEND), ...changes });
    expect(dueOf(facts({ reviews: [old] }), NONE)).toEqual(["ana"]);
    expect(dueOf(facts({ reviews: [old] }), once)).toEqual([]);
    expect(
      dueOf(
        facts({
          reviews: [old, reviewed("R3", person("ana"), "COMMENTED", MID)],
        }),
        once,
      ),
    ).toEqual(["ana"]);
    expect(
      dueOf(
        facts({
          reviews: [old, reviewed("R3", person("ana"), "COMMENTED", MID)],
          requestedReviewers: ["ANA"],
        }),
        once,
      ),
    ).toEqual([]);
    expect(
      dueOf(
        facts({
          reviews: [old],
          comments: [
            {
              id: "C1",
              by: person("ana"),
              association: "MEMBER",
              body: "still wrong",
              at: "2026-01-04T08:30:00Z",
              edited: null,
            },
          ],
        }),
        once,
      ),
    ).toEqual([]);
    expect(
      dueOf(
        facts({
          reviews: [old, reviewed("R3", person("ana"), "COMMENTED", HEAD)],
        }),
        NONE,
      ),
    ).toEqual([]);
    expect(
      dueOf(facts({ reviews: [old] }), { asked: [], refused: ["ana"] }),
    ).toEqual([]);
    expect(
      dueOf(
        facts({
          reviews: [reviewed("R4", bot(RABBIT), "CHANGES_REQUESTED", OLD_HEAD)],
        }),
        NONE,
      ),
    ).toEqual([]);
  });

  test("a reviewer GitHub refused to request again is the person's to ask", () => {
    const facts = handFacts({
      reviews: [
        reviewed("R1", person("ana"), "APPROVED", OLD_HEAD),
        reviewed("R2", bot(RABBIT), "APPROVED", HEAD),
      ],
    });
    expect(
      waitsOf(
        facts,
        EMPTY,
        DEFAULT_RULINGS,
        looking(facts, null, { asked: [], refused: ["ana"] }),
        NOW,
        AFTER,
        NAMES,
      )[0],
    ).toMatchObject({ who: "you", short: "ana: ask yourself" });
  });
});

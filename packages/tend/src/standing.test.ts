import { describe, expect, test } from "bun:test";

import {
  factKey,
  reasonWords,
  seenOnce,
  standingOf,
  standingWords,
  type Fact,
  type Need,
  type Seen,
} from "./standing";

const MINUTE = 60_000;

const reply = (cursor: string): Fact => ({
  source: "threads",
  key: "launch/maya",
  generation: cursor,
});

const merged = (pull: number): Fact => ({
  source: "pulls",
  key: `o/r#${pull}`,
  generation: "merged",
});

const need = (fact: Fact, waitsFor: string): Need => ({ fact, waitsFor });

const seenFrom = (
  pairs: readonly (readonly [Fact, Seen])[],
): ReadonlyMap<string, Seen> =>
  new Map(pairs.map(([fact, seen]) => [factKey(fact), seen]));

describe("an action stands free only while every fact it needs is freshly met", () => {
  test("met facts free it; a pending, an unseen, a stale and an ended one each keep it waiting with its own reason, ended first and pending last", () => {
    const now = 100 * MINUTE;
    const needs = [
      need(merged(38), "#38 to merge"),
      need(reply("c1"), "Maya’s reply in #launch"),
      need(merged(40), "#40 to merge"),
      need(merged(41), "#41 to merge"),
    ];
    const seen = seenFrom([
      [merged(38), { kind: "met", at: now }],
      [
        reply("c1"),
        { kind: "pending", at: now, resume: { kind: "look", every: MINUTE } },
      ],
      [merged(40), { kind: "met", at: now - 30 * MINUTE }],
      [
        merged(41),
        { kind: "impossible", at: now, why: "#41 closed without merging" },
      ],
    ]);
    const standing = standingOf(needs, seen, now, 10 * MINUTE);
    expect(standingOf([needs[0]!], seen, now, 10 * MINUTE)).toEqual({
      kind: "free",
    });
    expect(
      standing.kind === "waits"
        ? standing.reasons.map((one) => [one.need.waitsFor, one.seen.kind])
        : [],
    ).toEqual([
      ["#41 to merge", "impossible"],
      ["#40 to merge", "unknown"],
      ["Maya’s reply in #launch", "pending"],
    ]);
    expect(standingWords(standing, now)).toEqual([
      "Stalled · #41 closed without merging",
      "Can’t check for #40 to merge · Last checked 30 min ago",
      "Waiting for Maya’s reply in #launch",
    ]);
  });

  test("a fact seen for another generation is not seen at all: evidence for the old cursor or commit never counts for the new one", () => {
    const seen = seenFrom([[reply("c1"), { kind: "met", at: 0 }]]);
    const standing = standingOf(
      [need(reply("c2"), "Maya’s reply in #launch")],
      seen,
      0,
      MINUTE,
    );
    expect(standingWords(standing, 0)).toEqual([
      "Can’t check for Maya’s reply in #launch · Not checked yet",
    ]);
  });

  test("a follow-up time only asks for a look: before it the wait says when, after it the wait still waits, and only a look can meet it", () => {
    const followUp: Seen = {
      kind: "pending",
      at: 0,
      resume: { kind: "at", at: 3 * 60 * MINUTE },
    };
    const needs = [need(reply("c1"), "Maya’s reply in #launch")];
    const before = standingOf(
      needs,
      seenFrom([[reply("c1"), followUp]]),
      MINUTE,
      Number.POSITIVE_INFINITY,
    );
    const after = standingOf(
      needs,
      seenFrom([[reply("c1"), followUp]]),
      4 * 60 * MINUTE,
      Number.POSITIVE_INFINITY,
    );
    expect([
      standingWords(before, MINUTE),
      standingWords(after, 4 * 60 * MINUTE),
      after.kind,
    ]).toEqual([
      ["Waiting for Maya’s reply in #launch · Follow up in 3 h"],
      ["Waiting for Maya’s reply in #launch · Follow up due"],
      "waits",
    ]);
  });

  test("a follow-up just under an hour away rounds before it picks its unit, so it reads as an hour, never as 60 min", () => {
    const now = 10 * MINUTE;
    const words = reasonWords(
      {
        need: need(reply("c1"), "Maya’s reply in #launch"),
        seen: {
          kind: "pending",
          at: now,
          resume: { kind: "at", at: now + 59.6 * MINUTE },
        },
      },
      now,
    );
    expect(words).toBe(
      "Waiting for Maya’s reply in #launch · Follow up in 1 h",
    );
  });

  test("a release names who can give it; an unknown observation says why it cannot be read; equal reasons keep one order whatever order they were needed in", () => {
    const held = need(
      { source: "holds", key: "merge/o/r#9", generation: "1" },
      "QA to sign off",
    );
    const unread = need(
      { source: "threads", key: "ops/fern", generation: "c9" },
      "Fern’s inventory count",
    );
    const seen = seenFrom([
      [
        held.fact,
        { kind: "pending", at: 0, resume: { kind: "release", by: "Sam" } },
      ],
      [
        unread.fact,
        {
          kind: "unknown",
          at: null,
          why: "the thread is not readable from here",
        },
      ],
    ]);
    const one = standingOf(
      [
        held,
        unread,
        need(merged(2), "#2 to merge"),
        need(merged(1), "#1 to merge"),
      ],
      seen,
      0,
      MINUTE,
    );
    const other = standingOf(
      [
        need(merged(1), "#1 to merge"),
        need(merged(2), "#2 to merge"),
        unread,
        held,
      ],
      seen,
      0,
      MINUTE,
    );
    expect(one).toEqual(other);
    expect(standingWords(one, 0)).toEqual([
      "Can’t check for #1 to merge · Not checked yet",
      "Can’t check for #2 to merge · Not checked yet",
      "Can’t check for Fern’s inventory count · the thread is not readable from here",
      "Waiting for QA to sign off · Sam releases it",
    ]);
  });
});

describe("one look per fact, however many actions need it", () => {
  test("three actions needing one fact and one needing another look twice, and only the action whose every fact is met stands free", async () => {
    const looked: string[] = [];
    const base = merged(38);
    const checks: Fact = {
      source: "checks",
      key: "o/r#41",
      generation: "abc123",
    };
    const actions = [[base], [base], [base, checks]].map((facts) =>
      facts.map((fact) => need(fact, fact.key)),
    );
    const seen = await seenOnce(
      actions.flatMap((one) => one.map((each) => each.fact)),
      new Map(),
      0,
      MINUTE,
      async (fact) => {
        looked.push(fact.key);
        return fact.source === "pulls"
          ? { kind: "met", at: 0 }
          : { kind: "pending", at: 0, resume: { kind: "look", every: MINUTE } };
      },
    );
    expect([
      looked,
      actions.map((one) => standingOf(one, seen, 0, MINUTE).kind),
    ]).toEqual([
      ["o/r#38", "o/r#41"],
      ["free", "free", "waits"],
    ]);
  });

  test("a look that throws is an unknown fact with the error, never a met one", async () => {
    const seen = await seenOnce([merged(1)], new Map(), 0, MINUTE, async () => {
      throw new Error("the API answered 502");
    });
    expect(
      standingWords(
        standingOf([need(merged(1), "#1 to merge")], seen, 0, MINUTE),
        0,
      ),
    ).toEqual(["Can’t check for #1 to merge · the API answered 502"]);
  });

  test("a fresh kept observation is used as it is, while a stale one and one that could not be read are looked at again", async () => {
    const looked: string[] = [];
    const kept = seenFrom([
      [
        merged(1),
        {
          kind: "pending",
          at: 50 * MINUTE,
          resume: { kind: "look", every: MINUTE },
        },
      ],
      [merged(2), { kind: "met", at: 10 * MINUTE }],
      [merged(3), { kind: "unknown", at: null, why: "the API answered 502" }],
    ]);
    const seen = await seenOnce(
      [merged(1), merged(2), merged(3)],
      kept,
      55 * MINUTE,
      10 * MINUTE,
      async (fact) => {
        looked.push(fact.key);
        return { kind: "met", at: 55 * MINUTE };
      },
    );
    expect([looked, seen.get(factKey(merged(1)))?.kind]).toEqual([
      ["o/r#2", "o/r#3"],
      "pending",
    ]);
  });
});

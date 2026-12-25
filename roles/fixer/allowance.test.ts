import { expect, test } from "bun:test";
import { garden, type Garden } from "tend/testing";

import buildToolkit from "../../toolkits/build/index";
import github from "../../toolkits/github/index";
import {
  GRAPHQL,
  livingGitHub,
  ok,
  pull,
  startOf,
  type Pull,
} from "../../toolkits/github/fixtures";
import messages from "../../toolkits/messages/index";
import pr from "../../toolkits/pr/index";
import reading from "../../toolkits/reading/index";
import tendy from "../../toolkits/tendy/index";
import builder from "../builder/index";
import gardener from "../gardener/index";
import reader from "../reader/index";
import reviewer from "../reviewer/index";
import fixer from "./index";

const MINUTE_MS = 60_000;

const FIXERS = 26;

/** Fixers start when their work does, so their looks fall all over the two minutes between two of them. */
const APART_MS = 4_700;

/** The pull request the others may wait for. */
const FIRST = 999;

const REST = "https://api.github.com/repos/o/r";

const ONE = { owner: "o", repo: "r", number: 1 };

const PENDING = {
  nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }],
};

const FAILURE = {
  nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }],
};

const quietly = (number: number, changes: Pull = {}): Pull => ({
  ...pull(number, 1),
  isDraft: true,
  reviews: startOf([]),
  comments: startOf([]),
  reviewThreads: startOf([]),
  ...changes,
});

/** Fixers with one pull request each, on one login, past their first looks. */
const tending = async (standing: readonly Pull[], waitsForFirst = false) => {
  const g = garden({
    toolkits: [github, pr, reading, tendy, messages, buildToolkit],
    roles: [gardener, builder, reviewer, fixer, reader],
  });
  const shows = livingGitHub(g.world, "t0ken", standing);
  g.world.http.respondAlways((request) => {
    if (request.url === `${REST}/pulls/${FIRST}`)
      return ok({ merged: false, state: "open" });
    return request.url.startsWith(`${REST}/issues/`)
      ? ok({ id: 1, html_url: "" })
      : null;
  });
  for (const { number } of standing) {
    if (number === FIRST || number === undefined) continue;
    const ref = { owner: "o", repo: "r", number };
    const tend = g.wear("fixer");
    expect((await tend.call("pr.take", ref)).kind).toBe("done");
    if (waitsForFirst)
      expect(
        (await tend.call("pr.waitFor", { ...ref, on: `#${FIRST}` })).kind,
      ).toBe("done");
    await g.advance(APART_MS);
  }
  const passes = async (ms: number): Promise<void> => {
    for (let left = ms; left > 0; left -= MINUTE_MS) {
      await g.advance(Math.min(left, MINUTE_MS));
      await g.acted();
    }
  };
  await passes(5 * MINUTE_MS);
  shows.meter.points = 0;
  shows.meter.listings = 0;
  shows.meter.full.length = 0;
  return { g, passes, ...shows };
};

const drafts = Array.from({ length: FIXERS }, (_, at) => quietly(at + 1));

/** Long enough for each clock that reads a pull request: the Fixer's own, the watch and the one that keeps a wait. */
const LOOKED_FOR = 20;

const lettersIn = (g: Garden): readonly string[] =>
  g.record().mails.map((one) => one.body);

test("26 Fixers whose drafts nothing changes cost their login one listing a minute, and no full read", async () => {
  const { g, passes, meter } = await tending(drafts);
  const programs = g.world.processes.ran().length;
  await passes(LOOKED_FOR * MINUTE_MS);
  // The machine's sign-in, asked for all of them.
  expect(g.world.processes.ran().length - programs).toBeLessThanOrEqual(
    LOOKED_FOR,
  );
  expect(meter.full).toEqual([]);
  expect(meter.points).toBeLessThanOrEqual(LOOKED_FOR);
});

test("drafts that wait for another pull request cost no more, though the clock that keeps their wait looks every five minutes", async () => {
  const { passes, meter } = await tending(
    [...drafts, quietly(FIRST, { isDraft: false })],
    true,
  );
  await passes(LOOKED_FOR * MINUTE_MS);
  expect(meter.full).toEqual([]);
  expect(meter.points).toBeLessThanOrEqual(LOOKED_FOR);
});

test.each([
  ["a comment", "seen", { title: "Renamed" }, null],
  [
    "its last check failing, which moves no date",
    "unseen",
    { commits: FAILURE },
    "CI fails at the head",
  ],
  [
    "a conflict after its base moved, which moves no date",
    "unseen",
    { mergeable: "CONFLICTING", baseRefOid: "f".repeat(40) },
    "it conflicts with main",
  ],
] as const)(
  "%s is read in full once at the next look, for every look that wants it, and the others are not read",
  async (_what, how, now, letter) => {
    const { g, passes, meter, change } = await tending(
      drafts.slice(0, 8).map((one) => ({ ...one, commits: PENDING })),
    );
    await passes(MINUTE_MS);
    meter.full.length = 0;
    change(7, now, how);
    await passes(3 * MINUTE_MS);
    expect(meter.full).toEqual([7]);
    expect(lettersIn(g).filter((one) => one.includes("owes:"))).toEqual(
      letter === null ? [] : [expect.stringContaining(letter)],
    );
  },
);

test("another landing on the default branch makes nobody read again: only a conflict it causes does", async () => {
  const some = drafts.slice(0, 8);
  const { passes, meter, change } = await tending(some);
  for (const { number } of some)
    change(
      number as number,
      { baseRefOid: "f".repeat(40), mergeable: "UNKNOWN" },
      "unseen",
    );
  await passes(3 * MINUTE_MS);
  for (const { number } of some)
    change(number as number, { mergeable: "MERGEABLE" }, "unseen");
  await passes(3 * MINUTE_MS);
  expect(meter.full).toEqual([]);
});

test("with little of the allowance left the looks wait, and a person's pr.ready goes through", async () => {
  const { g, passes, meter, window } = await tending(drafts.slice(0, 3));
  window.remaining = 300;
  await g.press(g.home).call("pr.view", { ...ONE, reading: "head" });
  meter.points = 0;
  g.world.http.respond(
    "POST",
    GRAPHQL,
    ok({ data: { done: { clientMutationId: null } } }),
  );
  await passes(10 * MINUTE_MS);
  const looked = meter.points;
  const ready = await g.press(g.home).call("pr.ready", ONE);
  expect([looked, ready]).toEqual([
    0,
    expect.objectContaining({ kind: "done" }),
  ]);
});

test("while the allowance is spent every look says it rests until the reset and mails nobody, and the first after it works", async () => {
  const { g, passes, window } = await tending(drafts.slice(0, 5), true);
  window.remaining = 0;
  const reset = new Date(window.resetAt).toISOString();
  const left = window.resetAt - g.clock.now();
  const before = (await g.acted()).length;
  const mails = lettersIn(g).length;
  await passes(left - 1);
  const resting = (await g.acted())
    .slice(before)
    .flatMap(({ outcome }) =>
      outcome.kind === "settled"
        ? []
        : [outcome.kind === "failed" ? outcome.refusal : outcome],
    );
  await passes(3 * MINUTE_MS);
  const after = (await g.acted()).slice(-5).map((one) => one.outcome.kind);
  const rest = `GitHub's GraphQL allowance ran out, resting until ${reset}`;
  expect(resting.length).toBeGreaterThan(0);
  expect(
    resting.filter(
      (one) =>
        !("kind" in one && "why" in one) ||
        JSON.stringify(one.kind) !==
          JSON.stringify({ kind: "resting", until: reset }) ||
        !one.why.endsWith(rest),
    ),
  ).toEqual([]);
  expect([lettersIn(g).length - mails, after]).toEqual([
    0,
    Array.from({ length: 5 }, () => "settled"),
  ]);
});

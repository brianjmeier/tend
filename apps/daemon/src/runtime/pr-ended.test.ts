import { describe, expect, test } from "bun:test";

import type { Json } from "../../../../packages/tend/src/index";
import fixer, { OWED_LOOK_MS } from "../../../../roles/fixer/index";
import gardener from "../../../../roles/gardener/index";
import {
  answer,
  detailOf,
  ok,
  pull,
  signedIn,
  startOf,
  TEND,
  type Answered,
} from "../../../../toolkits/github/fixtures";
import github from "../../../../toolkits/github/index";
import messages from "../../../../toolkits/messages/index";
import { AFTERS_LOOK_MS } from "../../../../toolkits/pr/afters";
import pr from "../../../../toolkits/pr/index";
import { readingDaemon, steeringDaemon } from "./test-support/bench";

const inAFolder = { kind: "folder" } as const;

const LINK = "https://github.com/o/r/pull/1";

const REST = "https://api.github.com/repos/o/r";

const RED = {
  nodes: [
    {
      commit: {
        committedDate: "2026-01-04T00:00:00Z",
        statusCheckRollup: { state: "FAILURE" },
      },
    },
  ],
};

const MERGED_AT = "2026-01-06T10:00:00Z";

const MERGED_WORDS = `${LINK} was merged at ${MERGED_AT} by @olive.`;

const shown = (changes: Json): Answered =>
  detailOf(
    {
      ...pull(1, 1),
      reviews: startOf([]),
      commits: RED,
      ...(changes as object),
    },
    { login: TEND },
  );

const MERGED = shown({
  state: "MERGED",
  mergedAt: MERGED_AT,
  mergedBy: { login: "olive" },
  closedAt: MERGED_AT,
});

const OPEN = shown({});

const holding = async (make: typeof readingDaemon) => {
  const b = await make(
    [github, pr, messages],
    [gardener, { ...fixer, worksIn: inAFolder }],
  );
  signedIn(b.processes, "t0ken");
  const fixing = await b.wear("fixer");
  if (fixing.caller.who.kind !== "tendy")
    throw new Error("the bench wore no Tendy");
  const me = fixing.caller.who.tendy;
  await fixing.call("pr.take", { owner: "o", repo: "r", number: 1 });
  const look = async (now: Answered): Promise<void> => {
    answer(b.http, now);
    await b.advance(OWED_LOOK_MS);
    await b.acted();
  };
  const turns = async (): Promise<number> =>
    (await b.tendOf(b.home)).roster().entries.find((one) => one.id === me)
      ?.turns ?? 0;
  const told = (words: string) =>
    b.delivered().filter((text) => text.includes(words));
  return { b, me, look, turns, told };
};

describe("on the daemon, a Fixer is told when a pull request it holds is merged or closed", () => {
  test("merged: told once, and it wakes; the next looks tell nothing, and no debt it still had is mailed", async () => {
    const { b, me, look, turns, told } = await holding(readingDaemon);
    await look(MERGED);
    const woken = await turns();
    await look(MERGED);
    await look(MERGED);
    expect([await b.letters(me), woken > 0, told(MERGED_WORDS).length]).toEqual(
      [[MERGED_WORDS], true, 1],
    );
  });

  test("closed without a merge: told once in its own words", async () => {
    const { b, me, look } = await holding(readingDaemon);
    const closed = shown({
      state: "CLOSED",
      mergedAt: null,
      mergedBy: null,
      closedAt: "2026-01-07T09:00:00Z",
    });
    await look(closed);
    await look(closed);
    expect(await b.letters(me)).toEqual([
      `${LINK} was closed without a merge at 2026-01-07T09:00:00Z.`,
    ]);
  });

  test("a Fixer in a turn when it is merged is told by a steer into that turn, not a turn of its own", async () => {
    const { b, me, look, told } = await holding(steeringDaemon);
    b.play([{ kind: "pause" }]);
    await b.tell(me, "Look at the kettle.");
    await look(MERGED);
    expect(
      told(MERGED_WORDS).map((text) => text.slice(0, text.indexOf(":"))),
    ).toEqual(["steer"]);
  });

  test("a restart between the merge and the look, and one after the telling, still tell exactly once", async () => {
    const { b, me, look } = await holding(readingDaemon);
    await look(OPEN);
    const owedBefore = (await b.letters(me)).length;
    await b.restart();
    await look(MERGED);
    await b.restart();
    await look(MERGED);
    expect((await b.letters(me)).slice(owedBefore)).toEqual([MERGED_WORDS]);
  });

  test("a tended pull request blocked by another is told of its own merge once, by its Fixer's look, and the blocks' look tells nothing more", async () => {
    const { b, me, look } = await holding(readingDaemon);
    answer(
      b.http,
      detailOf(
        {
          ...pull(1, 1),
          autoMergeRequest: {
            enabledAt: "2026-01-04T00:00:00Z",
            mergeMethod: "SQUASH",
          },
        },
        { login: TEND },
      ),
    );
    Array.from({ length: 10 }).forEach(() =>
      b.http.respond(
        "GET",
        `${REST}/pulls/2`,
        ok({ number: 2, merged: false, state: "open" }),
      ),
    );
    Array.from({ length: 2 }).forEach(() =>
      answer(b.http, ok({ data: { done: { pullRequest: { number: 1 } } } })),
    );
    Array.from({ length: 2 }).forEach((_, n) =>
      b.http.respond(
        "POST",
        `${REST}/issues/1/comments`,
        ok({ id: n + 1, html_url: `${LINK}#issuecomment-${n + 1}` }),
      ),
    );
    const set = await b.press("pr.waitFor", {
      owner: "o",
      repo: "r",
      number: 1,
      on: "#2",
    });
    Array.from({ length: 10 }).forEach(() => answer(b.http, MERGED));
    for (let at = 0; at < AFTERS_LOOK_MS / OWED_LOOK_MS + 1; at += 1)
      await look(MERGED);
    expect([set.kind, await b.letters(me)]).toEqual(["done", [MERGED_WORDS]]);
  });
  test("a tended pull request with blocks closed without a merge is told once, in the blocks' own words, and its Fixer's look tells nothing more", async () => {
    const { b, me, look } = await holding(readingDaemon);
    answer(
      b.http,
      detailOf(
        {
          ...pull(1, 1),
          autoMergeRequest: {
            enabledAt: "2026-01-04T00:00:00Z",
            mergeMethod: "SQUASH",
          },
        },
        { login: TEND },
      ),
    );
    Array.from({ length: 10 }).forEach(() =>
      b.http.respond(
        "GET",
        `${REST}/pulls/2`,
        ok({ number: 2, merged: false, state: "open" }),
      ),
    );
    Array.from({ length: 2 }).forEach(() =>
      answer(b.http, ok({ data: { done: { pullRequest: { number: 1 } } } })),
    );
    Array.from({ length: 2 }).forEach((_, n) =>
      b.http.respond(
        "POST",
        `${REST}/issues/1/comments`,
        ok({ id: n + 1, html_url: `${LINK}#issuecomment-${n + 1}` }),
      ),
    );
    const set = await b.press("pr.waitFor", {
      owner: "o",
      repo: "r",
      number: 1,
      on: "#2",
    });
    const closed = shown({
      state: "CLOSED",
      mergedAt: null,
      mergedBy: null,
      closedAt: "2026-01-07T09:00:00Z",
    });
    Array.from({ length: 10 }).forEach(() => answer(b.http, closed));
    for (let at = 0; at < AFTERS_LOOK_MS / OWED_LOOK_MS + 1; at += 1)
      await look(closed);
    expect([set.kind, await b.letters(me)]).toEqual([
      "done",
      [
        "o/r#1 is closed while something still blocks it: Tend writes nothing to it, and its blocks stay for a reopen.",
      ],
    ]);
  });
});

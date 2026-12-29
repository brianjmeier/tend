import { describe, expect, test } from "bun:test";
import {
  defineToolkit,
  doneAll,
  type Answer,
  type GatedCall,
  type Json,
  type Tend,
  type TendyId,
  type Toolkit,
} from "tend";
import type { Garden } from "tend/testing";

import {
  spentAnswer,
  answer,
  detailOf,
  head,
  ok,
  pull,
  status,
  TEND,
  why,
  type Pull,
} from "../github/fixtures";
import {
  allSent,
  doneOf,
  plantAccepted,
  planted,
  REST,
  supervisedBy,
  waits,
} from "./fixtures";
import { NOBODY_LOOKS } from "./landing";

const LOOK = 5 * 60_000;

const GRAPHQL = "https://api.github.com/graphql";
const B = { owner: "o", repo: "r", number: 1 };
const NODE = "PR_tray_1";
const COMMENTS = `${REST}/issues/1/comments`;

const DRAFT: Pull = { isDraft: true };
const autoBy = (mergeMethod: string): Pull => ({
  autoMergeRequest: { enabledAt: "2026-01-04T00:00:00Z", mergeMethod },
});
const AUTO: Pull = autoBy("SQUASH");
const UNSAID_AUTO: Pull = {
  autoMergeRequest: { enabledAt: "2026-01-04T00:00:00Z" },
};
const STACKED: Pull = { baseRefName: "robin/pr-7" };

const shows = (g: Garden, ...changes: readonly Pull[]): void =>
  answer(
    g.world.http,
    detailOf(Object.assign({ ...pull(1, 1), id: NODE }, ...changes), {
      login: TEND,
    }),
  );

const mutates = (g: Garden, times: number): void =>
  Array.from({ length: times }).forEach(() =>
    answer(
      g.world.http,
      ok({ data: { done: { pullRequest: { number: 1 } } } }),
    ),
  );

const comments = (g: Garden, times: number): void =>
  Array.from({ length: times }).forEach((_, n) =>
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({
        id: n + 1,
        html_url: `https://github.com/o/r/pull/1#issuecomment-${n + 1}`,
      }),
    ),
  );

const runs = (g: Garden, times: number): void =>
  Array.from({ length: times }).forEach(() =>
    g.world.http.respond(
      "GET",
      `${REST}/commits/${head(1, 1)}/check-runs?per_page=100&page=1`,
      ok({ total_count: 0, check_runs: [] }),
    ),
  );

type State = "open" | "merged" | "closed";

const stands = (g: Garden, number: number, state: State, times: number): void =>
  Array.from({ length: times }).forEach(() =>
    g.world.http.respond(
      "GET",
      `${REST}/pulls/${number}`,
      ok({
        number,
        merged: state === "merged",
        state: state === "open" ? "open" : "closed",
      }),
    ),
  );

const queryOf = (body: Json): string =>
  String((body as { readonly query: Json }).query);

const WRITES: readonly (readonly [string, string])[] = [
  ["convertPullRequestToDraft", "draft"],
  ["markPullRequestReadyForReview", "ready"],
  ["disablePullRequestAutoMerge", "autoMergeOff"],
  ["enablePullRequestAutoMerge", "autoMergeOn"],
];

const didFrom = (g: Garden, from: number): readonly string[] =>
  allSent(g)
    .slice(from)
    .flatMap((sent) => {
      if (
        sent.url === GRAPHQL &&
        queryOf(sent.body).trimStart().startsWith("query")
      )
        return [];
      if (sent.url === GRAPHQL)
        return [
          WRITES.find(([mutation]) =>
            queryOf(sent.body).includes(mutation),
          )?.[1] ?? queryOf(sent.body),
        ];
      if (sent.method === "GET") return [];
      if (sent.method === "POST" && sent.url === COMMENTS)
        return [
          `comment: ${String((sent.body as { readonly body: Json }).body)}`,
        ];
      return [`${sent.method} ${sent.url}`];
    });

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const lettersTo = (g: Garden, tendy: TendyId): readonly string[] =>
  g
    .record()
    .mails.filter((mail) => mail.to === tendy)
    .map((mail) => mail.body);

const look = async (g: Garden): Promise<void> => {
  await g.advance(LOOK);
  await g.acted();
};

type Waiting = {
  readonly g: Garden;
  readonly tender: Tend;
  readonly from: number;
};

const agreed = async (...numbers: readonly number[]): Promise<Garden> => {
  const g = planted("t0ken");
  for (const number of numbers)
    await plantAccepted(g, head(number, 1), `robin/pr-${number}`);
  return g;
};

const waitingOn = (number: number, shown: readonly Pull[]): Promise<Waiting> =>
  waitingWith(number, AUTO, shown);

const waitingWith = async (
  number: number,
  auto: Pull,
  shown: readonly Pull[],
): Promise<Waiting> => waitingIn(await agreed(1), number, auto, shown);

const waitingIn = async (
  g: Garden,
  number: number,
  auto: Pull,
  shown: readonly Pull[],
): Promise<Waiting> => {
  const tender = g.wear("fixer");
  await tender.call("pr.take", B);
  shows(g, auto, ...shown);
  runs(g, shown.length);
  stands(g, number, "open", 2);
  mutates(g, 2);
  comments(g, 2);
  doneOf(await waits(tender, { ...B, on: `#${number}` }));
  return { g, tender, from: allSent(g).length };
};

const outcomes = async (g: Garden): Promise<readonly Json[]> =>
  (await g.acted())
    .filter((one) => one.listener === "afters")
    .map((one) => one.outcome as unknown as Json);

const methodsFrom = (g: Garden, from: number): readonly Json[] =>
  allSent(g)
    .slice(from)
    .filter(
      (sent) =>
        sent.url === GRAPHQL &&
        queryOf(sent.body).includes("enablePullRequestAutoMerge"),
    )
    .map(
      (sent) =>
        (sent.body as { readonly variables: { readonly method: Json } })
          .variables.method ?? null,
    );

const KEEP_REFUSED =
  "Safety refuses pr.keepBlocks on the work repository for now";

const refusingKeeps: Toolkit = defineToolkit({
  id: "keeps-safety",
  name: "Keeps safety",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    rules: {
      says: "What it rules on.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async () => doneAll({ rules: "keeps" }),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [
      {
        id: "no-keeps",
        when: async (_tend: Tend, call: GatedCall) =>
          call.gated.kind === "tool" && call.gated.call === "pr.keepBlocks"
            ? call
            : null,
        then: async () => ({
          kind: "refuse" as const,
          reason: KEEP_REFUSED,
          stands: "until the person speaks" as const,
        }),
      },
    ],
    helpers: [],
  },
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const CHECKED = (check: string): Pull => ({
  commits: {
    nodes: [
      {
        commit: {
          statusCheckRollup: {
            state: "SUCCESS",
            contexts: {
              pageInfo: { hasNextPage: false },
              nodes: [
                {
                  __typename: "CheckRun",
                  name: check,
                  status: "COMPLETED",
                  conclusion: "SUCCESS",
                  startedAt: "2026-01-04T00:00:00Z",
                },
              ],
            },
          },
        },
      },
    ],
  },
});

const answeredNo = (message: string) =>
  ok({
    data: { done: null },
    errors: [{ type: "UNPROCESSABLE", path: ["done"], message }],
  });

const showsOf = (
  g: Garden,
  number: number,
  ...changes: readonly Pull[]
): void =>
  answer(
    g.world.http,
    detailOf(
      Object.assign(
        { ...pull(number, 1), id: `PR_tray_${number}` },
        ...changes,
      ),
      { login: TEND },
    ),
  );

const waitsIn = async (
  g: Garden,
  tender: Tend,
  number: number,
  blocks: readonly string[],
): Promise<void> => {
  const ref = { ...B, number };
  await tender.call("pr.take", ref);
  for (const [n, by] of blocks.entries()) {
    showsOf(g, number, n === 0 ? AUTO : DRAFT);
    blocks
      .slice(0, n + 1)
      .flatMap((one) => (one.startsWith("#") ? [Number(one.slice(1))] : []))
      .forEach((after) => stands(g, after, "open", 1));
    if (by.startsWith("#")) stands(g, Number(by.slice(1)), "open", 1);
    if (n === 0) mutates(g, 2);
    Array.from({ length: 2 }).forEach((_, m) =>
      g.world.http.respond(
        "POST",
        `${REST}/issues/${number}/comments`,
        ok({
          id: m + 1,
          html_url: `https://github.com/o/r/pull/${number}#issuecomment-${m + 1}`,
        }),
      ),
    );
    doneOf(await waits(tender, { ...ref, on: by }));
  }
};

const blockedBy = async (tender: Tend): Promise<readonly Json[]> =>
  (
    doneOf(await tender.call("pr.gates", B)).blocked as readonly {
      readonly by: Json;
    }[]
  ).map((one) => one.by);

const READY_NOTE =
  "comment: 🌱 Tendy here. Nothing blocks this pull request now, so I moved it back to ready.";

describe("the keeper looks when a pull request another waits on merges (PULL-10)", () => {
  test("A merges: one look later B, which Tend drafted with auto-merge on, is ready with auto-merge on again and one comment saying why; a second look reads B alone and writes nothing", async () => {
    const { g, from } = await waitingOn(4, []);
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    mutates(g, 2);
    comments(g, 1);
    await look(g);
    const first = didFrom(g, from);
    const sent = allSent(g).length;
    shows(g, AUTO);
    await look(g);
    expect([
      first,
      allSent(g)
        .slice(sent)
        .map((one) => one.url),
    ]).toEqual([["ready", READY_NOTE, "autoMergeOn"], [GRAPHQL]]);
  });

  test("without an agreement the wait still drafts B and disables auto-merge, but A merging releases neither", async () => {
    const { g, tender, from } = await waitingIn(planted("t0ken"), 4, AUTO, []);
    expect(didFrom(g, 0).filter((one) => !one.startsWith("comment"))).toEqual([
      "autoMergeOff",
      "draft",
    ]);
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    await look(g);
    shows(g, DRAFT);
    expect(await blockedBy(tender)).toEqual([]);
    expect(
      didFrom(g, from).filter((one) => !one.startsWith("comment")),
    ).toEqual([]);
  });

  test("A still open, B a draft Tend made: each look reads A once and B once, and writes nothing to B", async () => {
    const { g, from } = await waitingOn(4, []);
    stands(g, 4, "open", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    await look(g);
    await look(g);
    expect([
      didFrom(g, from),
      allSent(g)
        .map((one) => one.url)
        .slice(from),
    ]).toEqual([[], [`${REST}/pulls/4`, GRAPHQL, `${REST}/pulls/4`, GRAPHQL]]);
  });

  test("A closes without merging: B stays as it is, nothing is written to it on GitHub, and its tender is told once; a second look tells nobody", async () => {
    const { g, tender, from } = await waitingOn(4, []);
    stands(g, 4, "closed", 2);
    await look(g);
    await look(g);
    expect([didFrom(g, from), lettersTo(g, idOf(tender))]).toEqual([
      [],
      [
        `#4 closed without merging. Find out what o/r#1 still needs. Check for a replacement and update your wait if the dependency moved.`,
      ],
    ]);
    shows(g, DRAFT);
    expect(await blockedBy(tender)).toEqual(["#4"]);
  });

  test("an impossible prerequisite is repair work, not a release, even after restart", async () => {
    const { g, tender } = await waitingOn(4, []);
    stands(g, 4, "closed", 1);
    shows(g, DRAFT);
    await look(g);
    g.restart();
    shows(g, DRAFT);
    expect(doneOf(await tender.call("pr.gates", B))).toMatchObject({
      lands: false,
      next: {
        kind: "work",
        who: "tender",
        line: expect.stringContaining("#4 closed"),
      },
      blocked: [{ by: "#4" }],
    });
    stands(g, 4, "open", 1);
    shows(g, DRAFT);
    await look(g);
    shows(g, DRAFT);
    expect(doneOf(await tender.call("pr.gates", B))).toMatchObject({
      lands: false,
      next: { kind: "waitFor", who: "turn" },
    });
  });

  test("a date set by the person postpones the repair, never the dependency", async () => {
    const { g, tender } = await waitingOn(4, []);
    const until =
      new Date(g.clock.now() + 3 * LOOK).toISOString().slice(0, 16) + "Z";
    stands(g, 4, "open", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    comments(g, 2);
    doneOf(await waits(g.press(g.home), { ...B, on: `until ${until}` }));
    stands(g, 4, "closed", 5);
    shows(g, DRAFT);
    await look(g);
    shows(g, DRAFT);
    expect(doneOf(await tender.call("pr.gates", B))).toMatchObject({
      lands: false,
      next: { kind: "waitFor", who: "turn" },
    });
    expect(lettersTo(g, idOf(tender))).toEqual([]);
    g.clock.advance(3 * LOOK);
    shows(g, DRAFT);
    shows(g, DRAFT);
    await look(g);
    expect(
      lettersTo(g, idOf(tender)).filter((line) => line.includes("#4 closed")),
    ).toHaveLength(1);
    shows(g, DRAFT);
    expect(doneOf(await tender.call("pr.gates", B)).lands).toBe(false);
  });

  test("the person's approval wait still blocks B after A merges: nothing is written, and the next look reads B but not A again and writes nothing either", async () => {
    const { g } = await waitingOn(4, []);
    shows(g, DRAFT);
    shows(g, DRAFT);
    stands(g, 4, "open", 1);
    comments(g, 1);
    doneOf(
      await g.press(g.home).call("pr.waitFor", { ...B, on: "approvals: 9" }),
    );
    const from = allSent(g).length;
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    await look(g);
    const sent = allSent(g).length;
    shows(g, DRAFT);
    await look(g);
    expect([
      didFrom(g, from),
      allSent(g)
        .slice(sent)
        .some((one) => one.url === `${REST}/pulls/4`),
    ]).toEqual([[], false]);
  });

  test("B waits for one person's review: a look before it writes nothing, and the look after it turns auto-merge on again and tells its tender; B never becomes a draft", async () => {
    const g = await agreed(1);
    const tender = g.wear("fixer");
    await tender.call("pr.take", B);
    const asked: Pull = {
      reviewRequests: { nodes: [{ requestedReviewer: { login: "kim" } }] },
    };
    shows(g, AUTO, asked);
    shows(g, AUTO, asked);
    mutates(g, 1);
    comments(g, 1);
    doneOf(await waits(tender, { ...B, on: "review: kim" }));
    const setting = didFrom(g, 0).filter((one) => !one.startsWith("comment"));
    const from = allSent(g).length;
    shows(g, asked);
    await look(g);
    const before = didFrom(g, from);
    const reviewed: Pull = {
      reviews: {
        pageInfo: { hasPreviousPage: false, startCursor: null },
        nodes: [
          {
            id: "R1",
            author: { __typename: "User", login: "kim" },
            authorAssociation: "MEMBER",
            state: "APPROVED",
            submittedAt: new Date(g.clock.now()).toISOString(),
            body: "",
            commit: { oid: head(1, 1) },
          },
        ],
      },
    };
    shows(g, reviewed);
    shows(g, reviewed);
    mutates(g, 1);
    comments(g, 1);
    await look(g);
    expect([
      setting,
      before,
      didFrom(g, from).filter((one) => !one.startsWith("comment")),
      lettersTo(g, idOf(tender)),
    ]).toEqual([
      ["autoMergeOff"],
      [],
      ["autoMergeOn"],
      ["#1 no longer waits for review: kim: kim reviewed it."],
    ]);
  });

  test("a comment from the person B waits for ends nothing: the Tendy that set the wait is told once, however many follow", async () => {
    const g = planted("t0ken");
    const tender = g.wear("fixer");
    await tender.call("pr.take", B);
    const asked: Pull = {
      reviewRequests: { nodes: [{ requestedReviewer: { login: "kim" } }] },
    };
    shows(g, AUTO, asked);
    shows(g, AUTO, asked);
    mutates(g, 1);
    comments(g, 1);
    doneOf(await waits(tender, { ...B, on: "review: kim" }));
    const from = allSent(g).length;
    const commented = (ids: readonly string[]): Pull => ({
      ...asked,
      reviews: {
        pageInfo: { hasPreviousPage: false, startCursor: null },
        nodes: ids.map((id) => ({
          id,
          author: { __typename: "User", login: "kim" },
          authorAssociation: "MEMBER",
          state: "COMMENTED",
          submittedAt: new Date(g.clock.now()).toISOString(),
          body: "Why this name?",
          commit: { oid: head(1, 1) },
        })),
      },
    });
    shows(g, commented(["R1"]));
    await look(g);
    shows(g, commented(["R1", "R2"]));
    await look(g);
    expect([didFrom(g, from), lettersTo(g, idOf(tender))]).toEqual([
      [],
      [
        "o/r#1 still waits for review: kim. They commented, and have neither approved it nor asked for changes. Lift the wait with pr.unblock only if a comment was all you were told to wait for.",
      ],
    ]);
  });

  test("a check still blocks B after A merges: the pull request block ends and nothing is written", async () => {
    const { g, tender } = await waitingOn(4, []);
    shows(g, DRAFT);
    stands(g, 4, "open", 1);
    comments(g, 1);
    doneOf(await waits(tender, { ...B, on: "check: deploy" }));
    const from = allSent(g).length;
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    await look(g);
    shows(g, DRAFT);
    expect([didFrom(g, from), await blockedBy(tender)]).toEqual([
      [],
      ["check: deploy"],
    ]);
  });

  test("the stack's gate still keeps B a draft after A merges: B is not marked ready and auto-merge stays off, so nothing merges it", async () => {
    const { g, tender, from } = await waitingOn(4, [STACKED]);
    stands(g, 4, "merged", 2);
    shows(g, DRAFT, STACKED);
    shows(g, DRAFT, STACKED);
    runs(g, 2);
    await look(g);
    shows(g, DRAFT, STACKED);
    runs(g, 1);
    expect([didFrom(g, from), await blockedBy(tender)]).toEqual([[], []]);
  });

  test("with listeners off in the garden the look writes nothing and reads nothing", async () => {
    const { g, tender, from } = await waitingOn(4, []);
    g.setListeners(g.home, "off");
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    mutates(g, 2);
    comments(g, 1);
    await look(g);
    expect([allSent(g).length - from, lettersTo(g, idOf(tender))]).toEqual([
      0,
      [],
    ]);
  });

  test("an after naming a pull request that cannot be seen is said to the tender once in words, never thrown, and B stays as it is", async () => {
    const { g, tender, from } = await waitingOn(9, []);
    g.world.http.respond(
      "GET",
      `${REST}/pulls/9`,
      status(404, [], '{"message": "Not Found"}'),
    );
    g.world.http.respond(
      "GET",
      `${REST}/pulls/9`,
      status(404, [], '{"message": "Not Found"}'),
    );
    await look(g);
    await look(g);
    const outcomes = (await g.acted())
      .filter((one) => one.listener === "afters")
      .map((one) => one.outcome.kind);
    expect([
      didFrom(g, from),
      lettersTo(g, idOf(tender)),
      outcomes.includes("crashed"),
    ]).toEqual([
      [],
      [
        `#9 cannot be seen: closed, never existed, or out of reach. Find out what o/r#1 still needs. Check for a replacement and update your wait if the dependency moved.`,
      ],
      false,
    ]);
  });

  test("a release write GitHub refuses after A merges is a trouble the look answers with, auto-merge waits for the ready, and the next look tries both again", async () => {
    const { g, from } = await waitingOn(4, []);
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    answer(g.world.http, status(502, [], ""));
    await look(g);
    const first = await outcomes(g);
    shows(g, DRAFT);
    shows(g, DRAFT);
    mutates(g, 2);
    comments(g, 1);
    await look(g);
    expect([
      first.map((one) => (one as { readonly kind: string }).kind),
      JSON.stringify(first).includes("ready: GitHub answered HTTP 502"),
      didFrom(g, from),
    ]).toEqual([
      ["failed"],
      true,
      ["ready", "ready", READY_NOTE, "autoMergeOn"],
    ]);
  });

  test("two pull requests whose keeps fail in one look are each named once in the outcome, in the order of their records, whichever was taken first", async () => {
    const g = await agreed(1, 2);
    const tender = g.wear("fixer");
    const waitsFor = async (number: number, after: number): Promise<void> => {
      const ref = { ...B, number };
      await tender.call("pr.take", ref);
      answer(
        g.world.http,
        detailOf(
          Object.assign({ ...pull(number, 1), id: `PR_tray_${number}` }, AUTO),
          { login: TEND },
        ),
      );
      stands(g, after, "open", 2);
      mutates(g, 2);
      Array.from({ length: 2 }).forEach((_, n) =>
        g.world.http.respond(
          "POST",
          `${REST}/issues/${number}/comments`,
          ok({
            id: n + 1,
            html_url: `https://github.com/o/r/pull/${number}#issuecomment-${n + 1}`,
          }),
        ),
      );
      doneOf(await waits(tender, { ...ref, on: `#${after}` }));
    };
    await waitsFor(2, 5);
    await waitsFor(1, 4);
    const fails = (number: number, after: number): void => {
      stands(g, after, "merged", 2);
      Array.from({ length: 2 }).forEach(() =>
        answer(
          g.world.http,
          detailOf(
            Object.assign(
              { ...pull(number, 1), id: `PR_tray_${number}` },
              DRAFT,
            ),
            { login: TEND },
          ),
        ),
      );
      answer(g.world.http, status(502, [], ""));
    };
    fails(1, 4);
    fails(2, 5);
    await g.advance(LOOK);
    const said = JSON.stringify(await outcomes(g));
    expect([
      said.match(/o\/r#\d+: /g),
      said.match(/ready: GitHub answered HTTP 502/g)?.length,
      said.includes("o/r#1: o/r#1"),
      said.includes("o/r#2: o/r#2"),
    ]).toEqual([["o/r#1: ", "o/r#2: "], 2, false, false]);
  });

  test("a fault reading A releases nothing and is a trouble; the next look reads A again", async () => {
    const { g, from } = await waitingOn(4, []);
    g.world.http.respond("GET", `${REST}/pulls/4`, status(502, [], ""));
    await look(g);
    const first = await outcomes(g);
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    mutates(g, 2);
    comments(g, 1);
    await look(g);
    expect([
      first.map((one) => (one as { readonly kind: string }).kind),
      JSON.stringify(first).includes("#4 could not be read"),
      didFrom(g, from),
    ]).toEqual([["failed"], true, ["ready", READY_NOTE, "autoMergeOn"]]);
  });

  test("auto-merge goes back on by the method it had when Tend turned it off, a rebase staying a rebase", async () => {
    const { g, from } = await waitingWith(4, autoBy("REBASE"), []);
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    mutates(g, 2);
    comments(g, 1);
    await look(g);
    expect([didFrom(g, from), methodsFrom(g, from)]).toEqual([
      ["ready", READY_NOTE, "autoMergeOn"],
      ["REBASE"],
    ]);
  });

  test("auto-merge whose method was never kept is not turned back on by any method Tend picks: the tender is told so once", async () => {
    const { g, tender, from } = await waitingWith(4, UNSAID_AUTO, []);
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    mutates(g, 1);
    comments(g, 1);
    await look(g);
    await look(g);
    expect([
      didFrom(g, from),
      lettersTo(g, idOf(tender)).filter((one) =>
        one.includes("which way it merged was not kept"),
      ).length,
    ]).toEqual([["ready", READY_NOTE], 1]);
  });

  test("two keeps of B at once post the ready comment once", async () => {
    const { g, tender, from } = await waitingOn(4, []);
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    mutates(g, 4);
    comments(g, 2);
    await Promise.all([
      tender.call("pr.keepBlocks", { ...B }),
      tender.call("pr.keepBlocks", { ...B }),
    ]);
    expect(didFrom(g, from).filter((one) => one === READY_NOTE)).toEqual([
      READY_NOTE,
    ]);
  });

  test("B merged outside Tend: when A merges nothing is written to B, what blocked it is forgotten, and the next look reads nothing", async () => {
    const { g, from } = await waitingOn(4, []);
    stands(g, 4, "merged", 1);
    shows(g, DRAFT, { state: "MERGED" });
    shows(g, DRAFT, { state: "MERGED" });
    await look(g);
    const sent = allSent(g).length;
    await look(g);
    expect([didFrom(g, from), allSent(g).length - sent]).toEqual([[], 0]);
  });

  test("B closed outside Tend: when A merges nothing is written to B, its tender is told once, and what blocks it stays for a reopen", async () => {
    const { g, tender } = await waitingOn(4, []);
    shows(g, DRAFT);
    stands(g, 4, "open", 1);
    comments(g, 1);
    doneOf(await waits(tender, { ...B, on: "check: deploy" }));
    shows(g, DRAFT);
    shows(g, DRAFT);
    stands(g, 4, "open", 1);
    comments(g, 1);
    doneOf(
      await g.press(g.home).call("pr.waitFor", { ...B, on: "approvals: 9" }),
    );
    const from = allSent(g).length;
    stands(g, 4, "merged", 2);
    shows(g, DRAFT, { state: "CLOSED" });
    await look(g);
    stands(g, 4, "merged", 1);
    shows(g, DRAFT, { state: "CLOSED" });
    await look(g);
    shows(g, DRAFT);
    expect([
      didFrom(g, from),
      lettersTo(g, idOf(tender)).filter((one) =>
        one.includes("o/r#1 is closed"),
      ).length,
      await blockedBy(tender),
    ]).toEqual([[], 1, ["#4", "check: deploy", "approvals: 9"]]);
  });

  test("the look asks Tend for the keep as a call Safety judges: when Safety refuses it nothing is written, and the looker is told once", async () => {
    const { g, tender, from } = await waitingIn(
      supervisedBy("t0ken", refusingKeeps),
      4,
      AUTO,
      [],
    );
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    await look(g);
    await look(g);
    expect([
      didFrom(g, from),
      lettersTo(g, idOf(tender)).filter((one) => one.includes(KEEP_REFUSED))
        .length,
    ]).toEqual([[], 1]);
  });

  test("A merges while B's CI still runs: nothing is readied and auto-merge stays off on the draft; once CI is green the next look readies it and turns auto-merge on", async () => {
    const RUNNING: Pull = {
      commits: {
        nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }],
      },
    };
    const { g, from } = await waitingOn(4, []);
    stands(g, 4, "merged", 2);
    shows(g, DRAFT, RUNNING);
    shows(g, DRAFT, RUNNING);
    runs(g, 4);
    await look(g);
    const first = didFrom(g, from);
    shows(g, DRAFT);
    shows(g, DRAFT);
    mutates(g, 2);
    comments(g, 1);
    await look(g);
    expect([first, didFrom(g, from)]).toEqual([
      [],
      ["ready", READY_NOTE, "autoMergeOn"],
    ]);
  });

  test("a keep that fails where no look will come back says that nothing looks again by itself and names pr.keepBlocks", async () => {
    const g = planted("t0ken");
    const person = g.press(g.home);
    shows(g, AUTO);
    stands(g, 4, "open", 1);
    answer(g.world.http, status(502, [], ""));
    answer(g.world.http, status(502, [], ""));
    comments(g, 1);
    const set = await waits(person, { ...B, on: "#4" });
    expect([set.kind, why(set).endsWith(NOBODY_LOOKS)]).toEqual([
      "refused",
      true,
    ]);
  });

  test("a block naming a pull request in another repository is refused in words when it is written", async () => {
    const g = planted("t0ken");
    const refused: Answer = await g
      .wear("fixer")
      .call("pr.waitFor", { ...B, on: "o/other#4" });
    expect([
      refused.kind,
      why(refused).startsWith(
        '"o/other#4" is nothing that ends by itself: write one of #<pr>',
      ),
    ]).toEqual(["refused", true]);
  });
});

describe("every waiting record is read on every look, each wait write is done once, a refusal GitHub answered is not a fault, and the record follows the effect (PULL-10, round 4)", () => {
  test("S1: an auto-merge off GitHub failed under an accepted draft is sent again on the next look, and the draft is not", async () => {
    const g = planted("t0ken");
    const tender = g.wear("fixer");
    await tender.call("pr.take", B);
    shows(g, AUTO);
    stands(g, 4, "open", 1);
    answer(g.world.http, status(502, [], ""));
    mutates(g, 1);
    comments(g, 1);
    const set = await waits(tender, { ...B, on: "#4" });
    const from = allSent(g).length;
    stands(g, 4, "open", 2);
    shows(g, DRAFT, AUTO);
    shows(g, DRAFT, AUTO);
    mutates(g, 1);
    await look(g);
    expect([set.kind, didFrom(g, from)]).toEqual(["refused", ["autoMergeOff"]]);
  });

  test("a pull request the person readied by hand while it waits is left as it is, with an approvals block as without (N6)", async () => {
    const left = async (
      blocks: readonly string[],
    ): Promise<readonly string[]> => {
      const g = planted("t0ken");
      await waitsIn(g, g.wear("fixer"), 1, blocks);
      const from = allSent(g).length;
      stands(g, 4, "open", 2);
      shows(g);
      shows(g);
      mutates(g, 2);
      comments(g, 2);
      await look(g);
      return didFrom(g, from);
    };
    expect([await left(["#4"]), await left(["#4", "approvals: 1"])]).toEqual([
      [],
      [],
    ]);
  });

  test("S2: an approvals block that is met, with nothing drafted and auto-merge off, writes nothing and tells nobody over three looks", async () => {
    const g = planted("t0ken");
    const tender = g.wear("fixer");
    await waitsIn(g, tender, 1, ["approvals: 1"]);
    const from = allSent(g).length;
    Array.from({ length: 6 }).forEach(() => shows(g));
    mutates(g, 2);
    await look(g);
    await look(g);
    await look(g);
    expect([didFrom(g, from), lettersTo(g, idOf(tender))]).toEqual([[], []]);
  });

  test("S3: a keep racing the person's pr.unblock brings no block back, and nothing drafts the pull request again", async () => {
    const { g, tender, from } = await waitingOn(4, []);
    shows(g);
    shows(g);
    stands(g, 4, "open", 1);
    shows(g);
    mutates(g, 1);
    comments(g, 2);
    const [kept, cleared] = await Promise.all([
      tender.call("pr.keepBlocks", { ...B }),
      g.press(g.home).call("pr.unblock", { ...B, by: "#4" }),
    ]);
    shows(g);
    expect([
      kept.kind,
      cleared.kind,
      await blockedBy(tender),
      didFrom(g, from).includes("draft"),
    ]).toEqual(["done", "done", [], false]);
  });

  test("two keeps at once after A merges post the ready comment once, and the next look finds nothing owed", async () => {
    const { g, tender, from } = await waitingOn(4, []);
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    mutates(g, 4);
    comments(g, 2);
    await Promise.all([
      tender.call("pr.keepBlocks", { ...B }),
      tender.call("pr.keepBlocks", { ...B }),
    ]);
    const sent = allSent(g).length;
    shows(g, AUTO);
    shows(g, AUTO);
    await look(g);
    expect([
      didFrom(g, from).filter((one) => one === READY_NOTE).length,
      didFrom(g, sent),
    ]).toEqual([1, []]);
  });

  test("S4: auto-merge on that GitHub answers no to is not a failure: it is sent once, the tender is told once in words, and the next looks write nothing", async () => {
    const { g, tender, from } = await waitingOn(4, []);
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    mutates(g, 1);
    answer(g.world.http, answeredNo("Pull request is in clean status"));
    comments(g, 1);
    await look(g);
    const first = await outcomes(g);
    Array.from({ length: 6 }).forEach(() => shows(g));
    mutates(g, 3);
    await look(g);
    await look(g);
    await look(g);
    const letters = lettersTo(g, idOf(tender));
    expect([
      first.map((one) => (one as { readonly kind: string }).kind),
      methodsFrom(g, from).length,
      letters.length,
      letters[0]?.includes("can merge now"),
    ]).toEqual([["settled"], 1, 1, true]);
  });

  test("S5: the draft a check block makes is kept as Tend's, so when the check passes the pull request is readied and auto-merge goes back on", async () => {
    const g = await agreed(1);
    const tender = g.wear("fixer");
    await tender.call("pr.take", B);
    const from = allSent(g).length;
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    doneOf(await waits(tender, { ...B, on: "check: deploy" }));
    shows(g, DRAFT, CHECKED("deploy"));
    shows(g, DRAFT, CHECKED("deploy"));
    mutates(g, 2);
    comments(g, 2);
    await look(g);
    expect(
      didFrom(g, from).filter((one) => !one.startsWith("comment")),
    ).toEqual(["autoMergeOff", "draft", "ready", "autoMergeOn"]);
  });

  test("a look over three pull requests waiting on open ones reads each waited-on pull request once and each waiting one once, and writes nothing", async () => {
    const g = planted("t0ken");
    const tender = g.wear("fixer");
    await waitsIn(g, tender, 1, ["#4"]);
    await waitsIn(g, tender, 2, ["#5"]);
    await waitsIn(g, tender, 3, ["#6"]);
    const from = allSent(g).length;
    stands(g, 4, "open", 1);
    stands(g, 5, "open", 1);
    stands(g, 6, "open", 1);
    showsOf(g, 1, DRAFT);
    showsOf(g, 2, DRAFT);
    showsOf(g, 3, DRAFT);
    await look(g);
    const reads = allSent(g)
      .slice(from)
      .map((one) =>
        one.url === GRAPHQL ? "detail" : one.url.replace(REST, ""),
      )
      .sort();
    expect([reads, didFrom(g, from)]).toEqual([
      ["/pulls/4", "/pulls/5", "/pulls/6", "detail", "detail", "detail"],
      [],
    ]);
  });

  test("D3: three pull requests waiting on the same one share one observation of it per look, read once whatever else each waits on", async () => {
    const g = planted("t0ken");
    const tender = g.wear("fixer");
    await waitsIn(g, tender, 1, ["#4"]);
    await waitsIn(g, tender, 2, ["#4", "#5"]);
    await waitsIn(g, tender, 3, ["#4"]);
    const from = allSent(g).length;
    stands(g, 4, "open", 1);
    stands(g, 5, "open", 1);
    for (const n of [1, 2, 3]) showsOf(g, n, DRAFT);
    await look(g);
    const reads = allSent(g)
      .slice(from)
      .filter((one) => one.url !== GRAPHQL)
      .map((one) => one.url.replace(REST, ""))
      .sort();
    expect([reads, didFrom(g, from)]).toEqual([["/pulls/4", "/pulls/5"], []]);
  });

  test("R1: an untyped GraphQL error on auto-merge on is a fault: the look fails, auto-merge is not given up, and the next look sends it again", async () => {
    const { g, tender, from } = await waitingOn(4, []);
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    mutates(g, 1);
    answer(
      g.world.http,
      ok({
        data: null,
        errors: [
          {
            message:
              "Something went wrong while executing your query. This may be the result of a timeout",
          },
        ],
      }),
    );
    comments(g, 1);
    await look(g);
    const first = await outcomes(g);
    shows(g);
    shows(g);
    mutates(g, 1);
    await look(g);
    const letters = lettersTo(g, idOf(tender));
    expect([
      first.map((one) => (one as { readonly kind: string }).kind),
      methodsFrom(g, from).length,
      letters.some((one) => one.includes("can merge now")),
    ]).toEqual([["failed"], 2, false]);
  });

  test("a spent allowance gives up no write: auto-merge refused for it is owed still, and sent again once the allowance is back", async () => {
    const { g, tender, from } = await waitingOn(4, []);
    stands(g, 4, "merged", 2);
    shows(g, DRAFT);
    shows(g, DRAFT);
    mutates(g, 1);
    answer(g.world.http, spentAnswer(g.clock.now() + 6 * 60_000));
    comments(g, 1);
    await look(g);
    const first = methodsFrom(g, from).length;
    shows(g);
    shows(g);
    mutates(g, 1);
    await look(g);
    expect([
      first,
      methodsFrom(g, from).length,
      lettersTo(g, idOf(tender)).some((one) => one.includes("can merge now")),
    ]).toEqual([1, 2, false]);
  });

  test("R1: an untyped GraphQL error on a wait's draft is a fault: the draft is owed again on the next look", async () => {
    const g = planted("t0ken");
    const tender = g.wear("fixer");
    await tender.call("pr.take", B);
    shows(g);
    stands(g, 4, "open", 1);
    answer(
      g.world.http,
      ok({
        data: null,
        errors: [
          {
            message:
              "Something went wrong while executing your query. This may be the result of a timeout",
          },
        ],
      }),
    );
    await waits(tender, { ...B, on: "#4" });
    const from = allSent(g).length;
    stands(g, 4, "open", 2);
    shows(g);
    shows(g);
    mutates(g, 1);
    comments(g, 1);
    await look(g);
    expect(
      didFrom(g, from).filter((one) => !one.startsWith("comment")),
    ).toEqual(["draft"]);
  });
});

describe("a wait several hands hold is looked at and worded for all of them", () => {
  const blockAs = async (g: Garden, holder: Tend): Promise<void> => {
    shows(g, DRAFT);
    stands(g, 4, "open", 2);
    comments(g, 2);
    doneOf(await waits(holder, { ...B, on: "#4" }));
  };

  const afterMerging = async (first: "person" | "fixer"): Promise<number> => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    const person = g.press(g.home);
    for (const holder of first === "person" ? [person, fixer] : [fixer, person])
      await blockAs(g, holder);
    stands(g, 4, "merged", 3);
    shows(g, DRAFT);
    shows(g, DRAFT);
    mutates(g, 2);
    comments(g, 2);
    await look(g);
    return (await outcomes(g)).length;
  };

  test("an untended pull request whose wait the person and a live Tendy both hold is looked at again, whoever set it first", async () => {
    expect([await afterMerging("person"), await afterMerging("fixer")]).toEqual(
      [1, 1],
    );
  });

  const closedWords = async (
    holders: (g: Garden, tender: Tend) => readonly Tend[],
  ): Promise<readonly string[]> => {
    const g = planted("t0ken");
    const tender = g.wear("fixer");
    await tender.call("pr.take", B);
    for (const holder of holders(g, tender)) await blockAs(g, holder);
    stands(g, 4, "closed", 2);
    await look(g);
    return lettersTo(g, idOf(tender));
  };

  const closedSo =
    "#4 closed without merging. Find out what o/r#1 still needs.";

  test("a closed pull request the tender and the person both wait for is removed by the person alone, whichever set it first", async () => {
    const words = `${closedSo} Keep the person's wait in place and ask about a replacement if needed.`;
    expect([
      await closedWords((g, tender) => [tender, g.press(g.home)]),
      await closedWords((g, tender) => [g.press(g.home), tender]),
    ]).toEqual([[words], [words]]);
  });
});

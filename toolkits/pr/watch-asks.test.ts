import { describe, expect, test } from "bun:test";
import { defineRole, type Json, type Tend, type TendyId } from "tend";
import { garden, type Garden } from "tend/testing";

import github from "../github/index";
import {
  answer,
  detailIn,
  detailOf,
  head,
  ok,
  pull,
  onGitHub,
  SQUASH_ONLY,
  startOf,
  status,
  TEND,
  type Answered,
  type Pull,
} from "../github/fixtures";
import { allSent, ONE, plantAccepted, keeping } from "./fixtures";
import pr from "./index";
import { keyOf } from "./record";
import { WATCH_LOOK_MS } from "./watch";

const REQUESTED =
  "https://api.github.com/repos/o/r/pulls/1/requested_reviewers";
const PUSHED = "2026-01-05T08:00:00.000Z";
const role = defineRole({
  id: "fixer",
  tools: [...Object.keys(pr.tools).map((name) => `pr.${name}`), "github.pulls"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const reviewNode = (
  id: string,
  login: string,
  state: string,
  at: string,
): Json => ({
  id,
  author: { __typename: "User", login },
  authorAssociation: "MEMBER",
  state,
  body: "",
  commit: { oid: at },
});

const stale = (changes: Pull = {}): Pull => ({
  ...pull(1, 2),
  author: { __typename: "User", login: TEND },
  isDraft: false,
  state: "OPEN",
  commits: {
    nodes: [
      {
        commit: {
          committedDate: PUSHED,
          statusCheckRollup: { state: "SUCCESS" },
        },
      },
    ],
  },
  reviewRequests: { nodes: [] },
  reviews: {
    pageInfo: { hasPreviousPage: false, startCursor: null },
    nodes: [
      reviewNode("R0", "fern-dev", "COMMENTED", head(1, 1)),
      reviewNode("R1", "moss-dev", "COMMENTED", head(1, 1)),
    ],
  },
  ...changes,
});

const requests = (g: Garden): readonly Json[] =>
  allSent(g)
    .filter((sent) => sent.method === "POST" && sent.url === REQUESTED)
    .map((sent) => sent.body);

const lookShown = async (
  first: Answered,
  second: Answered,
): Promise<Garden> => {
  const g = garden({ toolkits: [github, keeping], roles: [role] });
  onGitHub(g.world, "t0ken");
  g.choose("automations", "on");
  await g.wear("fixer").call("pr.take", ONE);
  await plantAccepted(g, head(1, 2), "robin/pr-1");
  answer(g.world.http, first);
  answer(g.world.http, second);
  g.world.http.respond("POST", REQUESTED, ok({}));
  await g.advance(WATCH_LOOK_MS);
  await g.acted();
  return g;
};

const lookWith = (first: Pull, second: Pull): Promise<Garden> =>
  lookShown(
    detailOf(first, { login: TEND }),
    detailOf(second, { login: TEND }),
  );

describe("the watch's re-request of reviewers is decided at the request's own last read", () => {
  test("control: nothing changes between the watch's read and the request's read, so both are asked", async () => {
    expect(requests(await lookWith(stale(), stale()))).toEqual([
      { reviewers: ["fern-dev", "moss-dev"], team_reviewers: [] },
    ]);
  });

  test("a reviewer who reviewed the current head during the request's own read is not asked again", async () => {
    const reviewedNow = stale({
      reviews: {
        pageInfo: { hasPreviousPage: false, startCursor: null },
        nodes: [
          reviewNode("R0", "fern-dev", "COMMENTED", head(1, 1)),
          reviewNode("R1", "moss-dev", "COMMENTED", head(1, 1)),
          reviewNode("R2", "fern-dev", "APPROVED", head(1, 2)),
        ],
      },
    });
    expect(requests(await lookWith(stale(), reviewedNow))).toEqual([
      { reviewers: ["moss-dev"], team_reviewers: [] },
    ]);
  });

  test("a pull request moved back to draft during the request's own read asks nobody", async () => {
    expect(requests(await lookWith(stale(), stale({ isDraft: true })))).toEqual(
      [],
    );
  });

  test("a pull request merged during the request's own read asks nobody", async () => {
    expect(
      requests(
        await lookWith(
          stale(),
          stale({ state: "MERGED", mergedAt: "2026-01-05T09:30:00Z" }),
        ),
      ),
    ).toEqual([]);
  });
});

describe("an outvoted reviewer is not asked again once the request's own read shows the outvote", () => {
  const AT = head(1, 2);
  const STALE = head(1, 1);
  const voted = (
    id: string,
    login: string,
    state: string,
    at: string,
    submittedAt: string,
  ): Json => ({
    id,
    author: { __typename: "User", login },
    authorAssociation: "MEMBER",
    state,
    submittedAt,
    body: "",
    commit: { oid: at },
  });
  const CR = voted(
    "R0",
    "wren",
    "CHANGES_REQUESTED",
    STALE,
    "2026-01-05T07:00:00Z",
  );
  const ANA = voted("R1", "ana", "APPROVED", AT, "2026-01-05T08:30:00Z");
  const LEE = voted("R2", "lee", "APPROVED", AT, "2026-01-05T08:40:00Z");
  const shown = (reviews: readonly Json[]): Answered =>
    detailIn(
      SQUASH_ONLY,
      {
        ...pull(1, 2),
        id: "PR_kettle_1",
        author: { __typename: "User", login: TEND },
        isMergeQueueEnabled: true,
        commits: {
          nodes: [
            {
              commit: {
                committedDate: PUSHED,
                statusCheckRollup: { state: "SUCCESS" },
              },
            },
          ],
        },
        reviewThreads: { nodes: [] },
        comments: { nodes: [] },
        reviewDecision: "CHANGES_REQUESTED",
        reviews: startOf(reviews),
        timelineItems: startOf([]),
      },
      { login: TEND },
    );

  test("control: one approval in both reads, so wren is asked again", async () => {
    expect(
      requests(await lookShown(shown([CR, ANA]), shown([CR, ANA]))),
    ).toEqual([{ reviewers: ["wren"], team_reviewers: [] }]);
  });

  test("the second approval arrives during the request's own read: wren is not asked", async () => {
    expect(
      requests(await lookShown(shown([CR, ANA]), shown([CR, ANA, LEE]))),
    ).toEqual([]);
  });
});

describe("a request the request's own read narrows", () => {
  const kit = {
    ...pr,
    tools: {
      ...pr.tools,
      peek: {
        says: "Reads a value pr keeps.",
        input: { key: "string" },
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend: Tend, input: { readonly key: string }) => ({
          kind: "done",
          done: { value: await tend.store.get(input.key) },
        }),
      },
    },
  } as typeof pr;
  const peeker = defineRole({
    id: "fixer",
    tools: [
      ...Object.keys(kit.tools).map((name) => `pr.${name}`),
      "github.pulls",
    ],
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });
  const BOTH_STALE = [
    reviewNode("R0", "fern-dev", "COMMENTED", head(1, 1)),
    reviewNode("R1", "moss-dev", "COMMENTED", head(1, 1)),
  ];
  const FERN_AT_HEAD = [
    ...BOTH_STALE,
    reviewNode("R2", "fern-dev", "APPROVED", head(1, 2)),
  ];
  const shownWith = (reviews: readonly Json[]): Answered =>
    detailOf(
      stale({
        reviews: {
          pageInfo: { hasPreviousPage: false, startCursor: null },
          nodes: [...reviews],
        },
      }),
      { login: TEND },
    );
  const setup = async () => {
    const g = garden({ toolkits: [github, kit], roles: [peeker] });
    onGitHub(g.world, "t0ken");
    g.choose("automations", "on");
    const tend = g.wear("fixer");
    await tend.call("pr.take", ONE);
    const me = (
      tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : g.home
    ) as TendyId;
    const asked = async (): Promise<{
      readonly asked: readonly { readonly login: string }[];
      readonly refused: readonly string[];
    } | null> => {
      const read = await tend.call("pr.peek", { key: `asking:${keyOf(ONE)}` });
      return read.kind === "done"
        ? ((
            read.done as unknown as {
              readonly value: {
                readonly asked: readonly { readonly login: string }[];
                readonly refused: readonly string[];
              } | null;
            }
          ).value ?? null)
        : null;
    };
    const toldRefused = (): number =>
      g
        .record()
        .mails.filter(
          (mail) =>
            mail.to === me &&
            mail.body.includes("GitHub refused to ask moss-dev"),
        ).length;
    return { g, asked, toldRefused };
  };

  test("only the reviewer actually asked is kept as asked", async () => {
    const { g, asked } = await setup();
    answer(g.world.http, shownWith(BOTH_STALE));
    answer(g.world.http, shownWith(FERN_AT_HEAD));
    g.world.http.respond("POST", REQUESTED, ok({}));
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    expect([
      requests(g),
      (await asked())?.asked.map((one) => one.login) ?? [],
    ]).toEqual([
      [{ reviewers: ["moss-dev"], team_reviewers: [] }],
      ["moss-dev"],
    ]);
  });

  test("GitHub refusing the narrowed request still tells the tender once that it refused moss-dev", async () => {
    const { g, asked, toldRefused } = await setup();
    answer(g.world.http, shownWith(BOTH_STALE));
    Array.from({ length: 3 }).forEach(() =>
      answer(g.world.http, shownWith(FERN_AT_HEAD)),
    );
    g.world.http.respond("POST", REQUESTED, status(422, [], ""));
    g.world.http.respond("POST", REQUESTED, status(422, [], ""));
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    expect([
      requests(g).length,
      (await asked())?.refused ?? [],
      toldRefused(),
    ]).toEqual([2, ["moss-dev"], 1]);
  });

  test("control: the same refusal with no narrowing tells the tender once", async () => {
    const { g, toldRefused } = await setup();
    Array.from({ length: 4 }).forEach(() =>
      answer(g.world.http, shownWith(BOTH_STALE)),
    );
    g.world.http.respond("POST", REQUESTED, status(422, [], ""));
    g.world.http.respond("POST", REQUESTED, ok({}));
    g.world.http.respond("POST", REQUESTED, status(422, [], ""));
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    expect(toldRefused()).toBe(1);
  });
});

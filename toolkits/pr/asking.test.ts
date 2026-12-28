import { describe, expect, test } from "bun:test";
import { defineRole, type Json, type TendyId } from "tend";
import { garden, type Garden } from "tend/testing";

import github from "../github/index";
import {
  answer,
  detailOf,
  head,
  ok,
  pull,
  onGitHub,
  signedIn,
  status,
  TEND,
  type Pull,
} from "../github/fixtures";
import { allSent, doneOf, ONE } from "./fixtures";
import pr from "./index";
import { WATCH_LOOK_MS } from "./watch";

const REQUESTED =
  "https://api.github.com/repos/o/r/pulls/1/requested_reviewers";
const AUTHOR = { __typename: "User", login: TEND };
const GRAPHQL = "https://api.github.com/graphql";
const WHOLE = { hasPreviousPage: false, startCursor: null };

const role = (id: string) =>
  defineRole({
    id,
    tools: [
      ...Object.keys(pr.tools).map((name) => `pr.${name}`),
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

type Shown = {
  readonly version: number;
  readonly draft: boolean;
  readonly state: string;
  readonly ci: string | null;
  /** The one check that ran, where GitHub names it. */
  readonly check?: string;
  readonly pushed: string;
  readonly requested: readonly string[];
  readonly reviews: readonly (readonly [string, number])[];
  readonly bots: readonly (readonly [string, number])[];
};

const PUSHED = "2026-01-05T08:00:00.000Z";

const READY: Shown = {
  version: 2,
  draft: false,
  state: "OPEN",
  ci: "SUCCESS",
  pushed: PUSHED,
  requested: [],
  reviews: [],
  bots: [],
};

const FIRST: Shown = { ...READY, version: 1 };

const shownOf = (shown: Shown, number: number, author: string): Pull => ({
  ...pull(number, shown.version),
  author: { ...AUTHOR, login: author },
  isDraft: shown.draft,
  state: shown.state,
  commits: {
    nodes: [
      {
        commit: {
          committedDate: shown.pushed,
          statusCheckRollup:
            shown.ci === null
              ? null
              : {
                  state: shown.ci,
                  ...(shown.check === undefined
                    ? {}
                    : {
                        contexts: {
                          pageInfo: { hasNextPage: false },
                          nodes: [
                            {
                              __typename: "StatusContext",
                              context: shown.check,
                              state: shown.ci,
                            },
                          ],
                        },
                      }),
                },
        },
      },
    ],
  },
  reviewRequests: {
    nodes: shown.requested.map((login) => ({ requestedReviewer: { login } })),
  },
  reviews: {
    pageInfo: WHOLE,
    nodes: [
      ...shown.reviews.map(
        ([login, version]) => ["User", login, version] as const,
      ),
      ...shown.bots.map(([login, version]) => ["Bot", login, version] as const),
    ].map(([kind, login, version], at) => ({
      id: `R${at}`,
      author: { __typename: kind, login },
      authorAssociation: "MEMBER",
      state: "COMMENTED",
      body: "",
      commit: { oid: head(number, version) },
    })),
  },
});

type Tended = { readonly g: Garden; readonly me: TendyId };

const held = async (): Promise<Tended> => {
  const g = garden({ toolkits: [github, pr], roles: [role("fixer")] });
  onGitHub(g.world, "t0ken");
  g.choose("automations", "on");
  const tend = g.wear("fixer");
  await tend.call("pr.take", ONE);
  return {
    g,
    me: (tend.caller.who.kind === "tendy"
      ? tend.caller.who.tendy
      : g.home) as TendyId,
  };
};

const look = async (
  g: Garden,
  shown: Shown,
  reads: number,
): Promise<string | null> => {
  Array.from({ length: reads }).forEach(() =>
    answer(g.world.http, detailOf(shownOf(shown, 1, TEND), { login: TEND })),
  );
  await g.advance(WATCH_LOOK_MS);
  return (
    (await g.acted())
      .filter((one) => String(one.listener) === "watch")
      .map((one) =>
        one.outcome.kind === "failed"
          ? one.outcome.refusal.why
          : one.outcome.kind,
      )
      .at(-1) ?? null
  );
};

const requests = (g: Garden): readonly Json[] =>
  allSent(g)
    .filter((sent) => sent.method === "POST" && sent.url === REQUESTED)
    .map((sent) => sent.body);

const lettersTo = (g: Garden, tendy: TendyId): readonly string[] =>
  g
    .record()
    .mails.filter((mail) => mail.to === tendy)
    .map((mail) => mail.body);

const answering = (g: Garden, times: number): void => {
  Array.from({ length: times }).forEach(() =>
    g.world.http.respond("POST", REQUESTED, ok({})),
  );
};

describe("Tend asks again, from GitHub's facts alone, whoever reviewed an older head of a held pull request (AFTER-218)", () => {
  const STALE: Shown = {
    ...READY,
    reviews: [
      ["fern-dev", 1],
      ["moss-dev", 1],
    ],
  };

  test("only dismissing a change request retires older requests and a later review counts again", async () => {
    const events = (
      later: boolean,
      was: "CHANGES_REQUESTED" | "APPROVED",
    ): Pull => ({
      ...shownOf(READY, 1, TEND),
      reviews: {
        pageInfo: WHOLE,
        nodes: (later
          ? ["COMMENTED", "DISMISSED", "CHANGES_REQUESTED"]
          : ["COMMENTED", "DISMISSED"]
        ).map((state, i) => ({
          id: `R${i}`,
          author: { __typename: "User", login: "kim" },
          authorAssociation: "MEMBER",
          state,
          body: "",
          commit: { oid: head(1, 1) },
        })),
      },
      timelineItems: {
        pageInfo: WHOLE,
        nodes: [
          {
            actor: { __typename: "User", login: "ana" },
            review: { id: "R1" },
            previousReviewState: was,
          },
        ],
      },
    });
    for (const [was, later, ask] of [
      ["CHANGES_REQUESTED", false, false],
      ["CHANGES_REQUESTED", true, true],
      ["APPROVED", false, true],
    ] as const) {
      const { g } = await held();
      answering(g, 1);
      const shown = detailOf(events(later, was), { login: TEND });
      answer(g.world.http, shown);
      answer(g.world.http, shown);
      await g.advance(WATCH_LOOK_MS);
      await g.acted();
      expect(requests(g)).toEqual(
        ask ? [{ reviewers: ["kim"], team_reviewers: [] }] : [],
      );
    }
  });

  test("a person whose review stands on an older head and who is not requested now is asked again on the new head, in one request, through the holder's own call; a second look with nothing changed asks nobody", async () => {
    const { g } = await held();
    answering(g, 2);
    await look(g, STALE, 2);
    await look(g, STALE, 2);
    expect(requests(g)).toEqual([
      { reviewers: ["fern-dev", "moss-dev"], team_reviewers: [] },
    ]);
  });

  test("on a pull request nobody has reviewed yet, Tend asks nobody: whom to ask first is the Tendy's", async () => {
    const { g } = await held();
    await look(g, FIRST, 1);
    await look(g, READY, 1);
    expect(requests(g)).toEqual([]);
  });

  test("a person requested now, one with a review at the head, the author, and a bot are not asked", async () => {
    const { g } = await held();
    answering(g, 1);
    await look(
      g,
      {
        ...READY,
        requested: ["fern-dev"],
        reviews: [
          ["fern-dev", 1],
          ["moss-dev", 1],
          ["moss-dev", 2],
          [TEND, 1],
          ["reed-dev", 1],
        ],
        bots: [["kettle-bot", 1]],
      },
      2,
    );
    expect(requests(g)).toEqual([
      { reviewers: ["reed-dev"], team_reviewers: [] },
    ]);
  });

  test("asked once on a head, a person is asked again on a later head only after a newer review, and never when taken off by hand with no newer review", async () => {
    const { g } = await held();
    answering(g, 2);
    await look(g, { ...READY, reviews: [["fern-dev", 1]] }, 2);
    await look(g, { ...READY, version: 3, reviews: [["fern-dev", 1]] }, 1);
    await look(
      g,
      {
        ...READY,
        version: 4,
        reviews: [
          ["fern-dev", 1],
          ["fern-dev", 3],
        ],
      },
      2,
    );
    expect(requests(g)).toEqual([
      { reviewers: ["fern-dev"], team_reviewers: [] },
      { reviewers: ["fern-dev"], team_reviewers: [] },
    ]);
  });

  test("a draft, a closed or merged pull request, and checks not green yet ask nobody", async () => {
    const shown: readonly Shown[] = [
      { ...STALE, draft: true },
      { ...STALE, state: "CLOSED" },
      { ...STALE, state: "MERGED" },
      { ...STALE, ci: "PENDING" },
      { ...STALE, ci: "FAILURE" },
    ];
    const sent: (readonly Json[])[] = [];
    for (const one of shown) {
      const { g } = await held();
      await look(g, one, 1);
      sent.push(requests(g));
    }
    expect(sent).toEqual(shown.map(() => []));
  });

  test("a red check asks nobody again, unless the person named it as waiting for approvals", async () => {
    const asked = async (named: string): Promise<number> => {
      const { g } = await held();
      g.choose("pr.approvalChecks", named);
      answering(g, 1);
      await look(g, { ...STALE, ci: "FAILURE", check: "approvals" }, 2);
      return requests(g).length;
    };
    expect([await asked(""), await asked("approvals")]).toEqual([0, 1]);
  });

  test("a pull request nobody holds, and automations off in the garden, read nothing", async () => {
    const off = await held();
    off.g.choose("automations", "off");
    await off.g.advance(WATCH_LOOK_MS);
    const nobody = garden({ toolkits: [github, pr], roles: [role("fixer")] });
    signedIn(nobody.world.processes, "t0ken");
    nobody.choose("automations", "on");
    nobody.wear("fixer");
    await nobody.advance(WATCH_LOOK_MS);
    expect(
      [off.g, nobody].map(
        (g) =>
          allSent(g).filter(
            (sent) => sent.url !== "https://api.github.com/user",
          ).length,
      ),
    ).toEqual([0, 0]);
  });

  test("a fault reading GitHub asks nobody", async () => {
    const { g } = await held();
    answer(g.world.http, status(500, [], ""));
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    expect(requests(g)).toEqual([]);
  });

  test("a request GitHub does not take fails the look in words that leave the Tendy nothing to do, writes no letter of its own, and is tried again on the next look", async () => {
    const { g, me } = await held();
    const shown: Shown = { ...READY, reviews: [["fern-dev", 1]] };
    g.world.http.respond("POST", REQUESTED, status(500, [], ""));
    g.world.http.respond("POST", REQUESTED, status(500, [], ""));
    answering(g, 1);
    const before = lettersTo(g, me).length;
    const looks = [
      await look(g, shown, 2),
      await look(g, shown, 2),
      await look(g, shown, 2),
      await look(g, shown, 1),
    ];
    const failing =
      "Tend could not ask fern-dev to review https://github.com/o/r/pull/1 again this time: GitHub did not take the request. Tend tries again on its next look, and there is nothing for you to do.";
    expect([
      requests(g).length,
      lettersTo(g, me).length - before,
      looks,
    ]).toEqual([3, 0, [failing, failing, "settled", "settled"]]);
  });

  test("a head with no checks at all is asked once it is older than the review bot's head age, and a younger one waits", async () => {
    const young = await held();
    young.g.choose("pr.botNudgeAfter", "30");
    await look(
      young.g,
      {
        ...STALE,
        ci: null,
        pushed: new Date(young.g.clock.now() - 20 * 60_000).toISOString(),
      },
      1,
    );
    const old = await held();
    old.g.choose("pr.botNudgeAfter", "30");
    answering(old.g, 1);
    await look(
      old.g,
      {
        ...STALE,
        ci: null,
        pushed: new Date(old.g.clock.now() - 26 * 60_000).toISOString(),
      },
      2,
    );
    expect([requests(young.g), requests(old.g)]).toEqual([
      [],
      [{ reviewers: ["fern-dev", "moss-dev"], team_reviewers: [] }],
    ]);
  });

  test("of two held, ready, green pull requests, only the one the account Tend writes as wrote is asked again; the other is left as it is, with no failure and no letter", async () => {
    const { g, me } = await held();
    await g.tendOf(me).call("pr.take", { ...ONE, number: 2 });
    const before = lettersTo(g, me).length;
    answer(g.world.http, detailOf(shownOf(STALE, 1, TEND), { login: TEND }));
    answer(g.world.http, detailOf(shownOf(STALE, 1, TEND), { login: TEND }));
    answer(
      g.world.http,
      detailOf(shownOf(STALE, 2, "reed-dev"), { login: TEND }),
    );
    answering(g, 1);
    await g.advance(WATCH_LOOK_MS);
    const acted = (await g.acted())
      .filter((one) => String(one.listener) === "watch")
      .map((one) => one.outcome.kind);
    const posted = allSent(g)
      .filter(
        (sent) =>
          sent.method === "POST" && sent.url.endsWith("/requested_reviewers"),
      )
      .map((sent) => sent.url);
    expect([posted, acted, lettersTo(g, me).length - before]).toEqual([
      [REQUESTED],
      ["settled"],
      0,
    ]);
  });

  test("asking rides on the watch's own read: a look over two held pull requests reads each once from GitHub and no more", async () => {
    const { g, me } = await held();
    await g.tendOf(me).call("pr.take", { ...ONE, number: 2 });
    const before = allSent(g).filter((sent) => sent.url === GRAPHQL).length;
    answer(
      g.world.http,
      detailOf(
        shownOf({ ...STALE, requested: ["fern-dev", "moss-dev"] }, 1, TEND),
        { login: TEND },
      ),
    );
    answer(
      g.world.http,
      detailOf(
        shownOf({ ...STALE, requested: ["fern-dev", "moss-dev"] }, 2, TEND),
        { login: TEND },
      ),
    );
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    expect([
      allSent(g).filter((sent) => sent.url === GRAPHQL).length - before,
      requests(g),
    ]).toEqual([2, []]);
  });

  test("a name GitHub refuses is asked alone, kept so it is never posted again on that pull request, and told once by name, while the others are asked", async () => {
    const { g, me } = await held();
    const shown: Shown = {
      ...READY,
      reviews: [
        ["fern-dev", 1],
        ["nettle-dev", 1],
      ],
    };
    g.world.http.respond("POST", REQUESTED, status(422, [], ""));
    answering(g, 1);
    g.world.http.respond("POST", REQUESTED, status(422, [], ""));
    const before = lettersTo(g, me).length;
    await look(g, shown, 4);
    await look(g, shown, 1);
    await look(
      g,
      {
        ...shown,
        version: 3,
        reviews: [
          ["fern-dev", 1],
          ["nettle-dev", 1],
          ["nettle-dev", 2],
        ],
      },
      1,
    );
    expect([requests(g), lettersTo(g, me).slice(before)]).toEqual([
      [
        { reviewers: ["fern-dev", "nettle-dev"], team_reviewers: [] },
        { reviewers: ["fern-dev"], team_reviewers: [] },
        { reviewers: ["nettle-dev"], team_reviewers: [] },
      ],
      [
        "GitHub refused to ask nettle-dev to review https://github.com/o/r/pull/1, so Tend will not ask nettle-dev there again, and there is nothing for you to do.",
      ],
    ]);
  });

  test("a 403 on the post keeps nothing: the look fails and the next look posts again", async () => {
    const { g } = await held();
    const shown: Shown = { ...READY, reviews: [["fern-dev", 1]] };
    g.world.http.respond("POST", REQUESTED, status(403, [], ""));
    answering(g, 1);
    answer(g.world.http, detailOf(shownOf(shown, 1, TEND), { login: TEND }));
    answer(g.world.http, detailOf(shownOf(shown, 1, TEND), { login: TEND }));
    await g.advance(WATCH_LOOK_MS);
    const failed = (await g.acted())
      .filter((one) => String(one.listener) === "watch")
      .map((one) => one.outcome.kind);
    await look(g, shown, 2);
    expect([failed, requests(g).length]).toEqual([["failed"], 2]);
  });

  test("a reviewer GitHub refused is the holder's to ask: the holder reads that wait with the rest in pr.view and pr.owes, and another Tendy reads only the rest", async () => {
    const { g, me } = await held();
    const shown: Shown = { ...READY, reviews: [["nettle-dev", 1]] };
    g.world.http.respond("POST", REQUESTED, status(422, [], ""));
    await look(g, shown, 2);
    const bystander = g.wear("fixer");
    const holder = g.tendOf(me);
    const whos = async (
      tend: typeof bystander,
      read: string,
    ): Promise<readonly string[]> => {
      answer(
        g.world.http,
        detailOf(
          shownOf(
            { ...shown, ci: "FAILURE", requested: ["fern-dev"] },
            1,
            TEND,
          ),
          { login: TEND },
        ),
      );
      return (
        doneOf(
          await tend.call(
            read,
            read === "pr.view" ? { ...ONE, reading: "whole" } : ONE,
          ),
        ).waits as readonly { readonly who: string; readonly short: string }[]
      ).map((one) => `${one.who}: ${one.short}`);
    };
    const all = [
      "person: Manual",
      "ci: CI red",
      "you: nettle-dev: ask yourself",
      "reviewer: fern-dev requested",
    ];
    const rest = [
      "person: Manual",
      "ci: CI red",
      "reviewer: fern-dev requested",
    ];
    expect([
      await whos(holder, "pr.view"),
      await whos(holder, "pr.owes"),
      await whos(bystander, "pr.view"),
      await whos(bystander, "pr.owes"),
    ]).toEqual([all, all, rest, rest]);
  });
});

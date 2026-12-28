import { describe, expect, test } from "bun:test";
import {
  defineRole,
  defineToolkit,
  type Json,
  type Ruling,
  type Tend,
  type TendyId,
  type Toolkit,
} from "tend";
import { garden, type Garden } from "tend/testing";

import {
  answer,
  detailOf,
  head,
  ok,
  pull,
  onGitHub,
  status,
  TEND,
  type Pull,
} from "../github/fixtures";
import github from "../github/index";
import { allSent, doneOf, ONE, planted } from "./fixtures";
import pr from "./index";
import { BOT_NUDGE_SETTING } from "./landing";
import { NUDGE_AFTER_MINUTES, NUDGE_AFTER_SETTING } from "./nudge";
import { WATCH_LOOK_MS } from "./watch";

const LINK = "https://github.com/o/r/pull/1";
const COMMENTS = "https://api.github.com/repos/o/r/issues/1/comments";
const NUDGE = "@review-bot please resolve the threads you opened";
const PUSHED = "2026-01-05T08:30:00Z";
const BOT = { __typename: "Bot", login: "review-bot" };

const ripe = (...changes: readonly Pull[]): Pull =>
  Object.assign(
    {
      ...pull(1, 1),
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
      reviews: {
        pageInfo: { hasPreviousPage: false, startCursor: null },
        nodes: [
          {
            id: "RB",
            author: BOT,
            authorAssociation: "NONE",
            state: "COMMENTED",
            body: "3 nitpicks",
            commit: { oid: head(1, 0) },
          },
        ],
      },
      comments: {
        nodes: [
          {
            id: "C1",
            author: BOT,
            body: "Summary of the change",
            createdAt: "2026-01-04T08:00:00Z",
          },
        ],
      },
    },
    ...changes,
  );

type Watched = {
  readonly g: Garden;
  readonly tend: Tend;
  readonly me: TendyId;
};

const holding = async (
  g: Garden,
  role: string,
): Promise<{ readonly tend: Tend; readonly me: TendyId }> => {
  const tend = g.wear(role);
  const me = (
    tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : g.home
  ) as TendyId;
  await tend.call("pr.take", { owner: "o", repo: "r", number: 1 });
  return { tend, me };
};

const watched = async (nudge: string): Promise<Watched> => {
  const g = planted("t0ken");
  if (nudge !== "") g.choose("pr.botNudge", nudge);
  return { g, ...(await holding(g, "fixer")) };
};

const CARRIES_PR = defineRole({
  id: "bystander",
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: ["pr"],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const notNow = (rulings: Ruling[]): Toolkit =>
  defineToolkit({
    id: "not-now",
    name: "Not now",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {},
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: {
      covers: "owner",
      supervisors: [
        {
          id: "not-now",
          when: async (_tend, call) =>
            call.gated.kind === "tool" && call.gated.call === "pr.resolveBot"
              ? true
              : null,
          then: async () =>
            rulings.shift() ?? {
              kind: "allow",
              reason: "the person allows it",
              words: null,
            },
        },
      ],
      helpers: [],
    },
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const READS_ONLY = defineRole({
  id: "reader",
  tools: ["pr.view", "pr.owes", "pr.take"],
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

const lettersTo = (g: Garden, tendy: TendyId): readonly string[] =>
  g
    .record()
    .mails.filter((mail) => mail.to === tendy)
    .map((mail) => mail.body);

const look = async (g: Garden, ...shown: readonly Pull[]): Promise<void> => {
  shown.forEach((one) => answer(g.world.http, detailOf(one, { login: TEND })));
  await g.advance(WATCH_LOOK_MS);
  await g.acted();
};

const said = (g: Garden): readonly string[] =>
  allSent(g)
    .filter((sent) => sent.method === "POST" && sent.url === COMMENTS)
    .map((sent) => String((sent.body as { readonly body: Json }).body));

const reads = (g: Garden): number =>
  allSent(g).filter((sent) => sent.url.endsWith("/graphql")).length;

const posting = (g: Garden): void =>
  g.world.http.respond(
    "POST",
    COMMENTS,
    ok({ id: 9, html_url: `${LINK}#issuecomment-9` }),
  );

describe("the review bot is asked again on the clock", () => {
  test("the comment that asks the bot is declared trimmed, as every reader of it trims what it compares", () => {
    expect(BOT_NUDGE_SETTING.control).toEqual({ kind: "text", trims: true });
  });

  test("pr looks every 15 minutes and declares the age a head must reach as a setting, 15 minutes unless the person chooses another", () => {
    expect(WATCH_LOOK_MS).toBe(15 * 60_000);
    expect([
      pr.settings.some((one) => one.id === NUDGE_AFTER_SETTING.id),
      NUDGE_AFTER_SETTING.default,
      NUDGE_AFTER_SETTING.control,
    ]).toEqual([
      true,
      "15",
      {
        kind: "select",
        options: [
          { value: "15", words: "15 minutes" },
          { value: "30", words: "30 minutes" },
          { value: "60", words: "An hour" },
        ],
      },
    ]);
    expect(
      NUDGE_AFTER_SETTING.control.kind === "select"
        ? NUDGE_AFTER_SETTING.control.options.map((one) => one.value)
        : [],
    ).toEqual([...NUDGE_AFTER_MINUTES]);
  });

  test("a quiet pull request is asked with no event, the clock alone: green at its head, the head old enough, the bot's review older and nobody asking since the push", async () => {
    const { g } = await watched(NUDGE);
    posting(g);
    await look(g, ripe(), ripe());
    expect(said(g)).toEqual([NUDGE]);
  });

  test("a red check the person named as waiting for approvals does not hold the ask back", async () => {
    const { g } = await watched(NUDGE);
    g.choose("pr.approvalChecks", "approvals");
    posting(g);
    const waiting = ripe({
      commits: {
        nodes: [
          {
            commit: {
              committedDate: PUSHED,
              statusCheckRollup: {
                state: "FAILURE",
                contexts: {
                  pageInfo: { hasNextPage: false },
                  nodes: [
                    {
                      __typename: "StatusContext",
                      context: "approvals",
                      state: "FAILURE",
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    });
    await look(g, waiting, waiting);
    expect(said(g)).toEqual([NUDGE]);
  });

  test("it is asked once per head: the next looks post nothing, and a new head is asked again", async () => {
    const { g } = await watched(NUDGE);
    posting(g);
    posting(g);
    await look(g, ripe(), ripe());
    await look(g, ripe());
    await look(
      g,
      ripe({ headRefOid: head(1, 2) }),
      ripe({ headRefOid: head(1, 2) }),
    );
    expect(said(g)).toEqual([NUDGE, NUDGE]);
  });

  test("a push on the final read posts nothing and tells no one, and the next look judges the new head", async () => {
    const { g, me } = await watched(NUDGE);
    posting(g);
    const moved = ripe({ headRefOid: head(1, 2) });
    await look(g, ripe(), moved);
    const first = said(g);
    await look(g, moved, moved);
    expect([first, said(g), lettersTo(g, me)]).toEqual([[], [NUDGE], []]);
  });

  test("only the holder asks: a Tendy whose role carries pr but holds nothing never asks, and the holder asks once though its role does not pick pr.resolveBot", async () => {
    const g = garden({
      toolkits: [github, pr],
      roles: [READS_ONLY, CARRIES_PR],
    });
    onGitHub(g.world, "t0ken");
    g.choose("pr.botNudge", NUDGE);
    const bystander = g.wear("bystander");
    const { me } = await holding(g, "reader");
    posting(g);
    posting(g);
    await look(g, ripe(), ripe(), ripe(), ripe());
    expect([said(g), lettersTo(g, me), lettersTo(g, idOf(bystander))]).toEqual([
      [NUDGE],
      [],
      [],
    ]);
  });

  const judged = async (
    rulings: Ruling[],
  ): Promise<{ readonly g: Garden; readonly me: TendyId }> => {
    const g = garden({
      toolkits: [github, pr, notNow(rulings)],
      roles: [READS_ONLY],
    });
    onGitHub(g.world, "t0ken");
    g.choose("pr.botNudge", NUDGE);
    const { me } = await holding(g, "reader");
    return { g, me };
  };

  const watchFailed = async (g: Garden): Promise<string | null> => {
    const outcome =
      (await g.acted()).filter((one) => String(one.listener) === "watch").at(-1)
        ?.outcome ?? null;
    return outcome !== null && outcome.kind === "failed"
      ? outcome.refusal.why
      : null;
  };

  test("a refusal by Safety of the ask posts nothing and is the look's own refusal in its words: pr keeps nothing and writes no letter of its own", async () => {
    const { g, me } = await judged([
      { kind: "refuse", reason: "not now", stands: "until the person speaks" },
    ]);
    posting(g);
    await look(g, ripe(), ripe());
    expect([said(g), lettersTo(g, me), await watchFailed(g)]).toEqual([
      [],
      [],
      "not-now refused pr.resolveBot: not now",
    ]);
  });

  test("Safety refusing the ask once, while what it read is so, is not a refusal kept at the head: the next look Safety allows posts it", async () => {
    const { g, me } = await judged([
      { kind: "refuse", reason: "not now", stands: "while what it read is so" },
    ]);
    posting(g);
    await look(g, ripe(), ripe());
    const first = said(g);
    await look(g, ripe(), ripe());
    expect([first, said(g), lettersTo(g, me)]).toEqual([[], [NUDGE], []]);
  });

  test("a Tendy from before records whose result names the pull request another holds: the two ask once between them", async () => {
    const g = planted("t0ken");
    g.choose("pr.botNudge", NUDGE);
    await g.wear("fixer").leaveResult("fixed", `${LINK} at abc1234.`);
    await holding(g, "fixer");
    posting(g);
    posting(g);
    await look(g, ripe(), ripe(), ripe(), ripe());
    expect(said(g)).toEqual([NUDGE]);
  });

  test("asked by the tool itself after someone asked since the push, nothing is posted", async () => {
    const { g, tend } = await watched(NUDGE);
    posting(g);
    answer(
      g.world.http,
      detailOf(
        ripe({
          comments: {
            nodes: [
              {
                id: "C2",
                author: { __typename: "User", login: "kim" },
                body: NUDGE,
                createdAt: "2026-01-05T08:40:00Z",
              },
            ],
          },
        }),
        { login: TEND },
      ),
    );
    const asked = doneOf(
      await tend.call("pr.resolveBot", { ...ONE, head: head(1, 1) }),
    );
    expect([asked.posted, said(g)]).toEqual([null, []]);
  });

  test("each of the five alone stops the post: checks not green, a head too young, the bot's review on this head, its last comment saying it is at work or has nothing to review, and someone asking since the push", async () => {
    const stopped = async (shown: Pull): Promise<readonly string[]> => {
      const { g } = await watched(NUDGE);
      posting(g);
      await look(g, shown, shown);
      return said(g);
    };
    const running: Pull = {
      commits: {
        nodes: [
          {
            commit: {
              committedDate: PUSHED,
              statusCheckRollup: { state: "PENDING" },
            },
          },
        ],
      },
    };
    const young: Pull = {
      commits: {
        nodes: [
          {
            commit: {
              committedDate: "2026-01-05T09:05:00Z",
              statusCheckRollup: { state: "SUCCESS" },
            },
          },
        ],
      },
    };
    const reviewedHere: Pull = {
      reviews: {
        pageInfo: { hasPreviousPage: false, startCursor: null },
        nodes: [
          {
            id: "RB",
            author: BOT,
            authorAssociation: "NONE",
            state: "COMMENTED",
            body: "",
            commit: { oid: head(1, 1) },
          },
        ],
      },
    };
    const working: Pull = {
      comments: {
        nodes: [
          {
            id: "C2",
            author: BOT,
            body: "Review in progress: I am looking at the new commits",
            createdAt: "2026-01-05T08:40:00Z",
          },
        ],
      },
    };
    const nothing: Pull = {
      comments: {
        nodes: [
          {
            id: "C2",
            author: BOT,
            body: "No new changes to review since the last pass.",
            createdAt: "2026-01-05T08:40:00Z",
          },
        ],
      },
    };
    const asked: Pull = {
      comments: {
        nodes: [
          {
            id: "C2",
            author: { __typename: "User", login: "kim" },
            body: NUDGE,
            createdAt: "2026-01-05T08:40:00Z",
          },
        ],
      },
    };
    expect([
      await stopped(ripe()),
      ...(await Promise.all(
        [running, young, reviewedHere, working, nothing, asked].map((one) =>
          stopped(ripe(one)),
        ),
      )),
    ]).toEqual([[NUDGE], [], [], [], [], [], []]);
  });

  test("another bot's comment after the review bot's does not hide that the review bot is at work", async () => {
    const { g } = await watched(NUDGE);
    posting(g);
    const masked: Pull = {
      comments: {
        nodes: [
          {
            id: "C2",
            author: BOT,
            body: "Review in progress: I am looking at the new commits",
            createdAt: "2026-01-05T08:40:00Z",
          },
          {
            id: "C3",
            author: { __typename: "Bot", login: "coverage-bot" },
            body: "Coverage is 91%",
            createdAt: "2026-01-05T08:45:00Z",
          },
        ],
      },
    };
    await look(g, ripe(masked), ripe(masked));
    expect(said(g)).toEqual([]);
  });

  test("the look reads GitHub itself, whatever the holder read moments before", async () => {
    const { g, tend } = await watched(NUDGE);
    posting(g);
    await g.advance(WATCH_LOOK_MS - 60_000);
    answer(
      g.world.http,
      detailOf(
        ripe({
          commits: {
            nodes: [
              {
                commit: {
                  committedDate: PUSHED,
                  statusCheckRollup: { state: "PENDING" },
                },
              },
            ],
          },
        }),
        { login: TEND },
      ),
    );
    await tend.call("pr.owes", { owner: "o", repo: "r", number: 1 });
    await look(g, ripe(), ripe());
    expect([reads(g), said(g)]).toEqual([3, [NUDGE]]);
  });

  test("an older head is ripe at the age the person chose", async () => {
    const { g } = await watched(NUDGE);
    g.choose("pr.botNudgeAfter", "60");
    posting(g);
    await look(g, ripe());
    const older = ripe({
      commits: {
        nodes: [
          {
            commit: {
              committedDate: "2026-01-05T07:00:00Z",
              statusCheckRollup: { state: "SUCCESS" },
            },
          },
        ],
      },
    });
    await look(g, older, older);
    expect(said(g)).toEqual([NUDGE]);
  });

  test("with no nudge set nothing is posted, and with no pull request named in the Tendy's own result GitHub is not read", async () => {
    const unset = await watched("");
    posting(unset.g);
    await look(unset.g, ripe());
    const g = planted("t0ken");
    g.choose("pr.botNudge", NUDGE);
    await g.wear("fixer").leaveResult("fixed", "abc1234: the lid stays on.");
    await look(g, ripe());
    expect([said(unset.g), reads(g)]).toEqual([[], 0]);
  });

  test("a refused post is one letter to the holder for that head, in the refusal's words, and no look tries that head again; the holder's own call still posts", async () => {
    const { g, tend, me } = await watched(NUDGE);
    g.world.http.respond("POST", COMMENTS, status(403, [], "{}"));
    await look(g, ripe(), ripe(), ripe());
    await look(g, ripe());
    const letters = lettersTo(g, me);
    expect([said(g).length, letters.length]).toEqual([1, 1]);
    expect(letters[0]).toStartWith(
      `The review bot was not asked again on ${LINK} at ${head(1, 1).slice(0, 7)}: `,
    );
    posting(g);
    answer(g.world.http, detailOf(ripe(), { login: TEND }));
    await tend.call("pr.resolveBot", { ...ONE, head: head(1, 1) });
    expect(said(g).length).toBe(2);
  });
});

import { describe, expect, test } from "bun:test";
import {
  defineRole,
  TOOL_DEADLINE_MS,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden, type Garden } from "tend/testing";

import { WRITE_STALL_MS } from "../github/client";
import github from "../github/index";
import {
  answer,
  detailOf,
  drive,
  head,
  ok,
  pull,
  onGitHub,
  status,
  TEND,
  type Pull,
} from "../github/fixtures";
import { allSent, doneOf, keeping, ONE } from "./fixtures";
import pr from "./index";
import { WATCH_LOOK_MS } from "./watch";

const LINK = "https://github.com/o/r/pull/1";
const COMMENTS = "https://api.github.com/repos/o/r/issues/1/comments";
const ASK = "@review-bot review";
const RESOLVE = "@review-bot resolve";
const PUSHED = "2026-01-05T08:30:00Z";
const START = Date.parse("2026-01-05T09:00:00Z");
const BOT = { __typename: "Bot", login: "review-bot" };
const NAMESAKE = { __typename: "User", login: "review-bot" };
const MINUTE = 60_000;

const at = (minutes: number): string =>
  new Date(START + minutes * MINUTE).toISOString();

type Shown = {
  readonly comments: readonly Json[];
  readonly checks: readonly Json[];
  readonly reviews: readonly Json[];
  readonly more: Pull;
};

const run = (
  name: string,
  state: string,
  conclusion: string | null,
  slug: string,
): Json => ({
  __typename: "CheckRun",
  name,
  status: state,
  conclusion,
  startedAt: PUSHED,
  checkSuite: { app: { slug } },
});

const posted = (context: string, state: string, login: string): Json => ({
  __typename: "StatusContext",
  context,
  state,
  creator: { login },
});

const UNIT = run("unit", "COMPLETED", "SUCCESS", "ci-runner");

const BOT_FAILED = posted("Review bot", "FAILURE", "review-bot[bot]");

const reviewBy = (id: string, author: Json, oid: string): Json => ({
  id,
  author,
  authorAssociation: "NONE",
  state: "COMMENTED",
  body: "3 nitpicks",
  commit: { oid },
});

const OLD_REVIEW = reviewBy("RB", BOT, head(1, 0));

const BOT_REVIEWED_HEAD = reviewBy("RH", BOT, head(1, 1));

const answeredThread = (
  body: string,
  comments: readonly { readonly replyTo: Json }[],
): Json => ({
  ...(BOT_REVIEWED_HEAD as { readonly [field: string]: Json }),
  id: "RT",
  body,
  comments: { totalCount: comments.length, nodes: comments },
});

const NAMESAKE_REVIEWED_HEAD = reviewBy("RN", NAMESAKE, head(1, 1));

const WHOLE = { hasPreviousPage: false, startCursor: null };

const CUT = { hasPreviousPage: true, startCursor: null };

const byLogin = (reviews: readonly Json[], login: string): Json => ({
  pageInfo: WHOLE,
  nodes: reviews.filter(
    (one) =>
      (one as { readonly author: { readonly login: string } }).author.login ===
      login,
  ),
});

const shownOf = (shown: Shown): Pull =>
  Object.assign(
    {
      ...pull(1, 1),
      commits: {
        nodes: [
          {
            commit: {
              committedDate: PUSHED,
              statusCheckRollup: {
                state: "PENDING",
                contexts: {
                  pageInfo: { hasNextPage: false },
                  nodes: shown.checks,
                },
              },
            },
          },
        ],
      },
      reviews: { pageInfo: WHOLE, nodes: shown.reviews },
      byBot: byLogin(shown.reviews, "review-bot"),
      byBotApp: byLogin(shown.reviews, "review-bot[bot]"),
      comments: { nodes: shown.comments },
    },
    shown.more,
  );

const RIPE: Shown = {
  comments: [],
  checks: [UNIT, BOT_FAILED],
  reviews: [OLD_REVIEW],
  more: {},
};

const atHead = (version: number): Shown => ({
  ...RIPE,
  more: { headRefOid: head(1, version) },
});

type Watched = {
  readonly g: Garden;
  readonly me: TendyId;
  readonly take: () => Promise<Answer>;
  readonly call: (name: string) => Promise<Answer>;
  readonly callAt: (name: string, at: string) => Promise<Answer>;
  readonly read: (key: string) => Promise<Json>;
  readonly plant: (key: string, value: Json) => Promise<Answer>;
};

const fixer = defineRole({
  id: "fixer",
  tools: [
    ...Object.keys(keeping.tools).map((name) => `pr.${name}`),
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

const unheld = (ask: string, resolve: string): Watched => {
  const g = garden({ toolkits: [github, keeping], roles: [fixer] });
  onGitHub(g.world, "t0ken");
  if (ask !== "") g.choose("pr.botAsk", ask);
  if (resolve !== "") g.choose("pr.botNudge", resolve);
  const tend = g.wear("fixer");
  const me = (
    tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : g.home
  ) as TendyId;
  return {
    g,
    me,
    take: () => tend.call("pr.take", ONE),
    call: (name) => tend.call(name, { ...ONE, head: head(1, 1) }),
    callAt: (name, at) => tend.call(name, { ...ONE, head: at }),
    read: async (key) =>
      doneOf(await tend.call("pr.peek", { key })).value ?? null,
    plant: (key, value) =>
      tend.call("pr.plant", { key, value: JSON.stringify(value) }),
  };
};

const watched = async (ask: string, resolve: string): Promise<Watched> => {
  const made = unheld(ask, resolve);
  await made.take();
  return made;
};

const show = (g: Garden, shown: Shown): void =>
  answer(g.world.http, detailOf(shownOf(shown), { login: TEND }));

const shows = (g: Garden, shown: Shown, times: number): void => {
  Array.from({ length: times }).forEach(() => show(g, shown));
};

const MOST_READS = 3;

const lookAfter = async (
  g: Garden,
  shown: Shown,
  after: number,
): Promise<void> => {
  shows(g, shown, MOST_READS);
  await g.advance(after);
  await g.acted();
};

const look = (g: Garden, shown: Shown): Promise<void> =>
  lookAfter(g, shown, WATCH_LOOK_MS);

const looks = (g: Garden, times: number, shown: Shown): Promise<void> =>
  Array.from({ length: times }).reduce<Promise<void>>(
    (before) => before.then(() => look(g, shown)),
    Promise.resolve(),
  );

const byHand = async (
  g: Garden,
  call: (name: string) => Promise<Answer>,
  shown: Shown,
): Promise<Answer> => {
  shows(g, shown, 2);
  return call("pr.askBot");
};

const postsSeen = (g: Garden): readonly string[] =>
  allSent(g)
    .filter((sent) => sent.method === "POST" && sent.url === COMMENTS)
    .map((sent) => String((sent.body as { readonly body: Json }).body));

const posting = (g: Garden, times: number): void => {
  Array.from({ length: times }).forEach((_, n) =>
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ id: 9 + n, html_url: `${LINK}#issuecomment-${9 + n}` }),
    ),
  );
};

const lettersTo = (g: Garden, tendy: TendyId): readonly string[] =>
  g
    .record()
    .mails.filter((mail) => mail.to === tendy)
    .map((mail) => mail.body);

const finalPosts = async (
  asks: number,
  last: Shown,
): Promise<readonly string[]> => {
  const { g } = await watched(ASK, RESOLVE);
  posting(g, asks + 1);
  await looks(g, asks, RIPE);
  const before = postsSeen(g).length;
  await look(g, last);
  return postsSeen(g).slice(before);
};

const SAYS = [
  "I couldn't produce a complete response to this request. Please try again.",
  "## Review rate limited\nThe next review is possible in 40 minutes.",
  "> Rate limited\n\nThat message comes from the gateway; this pull request handles it correctly.",
  "## Rate limit exceeded\n\nThe new limiter returns 429 with Retry-After. Looks good.",
  "Rate limit exceeded errors are handled in this file, looks good",
  "Review rate limited: wait 40 minutes.",
  "> [!WARNING]\n> ## Rate limit exceeded",
  `Walkthrough: this pull request adds rate limiting to the upload endpoint.${" The upload moves into its own module.".repeat(20)}`,
  "Suggestion: show `Upload failed, please try again` to the person.",
  "Review in progress: I am looking at the new commits",
  "Actionable comments posted: 2",
  ASK,
  RESOLVE,
  "Should the client back off here (@review-bot)?",
  "@review-bot fixed in the next commit, thanks",
  "Yes: when rate limited by a 429 the client should wait.",
];

const AUTHORS: readonly Json[] = [
  { __typename: "User", login: TEND },
  BOT,
  NAMESAKE,
  { __typename: "Bot", login: "coverage-bot" },
  { __typename: "User", login: "kim" },
];

const TIMES = [
  at(-31),
  at(-30),
  at(-29),
  at(-1),
  at(0),
  at(1),
  at(14),
  at(15),
  at(16),
  at(29),
  at(30),
  at(31),
  at(44),
  at(45),
  at(46),
  at(59),
];

const SEED = 192;

const STREAMS = 12;

const pick = <T>(from: readonly T[], seed: number): T =>
  from[seed % from.length] as T;

const nextOf = (seed: number): number =>
  (seed * 1_103_515_245 + 12_345) % 2_147_483_648;

const streamsOf = (
  seed: number,
  left: number,
): readonly (readonly Json[])[] => {
  if (left === 0) return [];
  const one = nextOf(seed);
  const two = nextOf(one);
  const three = nextOf(two);
  const four = nextOf(three);
  const stream = Array.from({ length: 1 + (one % 3) }, (_, n) => ({
    id: `S${left}-${n}`,
    author: pick(AUTHORS, (two >> n) + n),
    body: pick(SAYS, (three >> n) + n * 7),
    createdAt: pick(TIMES, (four >> n) + n * 3),
  }));
  return [stream, ...streamsOf(four, left - 1)];
};

const tendAsked = (id: string, when: string): Json => ({
  id,
  author: { __typename: "User", login: TEND },
  body: ASK,
  createdAt: when,
});

const botSaid = (id: string, when: string, body: string): Json => ({
  id,
  author: BOT,
  body,
  createdAt: when,
});

const PROBES: readonly (readonly Json[])[] = [
  [
    tendAsked("A1", at(-20)),
    botSaid(
      "B1",
      at(-19),
      "## Rate limit exceeded\n\nThe new limiter returns 429 with Retry-After. Looks good.",
    ),
  ],
  [
    tendAsked("A1", at(-20)),
    botSaid(
      "B1",
      at(-19),
      "> Rate limited\n\nThat message comes from the gateway; this pull request handles it correctly.",
    ),
  ],
  [
    tendAsked("A1", at(-29)),
    botSaid("F1", at(-28), SAYS[0] ?? ""),
    tendAsked("A2", at(-20)),
    botSaid("F2", at(-19), SAYS[0] ?? ""),
    tendAsked("A3", at(-12)),
    botSaid("F3", at(-11), SAYS[0] ?? ""),
  ],
  [
    tendAsked("A1", at(-20)),
    {
      id: "N",
      author: NAMESAKE,
      body: "## Review rate limited",
      createdAt: at(-19),
    },
  ],
];

const STREAM_TABLE = [...PROBES, ...streamsOf(SEED, STREAMS)];

const contract = async (
  asks: number,
  reviews: readonly Json[],
): Promise<{
  readonly none: readonly string[];
  readonly beyond: readonly (readonly string[])[];
}> => {
  const none = await finalPosts(asks, { ...RIPE, reviews });
  const all = await Promise.all(
    STREAM_TABLE.map((comments) =>
      finalPosts(asks, { ...RIPE, reviews, comments }),
    ),
  );
  return {
    none,
    beyond: all.filter((posts) => !posts.every((one) => none.includes(one))),
  };
};

describe("the contract: comments can stop a post and never make one due", () => {
  test("with no asks in the record, every comment stream posts at most the ask it posts with none", async () => {
    expect(await contract(0, [OLD_REVIEW])).toEqual({
      none: [ASK],
      beyond: [],
    });
  });

  test("with two asks in the record, every comment stream posts at most the third ask", async () => {
    expect(await contract(2, [OLD_REVIEW])).toEqual({
      none: [ASK],
      beyond: [],
    });
  });

  test("with three asks in the record and no review by the bot on the head, the resolve is the only post, and no stream adds one", async () => {
    expect(await contract(3, [OLD_REVIEW])).toEqual({
      none: [RESOLVE],
      beyond: [],
    });
  });

  test("a review by the bot on the head posts nothing, whatever the comments; a person of the bot's login is not the bot", async () => {
    expect(await contract(3, [OLD_REVIEW, BOT_REVIEWED_HEAD])).toEqual({
      none: [],
      beyond: [],
    });
    expect(await contract(0, [OLD_REVIEW, BOT_REVIEWED_HEAD])).toEqual({
      none: [],
      beyond: [],
    });
    expect(await contract(3, [OLD_REVIEW, NAMESAKE_REVIEWED_HEAD])).toEqual({
      none: [RESOLVE],
      beyond: [],
    });
  });
});

describe("the review bot is asked up to three times a head by Tend's own record, and told to resolve only after the third with no review on that head", () => {
  test("two comments are settings with their own words: the review ask, new, and the resolve ask, which keeps its id and words", () => {
    const labelOf = (id: string): string =>
      pr.settings.find((one) => one.id === id)?.label ?? "";
    expect([labelOf("pr.botAsk"), labelOf("pr.botNudge")]).toEqual([
      "The comment that asks the review bot to review a head, up to three times, 15 minutes apart",
      "The comment that asks the review bot to resolve its threads",
    ]);
    expect(pr.settings.find((one) => one.id === "pr.botAsk")?.control).toEqual({
      kind: "text",
      trims: true,
    });
  });

  test("with the review ask empty and the resolve ask set, the clock does what it did: the resolve ask goes out at a green head, conflicts or not", async () => {
    const { g } = await watched("", RESOLVE);
    posting(g, 1);
    await look(g, {
      ...RIPE,
      checks: [UNIT],
      comments: [
        {
          id: "S",
          author: BOT,
          body: "Summary of the change",
          createdAt: "2026-01-04T08:00:00Z",
        },
      ],
      more: { mergeable: "CONFLICTING" },
    });
    expect(postsSeen(g)).toEqual([RESOLVE]);
  });

  test("three asks 15 minutes apart, then the resolve, then nothing more at that head", async () => {
    const { g } = await watched(ASK, RESOLVE);
    posting(g, 5);
    await looks(g, 6, RIPE);
    expect(postsSeen(g)).toEqual([ASK, ASK, ASK, RESOLVE]);
  });

  test("three asks, then the bot reviews this head before the next look: no resolve", async () => {
    expect(
      await finalPosts(3, {
        ...RIPE,
        reviews: [OLD_REVIEW, BOT_REVIEWED_HEAD],
      }),
    ).toEqual([]);
  });

  test("an ask is asked again 15 minutes after the last and not at 14, by hand", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    posting(g, 2);
    const first = doneOf(await byHand(g, call, RIPE));
    await g.advance(14 * MINUTE);
    const early = doneOf(await byHand(g, call, RIPE));
    await g.advance(MINUTE);
    const due = doneOf(await byHand(g, call, RIPE));
    expect([
      first.posted === null,
      early.posted,
      String(early.done),
      due.posted === null,
    ]).toEqual([
      false,
      null,
      `#1: the last ask at ${head(1, 1).slice(0, 7)} is less than 15 minutes old; nothing was posted`,
      false,
    ]);
  });

  const resolvedAfter = async (
    lastAskAt: number,
  ): Promise<readonly (readonly string[])[]> => {
    const { g, call, take } = unheld(ASK, RESOLVE);
    posting(g, 4);
    await byHand(g, call, RIPE);
    await g.advance(15 * MINUTE);
    await byHand(g, call, RIPE);
    await g.advance((lastAskAt - 15) * MINUTE);
    await byHand(g, call, RIPE);
    await take();
    const asked = postsSeen(g).length;
    await lookAfter(g, RIPE, (45 - lastAskAt) * MINUTE);
    const first = postsSeen(g).slice(asked);
    await look(g, RIPE);
    return [first, postsSeen(g).slice(asked)];
  };

  test("the resolve waits 15 minutes after the third ask and not 14", async () => {
    expect(await resolvedAfter(30)).toEqual([[RESOLVE], [RESOLVE]]);
    expect(await resolvedAfter(31)).toEqual([[], [RESOLVE]]);
  });

  test("a new head starts at no asks: the old head's three asks never count there", async () => {
    const { g } = await watched(ASK, RESOLVE);
    posting(g, 4);
    await looks(g, 3, RIPE);
    await look(g, atHead(2));
    expect(postsSeen(g)).toEqual([ASK, ASK, ASK, ASK]);
  });

  test("head A, then B, then A again: each return starts at no asks, and no resolve comes from asks at another head", async () => {
    const { g } = await watched(ASK, RESOLVE);
    posting(g, 5);
    await looks(g, 3, RIPE);
    await look(g, atHead(2));
    await look(g, RIPE);
    expect(postsSeen(g)).toEqual([ASK, ASK, ASK, ASK, ASK]);
  });

  test("two looks at once post one ask", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    posting(g, 2);
    shows(g, RIPE, 4);
    const both = await Promise.all([call("pr.askBot"), call("pr.askBot")]);
    expect(postsSeen(g)).toEqual([ASK]);
    expect(both.map((one) => doneOf(one).posted === null).sort()).toEqual([
      false,
      true,
    ]);
  });

  test("the bot's reply on a thread, which GitHub wraps in a review of the head with no words, is no review: the ask goes out by hand and by the clock", async () => {
    const wrapped = {
      ...RIPE,
      reviews: [OLD_REVIEW, answeredThread("", [{ replyTo: { id: "C1" } }])],
    };
    const hand = await watched(ASK, "");
    posting(hand.g, 1);
    const asked = await byHand(hand.g, hand.call, wrapped);
    const clock = await watched(ASK, "");
    posting(clock.g, 1);
    await look(clock.g, wrapped);
    expect([
      doneOf(asked).posted !== null,
      postsSeen(hand.g),
      postsSeen(clock.g),
    ]).toEqual([true, [ASK], [ASK]]);
  });

  test("a review of the head with words, or with a new comment on a line, still counts as the bot's review of it", async () => {
    const posts = await Promise.all(
      [
        answeredThread("3 nitpicks", [{ replyTo: { id: "C1" } }]),
        answeredThread("", [{ replyTo: { id: "C1" } }, { replyTo: null }]),
      ].map((review) =>
        finalPosts(0, { ...RIPE, reviews: [OLD_REVIEW, review] }),
      ),
    );
    expect(posts).toEqual([[], []]);
  });

  test("a refused post gives its ask back, so the next call posts; a post whose answer was lost starts no wait, so the next call posts again when GitHub shows no such comment", async () => {
    const refused = unheld(ASK, RESOLVE);
    refused.g.world.http.respond("POST", COMMENTS, status(403, [], "{}"));
    posting(refused.g, 1);
    const first = await byHand(refused.g, refused.call, RIPE);
    const again = doneOf(await byHand(refused.g, refused.call, RIPE));
    const lost = unheld(ASK, RESOLVE);
    lost.g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    posting(lost.g, 1);
    const timedOut = await byHand(lost.g, lost.call, RIPE);
    const retried = doneOf(await byHand(lost.g, lost.call, RIPE));
    expect([
      first.kind,
      again.posted === null,
      doneOf(timedOut).posted,
      retried.posted === null,
      postsSeen(lost.g).length,
    ]).toEqual(["refused", false, null, false, 2]);
    expect(String(doneOf(timedOut).uncertain)).toBe(
      "GitHub answered HTTP 502, so the comment asking the review bot for a review may or may not be on #1. No ask or wait counts until GitHub confirms the comment. Tend checks before retrying.",
    );
  });

  test("a second caller whose read began before an uncertain post cannot retry from that read", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    posting(g, 1);
    shows(g, RIPE, 4);
    const first = call("pr.askBot");
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
    await Promise.all([first, call("pr.askBot")]);
    expect(postsSeen(g)).toEqual([ASK]);
  });

  test("an unreadable success response cannot lead to a duplicate when the comment is visible", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    g.world.http.respond("POST", COMMENTS, status(201, [], "{"));
    posting(g, 1);
    await byHand(g, call, RIPE);
    await g.advance(MINUTE);
    await byHand(g, call, { ...RIPE, comments: [tendAsked("first", at(0))] });
    expect(postsSeen(g)).toEqual([ASK]);
  });

  test("a comment arriving just after the answer was lost starts the wait when GitHub posted it", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    posting(g, 1);
    await byHand(g, call, RIPE);
    await g.advance(15 * MINUTE);
    const after = await byHand(g, call, {
      ...RIPE,
      comments: [tendAsked("late", at(1))],
    });
    expect([doneOf(after).posted, postsSeen(g)]).toEqual([null, [ASK]]);
  });

  test("a stalled read of the bot reviews ends before the deadline and posts nothing", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    show(g, RIPE);
    g.world.http.respondNever("POST", "https://api.github.com/graphql");
    const reply = await drive(g, call("pr.askBot"), 1000, 60_000);
    expect([reply.answer.kind, reply.waited < 60_000, postsSeen(g)]).toEqual([
      "refused",
      true,
      [],
    ]);
  });

  test("an immediate retry can settle or release only its own claim", async () => {
    for (const code of [201, 403]) {
      const { g, call, read } = unheld(ASK, RESOLVE);
      g.world.http.respond("POST", COMMENTS, status(502, [], ""));
      if (code === 201) posting(g, 1);
      else g.world.http.respond("POST", COMMENTS, status(403, [], "{}"));
      await byHand(g, call, RIPE);
      await byHand(g, call, RIPE);
      const kept = (await read("bot-asks:o/r#1")) as {
        slots: { sent: boolean }[];
      };
      expect(kept.slots.map((one) => one.sent)).toEqual(
        code === 201 ? [true] : [],
      );
    }
  });

  test("an earlier comment and one visible at claim time cannot confirm a lost ask", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    const earlier = {
      ...RIPE,
      comments: [tendAsked("earlier", at(-5)), tendAsked("before", at(0))],
    };
    g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    posting(g, 1);
    await byHand(g, call, earlier);
    await byHand(g, call, earlier);
    expect(postsSeen(g)).toEqual([ASK, ASK]);
  });

  test("a comment appearing between the history and final bot read stops the retry", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    posting(g, 1);
    await byHand(g, call, RIPE);
    show(g, RIPE);
    const arrived = { ...RIPE, comments: [tendAsked("late", at(0))] };
    show(g, arrived);
    await call("pr.askBot");
    await byHand(g, call, arrived);
    expect(postsSeen(g)).toEqual([ASK]);
  });

  test("a surviving boundary proves absence without walking older unrelated history", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    posting(g, 1);
    const visible = {
      ...RIPE,
      more: {
        comments: {
          nodes: [botSaid("anchor", at(-1), "ok")],
          pageInfo: { hasPreviousPage: true, startCursor: "older" },
        },
      },
    };
    await byHand(g, call, visible);
    await byHand(g, call, visible);
    expect(postsSeen(g)).toEqual([ASK, ASK]);
  });

  test("a complete pre-send snapshot excludes old comments even if every known ID disappears", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    posting(g, 1);
    await byHand(g, call, {
      ...RIPE,
      comments: [botSaid("gone", at(-5), "ready")],
    });
    await byHand(g, call, { ...RIPE, comments: [tendAsked("new", at(-1))] });
    expect(postsSeen(g)).toEqual([ASK]);
  });

  test("a new receipt after the last known ID still counts when the commit clock is ahead of GitHub", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    posting(g, 1);
    const anchor = botSaid("anchor", at(-41), "old");
    await byHand(g, call, { ...RIPE, comments: [anchor] });
    await byHand(g, call, {
      ...RIPE,
      comments: [anchor, tendAsked("new", at(-40))],
    });
    expect(postsSeen(g)).toEqual([ASK]);
  });

  test("repeated lost responses back off immediate writes without spending a confirmed ask", async () => {
    const { g, call, read } = unheld(ASK, RESOLVE);
    for (let i = 0; i < 2; i++)
      g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    posting(g, 2);
    for (let i = 0; i < 4; i++) await byHand(g, call, RIPE);
    expect(postsSeen(g)).toHaveLength(2);
    await g.advance(MINUTE);
    await byHand(g, call, RIPE);
    expect(postsSeen(g)).toHaveLength(3);
    expect(await read("bot-asks:o/r#1")).toMatchObject({
      slots: [{ sent: true, at: START + MINUTE }],
    });
  });

  test("a receipt still follows the surviving comments when the last known one is deleted and GitHub's clock trails", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    const anchor = botSaid("old", at(-10), "Ready");
    g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    posting(g, 1);
    await byHand(g, call, {
      ...RIPE,
      comments: [anchor, botSaid("deleted", at(-5), "Starting")],
    });
    await g.advance(MINUTE);
    await byHand(g, call, {
      ...RIPE,
      comments: [anchor, tendAsked("new", at(-1))],
    });
    expect(postsSeen(g)).toEqual([ASK]);
  });

  test("a blocked watch or a retry still waiting needs only the regular PR read", async () => {
    for (const state of [
      "red",
      "draft",
      "reviewed",
      "sending",
      "backoff",
      "cooldown",
      "late receipt",
      "retry",
    ]) {
      const { g, plant, read } = await watched(ASK, RESOLVE);
      const key = "bot-asks:o/r#1";
      await plant(key, {
        head: head(1, 1),
        slots: [
          {
            at: START + WATCH_LOOK_MS - (state === "retry" ? 2 * MINUTE : 1),
            sent: state === "cooldown",
            uncertain:
              state === "cooldown"
                ? null
                : {
                    before: [],
                    body: ASK,
                    attempts: ["backoff", "late receipt", "retry"].includes(
                      state,
                    )
                      ? 3
                      : 1,
                    sending: state === "sending" ? "live" : null,
                  },
          },
        ],
      });
      posting(g, 1);
      await look(g, {
        ...RIPE,
        ...(state === "red" ? RED : {}),
        ...(state === "draft" ? { more: { isDraft: true } } : {}),
        ...(state === "reviewed" ? { reviews: [BOT_REVIEWED_HEAD] } : {}),
        ...(state === "late receipt"
          ? { comments: [tendAsked("late", at(15))] }
          : {}),
      });
      expect([state, allSent(g).length, postsSeen(g)]).toEqual(
        state === "retry" ? [state, 4, [ASK]] : [state, 1, []],
      );
      if (state === "late receipt")
        expect(await read(key)).toMatchObject({ slots: [{ sent: true }] });
    }
  });

  test("the watch reads the PR once per look and verifies the PR and bot immediately before each write", async () => {
    const { g } = await watched(ASK, RESOLVE);
    posting(g, 4);
    await looks(g, 5, RIPE);
    expect(postsSeen(g)).toEqual([ASK, ASK, ASK, RESOLVE]);
    expect(allSent(g)).toHaveLength(5 + 4 * 3);
  });

  test("a lost bot ask follows the original sender when the GitHub sign-in changes", async () => {
    const next = "new-login";
    for (const login of [TEND, next]) {
      const { g, call } = unheld(ASK, RESOLVE);
      g.world.http.respond("POST", COMMENTS, status(502, [], ""));
      posting(g, 1);
      await byHand(g, call, RIPE);
      const after = shownOf({
        ...RIPE,
        comments: [
          {
            id: "new",
            author: { __typename: "User", login },
            body: ASK,
            createdAt: at(0),
          },
        ],
      });
      for (let i = 0; i < 2; i++)
        answer(g.world.http, detailOf(after, { login: next }));
      doneOf(await call("pr.askBot"));
      expect(postsSeen(g)).toEqual(login === TEND ? [ASK] : [ASK, ASK]);
    }
  });

  test("a new receipt still counts when GitHub’s clock trails the sender", async () => {
    for (const before of [[], [tendAsked("old", at(-10))]]) {
      const { g, call } = unheld(ASK, RESOLVE);
      g.world.http.respond("POST", COMMENTS, status(502, [], ""));
      posting(g, 1);
      await byHand(g, call, { ...RIPE, comments: before });
      await g.advance(MINUTE);
      await byHand(g, call, {
        ...RIPE,
        comments: [...before, tendAsked("new", at(-1))],
      });
      expect(postsSeen(g)).toEqual([ASK]);
    }
  });

  test("only the second lost ask appeared and the wait starts at its comment", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    posting(g, 1);
    await byHand(g, call, RIPE);
    await g.advance(14 * MINUTE);
    await byHand(g, call, RIPE);
    await g.advance(MINUTE);
    await byHand(g, call, { ...RIPE, comments: [tendAsked("second", at(14))] });
    expect(postsSeen(g)).toEqual([ASK, ASK]);
  });

  test("a post whose answer was lost and whose comment GitHub then shows is a confirmed ask: nothing is posted again, and the wait runs from it", async () => {
    const { g, call, read } = unheld(ASK, RESOLVE);
    g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    posting(g, 1);
    await byHand(g, call, RIPE);
    const landed: Shown = { ...RIPE, comments: [tendAsked("A1", at(0))] };
    const after = doneOf(await byHand(g, call, landed));
    expect([
      after.posted,
      String(after.done),
      postsSeen(g).length,
      await read("bot-asks:o/r#1"),
    ]).toEqual([
      null,
      `#1: the last ask at ${head(1, 1).slice(0, 7)} is less than 15 minutes old; nothing was posted`,
      1,
      {
        head: head(1, 1),
        slots: [{ at: START, sent: true, uncertain: null, limited: null }],
      },
    ]);
  });

  test("three lost responses with no posted comment leave all three asks available before the resolve", async () => {
    const { g } = await watched(ASK, RESOLVE);
    Array.from({ length: 3 }).forEach(() =>
      g.world.http.respond("POST", COMMENTS, status(502, [], "")),
    );
    posting(g, 5);
    await looks(g, 8, RIPE);
    expect(postsSeen(g)).toEqual([ASK, ASK, ASK, ASK, ASK, ASK, RESOLVE]);
  });

  test("a timed out post uses no ask when a fresh read shows no comment, even after a restart", async () => {
    const { g, call, me } = unheld(ASK, RESOLVE);
    g.world.http.respondNever("POST", COMMENTS);
    const reply = await drive(g, byHand(g, call, RIPE), 500, 60_000);
    expect(doneOf(reply.answer).posted).toBeNull();
    g.restart();
    const resumed = (name: string) =>
      g.tendOf(me).call(name, { ...ONE, head: head(1, 1) });
    posting(g, 4);
    for (const _ of [1, 2, 3]) {
      expect(doneOf(await byHand(g, resumed, RIPE)).posted).toBeTruthy();
      await g.advance(15 * MINUTE);
    }
    expect(doneOf(await byHand(g, resumed, RIPE)).posted).toBeNull();
    expect(postsSeen(g)).toHaveLength(4);
  });

  test("a write still in flight prevents a concurrent post without starting the review cooldown", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    g.world.http.respondNever("POST", COMMENTS);
    const first = byHand(g, call, RIPE);
    for (let turn = 0; turn < 1000 && postsSeen(g).length === 0; turn++)
      await Promise.resolve();
    expect(postsSeen(g)).toEqual([ASK]);
    const held = doneOf(await byHand(g, call, RIPE));
    expect(held.posted).toBeNull();
    expect(held.done).not.toContain("15 minutes");
    await drive(g, first, 500, 60_000);
    expect(postsSeen(g)).toEqual([ASK]);
  });

  test("a slow claim can outlive the HTTP timeout, but a crashed sender cannot block the next tool call forever", async () => {
    const { g, call, plant } = unheld(ASK, RESOLVE);
    await plant("bot-asks:o/r#1", {
      head: head(1, 1),
      slots: [
        {
          at: START,
          sent: false,
          uncertain: { before: [], body: ASK, sending: "first" },
        },
      ],
    });
    posting(g, 2);
    // The commit may have taken a second before the POST timer even began.
    g.clock.advance(WRITE_STALL_MS);
    await byHand(g, call, RIPE);
    expect(postsSeen(g)).toEqual([]);
    g.clock.advance(TOOL_DEADLINE_MS - WRITE_STALL_MS);
    await byHand(g, call, RIPE);
    expect(postsSeen(g)).toEqual([ASK]);
  });

  test("a full comment page beginning after a lost post cannot prove it is safe to repeat", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    posting(g, 1);
    await byHand(g, call, RIPE);
    await g.advance(MINUTE);
    const crowded = {
      ...RIPE,
      comments: Array.from({ length: 100 }, (_, i) =>
        botSaid("c" + i, at(1), "Checking"),
      ),
    };
    await byHand(g, call, crowded);
    expect(postsSeen(g)).toEqual([ASK]);
  });

  test("an older comment page settles a lost ask and only a complete absence permits a retry", async () => {
    for (const landed of [true, false]) {
      const { g, call, read } = unheld(ASK, RESOLVE);
      g.world.http.respond("POST", COMMENTS, status(502, [], ""));
      posting(g, 1);
      const anchor = botSaid("anchor", at(-1), "Ready");
      await byHand(g, call, { ...RIPE, comments: [anchor] });
      await g.advance(MINUTE);
      const recent = Array.from({ length: 100 }, (_, i) =>
        botSaid("c" + i, at(1), "Checking"),
      );
      show(g, {
        ...RIPE,
        more: {
          comments: {
            nodes: recent,
            pageInfo: { hasPreviousPage: true, startCursor: "older" },
          },
        },
      });
      show(g, {
        ...RIPE,
        more: {
          comments: {
            nodes: landed
              ? [anchor, tendAsked("hidden", at(0))]
              : [tendAsked("older-than-anchor", at(-2)), anchor],
            pageInfo: WHOLE,
          },
        },
      });
      show(g, RIPE);
      const retry = doneOf(await call("pr.askBot"));
      expect(retry.posted === null).toBe(landed);
      expect(postsSeen(g)).toHaveLength(landed ? 1 : 2);
      expect(await read("bot-asks:o/r#1")).toMatchObject({
        slots: [{ sent: true, at: START + (landed ? 0 : MINUTE) }],
      });
    }
  });

  test("a success response without a posted comment ID cannot spend an ask", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    g.world.http.respond("POST", COMMENTS, ok({}));
    posting(g, 1);
    expect(doneOf(await byHand(g, call, RIPE)).posted).toBeNull();
    expect(doneOf(await byHand(g, call, RIPE)).posted).toBeTruthy();
  });

  test("the watch remembers a confirmed lost post even when its comment is later deleted", async () => {
    const { g, plant, read } = await watched(ASK, RESOLVE);
    const key = "bot-asks:o/r#1";
    await plant(key, {
      head: head(1, 1),
      slots: [
        { at: START - 40 * MINUTE, sent: true },
        { at: START - 20 * MINUTE, sent: true },
        { at: START, sent: false, uncertain: { before: [], body: ASK } },
      ],
    });
    await look(g, { ...RIPE, comments: [tendAsked("recovered", at(14))] });
    expect(postsSeen(g)).toEqual([]);
    expect(await read(key)).toMatchObject({
      slots: [
        { sent: true },
        { sent: true },
        { sent: true, at: START + 14 * MINUTE },
      ],
    });
    posting(g, 1);
    await look(g, RIPE);
    expect(postsSeen(g)).toEqual([RESOLVE]);
  });

  test("with the resolve comment empty, three asks end with nothing more, and the ask tool says why", async () => {
    const { g, me, call } = await watched(ASK, "");
    posting(g, 4);
    await looks(g, 5, RIPE);
    const ask = doneOf(await byHand(g, call, RIPE));
    expect([postsSeen(g), lettersTo(g, me), String(ask.done)]).toEqual([
      [ASK, ASK, ASK],
      [],
      `#1: the review bot was asked three times at ${head(1, 1).slice(0, 7)}; nothing was posted`,
    ]);
  });

  test("a cancellation on the first page cannot prevent asking when its replacement on the next page passed", async () => {
    const { g, call } = await watched(ASK, "");
    posting(g, 1);
    const page = (more: boolean, check: Json): Shown => ({
      ...RIPE,
      more: {
        commits: {
          nodes: [
            {
              commit: {
                oid: head(1, 1),
                committedDate: PUSHED,
                statusCheckRollup: {
                  state: "FAILURE",
                  contexts: {
                    totalCount: 2,
                    pageInfo: {
                      hasNextPage: more,
                      endCursor: more ? "after" : null,
                    },
                    nodes: [check],
                  },
                },
              },
            },
          ],
        },
      },
    });
    const job = (runNumber: number, conclusion: string) => ({
      __typename: "CheckRun",
      name: "test",
      status: "COMPLETED",
      startedAt: PUSHED,
      conclusion,
      checkSuite: {
        databaseId: runNumber,
        app: { slug: "github-actions" },
        workflowRun: {
          runNumber,
          event: "pull_request",
          workflow: { id: "tests" },
        },
      },
    });
    show(g, page(true, job(1, "CANCELLED")));
    show(g, page(false, job(2, "SUCCESS")));
    show(g, RIPE);
    await call("pr.askBot");
    expect(postsSeen(g)).toEqual([ASK]);
  });

  test("the ask goes out when the other checks are green, whether the bot's own check failed or is missing", async () => {
    expect([
      await finalPosts(0, RIPE),
      await finalPosts(0, { ...RIPE, checks: [UNIT] }),
    ]).toEqual([[ASK], [ASK]]);
  });

  test("the ask goes out while a check the person named as waiting for approvals is red, and not where they named none", async () => {
    const waiting: Shown = {
      ...RIPE,
      checks: [UNIT, run("approvals", "COMPLETED", "FAILURE", "ci-runner")],
    };
    const posts = async (named: string): Promise<readonly string[]> => {
      const { g, call } = await watched(ASK, RESOLVE);
      g.choose("pr.approvalChecks", named);
      posting(g, 1);
      shows(g, waiting, 2);
      await call("pr.askBot");
      return postsSeen(g);
    };
    expect([await posts(""), await posts("approvals")]).toEqual([[], [ASK]]);
  });

  test("no ask while another check runs or failed, with conflicts, while the bot's own check runs, on a draft, or past the checks GitHub lists", async () => {
    const running: Shown = {
      ...RIPE,
      checks: [run("unit", "IN_PROGRESS", null, "ci-runner"), BOT_FAILED],
    };
    const red: Shown = {
      ...RIPE,
      checks: [run("unit", "COMPLETED", "FAILURE", "ci-runner"), BOT_FAILED],
    };
    const conflicts: Shown = { ...RIPE, more: { mergeable: "CONFLICTING" } };
    const botRunning: Shown = {
      ...RIPE,
      checks: [UNIT, posted("Review bot", "PENDING", "review-bot[bot]")],
    };
    const draft: Shown = { ...RIPE, more: { isDraft: true } };
    const cut: Shown = {
      ...RIPE,
      more: {
        commits: {
          nodes: [
            {
              commit: {
                committedDate: PUSHED,
                statusCheckRollup: {
                  state: "SUCCESS",
                  contexts: { pageInfo: { hasNextPage: true }, nodes: [UNIT] },
                },
              },
            },
          ],
        },
      },
    };
    expect(
      await Promise.all(
        [running, red, conflicts, botRunning, draft, cut].map((one) =>
          finalPosts(0, one),
        ),
      ),
    ).toEqual([[], [], [], [], [], []]);
  });

  test("no resolve while the bot's own check runs, or while another check runs or failed, though the bot's own check failing never holds it", async () => {
    const botRunning: Shown = {
      ...RIPE,
      checks: [UNIT, posted("Review bot", "PENDING", "review-bot[bot]")],
    };
    const red: Shown = {
      ...RIPE,
      checks: [run("unit", "COMPLETED", "FAILURE", "ci-runner"), BOT_FAILED],
    };
    const running: Shown = {
      ...RIPE,
      checks: [run("unit", "IN_PROGRESS", null, "ci-runner"), BOT_FAILED],
    };
    expect([
      await finalPosts(3, botRunning),
      await finalPosts(3, red),
      await finalPosts(3, running),
      await finalPosts(3, RIPE),
    ]).toEqual([[], [], [], [RESOLVE]]);
  });

  test("a review hidden from the watch stops repeated writer calls until the head changes", async () => {
    for (const count of [0, 3]) {
      const { g } = await watched(ASK, RESOLVE);
      posting(g, count + 2);
      await looks(g, count, RIPE);
      const before = allSent(g).length;
      const hidden = {
        ...RIPE,
        more: {
          reviews: { pageInfo: CUT, nodes: [] },
          byBot: { pageInfo: WHOLE, nodes: [BOT_REVIEWED_HEAD] },
        },
      };
      await look(g, hidden);
      for (let i = 0; i < 4; i++) {
        show(g, hidden);
        await g.advance(WATCH_LOOK_MS);
        await g.acted();
      }
      expect(postsSeen(g)).toHaveLength(count);
      expect(allSent(g).length - before).toBe(7);
      await look(g, atHead(2));
      expect(postsSeen(g)).toHaveLength(count + 1);
    }
  });

  test("incomplete bot history skips a repeated write check and the watch recovers when it clears", async () => {
    const { g } = await watched(ASK, RESOLVE);
    posting(g, 1);
    const cut = {
      ...RIPE,
      more: { byBot: { pageInfo: CUT, nodes: [OLD_REVIEW] } },
    };
    await look(g, cut);
    show(g, cut);
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    expect([allSent(g).length, postsSeen(g)]).toEqual([4, []]);
    await look(g, RIPE);
    expect(postsSeen(g)).toEqual([ASK]);
  });

  test("the watch hold never authorizes a manual write or postpones a different bot", async () => {
    for (const mode of ["manual", "different bot"]) {
      const { g, call } = await watched(ASK, RESOLVE);
      posting(g, 1);
      const cut = {
        ...RIPE,
        more: { byBot: { pageInfo: CUT, nodes: [OLD_REVIEW] } },
      };
      await look(g, cut);
      if (mode === "manual") {
        const before = allSent(g).length;
        await byHand(g, call, { ...RIPE, reviews: [BOT_REVIEWED_HEAD] });
        expect([allSent(g).length - before, postsSeen(g)]).toEqual([2, []]);
      } else {
        const ask = "@other-bot review";
        g.choose("pr.botAsk", ask);
        await look(g, { ...RIPE, checks: [UNIT] });
        expect(postsSeen(g)).toEqual([ask]);
      }
    }
  });

  test("the bot's reviews are read on their own list: the pull request's list being cut holds nothing back, the bot's own being cut holds every post", async () => {
    const othersCut: Shown = {
      ...RIPE,
      more: { reviews: { pageInfo: CUT, nodes: [OLD_REVIEW] } },
    };
    const botsCut: Shown = {
      ...RIPE,
      more: { byBot: { pageInfo: CUT, nodes: [OLD_REVIEW] } },
    };
    const onlyOnItsList: Shown = {
      ...RIPE,
      more: {
        reviews: { pageInfo: CUT, nodes: [OLD_REVIEW] },
        byBot: { pageInfo: WHOLE, nodes: [OLD_REVIEW, BOT_REVIEWED_HEAD] },
      },
    };
    const posts = await Promise.all([
      finalPosts(0, othersCut),
      finalPosts(3, othersCut),
      finalPosts(0, botsCut),
      finalPosts(3, botsCut),
      finalPosts(0, onlyOnItsList),
      finalPosts(3, onlyOnItsList),
    ]);
    expect(posts).toEqual([[ASK], [RESOLVE], [], [], [], []]);
  });

  test("with no review by the bot listed under its name, the bot's reviews on the pull request's own list still count, and that list cut holds every post", async () => {
    const appOnly: Shown = {
      ...RIPE,
      more: {
        byBot: { pageInfo: WHOLE, nodes: [] },
        reviews: { pageInfo: WHOLE, nodes: [OLD_REVIEW, BOT_REVIEWED_HEAD] },
      },
    };
    const neither: Shown = {
      ...RIPE,
      more: {
        byBot: { pageInfo: WHOLE, nodes: [] },
        reviews: { pageInfo: CUT, nodes: [] },
      },
    };
    expect([
      await finalPosts(3, appOnly),
      await finalPosts(0, neither),
      await finalPosts(3, neither),
    ]).toEqual([[], [], []]);
  });

  test("with no check rollup at all the checks are unknown, which holds the ask and the resolve; with the review ask empty the clock does as on main", async () => {
    const noRollup: Shown = {
      ...RIPE,
      more: {
        commits: {
          nodes: [
            { commit: { committedDate: PUSHED, statusCheckRollup: null } },
          ],
        },
      },
    };
    const main = await watched("", RESOLVE);
    posting(main.g, 1);
    await look(main.g, noRollup);
    expect([
      await finalPosts(0, noRollup),
      await finalPosts(3, noRollup),
      postsSeen(main.g),
    ]).toEqual([[], [], []]);
  });

  test("a person's review under the bot's login does not make the bot's own list count as whole", async () => {
    const personsOld = reviewBy("RP", NAMESAKE, head(1, 0));
    const onlyAPerson: Shown = {
      ...RIPE,
      reviews: [personsOld],
      more: { reviews: { pageInfo: CUT, nodes: [personsOld] } },
    };
    expect([
      await finalPosts(0, onlyAPerson),
      await finalPosts(3, onlyAPerson),
    ]).toEqual([[], []]);
  });

  test("only accepted asks count toward both the limit and the resolve", async () => {
    const { g, call, take } = unheld(ASK, RESOLVE);
    g.world.http.respond("POST", COMMENTS, status(502, [], ""));
    posting(g, 4);
    await byHand(g, call, RIPE);
    await g.advance(15 * MINUTE);
    await byHand(g, call, RIPE);
    await g.advance(15 * MINUTE);
    await byHand(g, call, RIPE);
    await take();
    await looks(g, 3, RIPE);
    expect(postsSeen(g)).toEqual([ASK, ASK, ASK, ASK, RESOLVE]);
  });

  test("a pre-upgrade claim abandoned in a crash consumes no ask if GitHub shows none", async () => {
    const { g, plant } = await watched(ASK, RESOLVE);
    await plant("bot-asks:o/r#1", {
      head: head(1, 1),
      slots: [{ at: START - 60 * MINUTE, sent: false }],
    });
    posting(g, 4);
    await looks(g, 5, RIPE);
    expect(postsSeen(g)).toEqual([ASK, ASK, ASK, RESOLVE]);
  });

  test("the asks are kept under their own key, so the record keeps main's fields and a build of main reads it", async () => {
    const { g, read } = await watched(ASK, RESOLVE);
    posting(g, 1);
    await look(g, RIPE);
    const record = (await read("pr:o/r#1")) as {
      readonly [field: string]: Json;
    };
    expect([Object.keys(record).sort(), await read("bot-asks:o/r#1")]).toEqual([
      [
        "blocked",
        "claim",
        "nudgeRefused",
        "nudged",
        "progress",
        "tending",
        "verdicts",
        "waits",
      ],
      {
        head: head(1, 1),
        slots: [
          {
            at: START + 15 * MINUTE,
            sent: true,
            uncertain: null,
            limited: null,
          },
        ],
      },
    ]);
  });

  test("a bot comment saying it skipped or is at work never holds the ask back, and still holds the resolve back, as on main", async () => {
    const skipped: Shown = {
      ...RIPE,
      comments: [
        {
          id: "K",
          author: BOT,
          body: "Review skipped: automatic reviews are off. Comment @review-bot review to start one.",
          createdAt: "2026-01-04T08:00:00Z",
        },
      ],
    };
    expect([
      await finalPosts(0, skipped),
      await finalPosts(3, skipped),
    ]).toEqual([[ASK], []]);
  });

  test("the clock reads the pull request again just before the resolve, and a review by the bot there holds it back", async () => {
    const { g } = await watched(ASK, RESOLVE);
    posting(g, 4);
    await looks(g, 3, RIPE);
    const before = postsSeen(g).length;
    shows(g, RIPE, 2);
    shows(g, { ...RIPE, reviews: [OLD_REVIEW, BOT_REVIEWED_HEAD] }, 3);
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    expect(postsSeen(g).slice(before)).toEqual([]);
  });

  const RED = {
    ...RIPE,
    checks: [run("unit", "COMPLETED", "FAILURE", "ci-runner"), BOT_FAILED],
  };

  const resolvedWhenTheWriterReads = async (
    last: Shown,
  ): Promise<{ readonly posts: readonly string[]; readonly nudged: Json }> => {
    const { g, read } = await watched(ASK, RESOLVE);
    posting(g, 5);
    await looks(g, 3, RIPE);
    const before = postsSeen(g).length;
    show(g, RIPE);
    shows(g, last, 3);
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    return {
      posts: postsSeen(g).slice(before),
      nudged: ((await read("pr:o/r#1")) as { readonly nudged: Json }).nudged,
    };
  };

  test("the resolve tool judges its own last read as the clock did: a review by the bot or a red check seen only there posts nothing and keeps the head unnudged", async () => {
    expect([
      await resolvedWhenTheWriterReads({
        ...RIPE,
        reviews: [OLD_REVIEW, BOT_REVIEWED_HEAD],
      }),
      await resolvedWhenTheWriterReads(RED),
      await resolvedWhenTheWriterReads(RIPE),
    ]).toEqual([
      { posts: [], nudged: null },
      { posts: [], nudged: null },
      { posts: [RESOLVE], nudged: head(1, 1) },
    ]);
  });

  test("with the review ask empty, the resolve tool judges its own last read too: a red check or a review by the bot there posts nothing", async () => {
    const green: Shown = { ...RIPE, checks: [UNIT] };
    const resolvedAt = async (last: Shown): Promise<readonly string[]> => {
      const { g } = await watched("", RESOLVE);
      posting(g, 1);
      show(g, green);
      shows(g, last, 4);
      await g.advance(WATCH_LOOK_MS);
      await g.acted();
      return postsSeen(g);
    };
    expect([
      await resolvedAt({
        ...green,
        checks: [run("unit", "COMPLETED", "FAILURE", "ci-runner")],
      }),
      await resolvedAt({ ...green, reviews: [OLD_REVIEW, BOT_REVIEWED_HEAD] }),
      await resolvedAt(green),
    ]).toEqual([[], [], [RESOLVE]]);
  });

  test("nothing is mailed to the Tendy when an ask goes out, and a refused ask tells the tender once for that head", async () => {
    const quiet = await watched(ASK, RESOLVE);
    posting(quiet.g, 1);
    await look(quiet.g, RIPE);
    const { g, me } = await watched(ASK, RESOLVE);
    g.world.http.respond("POST", COMMENTS, status(403, [], "{}"));
    await look(g, RIPE);
    await look(g, RIPE);
    const letters = lettersTo(g, me);
    expect([
      postsSeen(quiet.g),
      lettersTo(quiet.g, quiet.me),
      postsSeen(g).length,
      letters.length,
    ]).toEqual([[ASK], [], 1, 1]);
    expect(letters[0]).toStartWith(
      `The review bot was not asked for a review on ${LINK} at ${head(1, 1).slice(0, 7)}: `,
    );
  });

  test("pr.resolveBot called by hand with the review ask set and no resolve due still posts once per head, as on main", async () => {
    const { g, call } = unheld(ASK, RESOLVE);
    posting(g, 1);
    show(g, RIPE);
    const first = doneOf(await call("pr.resolveBot"));
    show(g, RIPE);
    const again = doneOf(await call("pr.resolveBot"));
    expect([first.posted === null, again.posted, postsSeen(g)]).toEqual([
      false,
      null,
      [RESOLVE],
    ]);
  });

  test("pr.askBot says the rule it keeps, and pr.resolveBot keeps its words from main", () => {
    expect(pr.tools.askBot?.says).toBe(
      "Ask the review bot for a review: posts exactly the comment the person's pr.botAsk setting names, which names the bot with @. Up to three confirmed asks per head, at least 15 minutes apart. Up to three asks the bot answers with its review limit reached spend none of the three, and the next waits until the time the bot names if that is later. Tend posts only while the pull request is open, not a draft, has no conflicts, every check but the bot's own and those that wait for approvals is green, the bot's own check is not running, the head is as old as pr.botNudgeAfter and the bot has left no review on that commit. Called by hand or by Tend's clock, the rule decides: where no ask is due it posts nothing and says why. A lost response spends no ask and starts no wait until GitHub shows the comment. Tend checks before retrying. After three confirmed asks with no review on the commit, Tend's clock asks the bot to resolve its threads.",
    );
    expect(pr.tools.resolveBot?.says).toBe(
      "Ask the review bot to resolve its threads: posts exactly the comment the person's pr.botNudge setting names, once per head; asked again at the same head it posts nothing and says so.",
    );
  });

  test("the review ask is refused where it is typed unless it names the bot with @ once; the bot is named after a bracket and not inside an address; empty stays allowed", () => {
    const refuses =
      pr.settings.find((one) => one.id === "pr.botAsk")?.refuses ??
      (() => "no such setting");
    const line = 'Name the review bot once with @, as in "@lint-owl review".';
    expect(
      [
        "",
        "@lint-owl review",
        "(@lint-owl) review",
        "please review",
        "@lint-owl @spell-cat review",
        "review, mail me@lint-owl.com",
        "review, see notes_@lint-owl",
      ].map(refuses),
    ).toEqual([null, null, null, line, line, line, line]);
  });
});

describe("the review bot named in pr.botAsk is nudged by the clock alone when it does not answer", () => {
  const CR_ASK = "@coderabbitai review";
  const CR_RESOLVE = "@coderabbitai resolve";
  const RABBIT = { __typename: "Bot", login: "coderabbitai" };
  const RABBIT_OLD = reviewBy("RC", RABBIT, head(1, 0));
  const RIPE_CR: Shown = {
    comments: [],
    checks: [UNIT, posted("CodeRabbit", "FAILURE", "coderabbitai[bot]")],
    reviews: [RABBIT_OLD],
    more: {
      byBot: byLogin([RABBIT_OLD], "coderabbitai"),
      byBotApp: byLogin([], "coderabbitai"),
    },
  };
  const said = (id: string, minutes: number, body: string): Json => ({
    id,
    author: RABBIT,
    body,
    createdAt: at(minutes),
  });
  const RATE_LIMITED =
    "> [!WARNING]\n> ## Rate limit exceeded\n>\n> @robin has exceeded the limit for the number of commits or files that can be reviewed per hour. Please wait **12 minutes and 3 seconds** before requesting another review.\n>\n> After the wait time has elapsed, a review can be triggered using the `@coderabbitai review` command as a PR comment.";
  const bodiesSent = (g: Garden): readonly Json[] =>
    allSent(g)
      .filter((sent) => sent.method === "POST" && sent.url === COMMENTS)
      .map((sent) => sent.body);

  test("a push on the final resolve read must not mark the new commit as nudged", async () => {
    const { g, read } = await watched(CR_ASK, CR_RESOLVE);
    posting(g, 5);
    await looks(g, 3, RIPE_CR);
    expect(postsSeen(g)).toEqual([CR_ASK, CR_ASK, CR_ASK]);
    show(g, RIPE_CR);
    const moved = head(1, 2);
    shows(g, { ...RIPE_CR, more: { ...RIPE_CR.more, headRefOid: moved } }, 2);
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    const record = (await read("pr:o/r#1")) as { nudged: string | null };
    expect([
      postsSeen(g).includes(CR_RESOLVE),
      record.nudged === moved,
    ]).toEqual([false, false]);
  });

  const MOVED_CR: Shown = {
    ...RIPE_CR,
    more: { ...RIPE_CR.more, headRefOid: head(1, 2) },
  };

  test("a push on the final ask read posts no ask and keeps none at either commit", async () => {
    const { g, read } = await watched(CR_ASK, CR_RESOLVE);
    posting(g, 1);
    show(g, RIPE_CR);
    shows(g, MOVED_CR, 2);
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    expect([postsSeen(g), await read("bot-asks:o/r#1")]).toEqual([[], null]);
  });

  test("a push on the final read is no refusal: no letter, nothing kept as refused, and the next look asks at the new commit", async () => {
    const { g, me, read } = await watched(CR_ASK, CR_RESOLVE);
    posting(g, 5);
    await looks(g, 3, RIPE_CR);
    show(g, RIPE_CR);
    shows(g, MOVED_CR, 2);
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    await look(g, MOVED_CR);
    const record = (await read("pr:o/r#1")) as {
      nudged: string | null;
      nudgeRefused: string | null;
    };
    expect([
      postsSeen(g),
      lettersTo(g, me),
      record.nudged,
      record.nudgeRefused,
    ]).toEqual([[CR_ASK, CR_ASK, CR_ASK, CR_ASK], [], null, null]);
  });

  test("a resolve post whose answer was lost converges from what GitHub shows, now or on the next look, and is never posted twice", async () => {
    const resolved: Json = {
      id: "R1",
      author: { __typename: "User", login: TEND },
      body: CR_RESOLVE,
      createdAt: at(46),
    };
    const after = async (seenAtOnce: boolean): Promise<readonly Json[]> => {
      const { g, me, read } = await watched(CR_ASK, CR_RESOLVE);
      posting(g, 3);
      g.world.http.respond("POST", COMMENTS, status(502, [], ""));
      posting(g, 1);
      await looks(g, 3, RIPE_CR);
      const landed: Shown = { ...RIPE_CR, comments: [resolved] };
      shows(g, RIPE_CR, MOST_READS);
      show(g, seenAtOnce ? landed : RIPE_CR);
      await g.advance(WATCH_LOOK_MS);
      await g.acted();
      await looks(g, 2, landed);
      const record = (await read("pr:o/r#1")) as { nudged: string | null };
      return [postsSeen(g).length, lettersTo(g, me).length, record.nudged];
    };
    expect([await after(true), await after(false)]).toEqual([
      [4, 0, head(1, 1)],
      [4, 0, null],
    ]);
  });

  test("pr.askBot and pr.resolveBot called by hand with a head GitHub no longer shows post nothing and say which head it shows", async () => {
    const { g, callAt } = unheld(CR_ASK, CR_RESOLVE);
    posting(g, 2);
    show(g, RIPE_CR);
    const stale = "c0ffee".padEnd(40, "0");
    const ask = doneOf(await callAt("pr.askBot", stale));
    show(g, RIPE_CR);
    const resolve = doneOf(await callAt("pr.resolveBot", stale));
    const said = `#1 is at ${head(1, 1).slice(0, 7)} now, not c0ffee0 as asked; nothing was posted`;
    expect([
      ask.posted,
      String(ask.done),
      resolve.posted,
      String(resolve.done),
      postsSeen(g),
    ]).toEqual([null, said, null, said, []]);
  });

  test("three asks posted byte-exact, 15 minutes apart, then exactly the resolve once at that head, each without Tendy's opening", async () => {
    const { g } = await watched(CR_ASK, CR_RESOLVE);
    posting(g, 5);
    await looks(g, 6, RIPE_CR);
    expect(bodiesSent(g)).toEqual([
      { body: CR_ASK },
      { body: CR_ASK },
      { body: CR_ASK },
      { body: CR_RESOLVE },
    ]);
    expect(
      bodiesSent(g).some((one) => JSON.stringify(one).includes("Tendy here")),
    ).toBe(false);
  });

  test("a rate-limited reply, or any bot comment that is not a review on the commit, is no answer: the asks go on, then the resolve comes", async () => {
    const quiet: Shown = {
      ...RIPE_CR,
      comments: [
        said("L1", 1, RATE_LIMITED),
        said(
          "W1",
          2,
          "## Walkthrough\n\nThe upload moves into its own module.",
        ),
        {
          id: "O1",
          author: { __typename: "Bot", login: "coverage-bot" },
          body: "Coverage 91%",
          createdAt: at(3),
        },
      ],
    };
    const { g } = await watched(CR_ASK, CR_RESOLVE);
    posting(g, 5);
    await looks(g, 6, quiet);
    expect(postsSeen(g)).toEqual([CR_ASK, CR_ASK, CR_ASK, CR_RESOLVE]);
  });

  const SECOND = 1000;
  const limited = (second: number, minutes: number): Shown => ({
    ...RIPE_CR,
    comments: [
      {
        id: "SUM",
        author: RABBIT,
        body: `Review limit reached. Next included review available in ${minutes} minutes.`,
        createdAt: at(-60),
        lastEditedAt: new Date(START + second * SECOND).toISOString(),
      },
    ],
  });
  const askingAt =
    (g: Garden, call: (name: string) => Promise<Answer>) =>
    async (second: number, shown: Shown) => {
      await g.advance(START + second * SECOND - g.world.clock.now());
      return doneOf(await byHand(g, call, shown));
    };

  test("an ask the bot answers with its review limit reached spends none of the three, and the next waits until the time the bot names", async () => {
    const { g, call } = unheld(CR_ASK, CR_RESOLVE);
    posting(g, 4);
    const askAt = askingAt(g, call);
    const first = await askAt(0, RIPE_CR);
    const second = await askAt(1797, limited(11, 7));
    const early = await askAt(3597, limited(1808, 41));
    const named = await askAt(4268, limited(1808, 41));
    expect([
      first.posted === null,
      second.posted === null,
      early.posted,
      String(early.done),
      named.posted === null,
    ]).toEqual([
      false,
      false,
      null,
      `#1: the review bot said its review limit was reached after the last ask at ${head(1, 1).slice(0, 7)}, so it is asked again in 12 more minutes; nothing was posted`,
      false,
    ]);
    expect(postsSeen(g)).toEqual([CR_ASK, CR_ASK, CR_ASK]);
  });

  test("a bot that says its next review is available in 0 minutes after every ask is asked no sooner than every 15 minutes, and its limited asks spend the three only past their own three", async () => {
    const { g, call } = unheld(CR_ASK, CR_RESOLVE);
    posting(g, 8);
    const askAt = askingAt(g, call);
    const asks = [0, 900, 1800, 2700, 3600, 4500, 5400];
    const answers = await asks.reduce<
      Promise<readonly { early: boolean; due: boolean }[]>
    >(async (before, second, n) => {
      const done = await before;
      const shown = n === 0 ? RIPE_CR : limited((asks[n - 1] ?? 0) + 11, 0);
      const early = n > 0 && Boolean((await askAt(second - 60, shown)).posted);
      const due = Boolean((await askAt(second, shown)).posted);
      return [...done, { early, due }];
    }, Promise.resolve([]));
    expect(answers).toEqual([
      { early: false, due: true },
      { early: false, due: true },
      { early: false, due: true },
      { early: false, due: true },
      { early: false, due: true },
      { early: false, due: true },
      { early: false, due: false },
    ]);
    expect(postsSeen(g).length).toBe(6);
  });

  test("a rate-limited or review-limit reply that says reviewing, or another bot saying it is reviewing, never holds the resolve back", async () => {
    const limited =
      "> [!WARNING]\n> ## Rate limit exceeded\n>\n> @robin has exceeded the limit for the number of commits or files that can be reviewed per hour. Please wait **12 minutes and 3 seconds** before requesting another review.\n>\n> We are reviewing the commits already queued; after the wait, a review can be triggered using the `@coderabbitai review` command as a PR comment.";
    const resolvedWith = async (
      comments: readonly Json[],
    ): Promise<readonly string[]> => {
      const { g } = await watched(CR_ASK, CR_RESOLVE);
      posting(g, 5);
      await looks(g, 6, { ...RIPE_CR, comments });
      return postsSeen(g);
    };
    const quota =
      "> [!WARNING]\n> ## Review limit reached\n>\n> This organization has used its reviews for the day. We are reviewing the pull requests already queued; the next review is possible tomorrow.";
    const deploy = {
      id: "D1",
      author: { __typename: "Bot", login: "deploy-bot" },
      body: "Reviewing the preview deployment for this commit",
      createdAt: at(2),
    };
    expect([
      await resolvedWith([said("L1", 1, limited)]),
      await resolvedWith([said("Q1", 1, quota)]),
      await resolvedWith([deploy]),
    ]).toEqual([
      [CR_ASK, CR_ASK, CR_ASK, CR_RESOLVE],
      [CR_ASK, CR_ASK, CR_ASK, CR_RESOLVE],
      [CR_ASK, CR_ASK, CR_ASK, CR_RESOLVE],
    ]);
  });

  test("a refusal that may pass is asked again on the next look without a letter, and a final refusal stops the clock at that head with one letter", async () => {
    const after = async (
      refused: ReturnType<typeof status>,
    ): Promise<readonly [number, number]> => {
      const { g, me } = await watched(CR_ASK, CR_RESOLVE);
      g.world.http.respond("POST", COMMENTS, refused);
      posting(g, 1);
      await looks(g, 2, RIPE_CR);
      return [postsSeen(g).length, lettersTo(g, me).length];
    };
    const serverError = status(500, [], '{"message":"Server Error"}');
    const secondaryLimit = status(
      403,
      [["retry-after", "60"]],
      '{"message":"You have exceeded a secondary rate limit."}',
    );
    const notAllowed = status(
      403,
      [],
      '{"message":"Resource not accessible by integration"}',
    );
    expect([
      await after(serverError),
      await after(secondaryLimit),
      await after(notAllowed),
    ]).toEqual([
      [2, 0],
      [2, 0],
      [1, 1],
    ]);
  });

  test("a resolve post that fails with a fault that may pass is posted again on the next look, exactly as written and once, with no letter", async () => {
    const { g, me } = await watched(CR_ASK, CR_RESOLVE);
    posting(g, 3);
    g.world.http.respond(
      "POST",
      COMMENTS,
      status(500, [], '{"message":"Server Error"}'),
    );
    posting(g, 1);
    await looks(g, 6, RIPE_CR);
    expect([postsSeen(g), lettersTo(g, me)]).toEqual([
      [CR_ASK, CR_ASK, CR_ASK, CR_RESOLVE, CR_RESOLVE],
      [],
    ]);
  });

  test("a new head starts again: three more asks, then one more resolve, never a second resolve at a head", async () => {
    const { g } = await watched(CR_ASK, CR_RESOLVE);
    const moved: Shown = {
      ...RIPE_CR,
      more: { ...RIPE_CR.more, headRefOid: head(1, 2) },
    };
    posting(g, 8);
    await looks(g, 3, RIPE_CR);
    await look(g, RIPE_CR);
    await looks(g, 3, moved);
    await look(g, moved);
    expect(postsSeen(g)).toEqual([
      CR_ASK,
      CR_ASK,
      CR_ASK,
      CR_RESOLVE,
      CR_ASK,
      CR_ASK,
      CR_ASK,
      CR_RESOLVE,
    ]);
  });
});

describe("a released PR stays released while the watch runs", () => {
  for (const action of ["askBot", "resolveBot"] as const) {
    test(
      action + " stops when the holder leaves during the last read",
      async () => {
        const arrived = Promise.withResolvers<void>();
        const resume = Promise.withResolvers<void>();
        const gated = {
          ...keeping,
          tools: {
            ...keeping.tools,
            [action]: {
              ...keeping.tools[action]!,
              call: async (
                tend: Tend,
                input: Parameters<typeof keeping.tools.askBot.call>[1],
              ) => {
                const http: typeof tend.world.http = {
                  ...tend.world.http,
                  send: async (request, signal) => {
                    const response = await tend.world.http.send(
                      request,
                      signal,
                    );
                    if (request.url !== COMMENTS) {
                      arrived.resolve();
                      await resume.promise;
                    }
                    return response;
                  },
                };
                const scope = { ...tend, world: { ...tend.world, http } };
                return keeping.tools[action].call(scope, input);
              },
            },
          },
        } as typeof pr;
        const g = garden({ toolkits: [github, gated], roles: [fixer] });
        onGitHub(g.world, "t0ken");
        g.choose("pr.botAsk", ASK);
        g.choose("pr.botNudge", RESOLVE);
        const tender = g.wear("fixer");
        doneOf(await tender.call("pr.take", ONE));
        posting(g, 5);
        if (action === "resolveBot") await looks(g, 3, RIPE);
        const before = postsSeen(g).length;
        const running = look(g, RIPE);
        await Promise.race([
          arrived.promise,
          running.then(() => {
            throw new Error("the clock never reached the write");
          }),
        ]);
        doneOf(
          await tender.call("pr.leave", {
            ...ONE,
            why: "the person will take it from here",
          }),
        );
        resume.resolve();
        await running;
        expect(postsSeen(g).slice(before)).toEqual([]);
      },
    );
  }
});

describe("a manual ask needs no readable record of the pull request", () => {
  for (const planted of [false, true]) {
    test(`askBot by hand ${planted ? "with" : "without"} an unreadable record still posts`, async () => {
      const made = unheld(ASK, RESOLVE);
      if (planted)
        doneOf(
          await made.plant("pr:o/r#1", {
            from: "a later version",
            blocked: 7,
          } as unknown as Json),
        );
      posting(made.g, 1);
      const asked = await byHand(made.g, made.call, RIPE);
      expect([asked.kind, postsSeen(made.g)]).toEqual(["done", [ASK]]);
    });
  }
});

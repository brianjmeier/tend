import { describe, expect, test } from "bun:test";
import { doneAll, refused, type Answer, type Json } from "tend";

import {
  client,
  faultWords,
  isAnsweredNo,
  looker,
  mayPass,
  WRITE_TRIES,
  type Fault,
  type Read,
} from "./client";
import {
  answer,
  type Answered,
  detail,
  drive,
  flush,
  GRAPHQL,
  itemsOf,
  kindOf,
  listPage,
  ok,
  planted,
  pulls,
  signedIn,
  spentAnswer,
  status,
  why,
} from "./fixtures";

const MINUTE = 60_000;

const tooMany = () => status(429, [], "");

const SLOWED = "GitHub asked Tend to slow down";

const SLOWED_BLIND = `${SLOWED}, and did not say for how long`;

const SPENT = "GitHub's GraphQL allowance ran out";

const SPENT_BLIND = `${SPENT}, and GitHub did not say when it is back`;

const restingWords = (until: string, why = SLOWED_BLIND): string =>
  `${why}, resting until ${until}`;

const inSeconds = (at: string): string => String(Date.parse(at) / 1_000);

const windowHeaders = (
  remaining: number,
  resetAt: string,
): readonly (readonly [string, string])[] => [
  ["X-RateLimit-Limit", "5000"],
  ["X-RateLimit-Remaining", String(remaining)],
  ["X-RateLimit-Reset", inSeconds(resetAt)],
  ["X-RateLimit-Resource", "graphql"],
];

const limitedBody = (): Json => ({
  errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }],
});

const limited = (
  headers: readonly (readonly [string, string])[] = [],
): Answered => status(200, headers, JSON.stringify(limitedBody()));

const spending = (remaining: number, resetAt: string): Answered =>
  ok({ data: { rateLimit: { cost: 1, remaining, resetAt }, found: true } });

const QUESTION = "query { found }";

const wordsOf = (read: Read<Json>): string =>
  read.kind === "fault" ? faultWords(read.fault) : "answered";

test("a read deadline releases the caller even if the reader does not observe cancellation", async () => {
  const g = planted("t0ken");
  const github = client(g.wear("lander"));
  const slow = Promise.withResolvers<Read<number>>();
  const reading = github.within(15_000, () => slow.promise);
  g.clock.advance(15_000);
  await flush();
  const answer = await Promise.race([
    reading,
    Promise.resolve("still waiting"),
  ]);
  slow.resolve({ kind: "read", value: 42 });
  expect(answer).toEqual({ kind: "fault", fault: { kind: "timeout" } });
});

describe("the budget", () => {
  test("each call is charged its cost", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      ok({
        data: {
          rateLimit: {
            cost: 3,
            remaining: 4000,
            resetAt: "2026-01-05T10:00:00Z",
          },
          repository: {
            pullRequests: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [],
            },
          },
        },
      }),
    );
    const listedOnly = await pulls(tend);
    answer(http, listPage([[1, 1]]));
    answer(http, detail(1, 1));
    const withDetail = await pulls(tend);

    expect([
      listedOnly.kind === "done" && listedOnly.done.spent,
      withDetail.kind === "done" && withDetail.done.spent,
    ]).toEqual([3, 2]);
  });

  test("a named retry-after rests every call until then, and nothing is sent while resting", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, status(403, [["Retry-After", "120"]], ""));
    answer(http, listPage([]));

    const refusal = await pulls(tend);
    g.clock.advance(119_000);
    const resting = await pulls(tend);
    g.clock.advance(1_000);
    const after = await pulls(tend);

    expect([
      kindOf(refusal),
      refusal.kind === "refused" ? refusal.refusal.kind : null,
    ]).toEqual([
      "resting",
      { kind: "resting", until: "2026-01-05T09:02:00.000Z" },
    ]);
    expect(why(refusal)).toBe(restingWords("2026-01-05T09:02:00.000Z", SLOWED));
    expect(why(resting)).toBe(why(refusal));
    expect(itemsOf(after)).toEqual([]);
    expect(http.sent().length).toBe(2);
  });

  test("blind rests double on repeats, up to thirty minutes", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    const rest = async (): Promise<number> => {
      answer(http, tooMany());
      const start = g.clock.now();
      const words = why(await pulls(tend));
      const until = Date.parse(words.split(" ").at(-1) ?? "");
      g.clock.advance(until - start);
      return (until - start) / MINUTE;
    };
    const rests: number[] = [];
    for (const _ of [1, 2, 3, 4, 5]) rests.push(await rest());

    expect(rests).toEqual([5, 10, 20, 30, 30]);
  });

  test("an answer ends the run of refusals", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, tooMany());
    await pulls(tend);
    g.clock.advance(5 * MINUTE);
    answer(http, listPage([]));
    await pulls(tend);
    answer(http, tooMany());

    expect(why(await pulls(tend))).toBe(
      restingWords("2026-01-05T09:10:00.000Z"),
    );
  });

  test("an exhausted GraphQL budget rests until its reset", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      ok({
        data: {
          rateLimit: { cost: 1, remaining: 0, resetAt: "2026-01-05T09:30:00Z" },
          repository: {
            pullRequests: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [],
            },
          },
        },
      }),
    );
    await pulls(tend);

    expect(why(await pulls(tend))).toBe(
      restingWords("2026-01-05T09:30:00.000Z", SPENT),
    );
    expect(http.sent().length).toBe(1);
  });

  test("a RATE_LIMITED error rests until the reset its own answer names, and no longer", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, limited(windowHeaders(0, "2026-01-05T09:51:43Z")));
    answer(http, listPage([]));

    const refusal = await pulls(tend);
    g.clock.advance(Date.parse("2026-01-05T09:51:42Z") - g.clock.now());
    const resting = await pulls(tend);
    g.clock.advance(1_000);

    expect([why(refusal), why(resting)]).toEqual([
      restingWords("2026-01-05T09:51:43.000Z", SPENT),
      restingWords("2026-01-05T09:51:43.000Z", SPENT),
    ]);
    expect(itemsOf(await pulls(tend))).toEqual([]);
  });

  test("GitHub's own answer to a spent allowance rests until the reset in its headers, and a write it met is no final no", async () => {
    const g = planted("t0ken");
    const github = client(g.wear("lander"));
    const received = 1_798_178_007_000;
    g.clock.advance(received - 5 * MINUTE - g.clock.now());
    answer(g.world.http, spentAnswer(received));
    const sent = await github.graphqlWrite(
      "mutation { done }",
      {},
      {
        kind: "safe",
      },
    );

    expect(wordsOf(sent)).toBe(
      restingWords(new Date(received).toISOString(), SPENT),
    );
    expect(sent.kind === "fault" && isAnsweredNo(sent.fault)).toBe(false);
  });

  test.each([
    ["an error of a type nobody has named yet", 200, "QUOTA_GONE"],
    ["an error with no type", 200, undefined],
    ["another refusing status", 400, "QUOTA_GONE"],
  ])(
    "%s, with none left and nothing answered, is the allowance too",
    async (_what, code, type) => {
      const g = planted("t0ken");
      const github = client(g.wear("lander"));
      answer(
        g.world.http,
        status(
          code,
          windowHeaders(0, "2026-01-05T09:51:43Z"),
          JSON.stringify({
            errors: [{ message: "No more", ...(type ? { type } : {}) }],
          }),
        ),
      );
      expect(wordsOf(await github.graphql(QUESTION, {}))).toBe(
        restingWords("2026-01-05T09:51:43.000Z", SPENT),
      );
    },
  );

  test("the last call of a window is answered: what it was refused for stands, and the rest begins after it", async () => {
    const g = planted("t0ken");
    const github = client(g.wear("lander"));
    answer(
      g.world.http,
      status(
        200,
        windowHeaders(0, "2026-01-05T09:51:43Z"),
        JSON.stringify({
          data: { done: null },
          errors: [{ type: "UNPROCESSABLE", message: "It is a draft" }],
        }),
      ),
    );
    const last = await github.graphql(QUESTION, {});
    expect([
      wordsOf(last),
      wordsOf(await github.graphql(QUESTION, {})),
    ]).toEqual([
      "GitHub refused the query: It is a draft",
      restingWords("2026-01-05T09:51:43.000Z", SPENT),
    ]);
  });

  test("a spent answer that asks to wait holds every call until then, though its status is 200", async () => {
    const g = planted("t0ken");
    const github = client(g.wear("lander"));
    answer(g.world.http, limited([["Retry-After", "120"]]));
    const words = restingWords("2026-01-05T09:02:00.000Z", SLOWED);

    expect([
      wordsOf(await github.graphql(QUESTION, {})),
      wordsOf(await github.rest("GET", "/repos/o/r", null)),
    ]).toEqual([words, words]);
    expect(g.world.http.sent().length).toBe(1);
  });

  test("a spent allowance is no final no under either name GitHub gives it", () => {
    const named = ["RATE_LIMITED", "RATE_LIMIT"].map((type): Fault => ({
      kind: "graphql",
      type,
      path: [],
      why: "API rate limit already exceeded",
    }));
    expect(named.map(isAnsweredNo)).toEqual([false, false]);
  });

  test("a RATE_LIMITED error that names no reset rests until the one the answers before it named, when they said it was nearly spent", async () => {
    const g = planted("t0ken");
    const github = client(g.wear("lander"));
    answer(g.world.http, spending(2, "2026-01-05T09:20:00Z"));
    answer(g.world.http, limited());
    await github.graphql(QUESTION, {});

    expect(wordsOf(await github.graphql(QUESTION, {}))).toBe(
      restingWords("2026-01-05T09:20:00.000Z", SPENT),
    );
  });

  test("GitHub keeps more than one GraphQL window for a login: one with calls left never names the reset of the one that ran out", async () => {
    const g = planted("t0ken");
    const github = client(g.wear("lander"));
    answer(g.world.http, spending(4_919, "2026-01-05T09:58:05Z"));
    answer(g.world.http, limited(windowHeaders(4_918, "2026-01-05T09:58:05Z")));
    await github.graphql(QUESTION, {});

    expect(wordsOf(await github.graphql(QUESTION, {}))).toBe(
      restingWords("2026-01-05T09:05:00.000Z", SPENT_BLIND),
    );
  });

  test("while one window is spent, a call goes on in another that has calls left, and that answer does not end the rest Tend's own looks keep", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, spending(4_919, "2026-01-05T09:58:05Z"));
    answer(http, limited(windowHeaders(0, "2026-01-05T09:51:43Z")));
    answer(http, spending(4_918, "2026-01-05T09:58:06Z"));
    await client(tend).graphql(QUESTION, {});
    await client(tend).graphql(QUESTION, {});

    const asked = await client(tend).graphql(QUESTION, {});
    const looked = await looker(tend, "look").graphql(QUESTION, {});

    expect([asked.kind, wordsOf(looked)]).toEqual([
      "read",
      restingWords("2026-01-05T09:51:43.000Z", SPENT),
    ]);
    expect(http.sent().length).toBe(3);
  });

  test("refusals that come back together are one refusal, and one that names no reset does not lengthen a rest GitHub named", async () => {
    const g = planted("t0ken");
    const github = client(g.wear("lander"));
    const http = g.world.http;
    for (const _ of [1, 2, 3, 4]) answer(http, limited());
    const blind = await Promise.all(
      [1, 2, 3, 4].map(() => github.graphql(QUESTION, {})),
    );
    g.clock.advance(5 * MINUTE);
    answer(http, limited(windowHeaders(0, "2026-01-05T09:06:00Z")));
    answer(http, limited());
    const named = await Promise.all(
      [1, 2].map(() => github.graphql(QUESTION, {})),
    );

    expect([...new Set(blind.map(wordsOf))]).toEqual([
      restingWords("2026-01-05T09:05:00.000Z", SPENT_BLIND),
    ]);
    expect([...new Set(named.map(wordsOf))]).toEqual([
      restingWords("2026-01-05T09:06:00.000Z", SPENT),
    ]);
  });

  test("two spent windows rest until the first of them is whole again", async () => {
    const g = planted("t0ken");
    const github = client(g.wear("lander"));
    answer(g.world.http, limited(windowHeaders(0, "2026-01-05T09:51:43Z")));
    answer(g.world.http, limited(windowHeaders(0, "2026-01-05T09:58:05Z")));
    const both = await Promise.all(
      [1, 2].map(() => github.graphql(QUESTION, {})),
    );

    expect(both.map(wordsOf)).toEqual([
      restingWords("2026-01-05T09:51:43.000Z", SPENT),
      restingWords("2026-01-05T09:51:43.000Z", SPENT),
    ]);
    expect(wordsOf(await github.graphql(QUESTION, {}))).toBe(
      restingWords("2026-01-05T09:51:43.000Z", SPENT),
    );
  });

  test("two spent windows rest until the first is whole again though that one refuses last", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, spending(4_919, "2026-01-05T09:10:00Z"));
    answer(http, limited(windowHeaders(0, "2026-01-05T09:55:00Z")));
    answer(http, limited(windowHeaders(0, "2026-01-05T09:10:00Z")));
    await client(tend).graphql(QUESTION, {});
    await client(tend).graphql(QUESTION, {});

    expect(wordsOf(await client(tend).graphql(QUESTION, {}))).toBe(
      restingWords("2026-01-05T09:10:00.000Z", SPENT),
    );
  });

  test("a window whose reset came is whole again, so what is asked goes through while another is still spent", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, spending(12, "2026-01-05T09:10:00Z"));
    answer(http, limited(windowHeaders(0, "2026-01-05T09:55:00Z")));
    answer(http, spending(4_999, "2026-01-05T10:11:00Z"));
    await client(tend).graphql(QUESTION, {});
    await client(tend).graphql(QUESTION, {});
    g.clock.advance(11 * MINUTE);

    expect(wordsOf(await client(tend).graphql(QUESTION, {}))).toBe("answered");
  });

  test("the window that follows a spent one is no other window: once it is spent too, what is asked rests until its reset", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, spending(4_000, "2026-01-05T09:10:00Z"));
    answer(http, limited(windowHeaders(0, "2026-01-05T10:10:30Z")));
    await client(tend).graphql(QUESTION, {});
    g.clock.advance(11 * MINUTE);
    await client(tend).graphql(QUESTION, {});

    expect(wordsOf(await client(tend).graphql(QUESTION, {}))).toBe(
      restingWords("2026-01-05T10:10:30.000Z", SPENT),
    );
    expect(http.sent().length).toBe(2);
  });

  test("what is asked while the looks wait does not move the time they are told", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    const untils: string[] = [];
    for (const left of [900, 600, 300]) {
      answer(http, spending(left, "2026-01-05T10:00:00Z"));
      await client(tend).graphql(QUESTION, {});
      const words = wordsOf(await looker(tend, "look").graphql(QUESTION, {}));
      untils.push(words.split(" ").at(-1) ?? "");
    }
    expect([...new Set(untils)]).toEqual(["2026-01-05T10:00:00.000Z"]);
  });

  test("a spent GraphQL allowance leaves REST calls going, which have one of their own", async () => {
    const g = planted("t0ken");
    const github = client(g.wear("lander"));
    const http = g.world.http;
    answer(http, limited(windowHeaders(0, "2026-01-05T09:51:43Z")));
    http.respond("GET", "https://api.github.com/repos/o/r", ok({ id: 1 }));
    await github.graphql(QUESTION, {});

    expect((await github.rest("GET", "/repos/o/r", null)).kind).toBe("read");
    expect(wordsOf(await github.graphql(QUESTION, {}))).toBe(
      restingWords("2026-01-05T09:51:43.000Z", SPENT),
    );
  });

  test("another login on the machine starts with its own allowance", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, limited(windowHeaders(0, "2026-01-05T09:51:43Z")));
    await client(tend).graphql(QUESTION, {});
    signedIn(g.world.processes, "an0ther");
    answer(http, spending(4_999, "2026-01-05T10:00:00Z"));

    expect(wordsOf(await client(tend).graphql(QUESTION, {}))).toBe("answered");
  });

  test("near the end of the allowance Tend's own looks wait, ever less as the reset comes near, and what is asked for goes through", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, spending(500, "2026-01-05T10:00:00Z"));
    answer(http, spending(499, "2026-01-05T10:00:00Z"));
    answer(http, spending(498, "2026-01-05T10:00:00Z"));
    await client(tend).graphql(QUESTION, {});

    const waits = await looker(tend, "look").graphql(QUESTION, {});
    const asked = await client(tend).graphql(QUESTION, {});
    g.clock.advance(31 * MINUTE);
    const later = await looker(tend, "look").graphql(QUESTION, {});

    expect(wordsOf(waits)).toBe(
      restingWords(
        "2026-01-05T10:00:00.000Z",
        "Only 500 calls of GitHub's GraphQL allowance are left, kept for what is asked of Tend",
      ),
    );
    expect([asked.kind, later.kind]).toEqual(["read", "read"]);
    expect(http.sent().length).toBe(3);
  });

  test("a GraphQL RATE_LIMITED error that names no reset, with none known, doubles like any refusal", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, limited());
    const first = await pulls(tend);
    g.clock.advance(5 * MINUTE);
    answer(http, limited());

    expect([why(first), why(await pulls(tend))]).toEqual([
      restingWords("2026-01-05T09:05:00.000Z", SPENT_BLIND),
      restingWords("2026-01-05T09:15:00.000Z", SPENT_BLIND),
    ]);
  });

  test("an answer beside a refusal keeps the rest in force", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      listPage([
        [1, 1],
        [2, 1],
      ]),
    );
    answer(http, tooMany());
    answer(http, detail(2, 1));

    const items = itemsOf(await pulls(tend));

    expect(items[0]?.item === "failed" && items[0].fault.kind).toBe("resting");
    expect(why(await pulls(tend))).toBe(
      restingWords("2026-01-05T09:05:00.000Z"),
    );
  });

  test("every role that picks github.pulls shares one budget", async () => {
    const g = planted("t0ken");
    const lander = g.wear("lander");
    answer(g.world.http, tooMany());
    await pulls(lander);

    expect(why(await pulls(g.wear("reviewer")))).toBe(
      restingWords("2026-01-05T09:05:00.000Z"),
    );
    expect(g.world.http.sent().length).toBe(1);
  });

  test("every client of a machine shares the one budget, whichever toolkit asks", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    http.respond("GET", "https://api.github.com/repos/o/r", tooMany());

    const first = await client(tend).rest("GET", "/repos/o/r", null);
    const second = await client(g.wear("reviewer")).rest(
      "GET",
      "/repos/o/r",
      null,
    );

    expect(second).toEqual(first);
    expect(first.kind === "fault" && faultWords(first.fault)).toBe(
      restingWords("2026-01-05T09:05:00.000Z"),
    );
    expect(http.sent().length).toBe(1);
  });
});

describe("failures are classified from what GitHub answered", () => {
  test("GitHub answering no, with a typed error that is not a passing one or a 4xx, is told apart from a fault that may clear, by the fault's kind and type alone", () => {
    const faults: readonly Fault[] = [
      {
        kind: "graphql",
        type: "UNPROCESSABLE",
        path: ["done"],
        why: "Pull request is in clean status",
      },
      { kind: "status", status: 422, message: null },
      {
        kind: "tried",
        tries: 3,
        last: { kind: "status", status: 403, message: null },
      },
      { kind: "status", status: 429, message: null },
      { kind: "status", status: 502, message: null },
      { kind: "timeout" },
      {
        kind: "tried",
        tries: 3,
        last: { kind: "status", status: 503, message: null },
      },
      {
        kind: "resting",
        until: "2026-01-05T10:00:00Z",
        why: "GitHub's REST allowance ran out",
      },
      { kind: "no-sign-in" },
      {
        kind: "graphql",
        type: null,
        path: [],
        why: "Something went wrong while executing your query. This may be the result of a timeout",
      },
      {
        kind: "graphql",
        type: "TIMEOUT",
        path: [],
        why: "the query timed out",
      },
      {
        kind: "graphql",
        type: "SERVICE_UNAVAILABLE",
        path: [],
        why: "try again",
      },
      { kind: "graphql", type: "INTERNAL", path: [], why: "an internal error" },
    ];
    expect(faults.map(isAnsweredNo)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  test("a refusal may pass by itself while GitHub is out of reach or rests, and never when somebody must act", () => {
    const until = "2026-01-05T10:00:00.000Z";
    const answers: readonly Answer[] = [
      refused("unreachable", "no answer"),
      refused({ kind: "resting", until }, "resting"),
      refused("denied", "no"),
      refused("gone", "no pull request"),
      refused("invalid", "no sign-in"),
      doneAll({ posted: true }),
    ];
    expect(answers.map(mayPass)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  test("a gateway answer whose words say rate limit starts no rest", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, status(502, [], "API rate limit exceeded"));
    answer(http, listPage([]));

    const first = await pulls(tend);

    expect(why(first)).toBe("GitHub answered HTTP 502");
    expect(itemsOf(await pulls(tend))).toEqual([]);
  });

  test("a GraphQL error is told by its type, never its message", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      ok({
        data: null,
        errors: [{ type: "FORBIDDEN", message: "API rate limit exceeded" }],
      }),
    );
    answer(http, listPage([]));

    expect(why(await pulls(tend))).toBe(
      "GitHub refused the query: API rate limit exceeded",
    );
    expect(itemsOf(await pulls(tend))).toEqual([]);
  });

  test("a 403 is a rate limit only when GitHub's headers say so", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      status(
        403,
        [],
        '{"message": "You have exceeded a secondary rate limit"}',
      ),
    );
    answer(
      http,
      status(
        403,
        [
          ["X-RateLimit-Remaining", "0"],
          [
            "X-RateLimit-Reset",
            String(Date.parse("2026-01-05T09:40:00Z") / 1_000),
          ],
        ],
        "",
      ),
    );

    const forbidden = await pulls(tend);
    const exhausted = await pulls(tend);

    expect(why(forbidden)).toBe("GitHub answered HTTP 403");
    expect(why(exhausted)).toBe(
      restingWords("2026-01-05T09:40:00.000Z", SPENT),
    );
  });

  test("no connection is unreachable, naming why", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    answer(g.world.http, { kind: "unreachable", why: "connection reset" });

    expect(why(await pulls(tend))).toBe(
      "GitHub could not be reached: connection reset",
    );
  });
});

const MERGE = "https://api.github.com/repos/o/r/pulls/1/merge";
const COMMENTS = "https://api.github.com/repos/o/r/issues/1/comments";

const sentTo = (
  sent: readonly { readonly url: string }[],
  url: string,
): number => sent.filter((request) => request.url === url).length;

const landedAs = (found: readonly (Json | null)[]) => {
  const reads = { count: 0 };
  return {
    reads,
    landed: async (): Promise<Read<Json | null>> => {
      const next = found[reads.count] ?? null;
      reads.count += 1;
      return { kind: "read", value: next };
    },
  };
};

describe("writes", () => {
  test("a write safe to send twice that meets a gateway fault is sent again", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    http.respond("PUT", MERGE, status(504, [], ""));
    http.respond("PUT", MERGE, ok({ merged: true }));

    const { answer: answered } = await drive(
      g,
      client(tend).restWrite("PUT", "/repos/o/r/pulls/1/merge", null, {
        kind: "safe",
      }),
      1_000,
      600_000,
    );

    expect(answered).toEqual({ kind: "read", value: { merged: true } });
    expect(sentTo(http.sent(), MERGE)).toBe(2);
  });

  test("a safe write that never answers fails naming its tries", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    Array.from({ length: WRITE_TRIES }, () => http.respondNever("PUT", MERGE));

    const { answer: answered } = await drive(
      g,
      client(tend).restWrite("PUT", "/repos/o/r/pulls/1/merge", null, {
        kind: "safe",
      }),
      1_000,
      600_000,
    );

    expect(answered).toEqual({
      kind: "fault",
      fault: { kind: "tried", tries: 3, last: { kind: "timeout" } },
    });
    expect(answered.kind === "fault" && faultWords(answered.fault)).toBe(
      "GitHub did not answer in time, 3 times",
    );
  });

  test("a fault that will not pass is never sent again", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    http.respond(
      "PUT",
      MERGE,
      status(422, [], '{"message": "Pull Request is not mergeable"}'),
    );

    const { answer: answered } = await drive(
      g,
      client(tend).restWrite("PUT", "/repos/o/r/pulls/1/merge", null, {
        kind: "safe",
      }),
      1_000,
      600_000,
    );

    expect(answered).toEqual({
      kind: "fault",
      fault: {
        kind: "status",
        status: 422,
        message: "Pull Request is not mergeable",
      },
    });
    expect(sentTo(http.sent(), MERGE)).toBe(1);
  });

  test("a comment that timed out but landed is not posted twice, nor reported failed", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    http.respondNever("POST", COMMENTS);
    const posted = { html_url: "https://github.com/o/r/pull/1#issuecomment-7" };
    const { reads, landed } = landedAs([posted]);

    const { answer: answered } = await drive(
      g,
      client(tend).restWrite(
        "POST",
        "/repos/o/r/issues/1/comments",
        { body: "hi" },
        { kind: "unless", landed },
      ),
      1_000,
      600_000,
    );

    expect(answered).toEqual({ kind: "read", value: posted });
    expect([sentTo(http.sent(), COMMENTS), reads.count]).toEqual([1, 1]);
  });

  test("a comment a read says did not land is posted again", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    http.respond("POST", COMMENTS, { kind: "unreachable", why: "reset" });
    http.respond("POST", COMMENTS, ok({ id: 8 }));

    const { answer: answered } = await drive(
      g,
      client(tend).restWrite(
        "POST",
        "/repos/o/r/issues/1/comments",
        { body: "hi" },
        { kind: "unless", landed: landedAs([null]).landed },
      ),
      1_000,
      600_000,
    );

    expect(answered).toEqual({ kind: "read", value: { id: 8 } });
    expect(sentTo(http.sent(), COMMENTS)).toBe(2);
  });

  test("a comment whose landing cannot be read is not posted again", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    http.respond("POST", COMMENTS, status(502, [], ""));
    const unreadable = async (): Promise<Read<Json | null>> => ({
      kind: "fault",
      fault: { kind: "unreachable", why: "down" },
    });

    const { answer: answered } = await drive(
      g,
      client(tend).restWrite("POST", "/repos/o/r/issues/1/comments", null, {
        kind: "unless",
        landed: unreadable,
      }),
      1_000,
      600_000,
    );

    expect(answered).toEqual({
      kind: "fault",
      fault: { kind: "status", status: 502, message: null },
    });
    expect(sentTo(http.sent(), COMMENTS)).toBe(1);
  });
});

describe("cancelling", () => {
  test("a client whose signal fired sends nothing", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const stop = new AbortController();
    stop.abort();

    const answered = await client(tend)
      .cancelledBy(stop.signal)
      .graphql("query { viewer { login } }", {});

    expect(answered).toEqual({ kind: "fault", fault: { kind: "cancelled" } });
    expect(
      g.world.http.sent().filter((request) => request.url === GRAPHQL),
    ).toEqual([]);
  });

  test("a write paused between tries sends nothing more once its signal fires", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    http.respond("PUT", MERGE, status(503, [], ""));
    http.respond("PUT", MERGE, ok({ merged: true }));
    const stop = new AbortController();

    const writing = client(tend)
      .cancelledBy(stop.signal)
      .restWrite("PUT", "/repos/o/r/pulls/1/merge", null, { kind: "safe" });
    await flush();
    const sentBefore = sentTo(http.sent(), MERGE);
    stop.abort();
    const answered = await writing;
    g.clock.advance(60_000);
    await flush();

    expect(sentBefore).toBe(1);
    expect(answered).toEqual({ kind: "fault", fault: { kind: "cancelled" } });
    expect(sentTo(http.sent(), MERGE)).toBe(1);
  });
});

describe("a text read", () => {
  test("answers GitHub's body as text, charged to the budget like any read", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    g.world.http.respond(
      "GET",
      "https://api.github.com/repos/o/r/actions/jobs/7/logs",
      status(200, [], "line one\nline two\n"),
    );
    const github = client(tend);

    const read = await github.restText("/repos/o/r/actions/jobs/7/logs");

    expect(read).toEqual({ kind: "read", value: "line one\nline two\n" });
    expect(github.spent()).toBe(1);
  });

  test("a status GitHub refuses is a fault, not text", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    g.world.http.respond(
      "GET",
      "https://api.github.com/repos/o/r/actions/jobs/7/logs",
      status(404, [], '{"message": "Not Found"}'),
    );

    expect(
      await client(tend).restText("/repos/o/r/actions/jobs/7/logs"),
    ).toEqual({
      kind: "fault",
      fault: { kind: "status", status: 404, message: "Not Found" },
    });
  });
});

describe("GitHub asking to try again", () => {
  test("a 409, or an answer whose words ask to try again, is not an answered no; a 405 that stays true still is", () => {
    const faults: readonly Fault[] = [
      {
        kind: "status",
        status: 405,
        message: "Base branch was modified. Review and try the merge again.",
      },
      { kind: "status", status: 409, message: null },
      {
        kind: "tried",
        tries: 3,
        last: {
          kind: "status",
          status: 405,
          message: "Head branch was modified. Review and try the merge again.",
        },
      },
      {
        kind: "graphql",
        type: "UNPROCESSABLE",
        path: ["done"],
        why: "The base branch moved; try again.",
      },
      {
        kind: "status",
        status: 405,
        message: "Merge commits are not allowed on this repository.",
      },
      { kind: "status", status: 405, message: "Pull Request is not mergeable" },
      {
        kind: "status",
        status: 422,
        message: "Do not try this against a protected branch",
      },
    ];
    expect(faults.map(isAnsweredNo)).toEqual([
      false,
      false,
      false,
      false,
      true,
      true,
      true,
    ]);
  });
});

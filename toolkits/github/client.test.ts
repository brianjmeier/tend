import { describe, expect, test } from "bun:test";
import type { Json } from "tend";

import {
  client,
  faultWords,
  isAnsweredNo,
  WRITE_TRIES,
  type Fault,
  type Read,
} from "./client";
import {
  answer,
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
  status,
  why,
} from "./fixtures";

const MINUTE = 60_000;

const tooMany = () => status(429, [], "");

const restingWords = (until: string): string =>
  `GitHub rate limit hit, resting until ${until}`;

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
    expect(why(refusal)).toBe(restingWords("2026-01-05T09:02:00.000Z"));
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
      restingWords("2026-01-05T09:30:00.000Z"),
    );
    expect(http.sent().length).toBe(1);
  });

  test("a GraphQL RATE_LIMITED error rests and doubles like any refusal", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    const limited = () =>
      ok({
        data: null,
        errors: [{ type: "RATE_LIMITED", message: "slow down" }],
      });
    answer(http, limited());
    const first = await pulls(tend);
    g.clock.advance(5 * MINUTE);
    answer(http, limited());

    expect([why(first), why(await pulls(tend))]).toEqual([
      restingWords("2026-01-05T09:05:00.000Z"),
      restingWords("2026-01-05T09:15:00.000Z"),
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

  test("two clients over one store share the one budget", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    http.respond("GET", "https://api.github.com/repos/o/r", tooMany());

    const first = await client(tend).rest("GET", "/repos/o/r", null);
    const second = await client(tend).rest("GET", "/repos/o/r", null);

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
      { kind: "resting", until: "2026-01-05T10:00:00Z" },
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
    expect(why(exhausted)).toBe(restingWords("2026-01-05T09:40:00.000Z"));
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

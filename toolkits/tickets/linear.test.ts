import { describe, expect, test } from "bun:test";

import { TOOL_DEADLINE_MS } from "tend";

import {
  asked,
  bench,
  data,
  field,
  kindOf,
  linearSays,
  page,
  quiet,
  why,
} from "./linear-fixtures";
import { stamp, UNSAID_WAIT_MS } from "./linear";

const TOKEN_TEXT = "lin_api_made_up_for_tests";

const START = 1_767_603_600_000;

const RATE_LIMITED = {
  errors: [
    { message: "Rate limit exceeded", extensions: { code: "RATELIMITED" } },
  ],
};

describe("the API key", () => {
  test("a missing key is refused naming the secret to set, and nothing is sent", async () => {
    const b = bench(null);
    const answer = await b.tend.call("tickets.rows", { team: "GAR" });
    expect(kindOf(answer)).toBe("invalid");
    expect(why(answer)).toBe(
      "Linear needs an API key: set the secret tickets.linear.token",
    );
    expect(asked(b)).toEqual([]);
  });

  test("a blank key reads as missing", async () => {
    const b = bench("   ");
    expect(why(await b.tend.call("tickets.led", {}))).toBe(
      "Linear needs an API key: set the secret tickets.linear.token",
    );
  });

  test("a key Linear refuses with 401 is refused naming the secret and Linear's words", async () => {
    const b = bench(TOKEN_TEXT);
    linearSays(b, 401, [], {
      errors: [
        {
          message: "Authentication required, not authenticated",
          extensions: { code: "AUTHENTICATION_ERROR" },
        },
      ],
    });
    const answer = await b.tend.call("tickets.led", {});
    expect(kindOf(answer)).toBe("denied");
    expect(why(answer)).toBe(
      "Linear refused the API key in tickets.linear.token: Authentication required, not authenticated. Set tickets.linear.token to a working key",
    );
  });

  test("a key Linear refuses inside a 400 answer is refused the same way", async () => {
    const b = bench(TOKEN_TEXT);
    linearSays(b, 400, [], {
      errors: [
        {
          message: "Invalid API key",
          extensions: { code: "AUTHENTICATION_ERROR" },
        },
      ],
    });
    expect(why(await b.tend.call("tickets.rows", { team: "GAR" }))).toContain(
      "Linear refused the API key in tickets.linear.token: Invalid API key",
    );
  });
});

describe("Linear's errors", () => {
  test("a GraphQL error answers a refusal with Linear's own reason", async () => {
    const b = bench(TOKEN_TEXT);
    linearSays(b, 200, [], {
      data: null,
      errors: [
        {
          message: "Team with key GAX not found",
          extensions: { code: "INVALID_INPUT" },
        },
      ],
    });
    const answer = await b.tend.call("tickets.rows", { team: "GAX" });
    expect(kindOf(answer)).toBe("invalid");
    expect(why(answer)).toBe(
      "Linear refused the request: Team with key GAX not found",
    );
  });

  test("a failing status answers a refusal with the status and Linear's words", async () => {
    const b = bench(TOKEN_TEXT);
    linearSays(b, 503, [], { errors: [{ message: "Service unavailable" }] });
    expect(why(await b.tend.call("tickets.led", {}))).toBe(
      "Linear answered HTTP 503: Service unavailable",
    );
  });

  test("Linear out of reach answers a refusal saying so", async () => {
    const b = bench(TOKEN_TEXT);
    const answer = await b.tend.call("tickets.led", {});
    expect(kindOf(answer)).toBe("unreachable");
    expect(why(answer)).toBe(
      "Linear could not be reached: nothing answers POST https://api.linear.app/graphql",
    );
  });
});

describe("the rate limit", () => {
  test("a rate-limited answer is refused with Linear's words, and the next call waits until Linear's reset before it sends", async () => {
    const b = bench(TOKEN_TEXT);
    const reset = START + 30_000;
    linearSays(
      b,
      400,
      [["X-RateLimit-Requests-Reset", String(reset)]],
      RATE_LIMITED,
    );
    const limited = await b.tend.call("tickets.led", {});
    expect(why(limited)).toBe(
      `Linear limits the rate: Rate limit exceeded. The next call waits until ${stamp(reset)}`,
    );
    data(b, { projects: { nodes: [] } });
    const next = b.tend.call("tickets.led", {});
    await quiet();
    expect(b.g.clock.pending()).toEqual([30_000, TOOL_DEADLINE_MS]);
    b.g.clock.advance(29_999);
    await quiet();
    expect(asked(b)).toHaveLength(1);
    b.g.clock.advance(1);
    expect(field(await next, "projects")).toEqual([]);
    expect(asked(b)).toHaveLength(2);
  });

  test("a 429 with retry-after waits that many seconds", async () => {
    const b = bench(TOKEN_TEXT);
    linearSays(b, 429, [["Retry-After", "12"]], {
      errors: [{ message: "Too many requests" }],
    });
    expect(why(await b.tend.call("tickets.rows", { team: "GAR" }))).toBe(
      `Linear limits the rate: Too many requests. The next call waits until ${stamp(START + 12_000)}`,
    );
  });

  test("a rate limit that names no reset waits a minute", async () => {
    const b = bench(TOKEN_TEXT);
    linearSays(b, 400, [], RATE_LIMITED);
    expect(why(await b.tend.call("tickets.led", {}))).toContain(
      stamp(START + UNSAID_WAIT_MS),
    );
  });

  test("a wait past the call's deadline is refused at once, naming when to call again", async () => {
    const b = bench(TOKEN_TEXT);
    const reset = START + 3_600_000;
    linearSays(
      b,
      400,
      [["x-ratelimit-requests-reset", String(reset)]],
      RATE_LIMITED,
    );
    await b.tend.call("tickets.led", {});
    const answer = await b.tend.call("tickets.rows", { team: "GAR" });
    expect(why(answer)).toBe(
      `Linear limits the rate until ${stamp(reset)}; call again then`,
    );
    expect(asked(b)).toHaveLength(1);
    b.g.clock.advance(3_600_000);
    data(b, page([], null));
    expect(
      field(await b.tend.call("tickets.rows", { team: "GAR" }), "rows"),
    ).toEqual([]);
  });
});

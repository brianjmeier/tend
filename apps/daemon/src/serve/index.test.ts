import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import { describe, expect, test } from "bun:test";

import {
  BuildId,
  TendyId,
  type Json,
  type LiveAsk,
  type LiveLine,
  type WorkState,
} from "../../../../packages/protocol/src/index";
import { done } from "../../../../packages/tend/src/answers";
import { CallName } from "../../../../packages/tend/src/ids";
import { WIRE_MARK } from "../../../../packages/protocol/src/wire";
import type { Data } from "../../../../packages/view/src/index";
import type {
  Arrived,
  MachineId,
  Served,
} from "../../../../packages/world/src/index";
import {
  doorOf,
  handOf,
  procedure,
  reading,
  serve,
  type Caller,
  type Handler,
  type Read,
} from "./index";
import { pulse } from "./pulse";
import { plainOf } from "./test-support/packed";
import { PACKED_DATA_STREAM } from "../../../../packages/protocol/src/phone";

const APP = "app-credential";
const TENDY_TOKEN = "tendy-credential";
const BUILDER = TendyId.spelled("t-builder");
const GONE = TendyId.spelled("t-gone");
const AWAY = TendyId.spelled("t-away");

const DATA: Data = {
  roles: [],
  tendies: [],
  asks: [],
  answered: [],
  drawn: [],
  pages: [],
  threads: [],
  waiting: [],
  machines: [],
  automations: [],
  repositories: [],
  descriptions: [],
  views: [],
  appearances: [],
  homesAway: [],
  moves: [],
  machineRoles: [],
  snoozes: [],
  backyards: [],
};

const made = () => {
  const changes = pulse();
  const closing = new AbortController();
  const signals: AbortSignal[] = [];
  const follows: LiveAsk[] = [];
  const helds: string[] = [];
  const handlers: readonly Handler[] = [
    procedure("roles.list", "app", async () => []),
    reading("tendies.state", "app", async (input): Promise<Read<WorkState>> => {
      if (input.tendy === BUILDER)
        return { kind: "read", answer: { kind: "idle" } };
      if (input.tendy === AWAY)
        return {
          kind: "refused",
          error: "machine",
          why: "the link to devbox is down, so tendies.state got no answer",
        };
      return input.tendy === GONE
        ? { kind: "refused", error: "gone", why: "builder 2 has ended" }
        : {
            kind: "refused",
            error: "unknown",
            why: `no Tendy ${input.tendy} is on the roster`,
          };
    }),
    reading("tendies.say", "app", async () => ({
      kind: "waits",
      id: "call-7",
      machine: "devbox" as MachineId,
    })),
    procedure("tendies.end", "app", async (input, as) => {
      return done(
        "ended",
        `app ends ${input.tendy} in ${JSON.stringify(handOf(as))}`,
      );
    }),
    procedure("tendies.end", "runtime", async (input, as) => {
      return done(
        "ended",
        `runtime ends ${input.tendy} in ${JSON.stringify(handOf(as))}`,
      );
    }),
    procedure("tendies.told", "runtime", async () => ({
      kind: "told" as const,
      told: { brief: null, said: [], pressed: [] },
    })),
    procedure("tools.call", "tendy", async (input, as, signal) => {
      signals.push(signal);
      return done("items", [
        `jam for ${as.kind === "tendy" ? as.tendy : "app"} ${input.call}`,
      ]);
    }),
  ];
  const door = serve({
    held: (name, work) => {
      helds.push(name);
      return work();
    },
    holds: async (_arrived, fromApp) => ({
      kind: "whole",
      status: fromApp ? 200 : 403,
      headers: [],
      body: new Uint8Array(),
    }),
    health: {
      status: "ready",
      instance: "instance-1",
      build: BuildId.spelled("next-7"),
      startedAt: "2026-11-16T09:00:00.000Z",
    },
    app: APP,
    holder: (credential) => (credential === TENDY_TOKEN ? BUILDER : null),
    procedures: handlers,
    mcp: {
      waiting: () => null,
      list: async () => [
        {
          call: CallName.spelled("shelf.put"),
          target: null,
          mcp: "shelf_put",
          says: "Puts an item on the shelf.",
          input: {
            type: "object",
            properties: {},
            required: [],
            additionalProperties: false,
          },
          upfront: true,
        },
        {
          call: CallName.spelled("shelf.dust"),
          target: null,
          mcp: "shelf_dust",
          says: "Dusts the shelf.",
          input: {
            type: "object",
            properties: {},
            required: [],
            additionalProperties: false,
          },
          upfront: false,
        },
      ],
      call: async (tendy, listed, input, signal) => {
        signals.push(signal);
        return done("items", [
          `jam for ${tendy} ${listed.call} ${JSON.stringify(input)}`,
        ]);
      },
    },
    data: () => DATA,
    startingBoards: () => [],
    live: (ask, signal) => {
      follows.push(ask);
      if (ask.tendy !== BUILDER)
        return {
          kind: "refused",
          error: "unknown",
          why: `no Tendy ${ask.tendy} is kept here`,
        };
      return { kind: "follows", lines: liveLines(signal) };
    },
    terminal: (ask) => ({
      kind: "refused",
      error: "invalid",
      why: `no terminal ${ask.lease}`,
    }),
    pulse: changes,
    clock: manualClock(FAKE_START),
    drew: () => {},
    closing: closing.signal,
  });
  return { door, changes, closing, signals, handlers, follows, helds };
};

const STAND: LiveLine = {
  kind: "stand",
  epoch: "e-1",
  n: 0,
  page: { rows: [], older: null, newer: null },
  open: [],
  queued: [],
};
const GREW: LiveLine = {
  kind: "change",
  n: 1,
  change: { kind: "opened", open: { kind: "message", item: "m", words: "" } },
};

const liveLines = async function* (
  signal: AbortSignal,
): AsyncGenerator<LiveLine> {
  yield STAND;
  yield GREW;
  if (!signal.aborted)
    await new Promise((resolve) => {
      signal.addEventListener("abort", resolve, { once: true });
    });
};

const arrived = (
  method: string,
  path: string,
  credential: string | null,
  body: string,
): Arrived => ({
  method,
  path,
  headers:
    credential === null ? [] : [["authorization", `Bearer ${credential}`]],
  body: new TextEncoder().encode(body),
  signal: new AbortController().signal,
});

const read = (
  served: Served,
): { readonly status: number; readonly body: Json } => {
  if (served.kind !== "whole") throw new Error("a whole answer was expected");
  const text = new TextDecoder().decode(served.body);
  return { status: served.status, body: text === "" ? null : JSON.parse(text) };
};

const mcp = (message: Json) =>
  JSON.stringify({ jsonrpc: "2.0", ...(message as object) });

describe("the update hold's route", () => {
  test("the hold door is told whether the app asked: its credential is the app's, a Tendy's and none are not", async () => {
    const { door } = made();
    const asked = [APP, TENDY_TOKEN, null, "not-a-credential"];
    const statuses = await Promise.all(
      asked.map(
        async (credential) =>
          read(
            await door(
              arrived("GET", "/v1/update/hold-when-idle", credential, ""),
            ),
          ).status,
      ),
    );
    expect(statuses).toEqual([200, 403, 403, 403]);
  });
});

describe("the table's doors", () => {
  const AT_HOME = TendyId.spelled("t-at-home");
  const ending = (
    handlers: ReturnType<typeof made>["handlers"],
    as: Caller,
  ) => {
    const door = doorOf(handlers, "tendies.end", as);
    return door.kind === "open"
      ? door.handler.run(
          { tendy: AT_HOME, why: "done" },
          as,
          new AbortController().signal,
        )
      : door;
  };

  test("one name has a handler at the app's door and one at the runtime's, and each caller reaches its own in the hand it acts in", async () => {
    const { handlers } = made();
    const ended = [
      await ending(handlers, {
        kind: "app",
        made: { kind: "asked" },
        claim: null,
        from: "here",
      }),
      await ending(handlers, {
        kind: "runtime",
        hand: { kind: "tendy", tendy: BUILDER },
        made: { kind: "asked" },
        claim: null,
        from: "here",
      }),
      await ending(handlers, {
        kind: "runtime",
        hand: { kind: "tend" },
        made: { kind: "asked" },
        claim: null,
        from: "here",
      }),
    ];
    const endedAs = (words: string) => ({
      kind: "read" as const,
      answer: done("ended", words),
    });
    expect(ended).toEqual([
      endedAs(`app ends ${AT_HOME} in {"kind":"person"}`),
      endedAs(
        `runtime ends ${AT_HOME} in {"kind":"tendy","tendy":"${BUILDER}"}`,
      ),
      endedAs(`runtime ends ${AT_HOME} in {"kind":"tend"}`),
    ]);
  });

  test("a caller at a door the name has no handler at is refused in words naming the doors it has, and a name with no handler is none", () => {
    const { handlers } = made();
    expect([
      doorOf(handlers, "tendies.end", { kind: "tendy", tendy: BUILDER }),
      doorOf(handlers, "tendies.told", {
        kind: "app",
        made: { kind: "asked" },
        claim: null,
        from: "here",
      }),
      doorOf(handlers, "asks.list", {
        kind: "app",
        made: { kind: "asked" },
        claim: null,
        from: "here",
      }),
    ]).toEqual([
      {
        kind: "closed",
        why: "tendies.end is the app's to call, with its own credential, or the runtime's, in a Tendy's hand or Tend's",
      },
      {
        kind: "closed",
        why: "tendies.told is the runtime's to call, in a Tendy's hand or Tend's",
      },
      { kind: "none" },
    ]);
  });

  test("no credential on the socket reaches the runtime's door: the app and a run credential are refused in words where the name has only a runtime handler, and reach their own door where it has one", async () => {
    const { door } = made();
    const told = JSON.stringify({ tendy: AT_HOME });
    const answers = [
      read(await door(arrived("POST", "/v1/rpc/tendies.told", APP, told))),
      read(
        await door(arrived("POST", "/v1/rpc/tendies.told", TENDY_TOKEN, told)),
      ),
      read(
        await door(
          arrived(
            "POST",
            "/v1/rpc/tendies.end",
            TENDY_TOKEN,
            JSON.stringify({ tendy: AT_HOME, why: "done" }),
          ),
        ),
      ),
      read(
        await door(
          arrived(
            "POST",
            "/v1/rpc/tendies.end",
            APP,
            JSON.stringify({ tendy: AT_HOME, why: "done" }),
          ),
        ),
      ),
    ];
    const closedTold = {
      error: {
        kind: "unauthorized",
        why: "tendies.told is the runtime's to call, in a Tendy's hand or Tend's",
      },
    };
    expect(answers).toEqual([
      { status: 401, body: closedTold },
      { status: 401, body: closedTold },
      {
        status: 401,
        body: {
          error: {
            kind: "unauthorized",
            why: "tendies.end is the app's to call, with its own credential, or the runtime's, in a Tendy's hand or Tend's",
          },
        },
      },
      {
        status: 200,
        body: done("ended", `app ends ${AT_HOME} in {"kind":"person"}`),
      },
    ]);
  });
});

describe("the door", () => {
  test("answers health to anyone, naming its build and when it began to listen, and nothing at a route it does not serve", async () => {
    const { door } = made();
    expect([
      read(await door(arrived("GET", "/v1/health", null, ""))),
      read(await door(arrived("GET", "/v1/nothing", APP, ""))).status,
    ]).toEqual([
      {
        status: 200,
        body: {
          status: "ready",
          instance: "instance-1",
          build: "next-7",
          startedAt: "2026-11-16T09:00:00.000Z",
          wire: WIRE_MARK,
        },
      },
      404,
    ]);
  });

  test("refuses a call with no credential or one it did not draw, and a Tendy's credential on the app's procedures", async () => {
    const { door } = made();
    const answers = await Promise.all([
      door(arrived("POST", "/v1/rpc/roles.list", null, "{}")),
      door(arrived("POST", "/v1/rpc/roles.list", "made-up", "{}")),
      door(arrived("POST", "/v1/rpc/roles.list", TENDY_TOKEN, "{}")),
      door(
        arrived(
          "POST",
          "/v1/rpc/tools.call",
          APP,
          '{"call":"shelf.peek","input":{}}',
        ),
      ),
      door(arrived("GET", "/v1/data/stream", TENDY_TOKEN, "")),
      door(arrived("POST", "/v1/mcp", APP, mcp({ id: 1, method: "ping" }))),
      door(
        arrived(
          "POST",
          "/v1/live",
          TENDY_TOKEN,
          JSON.stringify({ tendy: BUILDER, since: null }),
        ),
      ),
      door(
        arrived(
          "POST",
          "/v1/live",
          null,
          JSON.stringify({ tendy: BUILDER, since: null }),
        ),
      ),
    ]);
    expect(answers.map((one) => read(one).status)).toEqual([
      401, 401, 401, 401, 401, 401, 401, 401,
    ]);
    expect(read(answers[6]!).body).toEqual({
      error: {
        kind: "unauthorized",
        why: "a Tendy's line of changes is the app's, with its own credential",
      },
    });
    expect(read(answers[0]!).body).toEqual({
      error: {
        kind: "unauthorized",
        why: "no credential, or one this daemon did not draw",
      },
    });
  });

  test("decodes at the door: a body that is not JSON or not the procedure's input is refused before anything runs", async () => {
    const { door } = made();
    const answers = await Promise.all([
      door(arrived("POST", "/v1/rpc/tools.call", TENDY_TOKEN, "not json")),
      door(
        arrived(
          "POST",
          "/v1/rpc/tools.call",
          TENDY_TOKEN,
          '{"call":3,"input":{}}',
        ),
      ),
      door(arrived("POST", "/v1/rpc/no.such", APP, "{}")),
      door(arrived("POST", "/v1/rpc/asks.list", APP, "{}")),
    ]);
    expect(
      answers.map((one) => [
        read(one).status,
        (read(one).body as { error: { kind: string } }).error.kind,
      ]),
    ).toEqual([
      [400, "invalid"],
      [400, "invalid"],
      [404, "unknown"],
      [404, "unwired"],
    ]);
  });

  test("a procedure answers its value as its caller", async () => {
    const { door } = made();
    const answer = read(
      await door(
        arrived(
          "POST",
          "/v1/rpc/tools.call",
          TENDY_TOKEN,
          '{"call":"shelf.peek","input":{}}',
        ),
      ),
    );
    expect(answer).toEqual({
      status: 200,
      body: done("items", [`jam for ${BUILDER} shelf.peek`]),
    });
  });

  test("a read answers what it found, and says in an error frame that what was asked about is unknown, gone, or on a machine that did not answer", async () => {
    const { door } = made();
    const ask = async (tendy: string) =>
      read(
        await door(
          arrived(
            "POST",
            "/v1/rpc/tendies.state",
            APP,
            JSON.stringify({ tendy }),
          ),
        ),
      );
    expect([
      await ask(BUILDER),
      await ask(GONE),
      await ask(AWAY),
      await ask("t-nobody"),
    ]).toEqual([
      { status: 200, body: { kind: "idle" } },
      {
        status: 410,
        body: { error: { kind: "gone", why: "builder 2 has ended" } },
      },
      {
        status: 503,
        body: {
          error: {
            kind: "machine",
            why: "the link to devbox is down, so tendies.state got no answer",
          },
        },
      },
      {
        status: 404,
        body: {
          error: { kind: "unknown", why: "no Tendy t-nobody is on the roster" },
        },
      },
    ]);
  });

  test("a call that waits goes out as its own status and frame, never a 200 or an error frame: 202 with the id it waits under and the machine whose link could not carry it", async () => {
    const { door } = made();
    const answer = read(
      await door(
        arrived(
          "POST",
          "/v1/rpc/tendies.say",
          APP,
          JSON.stringify({
            tendy: AWAY,
            words: "hello",
            id: "say-1",
            goes: "now",
            files: [],
            pointed: [],
          }),
        ),
      ),
    );
    expect(answer).toEqual({
      status: 202,
      body: { waits: { id: "call-7", machine: "devbox" } },
    });
  });

  test("a request the caller drops cancels the call it made, through a procedure and through the MCP door", async () => {
    const { door, signals } = made();
    const dropped = [new AbortController(), new AbortController()];
    await door({
      ...arrived(
        "POST",
        "/v1/rpc/tools.call",
        TENDY_TOKEN,
        JSON.stringify({ call: "shelf.peek", input: {} }),
      ),
      signal: dropped[0]!.signal,
    });
    await door({
      ...arrived(
        "POST",
        "/v1/mcp",
        TENDY_TOKEN,
        mcp({
          id: 2,
          method: "tools/call",
          params: { name: "shelf_put", arguments: {} },
        }),
      ),
      signal: dropped[1]!.signal,
    });
    const before = signals.map((signal) => signal.aborted);
    dropped.forEach((one) => one.abort());
    expect([before, signals.map((signal) => signal.aborted)]).toEqual([
      [false, false],
      [true, true],
    ]);
  });

  test("speaks MCP for a Tendy: a notification is accepted, its tools are listed and a call is mapped back from the listing", async () => {
    const { door } = made();
    const notified = await door(
      arrived(
        "POST",
        "/v1/mcp",
        TENDY_TOKEN,
        mcp({ method: "notifications/initialized" }),
      ),
    );
    const listed = read(
      await door(
        arrived(
          "POST",
          "/v1/mcp",
          TENDY_TOKEN,
          mcp({ id: 1, method: "tools/list" }),
        ),
      ),
    );
    const called = read(
      await door(
        arrived(
          "POST",
          "/v1/mcp",
          TENDY_TOKEN,
          mcp({
            id: 2,
            method: "tools/call",
            params: { name: "shelf_put", arguments: { item: "jam" } },
          }),
        ),
      ),
    );
    const stranger = read(
      await door(
        arrived(
          "POST",
          "/v1/mcp",
          TENDY_TOKEN,
          mcp({
            id: 3,
            method: "tools/call",
            params: { name: "shelf_burn", arguments: {} },
          }),
        ),
      ),
    );
    expect(read(notified).status).toBe(202);
    expect(
      (
        listed.body as { result: { tools: { name: string; _meta?: Json }[] } }
      ).result.tools.map((tool) => [tool.name, tool._meta]),
    ).toEqual([
      ["shelf_put", undefined],
      ["shelf_dust", { "anthropic/alwaysLoad": false }],
    ]);
    const put = done("items", [`jam for ${BUILDER} shelf.put {"item":"jam"}`]);
    expect(called.body).toEqual({
      jsonrpc: "2.0",
      id: 2,
      result: {
        content: [{ type: "text", text: JSON.stringify(put) }],
        structuredContent: put,
        isError: false,
      },
    });
    expect(
      (stranger.body as { result: { isError: boolean } }).result.isError,
    ).toBe(true);
  });

  test("streams the whole data once at the start, then what changed on every touch, and ends when the door closes", async () => {
    const { door, changes, closing } = made();
    const served = await door(arrived("GET", "/v1/data/stream", APP, ""));
    if (served.kind !== "lines") throw new Error("a stream was expected");
    const reading = served.lines[Symbol.asyncIterator]();
    const first = await reading.next();
    changes.touch();
    const second = await reading.next();
    closing.abort();
    const last = await reading.next();
    const lineOf = (chunk: IteratorResult<Uint8Array>) =>
      JSON.parse(new TextDecoder().decode(chunk.value as Uint8Array));
    expect([lineOf(first), lineOf(second), last.done]).toEqual([
      { kind: "whole", sequence: 0, data: DATA },
      { kind: "changed", sequence: 1, parts: [] },
      true,
    ]);
  });

  test("serves the same gardens packed at the packed path, to the app only", async () => {
    const { door } = made();
    const served = await door(arrived("GET", PACKED_DATA_STREAM, APP, ""));
    if (served.kind !== "lines") throw new Error("a stream was expected");
    const first = await served.lines[Symbol.asyncIterator]().next();
    expect(JSON.parse(plainOf(first.value as Uint8Array))).toEqual({
      kind: "whole",
      sequence: 0,
      data: DATA,
    });
    expect(
      (await door(arrived("GET", PACKED_DATA_STREAM, TENDY_TOKEN, ""))).status,
    ).toBe(401);
  });

  test("the data a window is sent is built inside a span named the window's data, once at the start and once for each touch", async () => {
    const { door, changes, closing, helds } = made();
    const served = await door(arrived("GET", "/v1/data/stream", APP, ""));
    if (served.kind !== "lines") throw new Error("a stream was expected");
    const reading = served.lines[Symbol.asyncIterator]();
    await reading.next();
    changes.touch();
    await reading.next();
    closing.abort();
    await reading.next();
    expect(helds).toEqual(["the window's data", "the window's data"]);
  });

  test("a Tendy's line of changes is streamed to the app one line each, from where it left off, until the app leaves", async () => {
    const { door, follows } = made();
    const leaving = new AbortController();
    const served = await door({
      ...arrived(
        "POST",
        "/v1/live",
        APP,
        JSON.stringify({ tendy: BUILDER, since: { epoch: "e-1", n: 0 } }),
      ),
      signal: leaving.signal,
    });
    if (served.kind !== "lines") throw new Error("a stream was expected");
    const reading = served.lines[Symbol.asyncIterator]();
    const lineOf = (chunk: IteratorResult<Uint8Array>) =>
      JSON.parse(new TextDecoder().decode(chunk.value as Uint8Array));
    const [first, second] = [await reading.next(), await reading.next()];
    leaving.abort();
    const last = await reading.next();
    expect([
      served.status,
      served.headers,
      lineOf(first),
      lineOf(second),
      last.done,
      follows,
    ]).toEqual([
      200,
      [["content-type", "application/x-ndjson"]],
      STAND,
      GREW,
      true,
      [{ tendy: BUILDER, since: { epoch: "e-1", n: 0 } }],
    ]);
  });

  test("a line asked for a Tendy it does not keep, or in a body it cannot read, is refused before anything follows", async () => {
    const { door, follows } = made();
    const answers = await Promise.all([
      door(
        arrived(
          "POST",
          "/v1/live",
          APP,
          JSON.stringify({ tendy: "t-nobody", since: null }),
        ),
      ),
      door(arrived("POST", "/v1/live", APP, "not json")),
      door(
        arrived("POST", "/v1/live", APP, JSON.stringify({ tendy: BUILDER })),
      ),
    ]);
    expect(
      answers.map((one) => [
        read(one).status,
        (read(one).body as { error: { kind: string } }).error.kind,
      ]),
    ).toEqual([
      [404, "unknown"],
      [400, "invalid"],
      [400, "invalid"],
    ]);
    expect(follows.map((ask) => String(ask.tendy))).toEqual(["t-nobody"]);
  });
});

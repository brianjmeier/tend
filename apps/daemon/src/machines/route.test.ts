import { afterEach, describe, expect, test } from "bun:test";

import {
  decodeWith,
  isRecord,
  PROCEDURES,
  RoleId,
  TendyId,
  type Addressing,
  type Answer,
  type Decoder,
  type Hand,
  type Json,
  type ProcedureName,
} from "../../../../packages/protocol/src/index";
import { fakePipe } from "../../../../packages/pipe/src/fake";
import { done, refused } from "../../../../packages/tend/src/answers";
import { FAR_CALL_MS, FAR_READ_MS } from "../../../../packages/tend/src/far";
import { TOOL_DEADLINE_MS } from "../../../../packages/tend/src/tend";
import {
  FAKE_START,
  fakeWorld,
  manualClock,
  seededRandom,
  seqIds,
} from "../../../../packages/world/src/fake";
import type { MachineId } from "../../../../packages/world/src/index";
import {
  LISTS_NOTHING,
  farLink,
  link,
  linkServing,
  mintLinkCredential,
  serveLink,
  type Link,
  type Served,
} from "../link/index";
import {
  ASKED,
  handOf,
  reading,
  type Caller,
  type Handler,
  type Opens,
  type Read,
} from "../serve/index";
import { appliedOn } from "./applied";
import { farServed } from "./far";
import { HELPER_UNREACHED } from "./from-here";
import { socketProcedure, unservedWords } from "./forwarded";
import { openWriter } from "../state/index";
import {
  forPeers,
  route,
  type Host,
  type RouteOptions,
  type Unwritten,
} from "./route";
import { FAR_LISTED, listings, LISTED_WAIT_MS } from "./listings";
import { ASKS_FIRST } from "./asks-first";
import { openWaits } from "./waiting";

const devbox = "devbox" as MachineId;
const home = "local" as MachineId;
const NEAR = TendyId.spelled("t-near");
const FAR = TendyId.spelled("t-far");
const GONE = TendyId.spelled("t-gone");
const ASKER = TendyId.spelled("t-asker");
const APP: Caller = {
  kind: "app",
  made: { kind: "asked" },
  claim: null,
  from: "here",
};
const reported: string[] = [];
const report = (what: string): void => {
  reported.push(what);
};

afterEach(() => {
  expect(reported).toEqual([]);
  reported.length = 0;
});

type HeardHere = { readonly name: ProcedureName; readonly as: Caller };

type HeardAway = {
  readonly name: string;
  readonly by: Hand;
  readonly input: Json;
};

const KEPT: Readonly<Record<string, MachineId>> = {
  "ask:ask-here": home,
  "thread:th-here": home,
  "ask:ask-far": devbox,
  "thread:th-far": devbox,
};

const HOME_ROOT = TendyId.spelled("t-home-root");

const HOSTS: Readonly<Record<string, Host>> = {
  [HOME_ROOT]: { kind: "here" },
  [NEAR]: { kind: "here" },
  [FAR]: { kind: "away", machine: devbox },
  [GONE]: { kind: "ended", machine: devbox, name: "builder 4" },
};

const AWAY_ANSWERS: Readonly<Record<string, Read<unknown>>> = {
  "tendy.options": {
    kind: "read",
    answer: done("options", {
      machine: devbox,
      catalog: { entries: [], banned: [] },
      current: null,
      custom: false,
      temporary: false,
      available: [],
      next: null,
      issue: null,
      providers: {
        connections: [],
        keys: [],
        personal: null,
        defaults: { model: null, effort: null, lock: null },
        source: "home",
        matches: [],
      },
    }),
  },
  "tendy.pick": { kind: "read", answer: done("picked", true) },
  "tendies.say": {
    kind: "read",
    answer: { kind: "done", done: { said: "on devbox" } },
  },
  "tendies.state": { kind: "read", answer: { kind: "idle" } },
  "tendies.end": {
    kind: "read",
    answer: { kind: "done", done: { ended: "on devbox" } },
  },
  "tendies.takeRole": {
    kind: "read",
    answer: { kind: "done", done: { role: "on devbox" } },
  },
  "settings.write": {
    kind: "read",
    answer: { kind: "done", done: { written: "on devbox" } },
  },
  "tendies.settings": { kind: "read", answer: [] },
  "asks.answer": {
    kind: "read",
    answer: {
      ask: "ask-far",
      by: "person",
      at: new Date(FAKE_START).toISOString(),
      replies: [{ kind: "picked", labels: ["on devbox"], words: "" }],
    },
  },
  "comments.reply": {
    kind: "read",
    answer: { kind: "done", done: { replied: "on devbox" } },
  },
  "boards.lock": { kind: "read", answer: { kind: "changed" } },
  "boards.page": {
    kind: "read",
    answer: { revision: 1, body: { kind: "markdown", markdown: "on devbox" } },
  },
  "tendies.start": {
    kind: "read",
    answer: { kind: "done", done: { started: "on devbox" } },
  },
  "tendies.restore": {
    kind: "read",
    answer: { kind: "done", done: { restored: "on devbox" } },
  },
  "tendies.forget": {
    kind: "read",
    answer: { kind: "done", done: { forgotten: "on devbox" } },
  },
  "tools.run": {
    kind: "read",
    answer: { kind: "done", done: { ran: "on devbox" } },
  },
  "accounts.list": {
    kind: "read",
    answer: [
      {
        program: "claude-code",
        shown: "Claude Code",
        adapter: "claude-code",
        takes: "home",
        accounts: [
          { kind: "own", spent: null },
          {
            kind: "home",
            name: "work",
            home: "/tend/homes/claude-code/work",
            state: "signedOut",
            signIn: {
              command:
                "CLAUDE_CONFIG_DIR=/tend/homes/claude-code/work /bin/claude",
              then: "/login",
            },
            spent: null,
          },
        ],
      },
    ],
  },
};

const REFUSED_SETTING = "hours.never";

const REFUSED_WRITE: Read<unknown> = {
  kind: "read",
  answer: {
    kind: "refused",
    refusal: {
      kind: { kind: "invalid" },
      why: "nothing declares the setting hours.never",
    },
  },
};

const HERE_ANSWERS: Readonly<Record<string, unknown>> = {
  "tendies.state": { kind: "working", verb: "here", silentFor: null },
  "tendies.list": [],
  "machines.press": done("pressed", "here"),
  "tools.call": done("called", "here"),
  "asks.answer": {
    ask: "ask-1",
    state: { kind: "answered", values: ["here"] },
  },
  "boards.lock": { kind: "changed" },
  "boards.page": { revision: 1, body: { kind: "markdown", markdown: "here" } },
  "settings.write": done("written", "here"),
};

const bench = async (options: {
  readonly reachable: boolean;
  readonly root?: TendyId;
  readonly moving?: string;
}) => {
  const clock = manualClock(FAKE_START);
  const credential = mintLinkCredential({ random: seededRandom(9n) });
  const pipe = fakePipe();
  const life = new AbortController();
  const away: HeardAway[] = [];
  const here: HeardHere[] = [];
  const sentUnder: string[] = [];
  const kept: { readonly id: string; readonly procedure: string }[] = [];
  const written: unknown[] = [];
  const caught: MachineId[] = [];
  let catching = async (): Promise<boolean> => true;
  const farSignals: AbortSignal[] = [];
  let farHeld: Promise<void> = Promise.resolve();
  const served: Served = {
    call: async (id, by, name, input, signal) => {
      sentUnder.push(id);
      farSignals.push(signal);
      await farHeld;
      if (signal.aborted)
        return {
          kind: "failed",
          why: "the caller dropped the call before it ran, so nothing was done",
        };
      if (
        (name.startsWith("tendy.") &&
          name !== "tendy.options" &&
          name !== "tendy.pick") ||
        name === OLDER_THERE ||
        name === "accounts.retry" ||
        name === "accounts.retryable"
      )
        return {
          kind: "failed",
          why: `${unservedWords(name)}: it serves tendies.start and its socket's own procedures`,
        };
      away.push({ name, by, input });
      if (name === ASKS_FIRST) return { kind: "answered", value: true };
      return {
        kind: "answered",
        value: (isRecord(input) && input.id === REFUSED_SETTING
          ? REFUSED_WRITE
          : (AWAY_ANSWERS[name] ?? null)) as Json,
      };
    },
    frames: async function* () {},
    listedAt: () => LISTS_NOTHING,
  };
  void serveLink(
    pipe.serve(devbox),
    home,
    credential,
    served,
    { clock },
    report,
    life.signal,
  );
  const near = link(devbox, pipe, credential, { clock }, report, life.signal);
  const handler = (
    name: ProcedureName,
    answer: () => unknown,
    opens: Opens,
  ): Handler =>
    reading(name, opens, async (_input, as) => {
      here.push({ name, as });
      return { kind: "read", answer: answer() as never };
    });
  const answering = (name: ProcedureName): unknown =>
    HERE_ANSWERS[name] ?? done("here", name);
  const names: readonly ProcedureName[] = [
    "tendies.say",
    "tendies.state",
    "tendies.end",
    "tendies.takeRole",
    "tendies.list",
    "machines.press",
    "tools.call",
    "asks.answer",
    "boards.lock",
    "boards.page",
    "settings.write",
    "tendies.settings",
    "comments.reply",
    "tendies.start",
    "tendies.restore",
    "tendies.forget",
    "accounts.list",
    "accounts.retry",
    "accounts.retryable",
    "tendies.picks",
    "tendy.options",
    "tendy.pick",
    "overlay.say",
    "overlay.forget",
    "phone.say",
    OLDER_THERE,
  ];
  const routing: RouteOptions = {
    jobOf: () => null,
    machine: home,
    host: (tendy) => {
      const at = HOSTS[tendy];
      if (at === undefined)
        throw new Error(`the router asked where ${tendy} lives`);
      return at;
    },
    keeps: (what, id) => KEPT[`${what}:${id}`] ?? null,
    root: () => options.root ?? HOME_ROOT,
    link: (machine) => (options.reachable && machine === devbox ? near : null),
    linked: () => [devbox],
    clock,
    ids: seqIds(),
    waits: {
      holds: () => false,
      keep: async (call) => {
        kept.push({ id: call.id, procedure: call.procedure });
        written.push(call.input);
        return { kind: "kept" };
      },
    },
    neverWritten: () => null,
    readAfter: (machine: MachineId) => {
      caught.push(machine);
      return catching();
    },
    toolChangesNoneOfIt: (call) => call === "shelf.count",
    keepStarted: async () => {},
    report,
    keptFor: () => null,
    moving: () => options.moving ?? null,
    heldHere: async () => null,
    life: life.signal,
  };
  const handlers = route(
    [
      ...names.map((name) => handler(name, () => answering(name), "app")),
      handler("tendies.end", () => answering("tendies.end"), "runtime"),
      handler("tools.run", () => answering("tools.run"), "runtime"),
    ],
    routing,
  );
  const catchUp = (next: () => Promise<boolean>): void => {
    catching = next;
  };
  const runUntil = (
    name: ProcedureName,
    input: unknown,
    signal: AbortSignal,
    as: Caller = APP,
  ) =>
    handlers
      .find(
        (one) =>
          one.name === name &&
          one.opens === (as.kind === "runtime" ? "runtime" : "app"),
      )!
      .run(input, as, signal);
  const run = (name: ProcedureName, input: unknown, as: Caller = APP) =>
    runUntil(name, input, new AbortController().signal, as);
  const holdFar = (until: Promise<void>): void => {
    farHeld = until;
  };
  await connected(near);
  return {
    here,
    away,
    run,
    runUntil,
    holdFar,
    farSignals,
    life,
    handlers,
    sentUnder,
    kept,
    written,
    caught,
    catchUp,
    clock,
  };
};

const OLDER_THERE = "folders.look";

const connected = async (reached: Link): Promise<void> => {
  for (
    let tick = 0;
    tick < 30 && reached.state().kind !== "connected";
    tick += 1
  )
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
};

describe("a procedure about a Tendy runs on the machine that hosts it", () => {
  test("Home's board, on the daemon that hosts the root, is the root Tendy's and runs here", async () => {
    const b = await bench({ reachable: true });
    const locked = await b.run("boards.lock", { board: { kind: "home" } });
    b.life.abort();
    expect([locked, b.here.map((one) => one.name), b.away]).toEqual([
      { kind: "read", answer: { kind: "changed" } },
      ["boards.lock"],
      [],
    ]);
  });

  test("a Tendy here: the handler here answers in the caller's hand, and nothing is sent", async () => {
    const b = await bench({ reachable: true });
    expect(await b.run("tendies.state", { tendy: NEAR })).toEqual({
      kind: "read",
      answer: { kind: "working", verb: "here", silentFor: null },
    });
    b.life.abort();
    expect([b.here, b.away]).toEqual([
      [{ name: "tendies.state", as: APP }],
      [],
    ]);
  });

  test("a Tendy away: the same name and the same input go to its machine, and its answer is the caller's as it came", async () => {
    const b = await bench({ reachable: true });
    const said = await b.run("tendies.say", {
      tendy: FAR,
      words: "hello",
      id: "say-135",
      goes: "now",
      files: [],
      pointed: [],
    });
    const state = await b.run("tendies.state", { tendy: FAR });
    b.life.abort();
    expect([said, state]).toEqual([
      AWAY_ANSWERS["tendies.say"]!,
      AWAY_ANSWERS["tendies.state"]!,
    ]);
    expect(b.here).toEqual([]);
    expect(b.away.map(({ name, input }) => [name, input])).toEqual([
      [
        "tendies.say",
        {
          tendy: FAR,
          words: "hello",
          id: "say-135",
          goes: "now",
          files: [],
          pointed: [],
        },
      ],
      ["tendies.state", { tendy: FAR }],
    ]);
  });

  test("a garden's settings, read or written, are sent to the machine that hosts its Tendy like any procedure about a Tendy", async () => {
    const b = await bench({ reachable: true });
    const written = await b.run("settings.write", {
      tendy: FAR,
      id: "agents.sound",
      path: [],
      value: true,
    });
    const listed = await b.run("tendies.settings", { tendy: FAR });
    await b.run("tendies.settings", { tendy: NEAR });
    b.life.abort();
    expect([written, listed]).toEqual([
      AWAY_ANSWERS["settings.write"]!,
      AWAY_ANSWERS["tendies.settings"]!,
    ]);
    expect([
      b.away.map((one) => one.name),
      b.here.map((one) => one.name),
    ]).toEqual([["settings.write", "tendies.settings"], ["tendies.settings"]]);
  });

  test("a Tendy that ended on another machine is refused as gone without asking it: in the answer where the answer can refuse, else as the read's refusal", async () => {
    const b = await bench({ reachable: true });
    const said = await b.run("tendies.say", {
      tendy: GONE,
      words: "hello",
      id: "say-155",
      goes: "now",
      files: [],
      pointed: [],
    });
    const state = await b.run("tendies.state", { tendy: GONE });
    b.life.abort();
    expect([said, state]).toEqual([
      {
        kind: "read",
        answer: refused("gone", "builder 4 has ended on devbox"),
      },
      { kind: "refused", error: "gone", why: "builder 4 has ended on devbox" },
    ]);
    expect([b.here, b.away]).toEqual([[], []]);
  });

  test("a restore and a forget of a Tendy that ended on another machine go to that machine unchanged, in the caller's hand, and its answer is the caller's", async () => {
    const b = await bench({ reachable: true });
    const restored = await b.run("tendies.restore", { tendy: GONE });
    const forgotten = await b.run("tendies.forget", { tendy: GONE });
    await b.run("tendies.restore", { tendy: NEAR });
    b.life.abort();
    expect([restored, forgotten]).toEqual([
      AWAY_ANSWERS["tendies.restore"]!,
      AWAY_ANSWERS["tendies.forget"]!,
    ]);
    expect([b.away, b.here.map((one) => one.name)]).toEqual([
      [
        {
          name: "tendies.restore",
          by: { kind: "person" },
          input: { tendy: GONE },
        },
        {
          name: "tendies.forget",
          by: { kind: "person" },
          input: { tendy: GONE },
        },
      ],
      ["tendies.restore"],
    ]);
  });

  test("a machine this daemon has no link to is refused naming both machines and where to ask it, and nothing is sent", async () => {
    const b = await bench({ reachable: false });
    const said = await b.run("tendies.say", {
      tendy: FAR,
      words: "hello",
      id: "say-177",
      goes: "now",
      files: [],
      pointed: [],
    });
    const state = await b.run("tendies.state", { tendy: FAR });
    b.life.abort();
    const words = (name: string): string =>
      `${name} is about t-far, which runs on devbox, and local has no link to devbox: only the machine you sit at links every machine, so ask it there`;
    expect(said).toEqual({
      kind: "read",
      answer: {
        kind: "refused",
        refusal: { kind: { kind: "unreachable" }, why: words("tendies.say") },
      },
    });
    expect(state).toEqual({
      kind: "refused",
      error: "unknown",
      why: words("tendies.state"),
    });
    expect([b.here, b.away]).toEqual([[], []]);
  });
});

describe("a write that crosses to another machine answers once this machine has read that machine's listing past it", () => {
  test("a setting written for a Tendy on devbox answers only once this machine's listing of devbox has reached what devbox listed after the write, and a read waits for nothing", async () => {
    const { run, life, caught, catchUp } = await bench({ reachable: true });
    let letGo = (_caught: boolean): void => {};
    catchUp(
      () =>
        new Promise<boolean>((resolve) => {
          letGo = resolve;
        }),
    );
    let answered = false;
    const writing = run("settings.write", {
      tendy: FAR,
      id: "hours.zone",
      path: [],
      value: "utc",
    }).then((answer) => {
      answered = true;
      return answer;
    });
    for (let tick = 0; tick < 30 && caught.length === 0; tick += 1)
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    const beforeLetGo = answered;
    letGo(true);
    const written = await writing;
    const read = await run("tendies.state", { tendy: FAR });
    life.abort();
    expect([beforeLetGo, written, caught]).toEqual([
      false,
      AWAY_ANSWERS["settings.write"]!,
      [devbox],
    ]);
    expect([read, caught.length]).toEqual([AWAY_ANSWERS["tendies.state"]!, 1]);
  });

  test("a setting devbox refuses to write answers with devbox's refusal at once, and reads no listing", async () => {
    const { run, life, caught, catchUp } = await bench({ reachable: true });
    catchUp(() => new Promise<boolean>(() => {}));
    const written = await run("settings.write", {
      tendy: FAR,
      id: REFUSED_SETTING,
      path: [],
      value: "utc",
    });
    life.abort();
    expect([written, caught]).toEqual([REFUSED_WRITE, []]);
  });
});

describe("a procedure about a kept ask or thread runs on the daemon that keeps it", () => {
  test("one this daemon keeps runs here, in the caller's hand, and nothing is sent", async () => {
    const b = await bench({ reachable: true });
    await b.run("asks.answer", {
      ask: "ask-here",
      replies: [{ kind: "picked", labels: ["yes"], words: "" }],
    });
    await b.run(
      "comments.reply",
      { thread: "th-here", body: "The 20th." },
      { kind: "tendy", tendy: ASKER },
    );
    b.life.abort();
    expect([b.here, b.away]).toEqual([
      [
        { name: "asks.answer", as: APP },
        { name: "comments.reply", as: { kind: "tendy", tendy: ASKER } },
      ],
      [],
    ]);
  });

  test("one a peer last listed goes to that peer unchanged, in the caller's hand, and its answer is the caller's", async () => {
    const b = await bench({ reachable: true });
    const answered = await b.run("asks.answer", {
      ask: "ask-far",
      replies: [{ kind: "picked", labels: ["yes"], words: "" }],
    });
    const replied = await b.run(
      "comments.reply",
      { thread: "th-far", body: "The 20th." },
      { kind: "tendy", tendy: ASKER },
    );
    b.life.abort();
    expect([answered, replied]).toEqual([
      AWAY_ANSWERS["asks.answer"]!,
      AWAY_ANSWERS["comments.reply"]!,
    ]);
    expect(b.here).toEqual([]);
    expect(b.away).toEqual([
      {
        name: "asks.answer",
        by: { kind: "person" },
        input: {
          ask: "ask-far",
          replies: [{ kind: "picked", labels: ["yes"], words: "" }],
        },
      },
      {
        name: "comments.reply",
        by: { kind: "tendy", tendy: ASKER },
        input: { thread: "th-far", body: "The 20th." },
      },
    ]);
  });

  test("an answer sent to the peer that keeps the ask still lands there when the person who sent it leaves before it is answered, and its answer is still read", async () => {
    const b = await bench({ reachable: true });
    let release = (): void => {};
    b.holdFar(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const leaving = new AbortController();
    const answering = b
      .runUntil(
        "asks.answer",
        {
          ask: "ask-far",
          replies: [{ kind: "picked", labels: ["Push it."], words: "" }],
        },
        leaving.signal,
      )
      .catch((error: unknown) => ({ thrown: String(error) }));
    for (let tick = 0; tick < 30 && b.farSignals.length === 0; tick += 1)
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    leaving.abort();
    for (let tick = 0; tick < 10; tick += 1)
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    release();
    const answered = await answering;
    b.life.abort();
    expect([answered, b.away]).toEqual([
      AWAY_ANSWERS["asks.answer"]!,
      [
        {
          name: "asks.answer",
          by: { kind: "person" },
          input: {
            ask: "ask-far",
            replies: [{ kind: "picked", labels: ["Push it."], words: "" }],
          },
        },
      ],
    ]);
  });

  test("one nobody keeps runs here, where the handler refuses it in its own words", async () => {
    const b = await bench({ reachable: true });
    await b.run("asks.answer", {
      ask: "ask-nowhere",
      replies: [{ kind: "picked", labels: ["yes"], words: "" }],
    });
    await b.run("comments.reply", { thread: "th-nowhere", body: "The 20th." });
    b.life.abort();
    expect([b.here.map((one) => one.name), b.away]).toEqual([
      ["asks.answer", "comments.reply"],
      [],
    ]);
  });

  test("with the link to the peer that keeps it down, it is refused in the machine's words naming the peer and the procedure, and nothing runs here", async () => {
    const b = await bench({ reachable: false });
    const answered = await b.run("asks.answer", {
      ask: "ask-far",
      replies: [{ kind: "picked", labels: ["yes"], words: "" }],
    });
    const replied = await b.run("comments.reply", {
      thread: "th-far",
      body: "The 20th.",
    });
    b.life.abort();
    const refusedRead = {
      kind: "refused",
      error: "machine",
      why: expect.stringContaining("devbox"),
    };
    expect([answered, replied]).toEqual([refusedRead, refusedRead] as never);
    expect([b.here, b.away]).toEqual([[], []]);
  });
});

describe("the id a forwarded call is sent under", () => {
  test("is the router's, one per call it forwards, from the ids it was given", async () => {
    const b = await bench({ reachable: true });
    await b.run("tendies.state", { tendy: FAR });
    await b.run("tendies.say", {
      tendy: FAR,
      words: "hello",
      id: "say-232",
      goes: "now",
      files: [],
      pointed: [],
    });
    await b.run("tendies.state", { tendy: NEAR });
    b.life.abort();
    expect(b.sentUnder).toEqual(["id-1", "id-2"]);
  });
});

describe("the hand that crosses", () => {
  test("the app's call is sent in the person's hand, and a Tendy's call in that Tendy's", async () => {
    const b = await bench({ reachable: true });
    await b.run("tendies.state", { tendy: FAR });
    await b.run(
      "tendies.state",
      { tendy: FAR },
      { kind: "tendy", tendy: ASKER },
    );
    b.life.abort();
    expect(b.away.map((one) => one.by)).toEqual([
      { kind: "person" },
      { kind: "tendy", tendy: ASKER },
    ]);
  });
});

describe("the runtime's door", () => {
  test("a call at the runtime's door about a Tendy away is sent in the hand it acts in, a Tendy's or Tend's, and one about a Tendy here runs here in that hand", async () => {
    const b = await bench({ reachable: true });
    await b.run(
      "tendies.end",
      { tendy: FAR, why: "shipped" },
      {
        kind: "runtime",
        hand: { kind: "tendy", tendy: ASKER },
        made: { kind: "asked" },
        claim: null,
        from: "here",
      },
    );
    await b.run(
      "tendies.end",
      { tendy: FAR, why: "shipped" },
      {
        kind: "runtime",
        hand: { kind: "tend" },
        made: { kind: "asked" },
        claim: null,
        from: "here",
      },
    );
    await b.run(
      "tendies.end",
      { tendy: NEAR, why: "shipped" },
      {
        kind: "runtime",
        hand: { kind: "tend" },
        made: { kind: "asked" },
        claim: null,
        from: "here",
      },
    );
    b.life.abort();
    expect([b.away.map((one) => [one.name, one.by]), b.here]).toEqual([
      [
        ["tendies.end", { kind: "tendy", tendy: ASKER }],
        ["tendies.end", { kind: "tend" }],
      ],
      [
        {
          name: "tendies.end",
          as: {
            kind: "runtime",
            hand: { kind: "tend" },
            made: { kind: "asked" },
            claim: null,
            from: "here",
          },
        },
      ],
    ]);
  });
});

describe("a procedure addressed to a machine runs on that machine", () => {
  test("naming this machine it runs here; naming a machine this daemon links it is sent there unchanged, in the caller's hand, and its answer is the caller's", async () => {
    const b = await bench({ reachable: true });
    const start = {
      name: null,
      role: "builder",
      parent: FAR,
      brief: "",
      machine: devbox,
      route: null,
    };
    const here = await b.run("tendies.start", { ...start, machine: home });
    const there = await b.run("tendies.start", start);
    b.life.abort();
    expect([here, there]).toEqual([
      { kind: "read", answer: done("here", "tendies.start") },
      AWAY_ANSWERS["tendies.start"]!,
    ]);
    expect([b.here.map((one) => [one.name, one.as]), b.away]).toEqual([
      [["tendies.start", APP]],
      [
        { name: ASKS_FIRST, by: { kind: "tend" }, input: {} },
        { name: "tendies.start", by: { kind: "person" }, input: start },
      ],
    ]);
  });

  test("a procedure the machine named serves none of, as one on an older Tend, is refused as unknown in words saying that machine runs an older Tend", async () => {
    const b = await bench({ reachable: true });
    const looked = await b.run(OLDER_THERE, {
      on: { kind: "machine", machine: devbox },
      at: "/home/you/burrow",
    });
    b.life.abort();
    expect([looked, b.away]).toEqual([
      {
        kind: "refused",
        error: "unknown",
        why: "devbox runs an older Tend, which serves no folders.look: update Tend there",
      },
      [],
    ]);
  });

  test("a host with the previous provider picker must update before reading or clearing a choice", async () => {
    const b = await bench({ reachable: true });
    const options = await b.run("tendy.options", {
      of: { kind: "tendy", tendy: FAR },
    });
    const pick = await b.run("tendy.pick", {
      tendy: FAR,
      change: { kind: "inherit" },
    });
    b.life.abort();
    const update = {
      kind: "read",
      answer: {
        kind: "refused",
        refusal: {
          kind: { kind: "unknown" },
          why: expect.stringContaining("update Tend there"),
        },
      },
    };
    expect([options, pick]).toMatchObject([update, update]);
    expect([b.here, b.away, b.kept]).toEqual([[], [], []]);
  });

  test("an older machine refuses account retry without changing or queueing anything", async () => {
    const b = await bench({ reachable: true });
    const offers = await b.run("accounts.retryable", { machine: devbox });
    const result = await b.run("accounts.retry", {
      machine: devbox,
      program: "claude-code",
      account: { kind: "own" },
      spent: { window: "seven_day", reason: null, until: null, occurrence: 3 },
    });
    b.life.abort();
    const why = expect.stringContaining("devbox runs an older Tend");
    expect(offers).toMatchObject({ kind: "refused", error: "unknown", why });
    expect(result).toMatchObject({
      kind: "read",
      answer: { kind: "refused", refusal: { kind: { kind: "unknown" }, why } },
    });
    expect([b.here, b.away, b.kept]).toEqual([[], [], []]);
  });

  test("an account listing from devbox one build apart, without the sign-in fields, reads as accounts devbox must be updated to sign in, and nothing fails", async () => {
    const b = await bench({ reachable: true });
    const listed = await b.run("accounts.list", { machine: devbox });
    b.life.abort();
    expect(listed).toEqual({
      kind: "read",
      answer: [
        {
          program: "claude-code",
          shown: "Claude Code",
          adapter: "claude-code",
          takes: "home",
          signsIn: "afterUpdate",
          underWay: [],
          accounts: [
            { kind: "own", spent: null },
            {
              kind: "home",
              name: "work",
              home: "/tend/homes/claude-code/work",
              state: "signedOut",
              spent: null,
            },
          ],
        },
      ],
    });
  });

  test("a toolkit's own tool named on this machine runs here in Tend's hand; named on a machine this daemon links it is sent there unchanged in Tend's hand, and its answer is the caller's; named on one it links none of it is refused as unknown with the closest names", async () => {
    const b = await bench({ reachable: true });
    const TEND = {
      kind: "runtime",
      hand: { kind: "tend" },
      made: { kind: "asked" },
      claim: null,
      from: "here",
    } as const;
    const run = {
      machine: devbox,
      call: "tunnels.openHere",
      input: { port: 3000, by: "t-near" },
    };
    const here = await b.run("tools.run", { ...run, machine: home }, TEND);
    const there = await b.run("tools.run", run, TEND);
    const unlinked = await b.run(
      "tools.run",
      { ...run, machine: "devbx" },
      TEND,
    );
    b.life.abort();
    expect([here, there, unlinked]).toEqual([
      { kind: "read", answer: done("here", "tools.run") },
      AWAY_ANSWERS["tools.run"]!,
      {
        kind: "read",
        answer: refused(
          { kind: "unknown", closest: [devbox, home] },
          "Tend links no machine devbx, so tools.run is not asked there",
        ),
      },
    ]);
    expect([b.here.map((one) => [one.name, one.as]), b.away]).toEqual([
      [["tools.run", TEND]],
      [{ name: "tools.run", by: { kind: "tend" }, input: run }],
    ]);
  });

  test("with the link to the machine named down, a toolkit's own tool is refused at once in the link's words naming the machine and tools.run, is not kept, and nothing runs here", async () => {
    const pipe = fakePipe();
    pipe.refuse(devbox, { kind: "unreachable" });
    const life = new AbortController();
    const clock = manualClock(FAKE_START);
    const down = link(
      devbox,
      pipe,
      mintLinkCredential({ random: seededRandom(9n) }),
      { clock },
      report,
      life.signal,
    );
    const ran: string[] = [];
    const [run] = route(
      [
        reading("tools.run", "runtime", async () => {
          ran.push("tools.run");
          return { kind: "read", answer: done("here", "tools.run") };
        }),
      ],
      {
        jobOf: () => null,
        machine: home,
        host: () => ({ kind: "here" }),
        keeps: () => null,
        root: () => null,
        link: () => down,
        linked: () => [devbox],
        clock,
        ids: seqIds(),
        waits: {
          holds: () => false,
          keep: async () => {
            throw new Error("tools.run is never kept");
          },
        },
        neverWritten: () => null,
        readAfter: async () => true,
        toolChangesNoneOfIt: () => false,
        keepStarted: async () => {},
        report,
        keptFor: () => null,
        moving: () => null,
        heldHere: async () => null,
        life: new AbortController().signal,
      },
    );
    const answer = await run!.run(
      {
        machine: devbox,
        call: "tunnels.openHere",
        input: { port: 3000, by: "" },
      },
      {
        kind: "runtime",
        hand: { kind: "tend" },
        made: { kind: "asked" },
        claim: null,
        from: "here",
      },
      life.signal,
    );
    life.abort();
    const refusing =
      answer.kind === "read"
        ? (
            answer.answer as {
              readonly refusal: { readonly kind: object; readonly why: string };
            }
          ).refusal
        : null;
    expect([refusing?.kind, refusing?.why, ran]).toEqual([
      {
        kind: "machine",
        fault: {
          id: devbox,
          procedure: "tools.run",
          reason: { kind: "unreachable" },
          waited: 0,
        },
      },
      "the link to devbox is down, so it got no answer",
      [],
    ]);
  });

  test("naming a machine this daemon links none of is refused as unknown with the closest names, and nothing runs or is sent", async () => {
    const b = await bench({ reachable: true });
    const unlinked = await b.run("tendies.start", {
      name: null,
      role: "builder",
      parent: NEAR,
      brief: "",
      machine: "devbx",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    b.life.abort();
    expect(unlinked).toEqual({
      kind: "read",
      answer: refused(
        { kind: "unknown", closest: [devbox, home] },
        "Tend links no machine devbx, so no Tendy is started there",
      ),
    });
    expect([b.here, b.away]).toEqual([[], []]);
  });

  test("with the link to the machine named down, a start is refused in the link's words naming the machine and the procedure, and nothing runs here", async () => {
    const pipe = fakePipe();
    pipe.refuse(devbox, { kind: "unreachable" });
    const life = new AbortController();
    const clock = manualClock(FAKE_START);
    const down = link(
      devbox,
      pipe,
      mintLinkCredential({ random: seededRandom(9n) }),
      { clock },
      report,
      life.signal,
    );
    const ran: string[] = [];
    const [start] = route(
      [
        reading("tendies.start", "app", async () => {
          ran.push("tendies.start");
          return { kind: "read", answer: done("here", "tendies.start") };
        }),
      ],
      {
        jobOf: () => null,
        machine: home,
        host: () => ({ kind: "here" }),
        keeps: () => null,
        root: () => null,
        link: () => down,
        linked: () => [devbox],
        clock,
        ids: seqIds(),
        waits: {
          holds: () => false,
          keep: async () => {
            throw new Error("a start is never kept");
          },
        },
        neverWritten: () => null,
        readAfter: async () => true,
        toolChangesNoneOfIt: () => false,
        keepStarted: async () => {},
        report,
        keptFor: () => null,
        moving: () => null,
        heldHere: async () => null,
        life: new AbortController().signal,
      },
    );
    const answer = await start!.run(
      { name: null, role: "builder", parent: NEAR, brief: "", machine: devbox },
      APP,
      life.signal,
    );
    life.abort();
    const refusing =
      answer.kind === "read"
        ? (
            answer.answer as {
              readonly refusal: { readonly kind: object; readonly why: string };
            }
          ).refusal
        : null;
    expect([refusing?.kind, refusing?.why, ran]).toEqual([
      {
        kind: "machine",
        fault: {
          id: devbox,
          procedure: "tendies.start",
          reason: { kind: "unreachable" },
          waited: 0,
        },
      },
      "the link to devbox is down, so it got no answer",
      [],
    ]);
  });
});

describe("a board and a page go to the daemon that hosts their Tendy", () => {
  test("a page and a board change about a Tendy that lives away are sent to its machine, and about one here are answered here", async () => {
    const b = await bench({ reachable: true });
    const page = await b.run("boards.page", { tendy: FAR, page: "notes" });
    const lock = await b.run("boards.lock", {
      board: { kind: "tendy", tendy: FAR },
    });
    await b.run("boards.lock", { board: { kind: "tendy", tendy: NEAR } });
    b.life.abort();
    expect([page, lock]).toEqual([
      AWAY_ANSWERS["boards.page"]!,
      AWAY_ANSWERS["boards.lock"]!,
    ]);
    expect([
      b.away.map((one) => one.name),
      b.here.map((one) => one.name),
    ]).toEqual([["boards.page", "boards.lock"], ["boards.lock"]]);
  });
});

describe("what is never sent", () => {
  test("one that addresses the daemon, the caller or a kept thing runs here, whatever its input names", async () => {
    const b = await bench({ reachable: true });
    await b.run("tendies.list", {});
    await b.run("machines.press", { machine: "devbox", verb: "reconnect" });
    await b.run(
      "tools.call",
      { call: "crew.mail", input: { to: FAR } },
      { kind: "tendy", tendy: FAR },
    );
    await b.run("asks.answer", {
      ask: "ask-1",
      replies: [{ kind: "picked", labels: ["yes"], words: "" }],
    });
    b.life.abort();
    expect([b.here.map((one) => one.name), b.away]).toEqual([
      ["tendies.list", "machines.press", "tools.call", "asks.answer"],
      [],
    ]);
  });

  test("a handler keeps its name and whom it opens to", async () => {
    const b = await bench({ reachable: true });
    b.life.abort();
    expect(
      b.handlers.map((one) => `${one.name} opens to the ${one.opens}`),
    ).toEqual(
      [
        "tendies.say",
        "tendies.state",
        "tendies.end",
        "tendies.takeRole",
        "tendies.list",
        "machines.press",
        "tools.call",
        "asks.answer",
        "boards.lock",
        "boards.page",
        "settings.write",
        "tendies.settings",
        "comments.reply",
        "tendies.start",
        "tendies.restore",
        "tendies.forget",
        "accounts.list",
        "accounts.retry",
        "accounts.retryable",
        "tendies.picks",
        "tendy.options",
        "tendy.pick",
        "overlay.say",
        "overlay.forget",
        "phone.say",
        OLDER_THERE,
      ]
        .map((name) => `${name} opens to the app`)
        .concat(
          "tendies.end opens to the runtime",
          "tools.run opens to the runtime",
        ),
    );
  });
});

describe("on a daemon that is not Home", () => {
  const AT_HOME = TendyId.spelled("t-at-home");
  const ENDED_AT_HOME = TendyId.spelled("t-ended-at-home");
  const linkedBench = async (heard: TendyId | null = AT_HOME) => {
    const clock = manualClock(FAKE_START);
    const credential = mintLinkCredential({ random: seededRandom(10n) });
    const pipe = fakePipe();
    const life = new AbortController();
    const atHome: HeardAway[] = [];
    const here: HeardHere[] = [];
    void serveLink(
      pipe.serve(home),
      devbox,
      credential,
      {
        call: async (_id, by, name, input) => {
          atHome.push({ name, by, input });
          if (name === ASKS_FIRST) return { kind: "answered", value: true };
          return {
            kind: "answered",
            value: {
              kind: "read",
              answer:
                name === "boards.lock"
                  ? { kind: "changed" }
                  : done("at Home", name),
            },
          };
        },
        frames: async function* () {},
        listedAt: () => LISTS_NOTHING,
      },
      { clock },
      report,
      life.signal,
    );
    const up = link(home, pipe, credential, { clock }, report, life.signal);
    const names: readonly ProcedureName[] = [
      "settings.write",
      "boards.lock",
      "tendies.restore",
      "tendies.forget",
      "tendies.say",
      "tendies.start",
    ];
    const handlers = route(
      names.map((name) =>
        reading(name, "app", async (_input, as) => {
          here.push({ name, as });
          return { kind: "read", answer: done("here", name) };
        }),
      ),
      {
        jobOf: () => null,
        machine: devbox,
        host: (tendy) => {
          if (tendy === AT_HOME) return { kind: "away", machine: home };
          return tendy === ENDED_AT_HOME
            ? { kind: "ended", machine: home, name: "Sorrel" }
            : { kind: "here" };
        },
        keeps: () => null,
        root: () => heard,
        link: (machine) => (machine === home ? up : null),
        linked: () => [home],
        clock,
        ids: seqIds(),
        waits: {
          holds: () => false,
          keep: async () => {
            throw new Error("nothing routed here is kept");
          },
        },
        neverWritten: () => null,
        readAfter: async () => true,
        toolChangesNoneOfIt: () => false,
        keepStarted: async () => {},
        report,
        keptFor: () => null,
        moving: () => null,
        heldHere: async () => null,
        life: new AbortController().signal,
      },
    );
    const byName = new Map(handlers.map((one) => [one.name, one]));
    const run = (name: ProcedureName, input: unknown, as: Caller = APP) =>
      byName.get(name)!.run(input, as, new AbortController().signal);
    await connected(up);
    return { atHome, here, run, life };
  };

  test("a board change about a Tendy this daemon hosts runs here; one about a Tendy at Home goes to Home in the caller's hand, and Home's answer is the caller's", async () => {
    const b = await linkedBench();
    const here = await b.run(
      "boards.lock",
      { board: { kind: "tendy", tendy: NEAR } },
      { kind: "tendy", tendy: ASKER },
    );
    const locked = await b.run(
      "boards.lock",
      { board: { kind: "tendy", tendy: AT_HOME } },
      { kind: "tendy", tendy: ASKER },
    );
    b.life.abort();
    expect([here, locked]).toEqual([
      { kind: "read", answer: done("here", "boards.lock") },
      { kind: "read", answer: { kind: "changed" } },
    ]);
    expect([
      b.atHome.map((one) => [one.name, one.by]),
      b.here.map((one) => one.name),
    ]).toEqual([
      [["boards.lock", { kind: "tendy", tendy: ASKER }]],
      ["boards.lock"],
    ]);
  });

  test("Home's board is the root's: a change to it goes to Home, where the root runs, unchanged and in the caller's hand", async () => {
    const b = await linkedBench();
    const locked = await b.run("boards.lock", { board: { kind: "home" } });
    b.life.abort();
    expect(locked).toEqual({ kind: "read", answer: { kind: "changed" } });
    expect([
      b.atHome.map((one) => [one.name, one.input, one.by]),
      b.here,
    ]).toEqual([
      [["boards.lock", { board: { kind: "home" } }, { kind: "person" }]],
      [],
    ]);
  });

  test("with no root heard yet, a change to Home's board is refused in words, nothing runs here and nothing is sent", async () => {
    const b = await linkedBench(null);
    const locked = await b.run("boards.lock", { board: { kind: "home" } });
    b.life.abort();
    expect(locked).toEqual({
      kind: "refused",
      error: "unknown",
      why: "boards.lock is about Home's board, and no Home is known to this daemon yet: start Home, or ask again once the machine it runs on has listed it",
    });
    expect([b.atHome, b.here]).toEqual([[], []]);
  });

  test("a garden's settings are written here for a Tendy this daemon hosts, and at Home for one Home hosts", async () => {
    const b = await linkedBench();
    const here = await b.run("settings.write", {
      tendy: NEAR,
      id: "gate.safety",
      path: [],
      value: "yolo",
    });
    const atHome = await b.run("settings.write", {
      tendy: AT_HOME,
      id: "gate.safety",
      path: [],
      value: "yolo",
    });
    b.life.abort();
    expect([here, atHome]).toEqual([
      { kind: "read", answer: done("here", "settings.write") },
      { kind: "read", answer: done("at Home", "settings.write") },
    ]);
    expect([
      b.atHome.map((one) => [one.name, one.input]),
      b.here.map((one) => one.name),
    ]).toEqual([
      [
        [
          "settings.write",
          { tendy: AT_HOME, id: "gate.safety", path: [], value: "yolo" },
        ],
      ],
      ["settings.write"],
    ]);
  });

  test("a procedure about a Tendy at Home goes there by the same router; a restore and a forget go to the machine that keeps the Tendy, here or at Home, ended or not", async () => {
    const b = await linkedBench();
    await b.run("tendies.say", {
      tendy: AT_HOME,
      words: "hello",
      id: "say-438",
      goes: "now",
      files: [],
      pointed: [],
    });
    await b.run("tendies.restore", { tendy: NEAR });
    await b.run("tendies.forget", { tendy: AT_HOME });
    await b.run("tendies.restore", { tendy: ENDED_AT_HOME });
    await b.run("tendies.forget", { tendy: ENDED_AT_HOME });
    const said = await b.run("tendies.say", {
      tendy: ENDED_AT_HOME,
      words: "still there?",
      id: "say-443",
      goes: "now",
      files: [],
      pointed: [],
    });
    b.life.abort();
    expect([
      b.atHome.map((one) => [one.name, one.input, one.by]),
      b.here.map((one) => one.name),
    ]).toEqual([
      [
        [
          "tendies.say",
          {
            tendy: AT_HOME,
            words: "hello",
            id: "say-438",
            goes: "now",
            files: [],
            pointed: [],
          },
          { kind: "person" },
        ],
        ["tendies.forget", { tendy: AT_HOME }, { kind: "person" }],
        ["tendies.restore", { tendy: ENDED_AT_HOME }, { kind: "person" }],
        ["tendies.forget", { tendy: ENDED_AT_HOME }, { kind: "person" }],
      ],
      ["tendies.restore"],
    ]);
    expect(said).toEqual({
      kind: "read",
      answer: refused("gone", "Sorrel has ended on local"),
    });
  });

  test("a start naming the machine you sit at goes to Home in the caller's hand; one naming this machine runs here; one naming a machine neither links is refused with the closest names", async () => {
    const b = await linkedBench();
    const start = {
      name: null,
      role: "builder",
      parent: AT_HOME,
      brief: "",
      machine: home,
      route: null,
    };
    const atHome = await b.run("tendies.start", start);
    const here = await b.run("tendies.start", { ...start, machine: devbox });
    const nowhere = await b.run("tendies.start", { ...start, machine: "locl" });
    b.life.abort();
    expect([atHome, here, nowhere]).toEqual([
      { kind: "read", answer: done("at Home", "tendies.start") },
      { kind: "read", answer: done("here", "tendies.start") },
      {
        kind: "read",
        answer: refused(
          { kind: "unknown", closest: [home, devbox] },
          "Tend links no machine locl, so no Tendy is started there",
        ),
      },
    ]);
    expect([
      b.atHome.map((one) => [one.name, one.input, one.by]),
      b.here.map((one) => one.name),
    ]).toEqual([
      [
        [ASKS_FIRST, {}, { kind: "tend" }],
        ["tendies.start", start, { kind: "person" }],
      ],
      ["tendies.start"],
    ]);
  });
});

describe("what a daemon answers a peer", () => {
  const ROOT = TendyId.spelled("t-root");

  const PEER_KEPT: Readonly<Record<string, TendyId>> = {
    "ask:ask-near": NEAR,
    "thread:th-near": NEAR,
    "ask:ask-far": FAR,
    "ask:ask-gone": GONE,
    "thread:th-far": FAR,
    "ask:ask-root": ROOT,
    "thread:th-root": ROOT,
  };

  const peerBench = (machine: MachineId, helping = false) => {
    const ran: ProcedureName[] = [];
    const names: readonly ProcedureName[] = [
      "tendies.say",
      "tendies.steer",
      "tendy.pick",
      "tendies.pin",
      "tendies.unpin",
      "mail.deliver",
      "comments.send",
      "tendies.stop",
      "tendies.state",
      "settings.write",
      "boards.page",
      "tendies.list",
      "machines.press",
      "tools.call",
      "asks.answer",
      "asks.dismiss",
      "comments.reply",
      "boards.lock",
      "tendies.start",
    ];
    const handlers = forPeers(
      names.map((name) =>
        reading(name, "app", async () => {
          ran.push(name);
          return {
            kind: "read",
            answer: (HERE_ANSWERS[name] ?? done("here", name)) as never,
          };
        }),
      ),
      {
        machine,
        satAt: (garden) => machine === devbox && garden === FAR,
        hosts: (tendy) => tendy === NEAR || tendy === ROOT,
        root: () => ROOT,
        keptFor: (what, id) => PEER_KEPT[`${what}:${id}`] ?? null,
        helper: (tendy) => tendy === NEAR && helping,
      },
    );
    const byName = new Map(handlers.map((one) => [one.name, one]));
    const run = (name: ProcedureName, input: unknown, as: Caller = APP) =>
      byName.get(name)!.run(input, as, new AbortController().signal);
    return { ran, run, handlers };
  };

  const whyOf = (read: Read<unknown>): string => {
    if (read.kind !== "read")
      return read.kind === "refused" ? read.why : read.kind;
    const answer = read.answer as {
      readonly kind: string;
      readonly refusal?: { readonly why: string };
    };
    return answer.kind === "refused"
      ? (answer.refusal?.why ?? "")
      : answer.kind;
  };

  test("a toolkit's helper here hears only from this machine and from the one the person sits at; any other Tendy hears from each", async () => {
    const tendy = { tendy: NEAR };
    const asked: readonly (readonly [ProcedureName, unknown])[] = [
      ["tendies.say", tendy],
      ["tendies.steer", tendy],
      ["tendy.pick", { ...tendy, change: { kind: "inherit" } }],
      ["tendies.pin", tendy],
      ["tendies.unpin", tendy],
      ["mail.deliver", { to: NEAR }],
      ["comments.send", { letter: { to: NEAR, tendy: NEAR } }],
      ["comments.reply", { thread: "th-near" }],
      ["asks.answer", { ask: "ask-near" }],
    ];
    const from = (machine: MachineId | null, kind: "app" | "runtime") =>
      ({
        ...(kind === "app"
          ? { kind }
          : { kind, hand: { kind: "tend" } as const }),
        made: ASKED,
        claim: null,
        from: machine === null ? "here" : { machine },
      }) as Caller;
    const outcomes = async (helping: boolean, as: Caller) => {
      const b = peerBench(home, helping);
      const reads = await Promise.all(
        asked.map(([name, input]) => b.run(name, input, as)),
      );
      return reads.map(whyOf);
    };
    const linked = [from(devbox, "app"), from(devbox, "runtime")];
    const near = [from(null, "app"), from(home, "app"), from(home, "runtime")];
    for (const as of linked)
      expect(await outcomes(true, as)).toEqual(
        asked.map(() => HELPER_UNREACHED),
      );
    const taken = await outcomes(false, linked[0]!);
    expect(taken).not.toContain(HELPER_UNREACHED);
    for (const as of near) expect(await outcomes(true, as)).toEqual(taken);
    const stopped = await peerBench(home, true).run(
      "tendies.stop",
      tendy,
      linked[0]!,
    );
    expect(whyOf(stopped)).not.toBe(HELPER_UNREACHED);
  });

  for (const machine of [home, devbox]) {
    test(`on ${machine}: about a Tendy it hosts, the handler runs; about one it does not host, the daemon, the caller or a kept thing, it is refused in words`, async () => {
      const b = peerBench(machine);
      const hosted = await b.run("tendies.state", { tendy: NEAR });
      const refusals = [
        await b.run("tendies.state", { tendy: FAR }),
        await b.run("tendies.list", {}),
        await b.run("machines.press", { machine: "devbox", verb: "reconnect" }),
        await b.run("tools.call", { call: "crew.mail", input: null }),
        await b.run("asks.answer", {
          ask: "ask-1",
          replies: [{ kind: "picked", labels: ["yes"], words: "" }],
        }),
      ].map(whyOf);
      expect([hosted, b.ran]).toEqual([
        { kind: "read", answer: HERE_ANSWERS["tendies.state"] },
        ["tendies.state"],
      ]);
      expect(refusals).toEqual([
        `${machine} hosts no Tendy ${FAR}, so it answers no tendies.state about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
        `${machine} answers no tendies.list from a peer: it is about the daemon, and a peer forwards only what is about a Tendy this machine hosts`,
        `${machine} answers no machines.press from a peer: it is about the daemon, and a peer forwards only what is about a Tendy this machine hosts`,
        `${machine} answers no tools.call from a peer: it is about the caller, and a peer forwards only what is about a Tendy this machine hosts`,
        `${machine} keeps no ask ask-1, so it answers no asks.answer about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
      ]);
    });
  }

  test("a delayed answer or dismissal from the person's machine does not reach a kept card after its garden left that machine", async () => {
    const linked = peerBench(devbox);
    const fromHome: Caller = { ...APP, from: { machine: home } };
    const card = { ask: "ask-gone" };
    const answer = await linked.run(
      "asks.answer",
      {
        ...card,
        version: 1,
        replies: [{ kind: "picked", labels: ["yes"], words: "" }],
      },
      fromHome,
    );
    const clear = await linked.run("asks.dismiss", card, fromHome);
    expect(linked.ran).toEqual([]);
    expect(whyOf(answer)).toContain(GONE);
    expect(whyOf(clear)).toContain(GONE);
  });

  test("a linked machine takes an answer or a clear from the machine the person sits at for a card it keeps for a garden it does not host, and the Mac takes neither from a linked machine; a thread kept for such a garden is refused both ways", async () => {
    const from = (machine: MachineId): Caller => ({
      ...APP,
      from: { machine },
    });
    const answer = {
      ask: "ask-far",
      replies: [{ kind: "picked", labels: ["yes"], words: "" }],
    };
    const clear = { ask: "ask-far" };
    const thread = { thread: "th-far", body: "The 20th." };
    const linked = peerBench(devbox);
    const seated = [
      await linked.run("asks.answer", answer, from(home)),
      await linked.run("asks.dismiss", clear, from(home)),
    ].map((one) => one.kind);
    const mac = peerBench(home);
    const refusals = [
      await mac.run("asks.answer", answer, from(devbox)),
      await mac.run("asks.dismiss", clear, from(devbox)),
      await mac.run("comments.reply", thread, from(devbox)),
      await linked.run("comments.reply", thread, from(home)),
    ].map(whyOf);
    expect([seated, linked.ran, mac.ran]).toEqual([
      ["read", "read"],
      ["asks.answer", "asks.dismiss"],
      [],
    ]);
    expect(refusals).toEqual([
      `local hosts no Tendy ${FAR}, so it answers no asks.answer about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
      `local hosts no Tendy ${FAR}, so it answers no asks.dismiss about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
      `local hosts no Tendy ${FAR}, so it answers no comments.reply about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
      `devbox hosts no Tendy ${FAR}, so it answers no comments.reply about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
    ]);
  });

  for (const machine of [home, devbox]) {
    test(`on ${machine}: about the root it hosts, a peer is answered as about any Tendy it hosts, its page, Home's board and a write of its settings included`, async () => {
      const b = peerBench(machine);
      const answered = [
        await b.run("tendies.state", { tendy: ROOT }),
        await b.run("boards.page", { tendy: ROOT, page: "notes" }),
        await b.run("boards.lock", { board: { kind: "home" } }),
        await b.run("settings.write", {
          tendy: ROOT,
          id: "gate.safety",
          path: [],
          value: "yolo",
        }),
      ].map((one) => one.kind);
      expect([answered, b.ran]).toEqual([
        ["read", "read", "read", "read"],
        ["tendies.state", "boards.page", "boards.lock", "settings.write"],
      ]);
    });
  }

  for (const machine of [home, devbox]) {
    test(`on ${machine}: its root is answered to a peer in a Tendy's hand and in Tend's at the runtime's door, and in the person's at the app's door`, async () => {
      const ran: string[] = [];
      const ROOTS_CHILD = TendyId.spelled("t-roots-child");
      const handlers = forPeers(
        [
          reading("tendies.state", "app", async () => {
            ran.push("tendies.state");
            return {
              kind: "read",
              answer: HERE_ANSWERS["tendies.state"] as never,
            };
          }),
          reading("tendies.end", "runtime", async (_input, as) => {
            ran.push(`tendies.end in ${handOf(as).kind}'s hand`);
            return { kind: "read", answer: done("ended", ROOT) };
          }),
        ],
        {
          machine,
          satAt: () => false,
          hosts: (tendy) => tendy === NEAR || tendy === ROOT,
          root: () => ROOT,
          keptFor: () => null,
          helper: () => false,
        },
      );
      const [state, end] = handlers;
      const signal = new AbortController().signal;
      const inTendys = await end!.run(
        { tendy: ROOT, why: "done" },
        {
          kind: "runtime",
          hand: { kind: "tendy", tendy: ROOTS_CHILD },
          made: { kind: "asked" },
          claim: null,
          from: "here",
        },
        signal,
      );
      const inTends = await end!.run(
        { tendy: ROOT, why: "done" },
        {
          kind: "runtime",
          hand: { kind: "tend" },
          made: { kind: "asked" },
          claim: null,
          from: "here",
        },
        signal,
      );
      const inPersons = await state!.run({ tendy: ROOT }, APP, signal);
      expect([inTendys, inTends, inPersons]).toEqual([
        { kind: "read", answer: done("ended", ROOT) },
        { kind: "read", answer: done("ended", ROOT) },
        { kind: "read", answer: HERE_ANSWERS["tendies.state"] },
      ]);
      expect(ran).toEqual([
        "tendies.end in tendy's hand",
        "tendies.end in tend's hand",
        "tendies.state",
      ]);
    });
  }

  for (const machine of [home, devbox]) {
    test(`on ${machine}: a page is answered to a peer about a Tendy it hosts, and refused about one it does not`, async () => {
      const b = peerBench(machine);
      const page = await b.run("boards.page", { tendy: NEAR, page: "notes" });
      const refused = await b.run("boards.page", { tendy: FAR, page: "notes" });
      expect([page, b.ran]).toEqual([
        {
          kind: "read",
          answer: HERE_ANSWERS["boards.page"] ?? done("here", "boards.page"),
        },
        ["boards.page"],
      ]);
      expect(whyOf(refused)).toBe(
        `${machine} hosts no Tendy ${FAR}, so it answers no boards.page about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
      );
    });
  }

  for (const machine of [home, devbox]) {
    test(`on ${machine}: a garden's settings are written for a peer only about a Tendy it hosts`, async () => {
      const b = peerBench(machine);
      const hosted = await b.run("settings.write", {
        tendy: NEAR,
        id: "gate.safety",
        path: [],
        value: "yolo",
      });
      const refused = await b.run("settings.write", {
        tendy: FAR,
        id: "gate.safety",
        path: [],
        value: "yolo",
      });
      expect([hosted, b.ran]).toEqual([
        { kind: "read", answer: HERE_ANSWERS["settings.write"] },
        ["settings.write"],
      ]);
      expect(whyOf(refused)).toBe(
        `${machine} hosts no Tendy ${FAR}, so it answers no settings.write about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
      );
    });
  }

  for (const machine of [home, devbox]) {
    test(`on ${machine}: a kept ask or thread is answered to a linked machine only when the Tendy it belongs to is one it hosts, its root's included`, async () => {
      const b = peerBench(machine);
      const linked: Caller = { ...APP, from: { machine: "box2" as MachineId } };
      const answered = await b.run(
        "asks.answer",
        {
          ask: "ask-near",
          replies: [{ kind: "picked", labels: ["yes"], words: "" }],
        },
        linked,
      );
      const replied = await b.run(
        "comments.reply",
        {
          thread: "th-near",
          body: "The 20th.",
        },
        linked,
      );
      const ofRoot = [
        await b.run(
          "asks.answer",
          {
            ask: "ask-root",
            replies: [{ kind: "picked", labels: ["yes"], words: "" }],
          },
          linked,
        ),
        await b.run(
          "comments.reply",
          { thread: "th-root", body: "The 20th." },
          linked,
        ),
      ].map((one) => one.kind);
      const refusals = [
        await b.run(
          "asks.answer",
          {
            ask: "ask-far",
            replies: [{ kind: "picked", labels: ["yes"], words: "" }],
          },
          linked,
        ),
        await b.run(
          "comments.reply",
          { thread: "th-far", body: "The 20th." },
          linked,
        ),
        await b.run(
          "comments.reply",
          {
            thread: "th-nowhere",
            body: "The 20th.",
          },
          linked,
        ),
      ].map(whyOf);
      expect([answered.kind, replied.kind, ofRoot, b.ran]).toEqual([
        "read",
        "read",
        ["read", "read"],
        ["asks.answer", "comments.reply", "asks.answer", "comments.reply"],
      ]);
      expect(refusals).toEqual([
        `${machine} hosts no Tendy ${FAR}, so it answers no asks.answer about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
        `${machine} hosts no Tendy ${FAR}, so it answers no comments.reply about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
        `${machine} keeps no thread th-nowhere, so it answers no comments.reply about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
      ]);
    });
  }

  for (const [machine, other] of [
    [home, devbox],
    [devbox, home],
  ] as const) {
    test(`on ${machine}: a procedure addressed to ${machine} is answered to a peer; one addressed to ${other} or a machine neither is, is refused in words and nothing runs`, async () => {
      const b = peerBench(machine);
      const start = {
        name: null,
        role: "builder",
        parent: NEAR,
        brief: "",
        machine,
        route: null,
      };
      const answered = await b.run("tendies.start", start);
      const refusals = [
        await b.run("tendies.start", { ...start, machine: other }),
        await b.run("tendies.start", { ...start, machine: "vm" }),
      ].map(whyOf);
      expect([answered, b.ran]).toEqual([
        { kind: "read", answer: done("here", "tendies.start") },
        ["tendies.start"],
      ]);
      expect(refusals).toEqual([
        `${machine} answers no tendies.start about ${other} from a peer: what is about a machine is answered by that machine`,
        `${machine} answers no tendies.start about vm from a peer: what is about a machine is answered by that machine`,
      ]);
    });
  }

  test("a handler keeps its name and whom it opens to", async () => {
    expect(
      peerBench(home).handlers.map(
        (one) => `${one.name} opens to the ${one.opens}`,
      ),
    ).toEqual(
      [
        "tendies.say",
        "tendies.steer",
        "tendy.pick",
        "tendies.pin",
        "tendies.unpin",
        "mail.deliver",
        "comments.send",
        "tendies.stop",
        "tendies.state",
        "settings.write",
        "boards.page",
        "tendies.list",
        "machines.press",
        "tools.call",
        "asks.answer",
        "asks.dismiss",
        "comments.reply",
        "boards.lock",
        "tendies.start",
      ].map((name) => `${name} opens to the app`),
    );
  });
});

describe("a machine that is linked and does not answer", () => {
  const until = async (answered: () => boolean): Promise<void> => {
    for (let tick = 0; tick < 30 && !answered(); tick += 1)
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
  };
  const hung = async (
    name: ProcedureName,
    input: unknown,
    as: Caller,
    root: TendyId = HOME_ROOT,
  ) => {
    const b = await bench({ reachable: true, root });
    b.holdFar(new Promise(() => {}));
    const seen: Read<unknown>[] = [];
    void b.run(name, input, as).then((read) => seen.push(read));
    await until(() => b.farSignals.length > 0);
    const wait = async (ms: number): Promise<void> => {
      for (let left = ms; left > 0; left -= STEP_MS) {
        b.clock.advance(Math.min(left, STEP_MS));
        await until(() => false);
      }
    };
    return { ...b, seen, wait };
  };
  const STEP_MS = 5_000;
  const SAY_FAR = {
    tendy: FAR,
    words: "hello",
    id: "say-1",
    goes: "now",
    files: [],
    pointed: [],
  };
  const START_FAR = {
    name: null,
    role: "builder",
    parent: FAR,
    brief: "",
    machine: devbox,
    route: null,
  };
  const TEND: Caller = {
    kind: "runtime",
    hand: { kind: "tend" },
    made: { kind: "asked" },
    claim: null,
    from: "here",
  };

  test("a call Tend keeps is kept under the id it was sent by once the machine has not answered in time, and the call sent goes on", async () => {
    const b = await hung("tendies.say", SAY_FAR, APP);
    await b.wait(FAR_READ_MS - 1);
    const before = b.seen.length;
    await b.wait(1);
    expect([before, b.seen, b.kept, b.farSignals[0]!.aborted]).toEqual([
      0,
      [{ kind: "waits", id: b.sentUnder[0]!, machine: devbox }],
      [{ id: b.sentUnder[0]!, procedure: "tendies.say" }],
      false,
    ]);
    b.life.abort();
  });

  test("dropping what waits of the screen is refused in the time a read has, and not kept, since Tend asks it again itself", async () => {
    const b = await hung("overlay.forget", {}, APP, FAR);
    await b.wait(FAR_READ_MS);
    expect([b.seen, b.kept]).toEqual([
      [
        {
          kind: "read",
          answer: expect.objectContaining({ kind: "refused" }),
        },
      ],
      [],
    ]);
    b.life.abort();
  });

  test("what waits of the screen may be dropped while Home is on the move, though nothing else may be written to it", async () => {
    const b = await bench({
      reachable: true,
      root: NEAR,
      moving: "Home is moving to devbox.",
    });
    const refusing = async (name: ProcedureName, input: unknown) =>
      JSON.stringify(await b.run(name, input, APP)).includes("Home is moving");
    expect([
      await refusing("overlay.forget", {}),
      await refusing("tendies.say", { ...SAY_FAR, tendy: NEAR }),
    ]).toEqual([false, true]);
    b.life.abort();
  });

  test("words said about an app are kept to be sent later without what was on the screen", async () => {
    const b = await hung(
      "overlay.say",
      {
        words: "What is this?",
        id: "say-1",
        pointed: [],
        seen: { app: "Notes", title: "Ferns", text: "Water on Monday" },
      },
      APP,
      FAR,
    );
    await b.wait(FAR_READ_MS);
    expect(b.written).toEqual([
      {
        words: "What is this?",
        id: "say-1",
        pointed: [],
        seen: { app: "Notes", title: "", text: "" },
      },
    ]);
    b.life.abort();
  });

  test("words said from the phone are kept to be sent later without what was on its screen", async () => {
    const b = await hung(
      "phone.say",
      {
        id: "say-1",
        words: "What is this?",
        seen: { app: "Notes", text: "Water on Monday" },
      },
      APP,
      FAR,
    );
    await b.wait(FAR_READ_MS);
    expect(b.written).toEqual([
      { id: "say-1", words: "What is this?", seen: { app: "Notes", text: "" } },
    ]);
    b.life.abort();
  });

  test("a toolkit's own tool run there is refused before the caller's own deadline, naming the machine and saying it may have run, and is not kept", async () => {
    const b = await hung(
      "tools.run",
      { machine: "devbox", within: "shelf", call: "shelf.count", input: {} },
      TEND,
    );
    await b.wait(FAR_CALL_MS);
    expect([
      FAR_CALL_MS < TOOL_DEADLINE_MS,
      b.seen.map((read) =>
        read.kind === "read"
          ? (read.answer as { readonly refusal: { readonly why: string } })
              .refusal.why
          : read.kind,
      ),
      b.kept,
    ]).toEqual([
      true,
      [`devbox did not answer within ${FAR_CALL_MS / 1000} s; it may have run`],
      [],
    ]);
    b.life.abort();
  });

  test("what a machine offers to run is a read of it, so it is refused in the time a read has", async () => {
    const b = await hung(
      "tendies.picks",
      { kind: "garden", garden: NEAR, machine: "devbox" },
      APP,
    );
    await b.wait(FAR_READ_MS);
    expect(b.seen).toEqual([
      {
        kind: "refused",
        error: "machine",
        why: `devbox did not answer within ${FAR_READ_MS / 1000} s; it may have run`,
      },
    ]);
    b.life.abort();
  });

  test("a call with no limit of its own, as a start, still waits for its answer", async () => {
    const b = await hung("tendies.start", START_FAR, APP);
    await b.wait(FAR_CALL_MS * 2);
    expect(b.seen).toEqual([]);
    b.life.abort();
  });

  test("on a daemon Home dialed, a call Tend keeps is kept under the id it was sent by once Home's link ends, without waiting out the time a read has, and the call sent goes on", async () => {
    const AT_HOME = TendyId.spelled("t-at-home");
    const clock = manualClock(FAKE_START);
    const pipe = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(11n) });
    const life = new AbortController();
    const homeLife = new AbortController();
    const sentUnder: string[] = [];
    const kept: { readonly id: string; readonly goesOn: boolean }[] = [];
    const toHome = farLink(
      pipe.serve(devbox),
      home,
      credential,
      {
        call: async () => ({ kind: "failed", why: "Home asks devbox nothing" }),
        frames: async function* () {},
        listedAt: () => LISTS_NOTHING,
      },
      { clock },
      report,
      life.signal,
    ).link;
    linkServing(
      devbox,
      pipe,
      credential,
      {
        call: (id) => {
          sentUnder.push(id);
          return new Promise(() => {});
        },
        frames: async function* () {},
        listedAt: () => LISTS_NOTHING,
      },
      { clock },
      report,
      homeLife.signal,
    );
    const [say] = route(
      [
        reading("tendies.say", "app", async () => ({
          kind: "read",
          answer: done("here", "tendies.say"),
        })),
      ],
      {
        jobOf: () => null,
        machine: devbox,
        host: () => ({ kind: "away", machine: home }),
        keeps: () => null,
        root: () => AT_HOME,
        link: (machine) => (machine === home ? toHome : null),
        linked: () => [home],
        clock,
        ids: seqIds(),
        waits: {
          holds: () => false,
          keep: async (call, underWay) => {
            kept.push({ id: call.id, goesOn: underWay !== null });
            return { kind: "kept" };
          },
        },
        neverWritten: () => null,
        readAfter: async () => true,
        toolChangesNoneOfIt: () => false,
        keepStarted: async () => {},
        report,
        keptFor: () => null,
        moving: () => null,
        heldHere: async () => null,
        life: life.signal,
      },
    );
    await connected(toHome);
    const seen: Read<unknown>[] = [];
    void say!
      .run(
        {
          tendy: AT_HOME,
          words: "still there?",
          id: "say-1",
          goes: "now",
          files: [],
          pointed: [],
        },
        APP,
        new AbortController().signal,
      )
      .then((read) => seen.push(read));
    await until(() => sentUnder.length > 0);
    homeLife.abort();
    await until(() => seen.length > 0);
    life.abort();
    expect([seen, kept]).toEqual([
      [{ kind: "waits", id: sentUnder[0]!, machine: home }],
      [{ id: sentUnder[0]!, goesOn: true }],
    ]);
  });

  test("an answer that may not be written down when it is sent still may not when its link ends unanswered later: it is refused and not kept", async () => {
    const clock = manualClock(FAKE_START);
    const pipe = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(13n) });
    const life = new AbortController();
    const homeLife = new AbortController();
    const sentUnder: string[] = [];
    const written: unknown[] = [];
    let listed: Unwritten | null = { kind: "hidden", what: "a hidden answer" };
    const toHome = farLink(
      pipe.serve(devbox),
      home,
      credential,
      {
        call: async () => ({ kind: "failed", why: "Home asks devbox nothing" }),
        frames: async function* () {},
        listedAt: () => LISTS_NOTHING,
      },
      { clock },
      report,
      life.signal,
    ).link;
    linkServing(
      devbox,
      pipe,
      credential,
      {
        call: (id) => {
          sentUnder.push(id);
          return new Promise(() => {});
        },
        frames: async function* () {},
        listedAt: () => LISTS_NOTHING,
      },
      { clock },
      report,
      homeLife.signal,
    );
    const [answer] = route(
      [
        reading("asks.answer", "app", async () => ({
          kind: "read",
          answer: HERE_ANSWERS["asks.answer"] as never,
        })),
      ],
      {
        jobOf: () => null,
        machine: devbox,
        host: () => ({ kind: "away", machine: home }),
        keeps: (what, id) =>
          what === "ask" && id === "ask-at-home" ? home : null,
        root: () => HOME_ROOT,
        link: (machine) => (machine === home ? toHome : null),
        linked: () => [home],
        clock,
        ids: seqIds(),
        waits: {
          holds: () => false,
          keep: async (call) => {
            written.push(call.input);
            return { kind: "kept" };
          },
        },
        neverWritten: () => listed,
        readAfter: async () => true,
        toolChangesNoneOfIt: () => false,
        keepStarted: async () => {},
        report,
        keptFor: () => null,
        moving: () => null,
        heldHere: async () => null,
        life: life.signal,
      },
    );
    await connected(toHome);
    const seen: Read<unknown>[] = [];
    void answer!
      .run(
        {
          ask: "ask-at-home",
          version: 1,
          replies: [{ kind: "words", words: "typed-0451" }],
        },
        APP,
        new AbortController().signal,
      )
      .then((read) => seen.push(read));
    await until(() => sentUnder.length > 0);
    listed = null;
    homeLife.abort();
    for (let left = FAR_CALL_MS; left > 0 && seen.length === 0; left -= 5_000) {
      clock.advance(5_000);
      await until(() => seen.length > 0);
    }
    life.abort();
    expect([seen.map((read) => read.kind), written]).toEqual([["refused"], []]);
  });
});

describe("with the link down, what each entry of the table says", () => {
  const ALL = Object.keys(PROCEDURES) as ProcedureName[];
  const REFUSED_AS: Readonly<Record<string, string>> = {
    "boards.drawn": "answered",
  };
  const outcomeOf = (read: Read<unknown>): string => {
    if (read.kind !== "read")
      return read.kind === "refused" ? read.error : read.kind;
    return (
      (
        read.answer as {
          readonly refusal?: { readonly kind: { readonly kind: string } };
        }
      ).refusal?.kind.kind ?? "answered"
    );
  };
  const ON_A_TENDY: Readonly<Record<string, object>> = {
    "boards.propose": { board: { kind: "tendy", tendy: FAR } },
    "boards.drop": { board: { kind: "tendy", tendy: FAR } },
    "boards.discard": { board: { kind: "tendy", tendy: FAR } },
    "boards.lock": { board: { kind: "tendy", tendy: FAR } },
    "boards.press": { board: { kind: "tendy", tendy: FAR } },
    "boards.tell": { board: { kind: "tendy", tendy: FAR } },
  };

  test("every entry that says kept, about a Tendy on a machine whose link is down, answers that it waits and is on the list; every entry that says refused is refused in the machine's words and is not", async () => {
    const fixtures = JSON.parse(
      await Bun.file(
        new URL(
          "../../../../packages/protocol/fixtures/procedure-inputs.json",
          import.meta.url,
        ),
      ).text(),
    ) as Record<string, Record<string, unknown>>;
    const w = fakeWorld(FAKE_START);
    const opened = await openWriter(w.world, "/tend/state", "the route test");
    if (opened.kind !== "opened") throw new Error(JSON.stringify(opened));
    const pipe = fakePipe();
    pipe.refuse(devbox, { kind: "unreachable" });
    const life = new AbortController();
    const down = link(
      devbox,
      pipe,
      mintLinkCredential({ random: seededRandom(9n) }),
      { clock: w.clock },
      report,
      life.signal,
    );
    const waits = openWaits({
      writer: opened.writer,
      clock: w.clock,
      ids: seqIds(),
      link: () => down,
      started: () => false,
      named: () => "Fern",
      tell: async () => {},
      touched: () => {},
      report,
    });
    const handlers = route(
      ALL.map((name) =>
        reading(name, "app", async () => {
          throw new Error(`${name} ran here`);
        }),
      ),
      {
        jobOf: () => null,
        machine: home,
        host: () => ({ kind: "away", machine: devbox }),
        keeps: () => devbox,
        root: () => null,
        link: () => down,
        linked: () => [devbox],
        clock: w.clock,
        ids: seqIds(),
        waits,
        neverWritten: () => null,
        readAfter: async () => true,
        toolChangesNoneOfIt: () => false,
        keepStarted: async () => {},
        report,
        keptFor: () => null,
        moving: () => null,
        heldHere: async () => null,
        life: new AbortController().signal,
      },
    );
    const inputOf = (name: ProcedureName): unknown => {
      const read = decodeWith(PROCEDURES[name].input as Decoder<unknown>, {
        ...fixtures[name],
        ...ON_A_TENDY[name],
      });
      if (read.kind !== "decoded") throw new Error(`${name}: ${read.why}`);
      return read.value;
    };
    const forwarded = (address: Addressing): boolean =>
      address.kind === "tendy" ||
      (address.kind === "kept" &&
        (address.what === "ask" || address.what === "thread"));
    const away = ALL.filter((name) =>
      forwarded(
        (PROCEDURES[name].addresses as (input: unknown) => Addressing)(
          inputOf(name),
        ),
      ),
    );
    const answers: (readonly [ProcedureName, string])[] = [];
    for (const name of away)
      answers.push([
        name,
        outcomeOf(
          await handlers
            .find((one) => one.name === name)!
            .run(inputOf(name), APP, life.signal),
        ),
      ]);
    life.abort();
    const kept = away.filter((name) => PROCEDURES[name].silent === "kept");
    expect(kept.length).toBe(24);
    expect(answers).toEqual(
      away.map((name) => [
        name,
        PROCEDURES[name].silent === "kept"
          ? "waits"
          : (REFUSED_AS[name] ?? "machine"),
      ]),
    );
    expect(
      waits.listed().map((one) => [one.procedure, one.machine, one.hand]),
    ).toEqual(kept.map((name) => [name, devbox, { kind: "person" }]));
  });
});

describe("every verb on a Tendy runs on the machine that hosts it, over a link to the table that machine serves", () => {
  type Heard = {
    readonly on: string;
    readonly verb: string;
    readonly by: Hand;
  };

  const VERBS: readonly ProcedureName[] = [
    "tendies.say",
    "tendies.transcript",
    "tendies.above",
    "tendies.find",
    "tendies.whole",
    "tendies.restore",
    "tendies.forget",
    "tendies.state",
    "tendies.end",
    "tendies.stop",
    "tendies.resume",
    "tendies.pin",
    "tendies.unpin",
    "tendies.rename",
    "tendies.startOver",
    "tendies.takeRole",
    "tendies.move",
    "tendies.hosting",
  ];

  const verbsHeard = (on: string, heard: Heard[]): readonly Handler[] =>
    VERBS.map((verb) =>
      reading(verb, "app", async (_input, as) => {
        if (verb === "tendies.hosting")
          return {
            kind: "refused",
            error: "unknown",
            why: `no such Tendy on ${on}`,
          };
        heard.push({ on, verb, by: handOf(as) });
        if (verb === "tendies.transcript")
          return {
            kind: "read",
            answer: { rows: [], older: null, newer: null },
          };
        if (verb === "tendies.above")
          return { kind: "read", answer: { kind: "none" as const } };
        if (verb === "tendies.find")
          return { kind: "read", answer: { found: [], near: [] } };
        if (verb === "tendies.whole")
          return {
            kind: "read",
            answer: { text: `the rest, on ${on}`, next: null },
          };
        return { kind: "read", answer: done(verb, on) };
      }),
    );

  const settle = async (): Promise<void> => {
    for (let tick = 0; tick < 300; tick += 1) await Promise.resolve();
  };

  const freshApplied = () =>
    appliedOn({
      files: fakeWorld(FAKE_START).files,
      under: "/tend/applied",
      report,
      machine: devbox,
    });

  const servedBench = async () => {
    const clock = manualClock(FAKE_START);
    const credential = mintLinkCredential({ random: seededRandom(9n) });
    const pipe = fakePipe();
    const life = new AbortController();
    const heard: Heard[] = [];
    void serveLink(
      pipe.serve(devbox),
      home,
      credential,
      farServed(
        {},
        verbsHeard(devbox, heard),
        async function* () {},
        () => [],
        freshApplied(),
        {
          machine: devbox,
          at: () => LISTS_NOTHING,
          caughtUp: async () => true,
        },
      ),
      { clock },
      report,
      life.signal,
    );
    const near = link(devbox, pipe, credential, { clock }, report, life.signal);
    const hosts: Readonly<Record<string, Host>> = {
      [NEAR]: { kind: "here" },
      [FAR]: { kind: "away", machine: devbox },
      [GONE]: { kind: "ended", machine: devbox, name: "builder 4" },
    };
    const routed = route(verbsHeard(home, heard), {
      jobOf: () => null,
      machine: home,
      host: (tendy) => hosts[tendy] ?? { kind: "here" },
      keeps: () => null,
      root: () => null,
      link: (machine) => (machine === devbox ? near : null),
      linked: () => [devbox],
      clock,
      ids: seqIds(),
      waits: {
        holds: () => false,
        keep: async () => {
          throw new Error("nothing routed here is kept");
        },
      },
      neverWritten: () => null,
      readAfter: async () => true,
      toolChangesNoneOfIt: () => false,
      keepStarted: async () => {},
      report,
      keptFor: () => null,
      moving: () => null,
      heldHere: async () => null,
      life: new AbortController().signal,
    });
    const handlers = new Map<ProcedureName, Handler>(
      routed.map((handler) => [handler.name, handler]),
    );
    const run = (name: ProcedureName, input: unknown) =>
      handlers.get(name)!.run(input, APP, new AbortController().signal);
    return { heard, pipe, life, run };
  };

  test("a verb on a Tendy here runs here, and one on a Tendy on devbox runs there, both in the person's hand", async () => {
    const b = await servedBench();
    await settle();
    const here = await b.run("tendies.say", {
      tendy: NEAR,
      words: "hi",
      id: "say-692",
      goes: "now",
      files: [],
      pointed: [],
    });
    const there = await b.run("tendies.end", { tendy: FAR, why: "done" });
    const page = await b.run("tendies.transcript", { tendy: FAR, at: null });
    expect([here, there, page]).toEqual([
      { kind: "read", answer: { kind: "done", done: { "tendies.say": home } } },
      {
        kind: "read",
        answer: { kind: "done", done: { "tendies.end": devbox } },
      },
      { kind: "read", answer: { rows: [], older: null, newer: null } },
    ]);
    expect(b.heard.map((one) => [one.on, one.verb, one.by.kind])).toEqual([
      [home, "tendies.say", "person"],
      [devbox, "tendies.end", "person"],
      [devbox, "tendies.transcript", "person"],
    ]);
    b.life.abort();
  });

  test("the whole of a cut text of a Tendy on devbox is read on devbox, and of a Tendy here is read here, in the person's hand", async () => {
    const b = await servedBench();
    await settle();
    const there = await b.run("tendies.whole", {
      tendy: FAR,
      row: 4,
      part: "output",
      from: 0,
    });
    const here = await b.run("tendies.whole", {
      tendy: NEAR,
      row: 4,
      part: "output",
      from: 0,
    });
    expect([there, here]).toEqual([
      { kind: "read", answer: { text: `the rest, on ${devbox}`, next: null } },
      { kind: "read", answer: { text: `the rest, on ${home}`, next: null } },
    ]);
    expect(b.heard.map((one) => [one.on, one.verb, one.by.kind])).toEqual([
      [devbox, "tendies.whole", "person"],
      [home, "tendies.whole", "person"],
    ]);
    b.life.abort();
  });

  test("a rename and a start over of a Tendy on devbox run on devbox, and of a Tendy here run here, in the person's hand", async () => {
    const b = await servedBench();
    await settle();
    const answers = [
      await b.run("tendies.rename", { tendy: FAR, name: "keeper" }),
      await b.run("tendies.startOver", { tendy: FAR }),
      await b.run("tendies.rename", { tendy: NEAR, name: "keeper" }),
      await b.run("tendies.startOver", { tendy: NEAR }),
    ];
    expect(answers).toEqual([
      { kind: "read", answer: done("tendies.rename", devbox) },
      { kind: "read", answer: done("tendies.startOver", devbox) },
      { kind: "read", answer: done("tendies.rename", home) },
      { kind: "read", answer: done("tendies.startOver", home) },
    ]);
    expect(b.heard.map((one) => [one.on, one.verb, one.by.kind])).toEqual([
      [devbox, "tendies.rename", "person"],
      [devbox, "tendies.startOver", "person"],
      [home, "tendies.rename", "person"],
      [home, "tendies.startOver", "person"],
    ]);
    b.life.abort();
  });

  test("a change of role and a new parent of a Tendy on devbox run on devbox, and of a Tendy here run here, in the person's hand; of one that ended on devbox they answer gone in the answer", async () => {
    const b = await servedBench();
    await settle();
    const fixer = RoleId.spelled("fixer");
    const answers = [
      await b.run("tendies.takeRole", { tendy: FAR, role: fixer }),
      await b.run("tendies.move", {
        tendy: FAR,
        parent: NEAR,
        why: "the work moves near",
      }),
      await b.run("tendies.takeRole", { tendy: NEAR, role: fixer }),
      await b.run("tendies.move", {
        tendy: NEAR,
        parent: FAR,
        why: "the work moves far",
      }),
      await b.run("tendies.takeRole", { tendy: GONE, role: fixer }),
      await b.run("tendies.move", {
        tendy: GONE,
        parent: NEAR,
        why: "the work moves near",
      }),
    ];
    const gone = {
      kind: "read",
      answer: {
        kind: "refused",
        refusal: {
          kind: { kind: "gone" },
          why: "builder 4 has ended on devbox",
        },
      },
    } as const;
    expect(answers).toEqual([
      { kind: "read", answer: done("tendies.takeRole", devbox) },
      { kind: "read", answer: done("tendies.move", devbox) },
      { kind: "read", answer: done("tendies.takeRole", home) },
      { kind: "read", answer: done("tendies.move", home) },
      gone,
      gone,
    ]);
    expect(b.heard.map((one) => [one.on, one.verb, one.by.kind])).toEqual([
      [devbox, "tendies.takeRole", "person"],
      [devbox, "tendies.move", "person"],
      [home, "tendies.takeRole", "person"],
      [home, "tendies.move", "person"],
    ]);
    b.life.abort();
  });

  test("a rename and a start over of a Tendy that ended on devbox answer gone in the answer, and one devbox cannot be reached for answers the machine refusal", async () => {
    const b = await servedBench();
    const gone = [
      await b.run("tendies.rename", { tendy: GONE, name: "keeper" }),
      await b.run("tendies.startOver", { tendy: GONE }),
    ];
    b.pipe.cut(devbox);
    b.pipe.refuse(devbox, { kind: "unreachable" });
    await settle();
    const cut = await b.run("tendies.startOver", { tendy: FAR });
    expect(gone).toEqual([
      {
        kind: "read",
        answer: {
          kind: "refused",
          refusal: {
            kind: { kind: "gone" },
            why: "builder 4 has ended on devbox",
          },
        },
      },
      {
        kind: "read",
        answer: {
          kind: "refused",
          refusal: {
            kind: { kind: "gone" },
            why: "builder 4 has ended on devbox",
          },
        },
      },
    ]);
    expect(
      cut.kind === "read" && (cut.answer as Answer).kind === "refused"
        ? (cut.answer as Extract<Answer, { kind: "refused" }>).refusal.why
        : cut,
    ).toBe("the link to devbox is down, so it got no answer");
    b.life.abort();
  });

  test("a refusal devbox answers in an error frame comes back as one", async () => {
    const b = await servedBench();
    await settle();
    expect(await b.run("tendies.hosting", { tendy: FAR })).toEqual({
      kind: "refused",
      error: "unknown",
      why: "no such Tendy on devbox",
    });
    b.life.abort();
  });

  test("everything the conversation of a Tendy that ended on devbox asks is answered by devbox", async () => {
    const b = await servedBench();
    await settle();
    const asked = [
      ["tendies.transcript", { tendy: GONE, at: null }],
      ["tendies.above", { tendy: GONE, at: null }],
      ["tendies.find", { tendy: GONE, words: "beans" }],
      ["tendies.whole", { tendy: GONE, row: 4, part: "output", from: 0 }],
      ["tendies.restore", { tendy: GONE }],
      ["tendies.forget", { tendy: GONE }],
    ] as const;
    const answers = [];
    for (const [name, input] of asked)
      answers.push([name, (await b.run(name, input)).kind]);
    expect(answers).toEqual(asked.map(([name]) => [name, "read"]));
    expect(b.heard.map((one) => [one.on, one.verb])).toEqual(
      asked.map(([name]) => [devbox, name]),
    );
    b.life.abort();
  });

  test("a Tendy that ended on devbox reads gone without asking devbox", async () => {
    const b = await servedBench();
    const said = await b.run("tendies.say", {
      tendy: GONE,
      words: "hi",
      id: "say-772",
      goes: "now",
      files: [],
      pointed: [],
    });
    const state = await b.run("tendies.state", { tendy: GONE });
    expect([said, state, b.heard]).toEqual([
      {
        kind: "read",
        answer: {
          kind: "refused",
          refusal: {
            kind: { kind: "gone" },
            why: "builder 4 has ended on devbox",
          },
        },
      },
      { kind: "refused", error: "gone", why: "builder 4 has ended on devbox" },
      [],
    ]);
    b.life.abort();
  });

  test("a verb that is never kept and cannot reach devbox answers the machine refusal, naming devbox and the procedure", async () => {
    const b = await servedBench();
    b.pipe.cut(devbox);
    b.pipe.refuse(devbox, { kind: "unreachable" });
    await settle();
    const said = await b.run("tendies.startOver", { tendy: FAR });
    const fault =
      said.kind === "read" && (said.answer as Answer).kind === "refused"
        ? (said.answer as Extract<Answer, { kind: "refused" }>).refusal
        : null;
    expect([fault?.kind, fault?.why]).toEqual([
      {
        kind: "machine",
        fault: {
          id: devbox,
          procedure: "tendies.startOver",
          reason: { kind: "unreachable" },
          waited: 0,
        },
      },
      "the link to devbox is down, so it got no answer",
    ]);
    b.life.abort();
  });

  test("a read that cannot reach devbox says so in its error frame, as a machine that is down and not a Tendy that is unknown", async () => {
    const b = await servedBench();
    b.pipe.cut(devbox);
    b.pipe.refuse(devbox, { kind: "unreachable" });
    await settle();
    expect(await b.run("tendies.hosting", { tendy: FAR })).toEqual({
      kind: "refused",
      error: "machine",
      why: "the link to devbox is down, so it got no answer",
    });
    b.life.abort();
  });

  test("what the far side's socket does not serve, here a garden's settings, is refused over the link, and no verb hears it", async () => {
    const heard: Heard[] = [];
    const served = farServed(
      {},
      verbsHeard(devbox, heard),
      async function* () {},
      () => [],
      freshApplied(),
      { machine: devbox, at: () => LISTS_NOTHING, caughtUp: async () => true },
    );
    const answers = await Promise.all([
      served.call(
        "c-3",
        { kind: "person" },
        "tendies.settings",
        { tendy: FAR },
        new AbortController().signal,
        home,
        LISTS_NOTHING,
      ),
      served.call(
        "c-4",
        { kind: "person" },
        "settings.write",
        { tendy: FAR, id: "gate.safety", path: [], value: "yolo" },
        new AbortController().signal,
        home,
        LISTS_NOTHING,
      ),
    ]);
    expect([
      answers.map(
        (answer) =>
          answer.kind === "failed" &&
          answer.why.startsWith("this machine serves no "),
      ),
      heard,
    ]).toEqual([[true, true], []]);
  });

  test("an input a verb does not read is refused naming the verb", async () => {
    const served = farServed(
      {},
      verbsHeard(devbox, []),
      async function* () {},
      () => [],
      freshApplied(),
      { machine: devbox, at: () => LISTS_NOTHING, caughtUp: async () => true },
    );
    const answer = await served.call(
      "c-5",
      { kind: "person" },
      "tendies.say",
      { tendy: 3 },
      new AbortController().signal,
      home,
      LISTS_NOTHING,
    );
    expect(
      answer.kind === "failed"
        ? answer.why.startsWith(
            "tendies.say was sent something it does not read",
          )
        : answer,
    ).toBe(true);
  });
});

describe("a read of this machine's own settings waits on no other machine", () => {
  test("with devbox linked and never answering, settings.listHere answers at once from here while a call about devbox's Tendy still waits", async () => {
    const clock = manualClock(FAKE_START);
    const credential = mintLinkCredential({ random: seededRandom(11n) });
    const pipe = fakePipe();
    const life = new AbortController();
    const sent: string[] = [];
    const silent: Served = {
      call: (_id, _by, name) => {
        sent.push(name);
        return new Promise(() => {});
      },
      frames: async function* () {},
      listedAt: () => LISTS_NOTHING,
    };
    void serveLink(
      pipe.serve(devbox),
      home,
      credential,
      silent,
      { clock },
      report,
      life.signal,
    );
    const near = link(devbox, pipe, credential, { clock }, report, life.signal);
    const handlers = route(
      [
        reading("settings.listHere", "app", async () => ({
          kind: "read",
          answer: [],
        })),
        reading("tendies.state", "app", async () => ({
          kind: "read",
          answer: { kind: "idle" } as const,
        })),
      ],
      {
        jobOf: () => null,
        machine: home,
        host: (tendy) => HOSTS[tendy]!,
        keeps: () => null,
        root: () => HOME_ROOT,
        link: (machine) => (machine === devbox ? near : null),
        linked: () => [devbox],
        clock,
        ids: seqIds(),
        waits: {
          holds: () => false,
          keep: async () => {
            throw new Error("nothing routed here is kept");
          },
        },
        neverWritten: () => null,
        readAfter: async () => true,
        toolChangesNoneOfIt: () => false,
        keepStarted: async () => {},
        report,
        keptFor: () => null,
        moving: () => null,
        heldHere: async () => null,
        life: life.signal,
      },
    );
    await connected(near);
    const run = (name: ProcedureName, input: unknown) =>
      handlers.find((one) => one.name === name)!.run(input, APP, life.signal);
    const turned = (): Promise<string> =>
      new Promise((resolve) => {
        setImmediate(() => resolve("still waiting"));
      });
    const far = Promise.race([run("tendies.state", { tendy: FAR }), turned()]);
    const listed = await Promise.race([run("settings.listHere", {}), turned()]);
    const farNow = await far;
    life.abort();
    expect([listed, farNow, sent]).toEqual([
      { kind: "read", answer: [] },
      "still waiting",
      ["tendies.state"],
    ]);
  });
});

describe("with the link to Home's machine down, what the copy of Home kept here answers", () => {
  test("a read the copy answers is answered from it and never sent; a read it does not answer, and every write, go to the link as before", async () => {
    const w = fakeWorld(FAKE_START);
    const opened = await openWriter(
      w.world,
      "/tend/state",
      "the copy route test",
    );
    if (opened.kind !== "opened") throw new Error(JSON.stringify(opened));
    const pipe = fakePipe();
    pipe.refuse(devbox, { kind: "unreachable" });
    const life = new AbortController();
    const down = link(
      devbox,
      pipe,
      mintLinkCredential({ random: seededRandom(9n) }),
      { clock: w.clock },
      report,
      life.signal,
    );
    const waits = openWaits({
      writer: opened.writer,
      clock: w.clock,
      ids: seqIds(),
      link: () => down,
      started: () => false,
      named: () => "Fern",
      tell: async () => {},
      touched: () => {},
      report,
    });
    const dialing = down.state().kind;
    for (let tick = 0; tick < 30 && down.state().kind !== "down"; tick += 1)
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    const asked: string[] = [];
    const FROM_THE_COPY: Read<unknown> = {
      kind: "read",
      answer: {
        revision: 4,
        body: { kind: "markdown", markdown: "kept here" },
      },
    };
    const handlers = route(
      ["boards.page", "tendies.state", "tendies.say"].map((name) =>
        reading(name as ProcedureName, "app", async () => {
          throw new Error(`${name} ran here`);
        }),
      ),
      {
        jobOf: () => null,
        machine: home,
        host: () => ({ kind: "away", machine: devbox }),
        keeps: () => devbox,
        root: () => HOME_ROOT,
        link: () => down,
        linked: () => [devbox],
        clock: w.clock,
        ids: seqIds(),
        waits,
        neverWritten: () => null,
        readAfter: async () => true,
        toolChangesNoneOfIt: () => false,
        keepStarted: async () => {},
        report,
        keptFor: () => null,
        moving: () => null,
        heldHere: async (name, _input, link) => {
          if (link === "up") return null;
          asked.push(name);
          return name === "boards.page" ? FROM_THE_COPY : null;
        },
        life: new AbortController().signal,
      },
    );
    const run = (name: ProcedureName, input: unknown) =>
      handlers.find((one) => one.name === name)!.run(input, APP, life.signal);
    const page = await run("boards.page", { tendy: HOME_ROOT, page: "notes" });
    const state = await run("tendies.state", { tendy: HOME_ROOT });
    const said = await run("tendies.say", {
      tendy: HOME_ROOT,
      words: "still here",
      goes: "now",
      id: "say-1",
      files: [],
      pointed: [],
    });
    life.abort();
    expect([
      dialing,
      page,
      state.kind === "refused" ? state.error : state.kind,
      said.kind,
    ]).toEqual(["dialing", FROM_THE_COPY, "machine", "waits"]);
    expect(asked).toEqual(["boards.page", "tendies.state"]);
  });
});

describe("what changes something on a linked machine answers once this machine has listed it after the answer", () => {
  const ALL = Object.keys(PROCEDURES) as ProcedureName[];
  const fixture = async (name: string): Promise<Record<string, unknown>> =>
    JSON.parse(
      await Bun.file(
        new URL(
          `../../../../packages/protocol/fixtures/${name}.json`,
          import.meta.url,
        ),
      ).text(),
    ) as Record<string, Record<string, unknown>>;
  const inputs = fixture("procedure-inputs");
  const answers = fixture("procedure-answers");

  const LISTED: Json = {
    live: [],
    archived: [],
    settings: [],
    asks: [],
    answered: [],
    drawn: [],
    pages: [],
    threads: [],
    relayed: null,
    listed: { instance: "i-devbox", revision: 1 },
  };

  const isRefused = (value: unknown): boolean =>
    isRecord(value) && value.kind === "refused";

  const accepting = async (name: ProcedureName): Promise<Json> => {
    const found = [
      (await answers)[name],
      { kind: "done", done: { did: name } },
      { kind: "changed" },
      { kind: "discarded" },
    ].find(
      (one) =>
        !isRefused(one) &&
        decodeWith(PROCEDURES[name].answer as Decoder<unknown>, one).kind ===
          "decoded",
    );
    if (found === undefined)
      throw new Error(`no answer that accepts ${name} is known to this test`);
    return found as Json;
  };

  const inputOf = async (name: ProcedureName): Promise<unknown> => {
    const read = decodeWith(
      PROCEDURES[name].input as Decoder<unknown>,
      (await inputs)[name],
    );
    if (read.kind !== "decoded") throw new Error(`${name}: ${read.why}`);
    return read.value;
  };

  const crosses = async (name: ProcedureName): Promise<boolean> => {
    const to = (PROCEDURES[name].addresses as (input: unknown) => Addressing)(
      await inputOf(name),
    );
    return (
      to.kind === "tendy" ||
      to.kind === "root" ||
      to.kind === "machine" ||
      (to.kind === "kept" && (to.what === "ask" || to.what === "thread"))
    );
  };

  const settle = async (): Promise<void> => {
    for (let tick = 0; tick < 300; tick += 1) await Promise.resolve();
  };

  const listedBench = async () => {
    const clock = manualClock(FAKE_START);
    const credential = mintLinkCredential({ random: seededRandom(9n) });
    const pipe = fakePipe();
    const life = new AbortController();
    const ids = seqIds();
    const ran: string[] = [];
    const kept: string[] = [];
    const told: string[] = [];
    const listing = { begun: 0, held: Promise.resolve() };
    const answer: { read: Read<unknown> | null } = { read: null };
    const late: { until: Promise<void> } = { until: Promise.resolve() };
    void serveLink(
      pipe.serve(devbox),
      home,
      credential,
      {
        call: async (_id, _by, procedure) => {
          const name = socketProcedure(procedure);
          if (name === FAR_LISTED) {
            listing.begun += 1;
            await listing.held;
            return { kind: "answered", value: LISTED };
          }
          if (name === ASKS_FIRST) return { kind: "answered", value: true };
          await late.until;
          ran.push(name);
          return {
            kind: "answered",
            value: (answer.read ?? {
              kind: "read",
              answer: await accepting(name as ProcedureName),
            }) as Json,
          };
        },
        frames: async function* () {},
        listedAt: () => LISTS_NOTHING,
      },
      { clock },
      report,
      life.signal,
    );
    const near = link(devbox, pipe, credential, { clock }, report, life.signal);
    const opened = await openWriter(
      fakeWorld(FAKE_START).world,
      "/tend/state",
      "the route test",
    );
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const far = listings({
      writer: opened.writer,
      clock,
      ids,
      report,
      touched: () => {},
      drawing: () => 0,
      stopping: life.signal,
      holdsRoot: () => false,
      answersFor: () => false,
    });
    const options: RouteOptions = {
      jobOf: () => null,
      machine: "here" as MachineId,
      host: () => ({ kind: "away", machine: devbox }),
      keeps: () => devbox,
      root: () => FAR,
      link: () => near,
      linked: () => [devbox],
      clock,
      ids,
      waits: {
        holds: () => false,
        keep: async (call) => {
          kept.push(call.procedure);
          return { kind: "kept" };
        },
      },
      neverWritten: () => null,
      readAfter: (_machine, signal) => far.readAfter(devbox, signal),
      toolChangesNoneOfIt: (call) => call === "shelf.count",
      keepStarted: async () => {},
      report: (what) => told.push(what),
      keptFor: () => null,
      moving: () => null,
      heldHere: async () => null,
      life: life.signal,
    };
    const handlers = route(
      ALL.map((name) =>
        reading(name, "app", async () => {
          throw new Error(`${name} ran here`);
        }),
      ),
      options,
    );
    far.follow(devbox, near, life.signal);
    await connected(near);
    await settle();
    const listedFirst = listing.begun;
    const holdListing = (): (() => void) => {
      const held = Promise.withResolvers<void>();
      listing.held = held.promise;
      return held.resolve;
    };
    const asked = (name: ProcedureName, input: unknown) => {
      const seen: { read: Read<unknown> | null } = { read: null };
      const call = handlers
        .find((one) => one.name === name)!
        .run(input, APP, life.signal)
        .then((read) => {
          seen.read = read;
        });
      return { seen, call };
    };
    return {
      clock,
      pipe,
      life,
      ran,
      kept,
      told,
      answer,
      late,
      holdListing,
      asked,
      listingsBegun: () => listing.begun - listedFirst,
    };
  };

  const RENAME = { tendy: FAR, name: "Shelf Lead" };

  test("every procedure that crosses waits for that listing, but for one that only reads and one whose change the next call does not read", async () => {
    const seen: (readonly [string, string, string])[] = [];
    const wanted: (readonly [string, string, string])[] = [];
    for (const name of ALL) {
      if (!(await crosses(name))) continue;
      const b = await listedBench();
      const letGo = b.holdListing();
      const { seen: got, call } = b.asked(name, await inputOf(name));
      await settle();
      const held = got.read === null ? "waits" : "answered";
      letGo();
      await call;
      b.life.abort();
      expect([name, b.ran, b.told]).toEqual([name, [name], []]);
      seen.push([name, held, (got.read as Read<unknown> | null)?.kind ?? ""]);
      const { changes } = PROCEDURES[name];
      wanted.push([
        name,
        changes === "nothing" || changes === "nothingTheNextCallReads"
          ? "answered"
          : "waits",
        "read",
      ]);
    }
    expect(seen).toEqual(wanted);
    expect(seen.filter(([, held]) => held === "waits").length).toBeGreaterThan(
      20,
    );
  });

  test("words to a Tendy and a stop are answered while a listing is held back, and neither asks for one", async () => {
    for (const name of ["tendies.say", "tendies.stop"] as const) {
      const b = await listedBench();
      b.holdListing();
      const { seen } = b.asked(name, await inputOf(name));
      await settle();
      b.life.abort();
      expect([name, seen.read, b.listingsBegun()]).toEqual([
        name,
        { kind: "read", answer: await accepting(name) },
        0,
      ]);
    }
  });

  test("a toolkit's tool run there waits only when the tool changes something", async () => {
    const outcomes: string[] = [];
    for (const call of ["shelf.count", "shelf.put"]) {
      const b = await listedBench();
      const letGo = b.holdListing();
      const { seen, call: running } = b.asked("tools.run", {
        machine: devbox,
        within: "shelf",
        call,
        input: {},
      });
      await settle();
      outcomes.push(`${call} ${seen.read === null ? "waits" : "answered"}`);
      letGo();
      await running;
      b.life.abort();
    }
    expect(outcomes).toEqual(["shelf.count answered", "shelf.put waits"]);
  });

  test("a refusal changed nothing, so it is answered at once in every shape a refusal comes in", async () => {
    const why = "nothing on the shelf has that name";
    const refusals: readonly (readonly [ProcedureName, Read<unknown>])[] = [
      ["tendies.rename", { kind: "read", answer: refused("invalid", why) }],
      [
        "boards.lock",
        { kind: "read", answer: { kind: "refused", reasons: [why] } },
      ],
      ["asks.dismiss", { kind: "refused", error: "gone", why }],
    ];
    for (const [name, refusal] of refusals) {
      const b = await listedBench();
      b.holdListing();
      b.answer.read = refusal;
      const { seen } = b.asked(name, await inputOf(name));
      await settle();
      b.life.abort();
      expect([name, seen.read, b.listingsBegun()]).toEqual([name, refusal, 0]);
    }
  });

  test("ten writes at once share two listings, and ten more answered while one is read share the one after it", async () => {
    const b = await listedBench();
    const writes = (count: number) =>
      Array.from({ length: count }, () => b.asked("tendies.rename", RENAME));
    await Promise.all(writes(10).map(({ call }) => call));
    const atOnce = b.listingsBegun();
    const letGo = b.holdListing();
    const first = b.asked("tendies.rename", RENAME);
    await settle();
    const during = writes(10);
    await settle();
    const whileHeld = b.listingsBegun() - atOnce;
    letGo();
    await Promise.all([first, ...during].map(({ call }) => call));
    const after = b.listingsBegun() - atOnce;
    b.life.abort();
    expect([atOnce, whileHeld, after]).toEqual([2, 1, 2]);
  });

  test("with no listing landed in ten seconds, a write that took fourteen to be answered still says what was done, is not kept to be sent again, and the log says the list may be behind", async () => {
    const b = await listedBench();
    b.holdListing();
    const slow = Promise.withResolvers<void>();
    b.late.until = slow.promise;
    const { seen, call } = b.asked("tendies.rename", RENAME);
    await settle();
    b.clock.advance(FAR_READ_MS - 1_000);
    await settle();
    slow.resolve();
    await settle();
    b.clock.advance(LISTED_WAIT_MS - 1);
    await settle();
    const before = seen.read;
    b.clock.advance(1);
    await call;
    b.life.abort();
    expect([before, seen.read, b.kept, b.told]).toEqual([
      null,
      { kind: "read", answer: await accepting("tendies.rename") },
      [],
      [
        "devbox answered tendies.rename, and what is shown of devbox here may be from before it",
      ],
    ]);
  });

  test("with the link cut while the listing is waited for, the write still says what was done", async () => {
    const b = await listedBench();
    b.holdListing();
    const { seen, call } = b.asked("tendies.rename", RENAME);
    await settle();
    b.pipe.refuse(devbox, { kind: "unreachable" });
    b.pipe.cut(devbox);
    await settle();
    b.clock.advance(LISTED_WAIT_MS);
    await call;
    b.life.abort();
    expect([seen.read, b.kept, b.told.length]).toEqual([
      { kind: "read", answer: await accepting("tendies.rename") },
      [],
      1,
    ]);
  });
});

import { afterEach, describe, expect, test } from "bun:test";

import { TEND_HAND, type Hand } from "../../../../packages/protocol/src/answer";
import { BuildId } from "../../../../packages/protocol/src/health";
import { TendyId } from "../../../../packages/protocol/src/ids";
import {
  at,
  CallId,
  decodeWith,
  flag,
  JobId,
  json,
  list,
  nullable,
  PROCEDURES,
  ProgramName,
  SayId,
  SettingId,
  struct,
  text,
  union,
  whole,
  type Decoder,
  type Json,
  tendJobListed,
  PageId,
} from "../../../../packages/protocol/src/index";
import { FAR_LISTED, READS } from "./listings";
import { FAR_LIVE } from "./said-rows";
import { peerRows } from "./settings-rows";
import {
  FAKE_START,
  fakeWorld,
  seededRandom,
  type MemFiles,
} from "../../../../packages/world/src/fake";
import { stampOf, type MachineId } from "../../../../packages/world/src/index";
import {
  handedLinkCredential,
  mintLinkCredential,
  type Answer,
  type ListedAt,
} from "../link/index";
import { procedure, reading, type Caller, type Handler } from "../serve/index";
import { pulse } from "../serve/pulse";
import { done, refused } from "../../../../packages/tend/src/answers";
import { appliedOn, REMEMBERED, type Applied } from "./applied";
import {
  farServed,
  onceStarted,
  serveFar,
  ticksOf,
  type ListedHere,
  type Procedure,
} from "./far";
import { forPeers } from "./route";

const devbox = "devbox" as MachineId;
const home = "local" as MachineId;
const SOCKET = "/far/.tend/link.sock";
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const reported: string[] = [];
const report = (what: string): void => {
  reported.push(what);
};

afterEach(() => {
  expect(reported).toEqual([]);
  reported.length = 0;
});

const heard: { readonly by: Hand; readonly input: Json }[] = [];

const procedures: Readonly<Record<string, Procedure>> = {
  "tendies.list": async (by, input) => {
    heard.push({ by, input });
    return { kind: "answered", value: ["t-ash"] };
  },
};

const noFrames = async function* () {};

const ASH = TendyId.spelled("t-ash");
const BIRCH = TendyId.spelled("t-birch");

const ran: {
  readonly name: string;
  readonly as: Caller;
  readonly input: unknown;
}[] = [];

const socket: readonly Handler[] = [
  reading("tendies.state", "app", async (input, as) => {
    ran.push({ name: "tendies.state", as, input });
    return { kind: "read", answer: { kind: "idle" } } as const;
  }),
  reading("tendies.end", "runtime", async (input, as) => {
    ran.push({ name: "tendies.end", as, input });
    return { kind: "read", answer: done("ended", input.tendy) };
  }),
  reading("tendies.told", "runtime", async (input, as) => {
    ran.push({ name: "tendies.told", as, input });
    return {
      kind: "read",
      answer: {
        kind: "told" as const,
        told: { brief: null, said: [], pressed: [] },
      },
    };
  }),
  procedure("boards.press", "app", async (input, as) => {
    ran.push({ name: "boards.press", as, input });
    return done("pressed", input.tool);
  }),
  procedure("gardens.press", "app", async (input, as) => {
    ran.push({ name: "gardens.press", as, input });
    return done("told", input.tendy);
  }),
  procedure("boards.tell", "app", async (input, as) => {
    ran.push({ name: "boards.tell", as, input });
    return done("sent", input.region);
  }),
  reading("tools.call", "tendy", async (input, as) => {
    ran.push({ name: "tools.call", as, input });
    return { kind: "read", answer: done("called", "here") };
  }),
];

const nobodyClaims = (): readonly MachineId[] => [];

const LISTED: ListedAt = { instance: "i-local", revision: 3 };

const CAUGHT_UP: ListedHere = {
  machine: devbox,
  at: () => LISTED,
  caughtUp: async () => true,
};

const UNDER = "/tend/applied";

const freshApplied = (): Applied =>
  appliedOn({
    files: fakeWorld(FAKE_START).files,
    under: UNDER,
    report,
    machine: devbox,
  });

const served = (runsOn: (tendy: TendyId) => readonly MachineId[]) =>
  farServed(procedures, socket, noFrames, runsOn, freshApplied(), CAUGHT_UP);

const call = (by: Hand, name: string, input: Json) =>
  served(nobodyClaims).call(
    "c-1",
    by,
    name,
    input,
    new AbortController().signal,
    home,
    LISTED,
  );

describe("what a daemon that is not Home serves over its link", () => {
  test("a call names its procedure, the hand it is made in and its input, and is answered by the function handed for it", async () => {
    heard.length = 0;
    const by: Hand = { kind: "tend" };
    expect(await call(by, "tendies.list", { garden: "home" })).toEqual({
      kind: "answered",
      value: ["t-ash"],
    });
    expect(heard).toEqual([{ by, input: { garden: "home" } }]);
  });

  test("a call of its own hears the hand its frame states: the person's, a Tendy's or Tend's", async () => {
    heard.length = 0;
    await call({ kind: "person" }, "tendies.list", null);
    await call({ kind: "tendy", tendy: ASH }, "tendies.list", null);
    await call({ kind: "tend" }, "tendies.list", null);
    expect(heard.map((one) => one.by)).toEqual([
      { kind: "person" },
      { kind: "tendy", tendy: ASH },
      { kind: "tend" },
    ]);
  });

  test("an unknown procedure is refused naming it", async () => {
    expect(await call({ kind: "person" }, "tendies.burn", null)).toEqual({
      kind: "failed",
      why: "this machine serves no tendies.burn over its link: it serves tendies.list and its socket's own procedures",
    });
  });
});

describe("a procedure forwarded over the link", () => {
  test("is answered at the door its hand names: the person's at the app's, a Tendy's and Tend's at the runtime's, in that hand", async () => {
    ran.length = 0;
    expect(
      await call({ kind: "person" }, "tendies.state", { tendy: "t-ash" }),
    ).toEqual({
      kind: "answered",
      value: { kind: "read", answer: { kind: "idle" } },
    });
    expect(
      await call({ kind: "tendy", tendy: BIRCH }, "tendies.end", {
        tendy: "t-ash",
        why: "done",
      }),
    ).toEqual({
      kind: "answered",
      value: {
        kind: "read",
        answer: { kind: "done", done: { ended: "t-ash" } },
      },
    });
    expect(
      await call({ kind: "tend" }, "tendies.told", { tendy: "t-ash" }),
    ).toEqual({
      kind: "answered",
      value: {
        kind: "read",
        answer: { kind: "told", told: { brief: null, said: [], pressed: [] } },
      },
    });
    expect(ran).toEqual([
      {
        name: "tendies.state",
        as: {
          kind: "app",
          made: { kind: "asked" },
          claim: null,
          from: { machine: home },
        },
        input: { tendy: ASH },
      },
      {
        name: "tendies.end",
        as: {
          kind: "runtime",
          hand: { kind: "tendy", tendy: BIRCH },
          made: { kind: "asked" },
          claim: null,
          from: { machine: home },
        },
        input: { tendy: ASH, why: "done" },
      },
      {
        name: "tendies.told",
        as: {
          kind: "runtime",
          hand: { kind: "tend" },
          made: { kind: "asked" },
          claim: null,
          from: { machine: home },
        },
        input: { tendy: ASH },
      },
    ]);
  });

  test("a Tendy's hand is refused when that Tendy is hosted here or listed by any machine other than the sender, in words naming it and where it runs; listed by the sender alone or by nobody, it is believed", async () => {
    ran.length = 0;
    const vm = "vm" as MachineId;
    const end = (runsOn: readonly MachineId[]) =>
      served((tendy) => (tendy === BIRCH ? runsOn : [])).call(
        "c-1",
        { kind: "tendy", tendy: BIRCH },
        "tendies.end",
        { tendy: "t-ash", why: "done" },
        new AbortController().signal,
        home,
        LISTED,
      );
    const answers = [
      await end([devbox]),
      await end([vm]),
      await end([home, vm]),
      await end([home]),
      await end([]),
    ];
    expect(answers.map((one) => one.kind)).toEqual([
      "failed",
      "failed",
      "failed",
      "answered",
      "answered",
    ]);
    expect(answers.slice(0, 3)).toEqual([
      {
        kind: "failed",
        why: "local spoke in the hand of t-birch, which runs on devbox: a Tendy's hand is believed only from the machine that hosts it",
      },
      {
        kind: "failed",
        why: "local spoke in the hand of t-birch, which runs on vm: a Tendy's hand is believed only from the machine that hosts it",
      },
      {
        kind: "failed",
        why: "local spoke in the hand of t-birch, which runs on vm: a Tendy's hand is believed only from the machine that hosts it",
      },
    ]);
    expect(ran.map((one) => one.as)).toEqual([
      {
        kind: "runtime",
        hand: { kind: "tendy", tendy: BIRCH },
        made: { kind: "asked" },
        claim: null,
        from: { machine: home },
      },
      {
        kind: "runtime",
        hand: { kind: "tendy", tendy: BIRCH },
        made: { kind: "asked" },
        claim: null,
        from: { machine: home },
      },
    ]);
  });

  test("a press in the person's hand is believed only as the relay of a window's call, from the machine the window sits at; from any other machine it is refused in words and nothing runs", async () => {
    ran.length = 0;
    const press = {
      board: { kind: "tendy", tendy: "t-ash" },
      region: "canvas",
      at: 0,
      label: "Tell it",
      tool: "notes.send",
      input: {},
    };
    const from = (sender: MachineId) =>
      served(nobodyClaims).call(
        "c-1",
        { kind: "person" },
        "boards.press",
        press,
        new AbortController().signal,
        sender,
        LISTED,
      );
    expect([await from(devbox), await from(home)]).toEqual([
      {
        kind: "failed",
        why: "this is done in Tend on the computer you sit at, so nothing was done",
      },
      {
        kind: "answered",
        value: { kind: "read", answer: done("pressed", "notes.send") },
      },
    ]);
    expect(ran.map((one) => [one.name, one.as])).toEqual([
      [
        "boards.press",
        {
          kind: "app",
          made: { kind: "asked" },
          claim: null,
          from: { machine: home },
        },
      ],
    ]);
  });

  test("a press on a garden's description in the person's hand is believed only as the relay of a window's call, like a press on a board: from any other machine nothing is told", async () => {
    ran.length = 0;
    const press = {
      tendy: "t-ash",
      word: "Ship it",
      what: "Ship the kitchen now.",
      done: { kind: "pressed" },
    };
    const from = (sender: MachineId) =>
      served(nobodyClaims).call(
        "c-1",
        { kind: "person" },
        "gardens.press",
        press,
        new AbortController().signal,
        sender,
        LISTED,
      );
    expect([await from(devbox), await from(home)]).toEqual([
      {
        kind: "failed",
        why: "this is done in Tend on the computer you sit at, or on a phone paired with it, so nothing was done",
      },
      {
        kind: "answered",
        value: { kind: "read", answer: done("told", "t-ash") },
      },
    ]);
    expect(ran.map((one) => [one.name, one.as])).toEqual([
      [
        "gardens.press",
        {
          kind: "app",
          made: { kind: "asked" },
          claim: null,
          from: { machine: home },
        },
      ],
    ]);
  });

  test("a page's words in the person's hand are believed only as the relay of a window's call, like a press: from any other machine nothing is sent", async () => {
    ran.length = 0;
    const tell = {
      board: { kind: "tendy", tendy: "t-ash" },
      region: "canvas",
      words: "picked the second",
    };
    const from = (sender: MachineId) =>
      served(nobodyClaims).call(
        "c-1",
        { kind: "person" },
        "boards.tell",
        tell,
        new AbortController().signal,
        sender,
        LISTED,
      );
    expect([await from(devbox), await from(home)]).toEqual([
      {
        kind: "failed",
        why: "this is done in Tend on the computer you sit at, so nothing was done",
      },
      {
        kind: "answered",
        value: { kind: "read", answer: done("sent", "canvas") },
      },
    ]);
    expect(ran.map((one) => [one.name, one.as])).toEqual([
      [
        "boards.tell",
        {
          kind: "app",
          made: { kind: "asked" },
          claim: null,
          from: { machine: home },
        },
      ],
    ]);
  });

  test("one this daemon does not serve, as an older machine may still ask, is refused in words, and nothing runs", async () => {
    ran.length = 0;
    expect(
      await call({ kind: "person" }, "tendies.landed", { tendy: "t-ash" }),
    ).toEqual({
      kind: "failed",
      why: "this machine serves no tendies.landed over its link: it serves tendies.list and its socket's own procedures",
    });
    expect(ran).toEqual([]);
  });

  test("the person's hand never reaches the runtime's door, a Tendy's or Tend's never the app's, and no hand reaches the door of a Tendy's own program; nothing runs", async () => {
    ran.length = 0;
    expect(
      await call({ kind: "tendy", tendy: ASH }, "tendies.state", {
        tendy: "t-ash",
      }),
    ).toEqual({
      kind: "failed",
      why: "tendies.state is the app's to call, with its own credential",
    });
    expect(
      await call({ kind: "tend" }, "tendies.state", { tendy: "t-ash" }),
    ).toEqual({
      kind: "failed",
      why: "tendies.state is the app's to call, with its own credential",
    });
    expect(
      await call({ kind: "person" }, "tendies.told", { tendy: "t-ash" }),
    ).toEqual({
      kind: "failed",
      why: "tendies.told is the runtime's to call, in a Tendy's hand or Tend's",
    });
    expect(
      await call({ kind: "person" }, "tools.call", {
        call: "shelf.put",
        input: null,
      }),
    ).toEqual({
      kind: "failed",
      why: "tools.call is the Tendy's to call, with its own credential",
    });
    expect(
      await call({ kind: "tendy", tendy: ASH }, "tools.call", {
        call: "shelf.put",
        input: null,
      }),
    ).toEqual({
      kind: "failed",
      why: "tools.call is the Tendy's to call, with its own credential",
    });
    expect(ran).toEqual([]);
  });

  test("an input the procedure does not read is refused naming it, and nothing runs", async () => {
    ran.length = 0;
    const refused = await call({ kind: "person" }, "tendies.state", {
      tendy: "t-ash",
      verbose: true,
    });
    expect(
      refused.kind === "failed" &&
        refused.why.startsWith(
          "tendies.state was sent something it does not read: ",
        ),
    ).toBe(true);
    expect(ran).toEqual([]);
  });
});

describe("who serves far ends", () => {
  test("Home never serves far ends, credential or not", async () => {
    const { world, sockets } = fakeWorld(FAKE_START);
    const life = new AbortController();
    const credential = mintLinkCredential({ random: seededRandom(1n) });
    expect(
      await serveFar(
        {
          machine: home,
          credential,
          socket: SOCKET,
          served: farServed(
            procedures,
            [],
            noFrames,
            nobodyClaims,
            freshApplied(),
            CAUGHT_UP,
          ),
        },
        world,
        report,
        life.signal,
      ),
    ).toEqual({
      kind: "not-serving",
      why: "the machine you sit at serves no far ends: other machines are reached from it, never the other way",
    });
    expect((await sockets.dial(SOCKET)).kind).toBe("unreachable");
  });

  test("a daemon that was handed no credential serves no far ends", async () => {
    const { world, sockets } = fakeWorld(FAKE_START);
    const life = new AbortController();
    expect(
      await serveFar(
        {
          machine: devbox,
          credential: null,
          socket: SOCKET,
          served: farServed(
            procedures,
            [],
            noFrames,
            nobodyClaims,
            freshApplied(),
            CAUGHT_UP,
          ),
        },
        world,
        report,
        life.signal,
      ),
    ).toEqual({
      kind: "not-serving",
      why: "devbox was handed no link credential when it started, so it serves no far ends",
    });
    expect((await sockets.dial(SOCKET)).kind).toBe("unreachable");
  });

  test("a daemon on another machine, handed a credential, serves its link on the socket to a lane that proves it, as the machine you sit at", async () => {
    heard.length = 0;
    const { world, sockets } = fakeWorld(FAKE_START);
    const life = new AbortController();
    const credential = handedLinkCredential("cd".repeat(32));
    if (credential === null) throw new Error("not a credential");
    expect(
      (
        await serveFar(
          {
            machine: devbox,
            credential,
            socket: SOCKET,
            served: farServed(
              procedures,
              [],
              noFrames,
              nobodyClaims,
              freshApplied(),
              CAUGHT_UP,
            ),
          },
          world,
          report,
          life.signal,
        )
      ).kind,
    ).toBe("serving");
    const dialed = await sockets.dial(SOCKET);
    if (dialed.kind !== "dialed") throw new Error(dialed.why);
    const call = JSON.stringify({
      kind: "call",
      id: "c-1",
      procedure: "tendies.list",
      input: null,
      by: { kind: "tend" },
      listed: LISTED,
    });
    await dialed.wire.write(
      encoder.encode(`control\n${credential.line()}\n${call}\n`),
    );
    const reader = dialed.wire.incoming.getReader();
    const answer = await reader.read();
    expect(decoder.decode(answer.value)).toBe(
      `${JSON.stringify({ kind: "answer", id: "c-1", value: ["t-ash"] })}\n`,
    );
    expect(heard).toEqual([{ by: { kind: "tend" }, input: null }]);
    life.abort();
    await Promise.resolve();
    expect((await sockets.dial(SOCKET)).kind).toBe("unreachable");
  });
});

describe("a daemon that is not Home calls Home", () => {
  test("on the lane Home dialled, and is answered there", async () => {
    const { world, sockets } = fakeWorld(FAKE_START);
    const life = new AbortController();
    const credential = handedLinkCredential("ef".repeat(32));
    if (credential === null) throw new Error("not a credential");
    const serving = await serveFar(
      {
        machine: devbox,
        credential,
        socket: SOCKET,
        served: farServed(
          procedures,
          [],
          noFrames,
          nobodyClaims,
          freshApplied(),
          CAUGHT_UP,
        ),
      },
      world,
      report,
      life.signal,
    );
    if (serving.kind !== "serving") throw new Error("not serving");
    const dialed = await sockets.dial(SOCKET);
    if (dialed.kind !== "dialed") throw new Error(dialed.why);
    await dialed.wire.write(encoder.encode(`control\n${credential.line()}\n`));
    const reader = dialed.wire.incoming.getReader();
    const asked = serving.link.request(
      "up-1",
      { kind: "tend" },
      "tendies.told",
      { tendy: "t-near" },
      null,
    );
    const call = JSON.parse(decoder.decode((await reader.read()).value)) as {
      readonly kind: string;
      readonly id: string;
      readonly procedure: string;
      readonly input: Json;
      readonly by: Json;
      readonly listed: Json;
    };
    expect(call).toEqual({
      kind: "call",
      id: "up-1",
      procedure: "tendies.told",
      input: { tendy: "t-near" },
      by: { kind: "tend" },
      listed: LISTED,
    });
    await dialed.wire.write(
      encoder.encode(
        `${JSON.stringify({ kind: "answer", id: call.id, value: "done" })}\n`,
      ),
    );
    expect(await asked).toEqual({ kind: "answered", value: "done" });
    life.abort();
  });
});

describe("the frames a daemon that is not Home serves", () => {
  test("each is a bare tick carrying the pulse of its roster as the revision, from the revision asked for on", async () => {
    const moved = pulse();
    moved.touch();
    const stop = new AbortController();
    const frames = ticksOf(moved)(0, stop.signal)[Symbol.asyncIterator]();
    const first = await frames.next();
    moved.touch();
    moved.touch();
    const second = await frames.next();
    const later = ticksOf(moved)(3, stop.signal)[Symbol.asyncIterator]().next();
    moved.touch();
    const third = await later;
    stop.abort();
    expect([
      first.value,
      second.value,
      third.value,
      (await frames.next()).done,
    ]).toEqual([
      { revision: 1, body: null },
      { revision: 3, body: null },
      { revision: 4, body: null },
      true,
    ]);
  });
});

describe("a daemon still starting", () => {
  test("lets only a call it runs once by its id be judged again under it, so a second copy of any other that comes late is never run", async () => {
    const early = onceStarted(
      farServed(
        procedures,
        socket,
        noFrames,
        nobodyClaims,
        freshApplied(),
        CAUGHT_UP,
      ),
      () => false,
      {},
    );
    const kinds = await Promise.all(
      ["tendies.say", "mail.deliver", "tools.run", "tendies.start"].map(
        async (name) =>
          (
            await early.call(
              `c-${name}`,
              { kind: "person" },
              name,
              {},
              new AbortController().signal,
              home,
              LISTED,
            )
          ).kind,
      ),
    );
    expect(kinds).toEqual(["notRun", "notRun", "failed", "failed"]);
  });

  test("refuses every call over its link in words, its own procedures and its socket's, and runs none; once started it answers them", async () => {
    heard.length = 0;
    ran.length = 0;
    let started = false;
    const served = onceStarted(
      farServed(
        procedures,
        socket,
        noFrames,
        nobodyClaims,
        freshApplied(),
        CAUGHT_UP,
      ),
      () => started,
      {},
    );
    const signal = new AbortController().signal;
    const early = [
      await served.call(
        "c-1",
        { kind: "person" },
        "tendies.list",
        null,
        signal,
        home,
        LISTED,
      ),
      await served.call(
        "c-2",
        { kind: "person" },
        "tendies.state",
        { tendy: "t-ash" },
        signal,
        home,
        LISTED,
      ),
    ];
    const ranEarly = [heard.length, ran.length];
    started = true;
    const later = await served.call(
      "c-2",
      { kind: "person" },
      "tendies.state",
      { tendy: "t-ash" },
      signal,
      home,
      LISTED,
    );
    expect([early, ranEarly]).toEqual([
      [
        {
          kind: "failed",
          why: "tendies.list did not run: this machine's daemon has not finished starting, so it does not answer this over its link yet",
        },
        {
          kind: "failed",
          why: "tendies.state did not run: this machine's daemon has not finished starting, so it does not answer this over its link yet",
        },
      ],
      [0, 0],
    ]);
    expect(later).toEqual({
      kind: "answered",
      value: { kind: "read", answer: { kind: "idle" } },
    });
  });
});

describe("a call whose entry says kept is applied once per id from each sending machine", () => {
  const vm = "vm" as MachineId;
  const letter = (body: string): Json => ({
    to: ASH,
    from: "Tend",
    body,
    key: null,
    about: { kind: "nothing" },
  });
  const GONE = refused("gone", "t-ash has ended");

  type Kept = {
    readonly files: MemFiles;
    readonly delivered: string[];
    readonly held: (() => void)[];
    holding: boolean;
    served(): ReturnType<typeof farServed>;
    restart(): void;
  };

  const kept = (): Kept => {
    const { files } = fakeWorld(FAKE_START);
    const delivered: string[] = [];
    const held: (() => void)[] = [];
    const mailing: Handler = reading(
      "mail.deliver",
      "runtime",
      async (input) => {
        if (k.holding)
          await new Promise<void>((resolve) => {
            held.push(resolve);
          });
        delivered.push(input.body);
        return {
          kind: "read",
          answer:
            input.body === "refuse me"
              ? GONE
              : done("mailed", `${input.body} ${delivered.length}`),
        };
      },
    );
    let applied = appliedOn({ files, under: UNDER, report, machine: devbox });
    let made = farServed(
      procedures,
      [...socket, mailing],
      noFrames,
      nobodyClaims,
      applied,
      CAUGHT_UP,
    );
    const k: Kept = {
      files,
      delivered,
      held,
      holding: false,
      served: () => made,
      restart: () => {
        applied = appliedOn({ files, under: UNDER, report, machine: devbox });
        made = farServed(
          procedures,
          [...socket, mailing],
          noFrames,
          nobodyClaims,
          applied,
          CAUGHT_UP,
        );
      },
    };
    return k;
  };

  const deliver = (k: Kept, id: string, body: string, from: MachineId) =>
    k
      .served()
      .call(
        id,
        TEND_HAND,
        "mail.deliver",
        letter(body),
        new AbortController().signal,
        from,
        LISTED,
      );

  const mailed = (words: string): Answer => ({
    kind: "answered",
    value: { kind: "read", answer: done("mailed", words) },
  });

  test("an id seen again is answered what it was answered the first time, and nothing runs", async () => {
    const k = kept();
    const answers = [
      await deliver(k, "c-1", "hello", home),
      await deliver(k, "c-1", "hello", home),
      await deliver(k, "c-2", "hello", home),
    ];
    expect([answers, k.delivered]).toEqual([
      [mailed("hello 1"), mailed("hello 1"), mailed("hello 2")],
      ["hello", "hello"],
    ]);
  });

  test("a refusal is an answer and is remembered like one", async () => {
    const k = kept();
    const answers = [
      await deliver(k, "c-1", "refuse me", home),
      await deliver(k, "c-1", "refuse me", home),
    ];
    const gone: Answer = {
      kind: "answered",
      value: { kind: "read", answer: GONE },
    };
    expect([answers, k.delivered]).toEqual([[gone, gone], ["refuse me"]]);
  });

  test("a second arrival while the first runs is joined, not run beside it", async () => {
    const k = kept();
    k.holding = true;
    const first = deliver(k, "c-1", "once", home);
    const second = deliver(k, "c-1", "once", home);
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    k.held.splice(0).forEach((release) => release());
    expect([await first, await second, k.delivered]).toEqual([
      mailed("once 1"),
      mailed("once 1"),
      ["once"],
    ]);
  });

  test("a procedure whose entry says refused runs each time it arrives, under one id", async () => {
    const k = kept();
    ran.length = 0;
    const state = () =>
      k
        .served()
        .call(
          "c-1",
          { kind: "person" },
          "tendies.state",
          { tendy: "t-ash" },
          new AbortController().signal,
          home,
          LISTED,
        );
    await state();
    await state();
    expect(ran.map((one) => one.name)).toEqual([
      "tendies.state",
      "tendies.state",
    ]);
  });

  test("a call that fails before it runs is not remembered: asked again under its id, it is judged again", async () => {
    const k = kept();
    let started = false;
    const early = onceStarted(k.served(), () => started, {});
    const signal = new AbortController().signal;
    const unread = await k
      .served()
      .call(
        "c-1",
        TEND_HAND,
        "mail.deliver",
        { to: ASH, body: "hello" },
        signal,
        home,
        LISTED,
      );
    const notStarted = await early.call(
      "c-1",
      TEND_HAND,
      "mail.deliver",
      letter("hello"),
      signal,
      home,
      LISTED,
    );
    const inPersonsHand = await k
      .served()
      .call(
        "c-1",
        { kind: "person" },
        "mail.deliver",
        letter("hello"),
        signal,
        home,
        LISTED,
      );
    started = true;
    const answered = await early.call(
      "c-1",
      TEND_HAND,
      "mail.deliver",
      letter("hello"),
      signal,
      home,
      LISTED,
    );
    expect([
      unread.kind,
      notStarted.kind,
      inPersonsHand.kind,
      answered,
      k.delivered,
    ]).toEqual(["failed", "notRun", "failed", mailed("hello 1"), ["hello"]]);
  });

  test(`the last ${REMEMBERED} ids from a machine are remembered, and the one before them is dropped`, async () => {
    const k = kept();
    for (let at = 0; at <= REMEMBERED; at += 1)
      await deliver(k, `c-${at}`, "hello", home);
    const kept2 = await deliver(k, "c-1", "hello", home);
    const dropped = await deliver(k, "c-0", "hello", home);
    expect([
      kept2,
      dropped,
      k.delivered.length,
      (await k.files.list(`${UNDER}/${home}`)).length,
    ]).toEqual([
      mailed("hello 2"),
      mailed(`hello ${REMEMBERED + 2}`),
      REMEMBERED + 2,
      REMEMBERED,
    ]);
  });

  test("another sending machine's same id is its own", async () => {
    const k = kept();
    const answers = [
      await deliver(k, "c-1", "hello", home),
      await deliver(k, "c-1", "hello", vm),
      await deliver(k, "c-1", "hello", vm),
    ];
    expect([answers, k.delivered.length]).toEqual([
      [mailed("hello 1"), mailed("hello 2"), mailed("hello 2")],
      2,
    ]);
  });

  test("what was applied is remembered through a restart of the daemon, one small file per call", async () => {
    const k = kept();
    const first = await deliver(k, "c-1", "hello", home);
    k.restart();
    const again = await deliver(k, "c-1", "hello", home);
    const after = await deliver(k, "c-2", "hello", home);
    k.restart();
    expect([
      first,
      again,
      after,
      await deliver(k, "c-2", "hello", home),
      k.delivered.length,
    ]).toEqual([
      mailed("hello 1"),
      mailed("hello 1"),
      mailed("hello 2"),
      mailed("hello 2"),
      2,
    ]);
    expect(await k.files.list(`${UNDER}/${home}`)).toEqual([
      `${UNDER}/${home}/0.json`,
      `${UNDER}/${home}/1.json`,
    ]);
  });
});

describe("a call from a peer is judged after this daemon has read what the peer had listed when it sent it", () => {
  type Gate = {
    readonly listed: ListedHere;
    readonly asked: (readonly [MachineId, ListedAt])[];
    let(caught: boolean): void;
    keepShut(): Promise<void>;
  };

  const gate = (): Gate => {
    const asked: (readonly [MachineId, ListedAt])[] = [];
    const waiting: ((caught: boolean) => void)[] = [];
    const answerAll = (caught: boolean): void =>
      waiting.splice(0).forEach((resolve) => resolve(caught));
    return {
      asked,
      listed: {
        machine: devbox,
        at: () => LISTED,
        caughtUp: (from, listed) => {
          asked.push([from, listed]);
          return new Promise<boolean>((resolve) => {
            waiting.push(resolve);
          });
        },
      },
      let: answerAll,
      keepShut: async () => {
        while (waiting.length > 0) {
          answerAll(false);
          await new Promise<void>((resolve) => {
            setImmediate(resolve);
          });
        }
      },
    };
  };

  const SENT: ListedAt = { instance: "i-local", revision: 9 };

  const pending = async <T>(promise: Promise<T>): Promise<T | "waiting"> =>
    Promise.race([
      promise,
      new Promise<"waiting">((resolve) => {
        setImmediate(() => resolve("waiting"));
      }),
    ]);

  const health = {
    build: BuildId.spelled("test"),
    startedAt: stampOf(FAKE_START),
    phases: [],
    groups: [],
  };
  const offers = { revision: 7, files: [] };
  const index = { machine: devbox, after: -1, waitMs: 0 };
  const SOWN = {
    revision: 1,
    body: { kind: "markdown", markdown: "Sow the beans." },
  } as const;
  const machineReads = (listed: ListedHere) => {
    const handlers = forPeers(
      [
        procedure("tendy.options", "app", async () => done("options", {})),
        procedure("daemon.report", "app", async () => health),
        procedure("files.given", "runtime", async () => offers),
        procedure("files.read", "runtime", async () => ({ data: "YQ==" })),
        procedure("downloads.list", "app", async () => []),
        reading("boards.page", "app", async () => ({
          kind: "read",
          answer: SOWN,
        })),
        reading("boards.pageFile", "app", async () => ({
          kind: "read",
          answer: { data: "YQ==", total: 1 },
        })),
        reading("boards.media", "app", async () => ({
          kind: "read",
          answer: { data: "YQ==", total: 1 },
        })),
      ],
      {
        machine: devbox,
        satAt: () => false,
        hosts: (tendy) => tendy === ASH || tendy === BIRCH,
        root: () => null,
        keptFor: () => null,
        helper: () => false,
      },
    );
    return farServed(
      procedures,
      handlers,
      noFrames,
      nobodyClaims,
      freshApplied(),
      listed,
    );
  };

  test("a page, each piece of its file and of a video are answered at once, never waiting for a listing", async () => {
    const g = gate();
    const peer = machineReads(g.listed);
    const page = PageId.spelled("sowing");
    const read = (name: string, input: Json) =>
      peer.call(
        name,
        { kind: "person" },
        name,
        input,
        new AbortController().signal,
        home,
        SENT,
      );
    const answers = [
      await pending(read("boards.page", { tendy: ASH, page })),
      await pending(
        read("boards.pageFile", { tendy: ASH, page, hash: "a", at: 0 }),
      ),
      await pending(
        read("boards.media", {
          tendy: ASH,
          media: `media-${"a".repeat(64)}.mp4`,
          at: 0,
        }),
      ),
    ];
    await g.keepShut();
    expect([answers, g.asked]).toEqual([
      [
        { kind: "answered", value: { kind: "read", answer: SOWN } },
        {
          kind: "answered",
          value: { kind: "read", answer: { data: "YQ==", total: 1 } },
        },
        {
          kind: "answered",
          value: { kind: "read", answer: { data: "YQ==", total: 1 } },
        },
      ],
      [],
    ]);
  });

  test("the person can read choices for Home on its own machine without waiting for another copy, but a child still waits", async () => {
    const g = gate();
    const peer = machineReads({ ...g.listed, homeHere: () => ASH });
    const read = (tendy: TendyId) =>
      peer.call(
        tendy,
        { kind: "person" },
        "tendy.options.routes",
        { of: { kind: "tendy", tendy } },
        new AbortController().signal,
        home,
        SENT,
      );
    const atHome = await pending(read(ASH));
    const child = await pending(read(BIRCH));
    await g.keepShut();
    expect([atHome, child]).toEqual([
      {
        kind: "answered",
        value: { kind: "read", answer: done("options", {}) },
      },
      "waiting",
    ]);
  });

  test("Health and the downloads watcher can read the linked machine's own state while its view of Home is behind", async () => {
    const g = gate();
    const peer = machineReads(g.listed);
    const signal = new AbortController().signal;
    const report = peer.call(
      "c-1",
      { kind: "person" },
      "daemon.report",
      { machine: devbox },
      signal,
      home,
      SENT,
    );
    const files = peer.call(
      "c-2",
      TEND_HAND,
      "files.given",
      index,
      signal,
      home,
      SENT,
    );
    const result = await pending(Promise.all([report, files]));
    g.let(false);
    expect(result).toEqual([
      { kind: "answered", value: { kind: "read", answer: health } },
      { kind: "answered", value: { kind: "read", answer: offers } },
    ]);
    expect(g.asked).toEqual([]);
  });

  test("file contents, the local download shelf, and calls in another hand or from another peer still wait for the listing", async () => {
    const g = gate();
    const peer = machineReads(g.listed);
    const signal = new AbortController().signal;
    const other = "other" as MachineId;
    const replies = [
      peer.call(
        "c-1",
        TEND_HAND,
        "files.read",
        { machine: devbox, id: "f-1", offset: 0, length: 1 },
        signal,
        home,
        SENT,
      ),
      peer.call(
        "c-2",
        { kind: "person" },
        "downloads.list",
        {},
        signal,
        home,
        SENT,
      ),
      peer.call(
        "c-3",
        { kind: "tendy", tendy: BIRCH },
        "files.given",
        index,
        signal,
        home,
        SENT,
      ),
      peer.call("c-4", TEND_HAND, "files.given", index, signal, other, SENT),
      peer.call(
        "c-5",
        { kind: "person" },
        "daemon.report",
        { machine: devbox },
        signal,
        other,
        SENT,
      ),
    ];
    await g.keepShut();
    expect((await Promise.all(replies)).map((answer) => answer.kind)).toEqual(
      replies.map(() => "failed"),
    );
    expect(g.asked).toHaveLength(3 * replies.length);
  });

  test("the linked machine still checks the door, destination and shape of its report and given-file index", async () => {
    const peer = machineReads(CAUGHT_UP);
    const signal = new AbortController().signal;
    const person = { kind: "person" } as const;
    expect(
      (await peer.call("c-1", person, "files.given", index, signal, home, SENT))
        .kind,
    ).toBe("failed");
    expect(
      (
        await peer.call(
          "c-2",
          TEND_HAND,
          "daemon.report",
          { machine: devbox },
          signal,
          home,
          SENT,
        )
      ).kind,
    ).toBe("failed");
    expect(
      (
        await peer.call(
          "c-3",
          TEND_HAND,
          "files.given",
          { ...index, after: -2 },
          signal,
          home,
          SENT,
        )
      ).kind,
    ).toBe("failed");
    expect(
      await peer.call(
        "c-4",
        person,
        "daemon.report",
        { machine: home },
        signal,
        home,
        SENT,
      ),
    ).toMatchObject({ kind: "answered", value: { kind: "refused" } });
    expect(
      await peer.call(
        "c-5",
        TEND_HAND,
        "files.given",
        { ...index, machine: home },
        signal,
        home,
        SENT,
      ),
    ).toMatchObject({ kind: "answered", value: { kind: "refused" } });
  });

  test("a socket procedure waits, asking about the machine it came from and the pair it carried, and runs once that is read", async () => {
    ran.length = 0;
    const g = gate();
    const served = farServed(
      procedures,
      socket,
      noFrames,
      nobodyClaims,
      freshApplied(),
      g.listed,
    );
    const answer = served.call(
      "c-1",
      { kind: "person" },
      "tendies.state",
      { tendy: "t-ash" },
      new AbortController().signal,
      home,
      SENT,
    );
    const before = [await pending(answer), ran.length];
    g.let(true);
    expect(before).toEqual(["waiting", 0]);
    expect([await answer, ran.map((one) => one.name), g.asked]).toEqual([
      { kind: "answered", value: { kind: "read", answer: { kind: "idle" } } },
      ["tendies.state"],
      [[home, SENT]],
    ]);
  });

  test("a call whose sender's listing is read late is held for it and runs once, under the pair it was sent with, instead of being handed back to send again", async () => {
    ran.length = 0;
    const g = gate();
    const served = farServed(
      procedures,
      socket,
      noFrames,
      nobodyClaims,
      freshApplied(),
      g.listed,
    );
    const answer = served.call(
      "c-1",
      { kind: "person" },
      "tendies.state",
      { tendy: "t-ash" },
      new AbortController().signal,
      home,
      SENT,
    );
    g.let(false);
    const held = [await pending(answer), ran.length];
    g.let(true);
    expect([held, await answer, ran.map((one) => one.name), g.asked]).toEqual([
      ["waiting", 0],
      { kind: "answered", value: { kind: "read", answer: { kind: "idle" } } },
      ["tendies.state"],
      [
        [home, SENT],
        [home, SENT],
      ],
    ]);
  });

  test("a call its sender gave up on is not held for a listing any longer", async () => {
    ran.length = 0;
    const g = gate();
    const served = farServed(
      procedures,
      socket,
      noFrames,
      nobodyClaims,
      freshApplied(),
      g.listed,
    );
    const caller = new AbortController();
    const answer = served.call(
      "c-1",
      { kind: "person" },
      "tendies.state",
      { tendy: "t-ash" },
      caller.signal,
      home,
      SENT,
    );
    caller.abort();
    g.let(false);
    expect([(await answer).kind, ran, g.asked]).toEqual([
      "failed",
      [],
      [[home, SENT]],
    ]);
  });

  test("a call not caught up within the bound is refused in one sentence naming both machines, and its handler never runs", async () => {
    ran.length = 0;
    const served = farServed(
      procedures,
      socket,
      noFrames,
      nobodyClaims,
      freshApplied(),
      { ...CAUGHT_UP, caughtUp: async () => false },
    );
    const answer = served.call(
      "c-1",
      { kind: "person" },
      "tendies.state",
      { tendy: "t-ash" },
      new AbortController().signal,
      home,
      SENT,
    );
    expect([await answer, ran]).toEqual([
      {
        kind: "failed",
        why: "devbox had not yet read what the machine you sit at changed before this was sent, so nothing was done: send it again",
      },
      [],
    ]);
  });

  test("the link's own procedures and a door that does not open are answered at once, never waiting", async () => {
    const g = gate();
    const served = farServed(
      procedures,
      socket,
      noFrames,
      nobodyClaims,
      freshApplied(),
      g.listed,
    );
    const signal = new AbortController().signal;
    const answers = [
      await pending(
        served.call(
          "c-1",
          { kind: "tend" },
          "tendies.list",
          null,
          signal,
          home,
          SENT,
        ),
      ),
      await pending(
        served.call(
          "c-2",
          { kind: "person" },
          "tendies.nothing",
          null,
          signal,
          home,
          SENT,
        ),
      ),
      await pending(
        served.call(
          "c-3",
          { kind: "person" },
          "tendies.end",
          { tendy: "t-ash", why: "done" },
          signal,
          home,
          SENT,
        ),
      ),
    ];
    expect(answers.map((one) => (one === "waiting" ? one : one.kind))).toEqual([
      "answered",
      "failed",
      "failed",
    ]);
    expect(g.asked).toEqual([]);
  });

  test("a kept call refused at the bound was never begun: sent again under the same id once caught up, it is applied once", async () => {
    const g = gate();
    const { files } = fakeWorld(FAKE_START);
    const delivered: string[] = [];
    const mailing: Handler = reading(
      "mail.deliver",
      "runtime",
      async (input) => {
        delivered.push(input.body);
        return { kind: "read", answer: done("mailed", input.body) };
      },
    );
    const served = farServed(
      procedures,
      [...socket, mailing],
      noFrames,
      nobodyClaims,
      appliedOn({ files, under: UNDER, report, machine: devbox }),
      g.listed,
    );
    const send = () =>
      served.call(
        "c-9",
        { kind: "tend" },
        "mail.deliver",
        {
          to: ASH,
          from: "Tend",
          body: "once",
          key: null,
          about: { kind: "nothing" },
        },
        new AbortController().signal,
        home,
        SENT,
      );
    const first = send();
    await g.keepShut();
    const refusedFirst = await first;
    const second = send();
    g.let(true);
    const answeredSecond = await second;
    const sentAgain = send();
    g.let(true);
    const third = await sentAgain;
    expect(refusedFirst.kind).toBe("failed");
    expect([answeredSecond, third, delivered]).toEqual([
      {
        kind: "answered",
        value: { kind: "read", answer: done("mailed", "once") },
      },
      {
        kind: "answered",
        value: { kind: "read", answer: done("mailed", "once") },
      },
      ["once"],
    ]);
  });
});

describe("reading a peer's settings across the addition of setting jobs", () => {
  const row = {
    setting: {
      id: SettingId.spelled("agents.sound"),
      label: "Sound",
      path: [],
      value: false,
      control: { kind: "toggle" },
    },
    heading: "Tend",
    job: tendJobListed("look"),
    chosen: false,
    from: { kind: "default" },
    above: { kind: "default" },
    critical: null,
    passes: null,
    aboveValue: false,
    default: false,
    items: null,
  } as const;
  const { passes: _passes, ...shown } = row;
  const { job: _job, ...prior } = shown;
  test("a peer with the previous provider picker must update before reading or clearing a choice", async () => {
    let choice = "personal";
    const peer = farServed(
      { [FAR_LISTED]: async () => ({ kind: "snapshot", value: {} }) },
      [
        procedure("tendy.options", "app", async () =>
          done("options", { providers: { catalog: [] } }),
        ),
        procedure("tendy.pick", "app", async () => {
          choice = "inherited";
          return done("choice", choice);
        }),
      ],
      noFrames,
      nobodyClaims,
      freshApplied(),
      CAUGHT_UP,
    );
    const signal = new AbortController().signal;
    await peer.call(
      "listed",
      TEND_HAND,
      FAR_LISTED,
      READS,
      signal,
      home,
      LISTED,
    );
    const ask = (procedure: string, input: Json) =>
      peer.call(
        procedure,
        { kind: "person" },
        procedure,
        input,
        signal,
        home,
        LISTED,
      );
    const old = await Promise.all([
      ask("tendy.options", { of: { kind: "tendy", tendy: ASH } }),
      ask("tendy.pick", { tendy: ASH, change: { kind: "inherit" } }),
    ]);
    const update = {
      kind: "answered",
      value: {
        kind: "read",
        answer: {
          kind: "refused",
          refusal: {
            kind: { kind: "unknown" },
            why: expect.stringContaining("Update Tend"),
          },
        },
      },
    };
    expect({ old, choice }).toMatchObject({
      old: [update, update],
      choice: "personal",
    });
  });

  test("a peer receives provider details only after that daemon instance advertises support", async () => {
    const program = ProgramName.spelled("claude-code");
    const account = {
      program,
      shown: "Claude Code",
      adapter: "claude-code",
      takes: "home",
      signsIn: "here",
      underWay: [],
      accounts: [{ kind: "own", spent: null }],
    } as const;
    const keys = [
      {
        program,
        tag: "api.1",
        label: "Fern",
        endpoint: "https://example.invalid",
      },
    ];
    const peer = farServed(
      { [FAR_LISTED]: async () => ({ kind: "snapshot", value: {} }) },
      [procedure("accounts.list", "app", async () => [{ ...account, keys }])],
      noFrames,
      nobodyClaims,
      freshApplied(),
      CAUGHT_UP,
    );
    const signal = new AbortController().signal;
    const ask = (at: ListedAt) =>
      peer.call(
        "a",
        { kind: "person" },
        "accounts.list",
        { machine: devbox },
        signal,
        home,
        at,
      );
    const old: Answer = {
      kind: "answered",
      value: { kind: "read", answer: [account] },
    };
    await peer.call(
      "r",
      TEND_HAND,
      FAR_LISTED,
      { ...READS, providers: false },
      signal,
      home,
      LISTED,
    );
    expect(await ask(LISTED)).toEqual(old);
    await peer.call("r", TEND_HAND, FAR_LISTED, READS, signal, home, LISTED);
    expect(await ask(LISTED)).toEqual({
      kind: "answered",
      value: { kind: "read", answer: [{ ...account, keys }] },
    });
    expect(await ask({ ...LISTED, instance: "restarted" })).toEqual(old);
  });

  test("only the requesting legacy daemon instance receives rows without jobs", async () => {
    const peer = farServed(
      { [FAR_LISTED]: async () => ({ kind: "snapshot", value: {} }) },
      [
        reading("tendies.settings", "app", async () => ({
          kind: "read",
          answer: [row],
        })),
        reading("settings.listOn", "app", async () => ({
          kind: "read",
          answer: [row],
        })),
      ],
      noFrames,
      nobodyClaims,
      freshApplied(),
      CAUGHT_UP,
    );
    const signal = new AbortController().signal;
    const ask = (name: string, shown = LISTED) =>
      peer.call(
        "s",
        { kind: "person" },
        name,
        name === "tendies.settings" ? { tendy: ASH } : { machine: devbox },
        signal,
        home,
        shown,
      );
    const advertise = (input: Json) =>
      peer.call("r", TEND_HAND, FAR_LISTED, input, signal, home, LISTED);
    const expectRows = (one: Json): Answer => ({
      kind: "answered",
      value: { kind: "read", answer: [one] },
    });
    await advertise({ reads: "stalls", quiet: "working" });
    expect(await ask("tendies.settings")).toEqual(expectRows(prior));
    expect(await ask("settings.listOn")).toEqual(expectRows(prior));
    expect(
      await ask("tendies.settings", { ...LISTED, instance: "restarted" }),
    ).toEqual(expectRows(shown));
    await advertise(READS);
    expect(await ask("tendies.settings")).toEqual(expectRows(row));
  });
  const pots = { ...row, job: { id: JobId.spelled("pots"), name: "Watering" } };
  test("a peer that reads jobs as words receives Tend's job as its word and a toolkit's as Garden settings; one that reads job records receives them whole", async () => {
    const peer = farServed(
      { [FAR_LISTED]: async () => ({ kind: "snapshot", value: {} }) },
      [
        reading("settings.listOn", "app", async () => ({
          kind: "read",
          answer: [row, pots],
        })),
      ],
      noFrames,
      nobodyClaims,
      freshApplied(),
      CAUGHT_UP,
    );
    const signal = new AbortController().signal;
    const ask = () =>
      peer.call(
        "s",
        { kind: "person" },
        "settings.listOn",
        { machine: devbox },
        signal,
        home,
        LISTED,
      );
    const advertise = (input: Json) =>
      peer.call("r", TEND_HAND, FAR_LISTED, input, signal, home, LISTED);
    await advertise({ reads: "stalls", quiet: "working", kept: true });
    const words = await ask();
    await advertise(READS);
    const named = await ask();
    expect([words, named]).toEqual([
      {
        kind: "answered",
        value: {
          kind: "read",
          answer: [
            { ...shown, job: "look" },
            { ...shown, job: "gardens" },
          ],
        },
      },
      { kind: "answered", value: { kind: "read", answer: [row, pots] } },
    ]);
  });
  test("rows from a peer that sends jobs as words read as this machine's jobs, an unknown word as Garden settings", () => {
    for (const name of ["tendies.settings", "settings.listOn"] as const) {
      const read = peerRows(name, PROCEDURES[name].answer, () => null);
      expect(
        decodeWith(read, [
          { ...row, job: "look" },
          { ...row, job: "pots" },
        ]),
      ).toEqual({
        kind: "decoded",
        value: [row, { ...row, job: tendJobListed("gardens") }],
      });
      expect(decodeWith(read, [{ ...row, job: "two words" }]).kind).toBe(
        "refused",
      );
    }
  });
  test("an old listing uses known declarations and every other response remains strict", () => {
    for (const name of ["tendies.settings", "settings.listOn"] as const) {
      const rows = PROCEDURES[name].answer;
      const read = peerRows(name, rows, (id) =>
        id === row.setting.id ? tendJobListed("look") : null,
      );
      expect(decodeWith(rows, [prior]).kind).toBe("refused");
      expect(decodeWith(read, [prior])).toEqual({
        kind: "decoded",
        value: [row],
      });
      expect(
        decodeWith(read, [{ ...row, job: tendJobListed("safety") }]),
      ).toEqual({
        kind: "decoded",
        value: [{ ...row, job: tendJobListed("safety") }],
      });
      for (const broken of [
        [row, prior],
        [{ ...prior, setting: { ...prior.setting, id: "unknown.flag" } }],
        [{ ...prior, job: 7 }],
        [{ ...prior, chosen: "yes" }],
        [{ ...prior, unknown: true }],
      ])
        expect(decodeWith(read, broken).kind).toBe("refused");
      expect(
        peerRows("settings.write", rows, () => tendJobListed("look")),
      ).toBe(rows);
    }
  });
  const script = {
    ...row,
    critical: { why: "it names the script run on this Mac", runs: "later" },
  } as const;
  const said = { ...shown, critical: "it names the script run on this Mac" };
  test("a peer from before Tend said what it runs later receives a critical row's reason alone; one that reads it receives the whole record", async () => {
    const peer = farServed(
      { [FAR_LISTED]: async () => ({ kind: "snapshot", value: {} }) },
      [
        reading("settings.listOn", "app", async () => ({
          kind: "read",
          answer: [script],
        })),
      ],
      noFrames,
      nobodyClaims,
      freshApplied(),
      CAUGHT_UP,
    );
    const signal = new AbortController().signal;
    const ask = () =>
      peer.call(
        "s",
        { kind: "person" },
        "settings.listOn",
        { machine: devbox },
        signal,
        home,
        LISTED,
      );
    const advertise = (input: Json) =>
      peer.call("r", TEND_HAND, FAR_LISTED, input, signal, home, LISTED);
    await advertise({ reads: "stalls", quiet: "working", kept: true });
    const words = await ask();
    await advertise({
      reads: "stalls",
      quiet: "working",
      kept: true,
      jobs: true,
    });
    const records = await ask();
    await advertise(READS);
    const runs = await ask();
    expect([words, records, runs]).toEqual([
      {
        kind: "answered",
        value: { kind: "read", answer: [{ ...said, job: "look" }] },
      },
      { kind: "answered", value: { kind: "read", answer: [said] } },
      { kind: "answered", value: { kind: "read", answer: [script] } },
    ]);
  });
  test("a critical row from a peer from before Tend said what it runs later reads as one Tend never runs, whichever way that peer sends its job", () => {
    const never = {
      ...script,
      critical: { why: "it names the script run on this Mac", runs: "never" },
    };
    const { job: _scriptJob, ...jobless } = said;
    for (const name of ["tendies.settings", "settings.listOn"] as const) {
      const read = peerRows(name, PROCEDURES[name].answer, () =>
        tendJobListed("look"),
      );
      for (const sent of [said, { ...said, job: "look" }, jobless])
        expect(decodeWith(read, [sent])).toEqual({
          kind: "decoded",
          value: [never],
        });
      expect(decodeWith(read, [script])).toEqual({
        kind: "decoded",
        value: [script],
      });
    }
  });
});

describe("what a peer on Tend 0.0.25 is sent", () => {
  test("its answered ask says until when it could be undone, which that peer needs to read it, and one from that peer reads here without it", async () => {
    const answeredHere = {
      ask: CallId.spelled("ask-1"),
      by: "person" as const,
      at: stampOf(FAKE_START),
      replies: [],
    };
    const before = { ...answeredHere, undoUntil: answeredHere.at };
    const peer = farServed(
      {},
      [
        reading("asks.answer", "app", async () => ({
          kind: "read",
          answer: answeredHere,
        })),
      ],
      noFrames,
      nobodyClaims,
      freshApplied(),
      CAUGHT_UP,
    );
    expect([
      await peer.call(
        "s",
        { kind: "person" },
        "asks.answer",
        { ask: "ask-1", version: 1, replies: [] },
        new AbortController().signal,
        home,
        LISTED,
      ),
      decodeWith(PROCEDURES["asks.answer"].answer, before),
    ]).toEqual([
      { kind: "answered", value: { kind: "read", answer: before } },
      { kind: "decoded", value: answeredHere },
    ]);
  });

  const READS_0_0_25 = {
    reads: "stalls",
    quiet: "working",
    kept: true,
    jobs: true,
    runs: true,
    says: true,
  };
  const pickedBefore = {
    ask: CallId,
    context: text,
    question: text,
    options: list(struct({ label: text, consequence: text })),
    picked: list(text),
    words: text,
    page: union({ none: {}, shown: { words: text } }),
  };
  const howBefore = union({ typed: {}, answered: pickedBefore });
  const rowBefore = struct({
    n: whole,
    at,
    row: union({
      person: {
        words: text,
        id: nullable(SayId),
        files: list(json),
        pointed: list(text),
        how: howBefore,
      },
      answer: {
        picks: list(
          struct({ line: text, how: union({ answered: pickedBefore }) }),
        ),
      },
      tool: { input: json },
    }),
  });
  const pageBefore = struct({
    rows: list(rowBefore),
    older: nullable(json),
    newer: nullable(json),
  });
  const settingBefore = struct({
    setting: json,
    heading: text,
    job: json,
    chosen: flag,
    from: json,
    above: json,
    aboveValue: json,
    default: json,
    items: nullable(json),
    critical: nullable(json),
  });
  const BEFORE: Readonly<Record<string, Decoder<unknown>>> = {
    "tendies.transcript": pageBefore,
    "tendies.above": union({
      read: {
        starter: TendyId,
        name: text,
        at,
        rows: list(rowBefore),
        older: nullable(json),
      },
    }),
    "tendies.told": union({
      told: {
        told: struct({
          brief: nullable(text),
          said: list(
            struct({
              line: text,
              answered: nullable(text),
              at,
              how: howBefore,
            }),
          ),
          pressed: list(json),
        }),
      },
    }),
    "tendies.settings": list(settingBefore),
    [FAR_LIVE]: list(
      union({
        stand: {
          epoch: text,
          n: whole,
          page: pageBefore,
          open: list(json),
          queued: list(json),
        },
        change: { n: whole, change: union({ row: { row: rowBefore } }) },
      }),
    ),
  };

  const AT = stampOf(FAKE_START);
  const typed = { kind: "typed", from: "here" } as const;
  const picked = {
    kind: "answered",
    from: "linked",
    ask: CallId.spelled("c-1"),
    context: "",
    question: "Which jam?",
    options: [{ label: "Plum", consequence: "" }],
    picked: ["Plum"],
    words: "",
    page: { kind: "none" },
  } as const;
  const person = {
    kind: "person",
    words: "stock the shelf",
    id: null,
    files: [],
    pointed: [],
    how: typed,
  } as const;
  const given = { how: typed, rows: [{ row: person }] };
  const rows = [
    { n: 0, at: AT, row: person },
    {
      n: 1,
      at: AT,
      row: { kind: "answer", picks: [{ line: "Plum", how: picked }] },
    },
    { n: 2, at: AT, row: { kind: "tool", input: given } },
  ];
  const page = { rows, older: null, newer: null };
  const SENT: Readonly<Record<string, unknown>> = {
    "tendies.transcript": page,
    "tendies.above": {
      kind: "read",
      starter: ASH,
      name: "ash",
      at: AT,
      rows,
      older: null,
    },
    "tendies.told": {
      kind: "told",
      told: {
        brief: null,
        said: [
          { line: "stock the shelf", answered: null, at: AT, how: typed },
          { line: "Plum", answered: null, at: AT, how: picked },
        ],
        pressed: [],
      },
    },
    "tendies.settings": [
      {
        setting: null,
        heading: "Tend",
        job: tendJobListed("look"),
        chosen: false,
        from: { kind: "default" },
        above: { kind: "default" },
        aboveValue: null,
        default: null,
        items: null,
        critical: null,
        passes: BIRCH,
      },
    ],
    [FAR_LIVE]: [
      { kind: "stand", epoch: "e", n: 0, page, open: [], queued: [] },
      { kind: "change", n: 1, change: { kind: "row", row: rows[0] } },
    ],
  };
  const names = Object.keys(SENT);
  const INPUTS: Readonly<Record<string, Json>> = {
    "tendies.transcript": { tendy: ASH, at: null },
    "tendies.above": { tendy: ASH, at: null },
  };

  const peerServed = () =>
    farServed(
      {
        [FAR_LISTED]: async () => ({ kind: "answered", value: null }),
        [FAR_LIVE]: async () => ({
          kind: "answered",
          value: SENT[FAR_LIVE] as Json,
        }),
      },
      (["app", "runtime"] as const).flatMap((opens) =>
        names
          .filter((name) => name !== FAR_LIVE)
          .map((name) =>
            reading(name as "tendies.told", opens, async () => ({
              kind: "read",
              answer: SENT[name] as never,
            })),
          ),
      ),
      noFrames,
      nobodyClaims,
      freshApplied(),
      CAUGHT_UP,
    );

  const sentTo = async (says: Json | null) => {
    const peer = peerServed();
    const signal = new AbortController().signal;
    if (says !== null)
      await peer.call("r", TEND_HAND, FAR_LISTED, says, signal, home, LISTED);
    return Promise.all(
      names.map(async (name) => {
        const sent = await peer.call(
          "s",
          { kind: "person" },
          name,
          INPUTS[name] ?? { tendy: ASH },
          signal,
          home,
          LISTED,
        );
        if (sent.kind !== "answered") throw new Error(JSON.stringify(sent));
        const { value } = sent;
        return [
          name,
          name === FAR_LIVE ? value : (value as { answer: Json }).answer,
        ] as const;
      }),
    );
  };

  test.each([
    ["one that says what 0.0.25 said", READS_0_0_25],
    ["one that said nothing yet", null],
  ])(
    "reads there: conversations, what a Tendy was told and settings, to %s",
    async (_who, says) => {
      const read = (await sentTo(says)).map(([name, value]) => [
        name,
        decodeWith(BEFORE[name]!, value),
      ]);
      expect(
        read.filter(([, one]) => (one as { kind: string }).kind === "refused"),
      ).toEqual([]);
      expect(JSON.stringify(read)).toContain(JSON.stringify(given));
    },
  );

  test("is whole to one that says it knows where words came from", async () => {
    expect<unknown>(Object.fromEntries(await sentTo(READS))).toEqual(SENT);
  });
});

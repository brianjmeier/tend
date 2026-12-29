import { afterEach, describe, expect, test } from "bun:test";

import { fakePipe, type FakePipe } from "../../../../packages/pipe/src/fake";
import { CLOUD_SIGN_IN } from "../../../../packages/pipe/src/ssh";
import type { Pipe } from "../../../../packages/pipe/src/index";
import { BuildId } from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import {
  FAKE_START,
  fakeWorld,
  manualClock,
  seededRandom,
  seqIds,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import type { MachineId, Output } from "../../../../packages/world/src/index";
import type { At, OwnHandOff } from "../../../../packages/protocol/src/index";
import type { FarTendy } from "./listings";
import { TAKE_OVER_MS } from "./take-over";
import {
  LISTS_NOTHING,
  mintLinkCredential,
  PING_WAIT_MS,
  serveLink,
  servingNothing,
  type LinkCredential,
  type Served,
} from "../link/index";
import type { Entry } from "../diagnostics/index";
import {
  FAR_BUILD,
  linking,
  OWN_RETRY_MOST_MS,
  OWN_RETRY_MS,
  toldReach,
  type Linking,
  type Reached,
} from "./linking";
import { START_PATIENCE_MS, type FarCommand } from "./start";
import { PACED_ROWS_MS } from "../turns/index";
import { heldWhileBusy } from "../turns/test-support/busy";

const devbox = "devbox" as MachineId;
const home = "local" as MachineId;
const decoder = new TextDecoder();
const reported: string[] = [];
const report = (what: string, error: unknown): void => {
  reported.push(
    `${what}: ${error instanceof Error ? error.message : String(error)}`,
  );
};

afterEach(() => {
  expect(reported).toEqual([]);
  reported.length = 0;
});

const FAR: FarCommand = {
  helper: ["/opt/bun", "/tend/helper.ts"],
  daemon: ["/opt/bun", "/tend/daemon.ts", "--under", "/far/tend"],
  log: "/far/daemon.log",
};

const OK: Output = {
  exit: { kind: "code", code: 0 },
  stdout: new Uint8Array(),
  stderr: new Uint8Array(),
};

const farLineOn = (machine: MachineId): FarTendy =>
  ({ machine }) as unknown as FarTendy;

const HOME_BUILD = BuildId.spelled("home-1");

const answering = (build: () => string): Served => ({
  call: async (_id, _by, procedure, input) => ({
    kind: "answered",
    value: procedure === FAR_BUILD ? build() : input,
  }),
  frames: async function* () {},
  listedAt: () => LISTS_NOTHING,
});

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve();
};

const pass = async (clock: ManualClock, ms: number): Promise<void> => {
  let gone = 0;
  while (gone < ms) {
    const step = Math.min(1_000, ms - gone);
    clock.advance(step);
    gone += step;
    await settle();
  }
};

type Host = {
  readonly pipe: FakePipe;
  readonly scripts: string[];
  readonly stops: string[];
  opens: number;
  runs: number;
  served: number;
  serving: boolean;
  held: (() => void) | null;
  holds: boolean;
  alive: boolean;
  ignores: boolean;
  lanes: boolean;
};

type Bench = {
  readonly touches: number;
  readonly followed: string[];
  readonly kept: (readonly string[])[];
  readonly heardKept: (readonly string[])[];
  readonly lists: Set<MachineId>;
  readonly marks: Map<MachineId, At>;
  readonly clock: ManualClock;
  readonly credential: LinkCredential;
  readonly machines: Linking;
  readonly life: AbortController;
  host(alias: string): Host;
  readonly reached: string[];
  readonly logged: Entry[];
  farBuild: string;
};

type Shape = (
  reach: (alias: string) => Pipe,
) => (machine: MachineId, alias: string) => Reached;

const NOT_STOPPED: ReadonlyMap<MachineId, At> = new Map();

const bench = (): Bench =>
  benchOf((reach) => toldReach(reach, FAR), NOT_STOPPED);

const STILL_PID = 4242;

const benchOf = (shape: Shape, stopped: ReadonlyMap<MachineId, At>): Bench => {
  const clock = manualClock(FAKE_START);
  const credential = mintLinkCredential({ random: seededRandom(8n) });
  const life = new AbortController();
  const hosts = new Map<string, Host>();
  const reached: string[] = [];
  const logged: Entry[] = [];
  const said = { farBuild: "far-1" };
  const host = (alias: string): Host => {
    const found = hosts.get(alias);
    if (found !== undefined) return found;
    const pipe = fakePipe();
    let daemon = new AbortController();
    const made: Host = {
      pipe,
      scripts: [],
      stops: [],
      opens: 0,
      runs: 0,
      served: 0,
      serving: true,
      held: null,
      holds: false,
      alive: false,
      ignores: false,
      lanes: true,
    };
    const ranAs = (stdout: string, code: number): Output => ({
      exit: { kind: "code", code },
      stdout: new TextEncoder().encode(stdout),
      stderr: new TextEncoder().encode(
        code === 0
          ? ""
          : `the daemon with pid ${STILL_PID} was asked to stop and still holds /far/tend/state after 30 s`,
      ),
    });
    pipe.shell(devbox, (script) => {
      const words = decoder.decode(script);
      if (words.includes("'stop'")) {
        made.stops.push(words);
        if (!made.alive) return ranAs("nothing-running\n", 0);
        if (made.ignores && words.includes("'--ask'"))
          return ranAs(`still-held ${STILL_PID}\n`, 3);
        daemon.abort();
        made.alive = false;
        made.lanes = false;
        pipe.cut(devbox);
        return ranAs("stopped\n", 0);
      }
      made.scripts.push(words);
      if (made.alive && words.includes("'--if-free'"))
        return ranAs("left\n", 0);
      made.lanes = true;
      if (made.serving) {
        made.alive = true;
        made.served += 1;
        daemon.abort();
        daemon = new AbortController();
        void serveLink(
          pipe.serve(devbox),
          home,
          credential,
          answering(() => said.farBuild),
          { clock },
          report,
          AbortSignal.any([life.signal, daemon.signal]),
        );
      }
      return OK;
    });
    hosts.set(alias, made);
    return made;
  };
  const reach = (alias: string): Pipe => {
    reached.push(alias);
    const at = host(alias);
    return {
      open: (machine, lane, signal) => {
        at.opens += 1;
        return at.lanes
          ? at.pipe.open(machine, lane, signal)
          : Promise.resolve({ kind: "unreachable" });
      },
      run: async (machine, script, signal) => {
        at.runs += 1;
        if (at.holds)
          await new Promise<void>((resolve) => {
            at.held = resolve;
          });
        return at.pipe.run(machine, script, signal);
      },
      hand: (machine, bytes, path, signal) =>
        at.pipe.hand(machine, bytes, path, signal),
    };
  };
  const followed: string[] = [];
  const kept: (readonly string[])[] = [];
  const heardKept: (readonly string[])[] = [];
  const lists = new Set<MachineId>();
  const touched = { count: 0 };
  const listings = {
    follow: (machine: MachineId) => {
      followed.push(machine);
    },
    tendies: () => [...lists].map((machine) => farLineOn(machine)),
    keepOnly: async (machines: readonly MachineId[]) => {
      kept.push([...machines]);
    },
  };
  const marks = new Map<MachineId, At>(stopped);
  const heard = {
    seen: () => null,
    keep: async () => {},
    keepOnly: async (machines: readonly MachineId[]) => {
      heardKept.push([...machines]);
    },
    stopped: (machine: MachineId) => marks.get(machine) ?? null,
    markStopped: async (machine: MachineId, at: At | null) => {
      if (at === null) marks.delete(machine);
      else marks.set(machine, at);
    },
  };
  const machines = linking({
    credential,
    serves: servingNothing(devbox),
    reach: shape(reach),
    world: { clock, ids: seqIds() },
    report,
    life: life.signal,
    listings,
    heard,
    build: HOME_BUILD,
    log: (entry) => {
      logged.push(entry);
    },
    touched: () => {
      touched.count += 1;
    },
  });
  return {
    get touches() {
      return touched.count;
    },
    followed,
    kept,
    heardKept,
    lists,
    marks,
    clock,
    credential,
    machines,
    life,
    host,
    reached,
    logged,
    get farBuild() {
      return said.farBuild;
    },
    set farBuild(build: string) {
      said.farBuild = build;
    },
  };
};

describe("linking follows the machine you sit ats.linked", () => {
  test("each machine linked has its listing followed, and each value followed keeps the listings of the machines it names alone", async () => {
    const { followed, kept, machines, life } = bench();
    await machines.follow({ devbox: "tend-devbox" });
    await machines.follow({ devbox: "tend-devbox-2" });
    await machines.follow({});
    expect([followed, kept]).toEqual([
      ["devbox", "devbox"],
      [["devbox"], ["devbox"], []],
    ]);
    life.abort();
  });

  test("the time each machine was last heard is kept for the machines a value names alone, so one no longer linked has its time dropped with its listing", async () => {
    const { heardKept, machines, life } = bench();
    await machines.follow({ devbox: "tend-devbox" });
    await machines.follow({});
    expect(heardKept).toEqual([["devbox"], []]);
    life.abort();
  });

  test("a machine named for the first time is linked at once at its host and its daemon started with the link's credential on its input", async () => {
    const { clock, credential, machines, host, reached, life } = bench();
    expect(await machines.follow({ devbox: "tend-devbox" })).toEqual(
      done("linked", ["devbox"]),
    );
    await settle();
    expect(reached).toEqual(["tend-devbox"]);
    expect(host("tend-devbox").scripts).toHaveLength(1);
    expect(host("tend-devbox").scripts[0]).toContain(
      `<<'TEND'\n${credential.line()}\nTEND\n`,
    );
    expect(host("tend-devbox").scripts[0]?.split("\n")[0]).not.toContain(
      credential.line(),
    );
    await pass(clock, 2_000);
    expect(machines.link(devbox)?.state().kind).toBe("connected");
    expect(machines.links()).toEqual([
      {
        machine: "devbox",
        host: "tend-devbox",
        link: { kind: "connected" },
        seen: new Date(FAKE_START).toISOString(),
        build: BuildId.spelled("far-1"),
        start: { kind: "steady" },
        ownHandOff: { kind: "clear" },
      },
    ]);
    life.abort();
  });

  test("a machine whose host changed is unlinked and linked again at the new host", async () => {
    const { clock, machines, host, reached, life } = bench();
    await machines.follow({ devbox: "tend-devbox" });
    await pass(clock, 2_000);
    const before = machines.link(devbox);
    await machines.follow({ devbox: "tend-devbox-2" });
    await pass(clock, 2_000);
    expect(reached).toEqual(["tend-devbox", "tend-devbox-2"]);
    expect(machines.link(devbox)).not.toBe(before);
    expect(
      await before?.request("r-before", { kind: "person" }, "echo", null, null),
    ).toEqual({
      kind: "fault",
      fault: {
        machine: devbox,
        procedure: "echo",
        reason: "the link to devbox was stopped",
        waitMs: null,
      },
    });
    expect(host("tend-devbox-2").scripts).toHaveLength(1);
    expect(machines.link(devbox)?.state().kind).toBe("connected");
    life.abort();
  });

  test("a machine taken out is unlinked at once, and nothing is started for it again", async () => {
    const { clock, machines, host, life } = bench();
    await machines.follow({ devbox: "tend-devbox" });
    await pass(clock, 2_000);
    host("tend-devbox").serving = false;
    expect(await machines.follow({})).toEqual(done("linked", []));
    expect(machines.link(devbox)).toBeNull();
    expect(machines.links()).toEqual([]);
    await pass(clock, 3 * START_PATIENCE_MS);
    expect(host("tend-devbox").scripts).toHaveLength(1);
    life.abort();
  });

  test("a machine taken out that never answered leaves the list within the span of paced rows while a Tendy works in silence", async () => {
    const b = bench();
    b.host("tend-devbox").serving = false;
    await b.machines.follow({ devbox: "tend-devbox" });
    const busy = await heldWhileBusy(
      { ...fakeWorld(FAKE_START).world, clock: b.clock },
      () => b.touches,
      () => b.machines.entries().map((one) => one.machine),
    );
    await b.machines.follow({});
    await busy.works();
    const shown = [busy.held()];
    await pass(b.clock, PACED_ROWS_MS);
    shown.push(busy.held());
    busy.stop();
    b.life.abort();
    expect(shown).toEqual([[devbox], []]);
  });

  test("a machine named again with the same host keeps its link and is not started again", async () => {
    const { clock, machines, host, life } = bench();
    await machines.follow({ devbox: "tend-devbox" });
    await pass(clock, 2_000);
    const before = machines.link(devbox);
    await machines.follow({ devbox: "tend-devbox" });
    await settle();
    expect(machines.link(devbox)).toBe(before);
    expect(host("tend-devbox").scripts).toHaveLength(1);
    life.abort();
  });

  test("a value the reader refuses is refused, and the machines linked stay as they are", async () => {
    const { clock, machines, life } = bench();
    await machines.follow({ devbox: "tend-devbox" });
    await pass(clock, 2_000);
    const answer = await machines.follow({ local: "tend-local" });
    expect(answer.kind).toBe("refused");
    expect(machines.links().map((one) => one.machine)).toEqual(["devbox"]);
    life.abort();
  });
});

describe("a host that was kept under two names", () => {
  const VALUE = { devbox: "box-host", vm: "vm-host", workbox: "box-host" };
  const why =
    "box-host is linked as devbox already, and a machine is linked under one name: remove workbox";

  const followedTwice = async (b: Bench, value = VALUE) => {
    const answer = await b.machines.follow(value);
    await b.machines.follow(value);
    await settle();
    const said = reported
      .splice(0)
      .filter((one) => one.startsWith("machines.linked"));
    return { answer, said };
  };

  test("is linked under the first, every other machine is linked too, and what to remove is reported once and stands on the second name's row", async () => {
    const b = bench();
    const { answer, said } = await followedTwice(b);
    const rows = b.machines
      .links()
      .map((one) => [one.machine, one.host, one.start]);
    const pressed = await b.machines.press({
      machine: "workbox",
      verb: "reconnect",
    });
    expect([answer, b.followed, b.kept.at(-1), said]).toEqual([
      done("linked", ["devbox", "vm"]),
      ["devbox", "vm"],
      ["devbox", "vm"],
      [`machines.linked: workbox is not linked: ${why}`],
    ]);
    expect(rows.at(-1)).toEqual([
      "workbox",
      "box-host",
      { kind: "failed", why },
    ]);
    expect(b.machines.entries().map((one) => one.machine)).toEqual([
      "devbox",
      "vm",
    ]);
    expect(pressed).toEqual(refused("invalid", why));
    b.life.abort();
  });

  test("is linked under the name its Tendies were listed by, when that is the second", async () => {
    const b = bench();
    b.lists.add("workbox" as MachineId);
    const { answer } = await followedTwice(b);
    expect(answer).toEqual(done("linked", ["vm", "workbox"]));
    b.life.abort();
  });

  test("the row is gone and the machine stays linked once the second name is removed; with the first removed, the second is linked", async () => {
    const b = bench();
    await followedTwice(b);
    const { workbox: _workbox, ...one } = VALUE;
    await b.machines.follow(one);
    const without = b.machines.links().map((each) => each.machine);
    const c = bench();
    await followedTwice(c);
    const { devbox: _devbox, ...other } = VALUE;
    await c.machines.follow(other);
    expect([
      without,
      b.followed,
      c.machines.links().map((each) => each.machine),
    ]).toEqual([
      ["devbox", "vm"],
      ["devbox", "vm"],
      ["vm", "workbox"],
    ]);
    b.life.abort();
    c.life.abort();
  });
});

describe("what machines.links answers for a link", () => {
  test("a machine answers the ssh host that reaches it, never its name, and a changed host is answered once it is linked again", async () => {
    const { clock, machines, life } = bench();
    await machines.follow({ devbox: "tend-devbox" });
    await pass(clock, 2_000);
    const first = machines.links().map((one) => [one.machine, one.host]);
    await machines.follow({ devbox: "tend-devbox-2" });
    await pass(clock, 2_000);
    expect([
      first,
      machines.links().map((one) => [one.machine, one.host]),
    ]).toEqual([[["devbox", "tend-devbox"]], [["devbox", "tend-devbox-2"]]]);
    life.abort();
  });

  test("a machine never reached reads down from when it was linked, never connected before its first answer", async () => {
    const { machines, host, life } = bench();
    host("tend-devbox").serving = false;
    await machines.follow({ devbox: "tend-devbox" });
    expect(machines.links()).toEqual([
      {
        machine: "devbox",
        host: "tend-devbox",
        link: { kind: "down", since: new Date(FAKE_START).toISOString() },
        seen: null,
        build: null,
        start: { kind: "starting" },
        ownHandOff: { kind: "clear" },
      },
    ]);
    await settle();
    expect(machines.links()[0]?.link.kind).toBe("down");
    life.abort();
  });

  test("a machine signed out reads signed out", async () => {
    const { machines, host, life } = bench();
    host("tend-devbox").pipe.refuse(devbox, {
      kind: "signed-out",
      cure: CLOUD_SIGN_IN,
    });
    await machines.follow({ devbox: "tend-devbox" });
    await settle();
    expect(machines.links()[0]?.link).toEqual({ kind: "signedOut" });
    expect(reported.splice(0)).toEqual([
      expect.stringContaining(
        "devbox is signed out, so it could not be reached; sign in to devbox again",
      ),
    ]);
    life.abort();
  });

  test("a link that was up and dropped reads down, seen when it was last connected", async () => {
    const { clock, machines, host, life } = bench();
    await machines.follow({ devbox: "tend-devbox" });
    await pass(clock, 2_000);
    host("tend-devbox").serving = false;
    host("tend-devbox").pipe.cut(devbox);
    host("tend-devbox").pipe.refuse(devbox, { kind: "unreachable" });
    await settle();
    await pass(clock, 1_000);
    const [one] = machines.links();
    expect(one?.link.kind).toBe("down");
    expect(one?.seen).toBe(new Date(FAKE_START + 2_000).toISOString());
    life.abort();
  });
});

describe("the machines Home links, as the app's data names them", () => {
  const at = (ms: number): string => new Date(FAKE_START + ms).toISOString();

  test("a machine never reached is not connected and was never connected", async () => {
    const { machines, host, clock, life } = bench();
    host("tend-devbox").serving = false;
    await machines.follow({ devbox: "tend-devbox" });
    await pass(clock, 2_000);
    expect(machines.entries()).toEqual([
      {
        kind: "notConnected",
        machine: "devbox",
        lastConnected: null,
        reach: {
          kind: "down",
          since: at(0),
          cause: "no connection could be opened",
          alerting: false,
        },
        redials: true,
      },
    ]);
    life.abort();
  });

  test("a link is connected, then not connected since it was cut, then connected again, and only those changes and its standing touch the pulse", async () => {
    const b = bench();
    await b.machines.follow({ devbox: "tend-devbox" });
    await pass(b.clock, 2_000);
    const up = [b.machines.entries(), b.touches];
    await pass(b.clock, 60_000);
    const pinged = [b.machines.entries(), b.touches];
    b.host("tend-devbox").pipe.refuse(devbox, { kind: "unreachable" });
    b.host("tend-devbox").pipe.cut(devbox);
    await settle();
    const cut = [b.machines.entries(), b.touches];
    b.host("tend-devbox").pipe.admit(devbox);
    await pass(b.clock, 40_000);
    const back = [b.machines.entries(), b.touches];
    b.life.abort();
    const connected = [{ kind: "connected", machine: "devbox" }];
    const notConnected = [
      {
        kind: "notConnected",
        machine: "devbox",
        lastConnected: at(62_000),
        reach: {
          kind: "down",
          since: at(62_000),
          cause: "no connection could be opened",
          alerting: false,
        },
        redials: true,
      },
    ];
    expect<readonly unknown[]>([up, pinged, cut, back]).toEqual([
      [connected, 2],
      [connected, 2],
      [notConnected, 4],
      [connected, 5],
    ]);
  });

  test("whoever asks to hear of a link connecting hears each time one connects, and stops hearing once it lets go", async () => {
    const b = bench();
    const heard: string[] = [];
    const listening = new AbortController();
    b.machines.connected(() => heard.push("connected"), listening.signal);
    await b.machines.follow({ devbox: "tend-devbox" });
    await pass(b.clock, 2_000);
    const first = [...heard];
    b.host("tend-devbox").pipe.refuse(devbox, { kind: "unreachable" });
    b.host("tend-devbox").pipe.cut(devbox);
    await settle();
    const cut = [...heard];
    b.host("tend-devbox").pipe.admit(devbox);
    await pass(b.clock, 40_000);
    const back = [...heard];
    listening.abort();
    b.host("tend-devbox").pipe.refuse(devbox, { kind: "unreachable" });
    b.host("tend-devbox").pipe.cut(devbox);
    await settle();
    b.host("tend-devbox").pipe.admit(devbox);
    await pass(b.clock, 40_000);
    b.life.abort();
    expect([first, cut, back, heard]).toEqual([
      ["connected"],
      ["connected"],
      ["connected", "connected"],
      ["connected", "connected"],
    ]);
  });
});

describe("the build a linked daemon runs", () => {
  const mismatch = (far: string): Entry => ({
    kind: "link",
    reason: "another build",
    subject: "devbox",
    words: `devbox runs build ${far}, and the machine you sit at runs home-1`,
  });
  const decisions = (logged: readonly Entry[]): readonly (Entry | string)[] =>
    logged.map((one) => (one.reason === "start" ? one.reason : one));

  test("the far daemon says its build when the link connects, and a link no longer connected names none", async () => {
    const b = bench();
    await b.machines.follow({ devbox: "tend-devbox" });
    await pass(b.clock, 2_000);
    expect(
      b.machines
        .links()
        .map((one): readonly (string | null)[] => [one.link.kind, one.build]),
    ).toEqual([["connected", "far-1"]]);
    b.host("tend-devbox").serving = false;
    b.host("tend-devbox").pipe.refuse(devbox, { kind: "unreachable" });
    b.host("tend-devbox").pipe.cut(devbox);
    await settle();
    await pass(b.clock, 1_000);
    expect(
      b.machines
        .links()
        .map((one): readonly (string | null)[] => [one.link.kind, one.build]),
    ).toEqual([["down", null]]);
    b.life.abort();
  });

  test("the far build is heard again after a redial, and a build that differs from Home's is logged once per connection", async () => {
    const b = bench();
    await b.machines.follow({ devbox: "tend-devbox" });
    await pass(b.clock, 2_000);
    expect(decisions(b.logged)).toEqual(["start", mismatch("far-1")]);
    b.farBuild = "far-2";
    b.host("tend-devbox").pipe.cut(devbox);
    await settle();
    await pass(b.clock, 2_000);
    expect(
      b.machines
        .links()
        .map((one): readonly (string | null)[] => [one.link.kind, one.build]),
    ).toEqual([["connected", "far-2"]]);
    await pass(b.clock, 40_000);
    expect(decisions(b.logged)).toEqual([
      "start",
      mismatch("far-1"),
      mismatch("far-2"),
    ]);
    b.life.abort();
  });

  test("a far daemon that runs Home's build is not logged", async () => {
    const b = bench();
    b.farBuild = "home-1";
    await b.machines.follow({ devbox: "tend-devbox" });
    await pass(b.clock, 2_000);
    b.host("tend-devbox").pipe.cut(devbox);
    await settle();
    await pass(b.clock, 2_000);
    expect([
      b.machines.links().map((one): string | null => one.build),
      decisions(b.logged),
    ]).toEqual([["home-1"], ["start"]]);
    b.life.abort();
  });
});

describe("the presses on a linked machine", () => {
  test("Reconnect dials again now, past the wait its redials have grown to", async () => {
    const { clock, machines, host, life } = bench();
    host("tend-devbox").serving = false;
    await machines.follow({ devbox: "tend-devbox" });
    await pass(clock, 20_000);
    const opened = host("tend-devbox").opens;
    expect(
      await machines.press({ machine: "devbox", verb: "reconnect" }),
    ).toEqual(done("redialled", "devbox"));
    await settle();
    expect(host("tend-devbox").opens).toBe(opened + 1);
    life.abort();
  });

  test("while a Restart's start is in flight and the link stays down past Home's patience, Home starts nothing more", async () => {
    const { clock, machines, host, life } = bench();
    const at = host("tend-devbox");
    await machines.follow({ devbox: "tend-devbox" });
    await pass(clock, 2_000);
    expect(machines.link(devbox)?.state().kind).toBe("connected");
    at.holds = true;
    const restarting = machines.press({ machine: "devbox", verb: "restart" });
    await settle();
    at.lanes = false;
    at.pipe.cut(devbox);
    await settle();
    await pass(clock, PING_WAIT_MS + START_PATIENCE_MS);
    expect(at.runs).toBe(2);
    at.holds = false;
    at.held?.();
    expect(await restarting).toEqual(done("started", "devbox"));
    life.abort();
  });

  test("a daemon alive there whose link stays down past Home's patience is looked at, not stopped", async () => {
    const { clock, machines, host, life, logged } = bench();
    const at = host("tend-devbox");
    await machines.follow({ devbox: "tend-devbox" });
    await pass(clock, 2_000);
    expect(machines.link(devbox)?.state().kind).toBe("connected");
    at.lanes = false;
    at.pipe.cut(devbox);
    await settle();
    await pass(clock, PING_WAIT_MS);
    expect([
      at.scripts.length,
      at.scripts[1]?.includes("'--if-free'"),
      at.served,
      at.alive,
      at.stops,
    ]).toEqual([2, true, 1, true, []]);
    expect(logged.at(-1)?.reason).toBe("look");
    life.abort();
  });

  test("Restart starts the daemon again, and is refused while one is being started", async () => {
    const { clock, machines, host, life } = bench();
    const at = host("tend-devbox");
    at.holds = true;
    await machines.follow({ devbox: "tend-devbox" });
    await settle();
    expect(
      await machines.press({ machine: "devbox", verb: "restart" }),
    ).toEqual(refused("invalid", "devbox's daemon is being started already"));
    at.holds = false;
    at.held?.();
    await pass(clock, 35_000);
    expect(machines.link(devbox)?.state().kind).toBe("connected");
    expect(
      await machines.press({ machine: "devbox", verb: "restart" }),
    ).toEqual(done("started", "devbox"));
    expect(at.scripts).toHaveLength(2);
    life.abort();
  });

  test("a daemon Home starts is dialled as soon as its start answers, not when the wait its redials have grown to comes round", async () => {
    const { clock, machines, host, life } = bench();
    const at = host("tend-devbox");
    at.holds = true;
    await machines.follow({ devbox: "tend-devbox" });
    await pass(clock, 20_000);
    expect(machines.link(devbox)?.state().kind).not.toBe("connected");
    at.holds = false;
    at.held?.();
    await settle();
    expect(machines.link(devbox)?.state().kind).toBe("connected");
    life.abort();
  });

  test("Reload and Sync are refused, each saying what is missing", async () => {
    const { machines, life } = bench();
    await machines.follow({ devbox: "tend-devbox" });
    expect(await machines.press({ machine: "devbox", verb: "reload" })).toEqual(
      refused(
        "invalid",
        "devbox's daemon cannot be reloaded: a daemon on another machine has no reload call yet; Restart starts it again",
      ),
    );
    expect(await machines.press({ machine: "devbox", verb: "sync" })).toEqual(
      refused(
        "invalid",
        "devbox cannot be synced: this Tend stages no builds on other machines yet",
      ),
    );
    life.abort();
  });

  test("a press on a machine not linked is refused naming the closest linked ones", async () => {
    const { machines, life } = bench();
    await machines.follow({ devbox: "tend-devbox" });
    expect(
      await machines.press({ machine: "devbax", verb: "reconnect" }),
    ).toEqual(
      refused(
        { kind: "unknown", closest: ["devbox"] },
        "Tend links no machine devbax",
      ),
    );
    life.abort();
  });
});

describe("a machine Home puts its own build on", () => {
  type Placing = {
    readonly readied: string[];
    readonly swept: string[];
    readonly handed: string[];
    interrupts: boolean;
    refuses: string | null;
    held: (() => void) | null;
    holds: boolean;
    asked: (() => void) | null;
    asks: boolean;
    readonly builds: string[];
    handOff: OwnHandOff;
    throws: Error | null;
    sending: (() => void) | null;
    slow: boolean;
  };

  const placingOn = (): { readonly b: Bench; readonly seen: Placing } => {
    const seen: Placing = {
      readied: [],
      swept: [],
      handed: [],
      interrupts: false,
      refuses: null,
      held: null,
      holds: false,
      asked: null,
      asks: false,
      builds: [],
      handOff: { kind: "clear" },
      throws: null,
      sending: null,
      slow: false,
    };
    const at: { bench: Bench | null } = { bench: null };
    const shape: Shape = (reach) => (machine, alias) => ({
      ...toldReach(reach, FAR)(machine, alias),
      otherBuild: "replaced",
      ready: async (doing, signal) => {
        seen.readied.push(machine);
        if (seen.asks)
          await new Promise<void>((resolve) => {
            seen.asked = resolve;
          });
        doing({
          kind: "placing",
          build: HOME_BUILD,
          step: { kind: "fetching" },
        });
        if (seen.holds)
          await new Promise<void>((resolve, reject) => {
            seen.held = resolve;
            signal.addEventListener("abort", () => reject(signal.reason), {
              once: true,
            });
          });
        if (seen.interrupts) throw new Error("transfer interrupted");
        if (seen.refuses !== null)
          return { kind: "refused", why: seen.refuses };
        const next = seen.builds.shift();
        if (next !== undefined && at.bench !== null) at.bench.farBuild = next;
        return { kind: "ready", far: FAR };
      },
      linked: async () => {
        seen.swept.push(machine);
        return { kind: "done" };
      },
      handOwn: async () => {
        seen.handed.push(machine);
        if (seen.slow)
          await new Promise<void>((resolve) => {
            seen.sending = resolve;
          });
        if (seen.throws !== null) throw seen.throws;
        return seen.handOff.kind === "failed"
          ? { kind: "refused", why: seen.handOff.why }
          : { kind: "done" };
      },
      ownHandOff: () => seen.handOff,
    });
    const b = benchOf(shape, NOT_STOPPED);
    at.bench = b;
    return { b, seen };
  };

  test("each start places it first, and the row says placing, then starting, then nothing once it is up", async () => {
    const { b, seen } = placingOn();
    seen.builds.push("home-1");
    seen.holds = true;
    await b.machines.follow({ devbox: "tend-devbox" });
    await settle();
    const whilePlacing = b.machines.links()[0]?.start;
    seen.holds = false;
    seen.held?.();
    await pass(b.clock, 2_000);
    expect([
      whilePlacing,
      b.machines.links()[0]?.start,
      seen.readied,
      b.host("tend-devbox").scripts.length,
    ]).toEqual([
      { kind: "placing", build: HOME_BUILD, step: { kind: "fetching" } },
      { kind: "steady" },
      ["devbox"],
      1,
    ]);
    b.life.abort();
  });

  test("a failed transfer before first contact does not leave the machine updating", async () => {
    const { b, seen } = placingOn();
    b.host("tend-devbox").lanes = false;
    seen.interrupts = true;
    await b.machines.follow({ devbox: "tend-devbox" });
    await settle();
    const link = b.machines.links()[0];
    b.life.abort();
    expect(reported.splice(0)).toEqual([
      expect.stringContaining("transfer interrupted"),
    ]);
    expect(link).toMatchObject({
      link: { kind: "down" },
      start: { kind: "failed" },
    });
  });

  test("a reachable box receiving Tend before its first link is not lost; losing a live link during replacement is still a loss", async () => {
    const { b, seen } = placingOn();
    const host = b.host("tend-devbox");
    host.lanes = false;
    seen.builds.push("far-1", "home-1");
    seen.holds = true;
    await b.machines.follow({ devbox: "tend-devbox" });
    await settle();
    const status = () => [b.machines.entries()[0], b.machines.links()[0]];
    const placing = status();
    seen.held?.();
    await pass(b.clock, 2_000);
    const replacing = status();
    host.pipe.refuse(devbox, { kind: "unreachable" });
    host.pipe.cut(devbox);
    await settle();
    const lost = status();
    host.pipe.admit(devbox);
    seen.holds = false;
    seen.held?.();
    await pass(b.clock, 2_000);
    const recovered = status();
    b.life.abort();
    expect(recovered).toMatchObject([
      { kind: "connected" },
      {
        link: { kind: "connected" },
        start: { kind: "steady" },
        build: HOME_BUILD,
      },
    ]);
    expect(placing).toMatchObject([
      { kind: "notConnected", reach: { kind: "trying" } },
      { link: { kind: "updating" }, start: { kind: "placing" } },
    ]);
    expect(replacing).toMatchObject([
      { kind: "connected" },
      { link: { kind: "connected" }, start: { kind: "placing" } },
    ]);
    expect(lost).toMatchObject([
      { kind: "notConnected", reach: { kind: "down" }, redials: true },
      { link: { kind: "down" } },
    ]);
  });

  test("Stop while the build is on its way ends that, stops the daemon there, and is no failure; Start puts it there again", async () => {
    const { b, seen } = placingOn();
    seen.builds.push("home-1");
    seen.holds = true;
    await b.machines.follow({ devbox: "tend-devbox" });
    await settle();
    expect(await b.machines.press({ machine: "devbox", verb: "stop" })).toEqual(
      done("nothingRunning", "devbox"),
    );
    await pass(b.clock, 3 * START_PATIENCE_MS);
    expect([
      seen.readied,
      b.host("tend-devbox").stops.length,
      b.host("tend-devbox").scripts.length,
      b.machines.links()[0]?.start,
      b.machines.entries()[0],
    ]).toMatchObject([
      ["devbox"],
      1,
      0,
      { kind: "steady" },
      { kind: "notConnected", reach: { kind: "stopped" } },
    ]);
    seen.holds = false;
    expect(
      await b.machines.press({ machine: "devbox", verb: "start" }),
    ).toEqual(done("started", "devbox"));
    await pass(b.clock, 2_000);
    expect(b.machines.entries()).toEqual([
      { kind: "connected", machine: "devbox" },
    ]);
    b.life.abort();
  });

  test("while the machine is asked what it runs, before anything is placed, the row says it is being asked", async () => {
    const { b, seen } = placingOn();
    seen.builds.push("home-1");
    seen.asks = true;
    await b.machines.follow({ devbox: "tend-devbox" });
    await settle();
    const whileAsking = b.machines.links()[0]?.start;
    seen.asks = false;
    seen.asked?.();
    await pass(b.clock, 2_000);
    expect([whileAsking, b.machines.links()[0]?.start]).toEqual([
      { kind: "asking" },
      { kind: "steady" },
    ]);
    b.life.abort();
  });

  test("a daemon there of another build is replaced by Home's: placed and started again, logged, and then the builds the machine you sit at no longer runs are swept", async () => {
    const { b, seen } = placingOn();
    seen.builds.push("far-1", "home-1");
    await b.machines.follow({ devbox: "tend-devbox" });
    await pass(b.clock, 4_000);
    expect([
      seen.readied,
      b.host("tend-devbox").scripts.length,
      b.logged.length,
      String(b.machines.links()[0]?.build),
      seen.swept,
    ]).toEqual([["devbox", "devbox"], 2, 2, "home-1", ["devbox"]]);
    b.life.abort();
  });

  test("nothing is swept while the daemon that answers runs another build", async () => {
    const { b, seen } = placingOn();
    seen.builds.push("far-1", "far-2");
    await b.machines.follow({ devbox: "tend-devbox" });
    await pass(b.clock, 4_000);
    expect([seen.swept, String(b.machines.links()[0]?.build)]).toEqual([
      [],
      "far-2",
    ]);
    b.life.abort();
    reported.splice(0);
  });

  test("a daemon that still answers the build Home replaced is reported, not started again and again", async () => {
    const { b, seen } = placingOn();
    seen.builds.push("far-1", "far-1");
    await b.machines.follow({ devbox: "tend-devbox" });
    await pass(b.clock, 4_000);
    expect([seen.readied.length, reported.splice(0)]).toEqual([
      2,
      [
        "the build of the machine you sit at did not take the place of another on devbox: devbox still runs build far-1 after the machine you sit at put home-1 there and started it",
      ],
    ]);
    b.life.abort();
  });

  test("a place refused says why in the row and the start is reported, and the next start tries again", async () => {
    const { b, seen } = placingOn();
    seen.refuses =
      "devbox runs Linux aarch64, and the machine you sit at has Tend for linux-x64 only";
    await b.machines.follow({ devbox: "tend-devbox" });
    await settle();
    expect([
      b.machines.links()[0]?.start,
      b.host("tend-devbox").scripts.length,
    ]).toEqual([{ kind: "failed", why: seen.refuses }, 0]);
    expect(reported.splice(0)).toEqual([expect.stringContaining(seen.refuses)]);
    await pass(b.clock, START_PATIENCE_MS);
    expect(seen.readied).toEqual(["devbox", "devbox"]);
    expect(reported.splice(0)).toEqual([expect.stringContaining(seen.refuses)]);
    b.life.abort();
  });

  test("your folder is handed each time the link to Home's build comes up and each time Home's code reloads while it is up, and never while it is down or runs another build", async () => {
    const { b, seen } = placingOn();
    seen.builds.push("far-1", "home-1");
    await b.machines.follow({ devbox: "tend-devbox" });
    b.machines.codeReloaded();
    await pass(b.clock, 4_000);
    const up = [...seen.handed];
    b.machines.codeReloaded();
    await settle();
    const reloaded = [...seen.handed];
    b.host("tend-devbox").lanes = false;
    b.host("tend-devbox").pipe.cut(devbox);
    await settle();
    b.machines.codeReloaded();
    await settle();
    const down = [...seen.handed];
    b.host("tend-devbox").lanes = true;
    await pass(b.clock, 4_000);
    expect([
      up,
      reloaded,
      down,
      seen.handed,
      String(b.machines.links()[0]?.build),
    ]).toEqual([
      ["devbox"],
      ["devbox", "devbox"],
      ["devbox", "devbox"],
      ["devbox", "devbox", "devbox"],
      "home-1",
    ]);
    b.life.abort();
  });

  test("how the last hand-off of your folder went is on the link's row, and the link reports nothing of it a second time", async () => {
    const { b, seen } = placingOn();
    seen.builds.push("home-1");
    await b.machines.follow({ devbox: "tend-devbox" });
    await pass(b.clock, 2_000);
    const clear = b.machines.links()[0]?.ownHandOff;
    seen.handOff = {
      kind: "failed",
      why: "your folder /own could not be put on devbox: devbox could not be reached",
    };
    b.machines.codeReloaded();
    await settle();
    const failed = b.machines.links()[0]?.ownHandOff;
    seen.handOff = { kind: "clear" };
    b.machines.codeReloaded();
    await settle();
    expect([
      clear,
      failed,
      b.machines.links()[0]?.ownHandOff,
      reported,
    ]).toEqual([
      { kind: "clear" },
      {
        kind: "failed",
        why: "your folder /own could not be put on devbox: devbox could not be reached",
      },
      { kind: "clear" },
      [],
    ]);
    b.life.abort();
  });

  const NOT_PUT: OwnHandOff = {
    kind: "failed",
    why: "your folder /own could not be put on devbox: devbox is signed out: sign in to it again",
  };

  const failing = async () => {
    const { b, seen } = placingOn();
    seen.builds.push("home-1");
    seen.handOff = NOT_PUT;
    await b.machines.follow({ devbox: "tend-devbox" });
    await pass(b.clock, 2_000);
    return { b, seen, sent: () => seen.handed.length };
  };

  test("a hand-off of your folder that failed is tried again until it lands, which is told, and then no more", async () => {
    const { b, seen, sent } = await failing();
    const first = sent();
    await pass(b.clock, OWN_RETRY_MS);
    const again = sent();
    seen.handOff = { kind: "clear" };
    const touches = b.touches;
    await pass(b.clock, 2 * OWN_RETRY_MS);
    const landed = sent();
    expect(b.touches).toBeGreaterThan(touches);
    await pass(b.clock, 2 * OWN_RETRY_MOST_MS);
    expect([first, again, landed, sent()]).toEqual([1, 2, 3, 3]);
    b.life.abort();
  });

  test("the wait between tries grows to five minutes, and a reload is handed at once and starts it over", async () => {
    const { b, sent } = await failing();
    await pass(b.clock, 15 * OWN_RETRY_MS);
    const grown = sent();
    await pass(b.clock, OWN_RETRY_MOST_MS - 5_000);
    const waiting = sent();
    await pass(b.clock, 5_000);
    const most = sent();
    b.machines.codeReloaded();
    await settle();
    const reloaded = sent();
    await pass(b.clock, OWN_RETRY_MS);
    expect([grown, waiting, most, reloaded, sent()]).toEqual([5, 5, 6, 7, 8]);
    b.life.abort();
  });

  test("reloads while a slow hand-off is under way leave one more to do, however many they are", async () => {
    const { b, seen, sent } = await failing();
    seen.slow = true;
    await pass(b.clock, OWN_RETRY_MS);
    for (let n = 0; n < 5; n += 1) b.machines.codeReloaded();
    await settle();
    const underWay = sent();
    seen.sending?.();
    await settle();
    const next = sent();
    seen.sending?.();
    await settle();
    expect([underWay, next, sent()]).toEqual([2, 3, 3]);
    b.life.abort();
  });

  test("a reload while a hand-off that lands is under way is handed too", async () => {
    const { b, seen, sent } = await failing();
    seen.handOff = { kind: "clear" };
    seen.slow = true;
    await pass(b.clock, OWN_RETRY_MS);
    b.machines.codeReloaded();
    seen.slow = false;
    seen.sending?.();
    await settle();
    expect(sent()).toBe(3);
    b.life.abort();
  });

  test("no try goes out while the machine is being started", async () => {
    const { b, seen, sent } = await failing();
    seen.asks = true;
    const restarted = b.machines.press({ machine: devbox, verb: "restart" });
    await pass(b.clock, 3 * OWN_RETRY_MS);
    const starting = sent();
    seen.asks = false;
    seen.refuses = "devbox is signed out: sign in to it again";
    seen.asked?.();
    await restarted;
    await pass(b.clock, 2 * OWN_RETRY_MS);
    expect([starting, sent()]).toEqual([1, 2]);
    reported.length = 0;
    b.life.abort();
  });

  test("a reload that waited behind a slow hand-off does not go out while the machine is being started", async () => {
    const { b, seen, sent } = await failing();
    seen.slow = true;
    await pass(b.clock, OWN_RETRY_MS);
    b.machines.codeReloaded();
    seen.asks = true;
    const restarted = b.machines.press({ machine: devbox, verb: "restart" });
    await settle();
    seen.slow = false;
    seen.sending?.();
    await pass(b.clock, OWN_RETRY_MS);
    const starting = sent();
    seen.asks = false;
    seen.refuses = "devbox is signed out: sign in to it again";
    seen.asked?.();
    await restarted;
    await pass(b.clock, OWN_RETRY_MS);
    expect([starting, sent()]).toEqual([2, 3]);
    reported.length = 0;
    b.life.abort();
  });

  test("your folder saved during a start that is refused is handed once the start is over", async () => {
    const { b, seen, sent } = await failing();
    seen.handOff = { kind: "clear" };
    await pass(b.clock, OWN_RETRY_MS);
    const landed = sent();
    seen.asks = true;
    const restarted = b.machines.press({ machine: devbox, verb: "restart" });
    await settle();
    b.machines.codeReloaded();
    await settle();
    const starting = sent();
    seen.asks = false;
    seen.refuses = "devbox is signed out: sign in to it again";
    seen.asked?.();
    await restarted;
    await pass(b.clock, OWN_RETRY_MS);
    expect([landed, starting, sent()]).toEqual([2, 2, 3]);
    reported.length = 0;
    b.life.abort();
  });

  test("a hand-off that fails is told at once, so its row shows why", async () => {
    const { b, seen } = await failing();
    seen.handOff = { kind: "clear" };
    await pass(b.clock, OWN_RETRY_MS);
    const touches = b.touches;
    seen.handOff = NOT_PUT;
    b.machines.codeReloaded();
    await settle();
    expect(b.touches).toBeGreaterThan(touches);
    b.life.abort();
  });

  test("a hand-off that throws is reported and tried again", async () => {
    const { b, seen } = placingOn();
    seen.builds.push("home-1");
    seen.throws = new Error("the pipe broke");
    await b.machines.follow({ devbox: "tend-devbox" });
    await pass(b.clock, 2_000);
    seen.throws = null;
    await pass(b.clock, 2 * OWN_RETRY_MS);
    expect([seen.handed.length, reported.splice(0)]).toEqual([
      2,
      ["putting your folder on devbox failed: the pipe broke"],
    ]);
    b.life.abort();
  });

  test("a failed hand-off is not tried again while the link is down, nor once the machine is unlinked", async () => {
    const { b, sent } = await failing();
    b.host("tend-devbox").lanes = false;
    b.host("tend-devbox").pipe.cut(devbox);
    await pass(b.clock, 2 * OWN_RETRY_MS);
    const down = sent();
    b.host("tend-devbox").lanes = true;
    await b.machines.press({ machine: devbox, verb: "reconnect" });
    await pass(b.clock, 2_000);
    const up = sent();
    await b.machines.follow({});
    await pass(b.clock, 2 * OWN_RETRY_MOST_MS);
    expect([down, up, sent()]).toEqual([1, 2, 2]);
    b.life.abort();
  });

  test("another build heard again while it is being replaced is not started a second time", async () => {
    const { b, seen } = placingOn();
    seen.builds.push("far-1", "home-1");
    seen.holds = true;
    await b.machines.follow({ devbox: "tend-devbox" });
    await settle();
    seen.held?.();
    await pass(b.clock, 2_000);
    b.host("tend-devbox").pipe.cut(devbox);
    await settle();
    await pass(b.clock, 2_000);
    expect([seen.readied.length, b.logged.length]).toEqual([2, 3]);
    seen.holds = false;
    seen.held?.();
    await pass(b.clock, 2_000);
    expect(String(b.machines.links()[0]?.build)).toBe("home-1");
    b.life.abort();
  });
});

const stamp = (ms: number): At => new Date(FAKE_START + ms).toISOString();

const stillWords = `devbox's daemon, pid ${STILL_PID}, was asked to stop and still holds its folder after ${TAKE_OVER_MS / 1000} s: Force stop ends it`;

describe("stopping a linked machine's daemon from its settings", () => {
  const upFirst = async (): Promise<Bench> => {
    const b = bench();
    await b.machines.follow({ devbox: "tend-devbox" });
    await pass(b.clock, 2_000);
    expect(b.machines.link(devbox)?.state().kind).toBe("connected");
    return b;
  };

  test("Stop runs the helper's stop on the far state folder: the daemon ends, the machine reads stopped at the time pressed, and Home neither starts it nor dials it when the wait that used to restart it passes", async () => {
    const b = await upFirst();
    const at = b.host("tend-devbox");
    const touched = b.touches;
    expect(await b.machines.press({ machine: "devbox", verb: "stop" })).toEqual(
      done("stopped", "devbox"),
    );
    expect(at.stops).toEqual([
      "exec '/opt/bun' '/tend/helper.ts' 'stop' '--state' '/far/tend/state' '--ask'\n",
    ]);
    await settle();
    const opened = at.opens;
    await pass(b.clock, 3 * START_PATIENCE_MS);
    expect([
      at.scripts.length,
      at.opens - opened,
      at.alive,
      b.marks.get(devbox),
    ]).toEqual([1, 0, false, stamp(2_000)]);
    expect(b.machines.entries()).toEqual([
      {
        kind: "notConnected",
        machine: "devbox",
        lastConnected: stamp(2_000),
        reach: { kind: "stopped", at: stamp(2_000) },
        redials: false,
      },
    ]);
    expect(b.machines.links()[0]?.start).toEqual({ kind: "steady" });
    expect(b.touches).toBeGreaterThan(touched);
    b.life.abort();
  });

  test("Start clears the mark and starts it, and its link connects again", async () => {
    const b = await upFirst();
    await b.machines.press({ machine: "devbox", verb: "stop" });
    await pass(b.clock, START_PATIENCE_MS);
    expect(
      await b.machines.press({ machine: "devbox", verb: "start" }),
    ).toEqual(done("started", "devbox"));
    await pass(b.clock, 2_000);
    expect([
      b.marks.has(devbox),
      b.machines.entries(),
      b.host("tend-devbox").scripts.length,
    ]).toEqual([false, [{ kind: "connected", machine: "devbox" }], 2]);
    await pass(b.clock, 3 * START_PATIENCE_MS);
    expect(b.host("tend-devbox").scripts.length).toBe(2);
    b.life.abort();
  });

  test("Restart on a stopped machine clears the mark and starts it as Start does", async () => {
    const b = await upFirst();
    await b.machines.press({ machine: "devbox", verb: "stop" });
    expect(
      await b.machines.press({ machine: "devbox", verb: "restart" }),
    ).toEqual(done("started", "devbox"));
    await pass(b.clock, 2_000);
    expect([
      b.marks.has(devbox),
      b.machines.link(devbox)?.state().kind,
    ]).toEqual([false, "connected"]);
    b.life.abort();
  });

  test("Home started again while a machine is stopped keeps it stopped: nothing is started there and its link is not dialled", async () => {
    const b = benchOf(
      (reach) => toldReach(reach, FAR),
      new Map([[devbox, stamp(-60_000)]]),
    );
    await b.machines.follow({ devbox: "tend-devbox" });
    await pass(b.clock, 3 * START_PATIENCE_MS);
    const at = b.host("tend-devbox");
    expect([at.scripts.length, at.opens, b.machines.entries()]).toEqual([
      0,
      0,
      [
        {
          kind: "notConnected",
          machine: "devbox",
          lastConnected: null,
          reach: { kind: "stopped", at: stamp(-60_000) },
          redials: false,
        },
      ],
    ]);
    expect(
      await b.machines.press({ machine: "devbox", verb: "start" }),
    ).toEqual(done("started", "devbox"));
    await pass(b.clock, 2_000);
    expect(b.machines.link(devbox)?.state().kind).toBe("connected");
    b.life.abort();
  });

  test("Stop while the link is down and the far daemon is alive still stops it", async () => {
    const b = await upFirst();
    const at = b.host("tend-devbox");
    at.lanes = false;
    at.pipe.cut(devbox);
    await settle();
    expect([b.machines.link(devbox)?.state().kind, at.alive]).toEqual([
      "down",
      true,
    ]);
    expect(await b.machines.press({ machine: "devbox", verb: "stop" })).toEqual(
      done("stopped", "devbox"),
    );
    expect([at.alive, b.marks.has(devbox)]).toEqual([false, true]);
    b.life.abort();
  });

  test("Stop with nothing running there answers so, and the mark stands", async () => {
    const b = bench();
    const at = b.host("tend-devbox");
    at.serving = false;
    await b.machines.follow({ devbox: "tend-devbox" });
    await settle();
    expect(await b.machines.press({ machine: "devbox", verb: "stop" })).toEqual(
      done("nothingRunning", "devbox"),
    );
    await pass(b.clock, 3 * START_PATIENCE_MS);
    expect([b.marks.has(devbox), at.scripts.length]).toEqual([true, 1]);
    b.life.abort();
  });

  test("a daemon that ignores the ask is refused as still held, the row offers Force stop, and Force stop kills that pid and reads stopped", async () => {
    const b = await upFirst();
    const at = b.host("tend-devbox");
    at.ignores = true;
    expect(await b.machines.press({ machine: "devbox", verb: "stop" })).toEqual(
      refused("invalid", stillWords),
    );
    expect([
      b.machines.links()[0]?.start,
      b.machines.entries()[0]?.kind,
      b.marks.has(devbox),
    ]).toEqual([{ kind: "stillHeld", pid: STILL_PID }, "connected", true]);
    expect(
      await b.machines.press({ machine: "devbox", verb: "forceStop" }),
    ).toEqual(done("stopped", "devbox"));
    expect(at.stops.at(-1)).toBe(
      `exec '/opt/bun' '/tend/helper.ts' 'stop' '--state' '/far/tend/state' '--kill' '${STILL_PID}'\n`,
    );
    await settle();
    expect([b.machines.links()[0]?.start, b.machines.entries()[0]]).toEqual([
      { kind: "steady" },
      {
        kind: "notConnected",
        machine: "devbox",
        lastConnected: stamp(2_000),
        reach: { kind: "stopped", at: stamp(2_000) },
        redials: false,
      },
    ]);
    b.life.abort();
  });

  test("Force stop is refused unless a stop did not take, and nothing is run", async () => {
    const b = await upFirst();
    expect(
      await b.machines.press({ machine: "devbox", verb: "forceStop" }),
    ).toEqual(
      refused(
        "invalid",
        "Force stop ends a daemon that would not stop when asked, and devbox's was not refused a stop: press Stop first",
      ),
    );
    expect(b.host("tend-devbox").stops).toEqual([]);
    b.life.abort();
  });

  test("the row says stopping while the helper runs, and every press waits it out in words", async () => {
    const b = await upFirst();
    const at = b.host("tend-devbox");
    at.holds = true;
    const stopping = b.machines.press({ machine: "devbox", verb: "stop" });
    await settle();
    const presses = await Promise.all(
      (["stop", "start", "restart", "forceStop"] as const).map((verb) =>
        b.machines.press({ machine: "devbox", verb }),
      ),
    );
    expect([b.machines.links()[0]?.start, presses]).toEqual([
      { kind: "stopping" },
      ["stop", "start", "restart", "forceStop"].map(() =>
        refused("invalid", "devbox's daemon is being stopped already"),
      ),
    ]);
    at.holds = false;
    at.held?.();
    expect(await stopping).toEqual(done("stopped", "devbox"));
    b.life.abort();
  });

  test("Stop is refused while the daemon is being started, Start on a machine not stopped is refused, and Reconnect on a stopped one is refused", async () => {
    const b = bench();
    const at = b.host("tend-devbox");
    at.holds = true;
    await b.machines.follow({ devbox: "tend-devbox" });
    await settle();
    const whileStarting = await b.machines.press({
      machine: "devbox",
      verb: "stop",
    });
    at.holds = false;
    at.held?.();
    await pass(b.clock, 2_000);
    const notStopped = await b.machines.press({
      machine: "devbox",
      verb: "start",
    });
    await b.machines.press({ machine: "devbox", verb: "stop" });
    const reconnect = await b.machines.press({
      machine: "devbox",
      verb: "reconnect",
    });
    expect([whileStarting, notStopped, reconnect]).toEqual([
      refused(
        "invalid",
        "devbox's daemon is being started: stop it once it has started",
      ),
      refused(
        "invalid",
        "devbox's daemon was not stopped: Restart starts it again",
      ),
      refused(
        "invalid",
        "devbox is stopped, so its link is not dialled: Start starts it",
      ),
    ]);
    b.life.abort();
  });
});

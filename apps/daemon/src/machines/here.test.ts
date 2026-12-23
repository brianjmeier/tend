import { describe, expect, test } from "bun:test";

import { BuildId, type NewHome } from "../../../../packages/protocol/src/index";
import { fakePipe } from "../../../../packages/pipe/src/fake";
import type { Pipe } from "../../../../packages/pipe/src/index";
import {
  FAKE_START,
  manualClock,
  memFiles,
  seededRandom,
  seqIds,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import type { MachineId, Output } from "../../../../packages/world/src/index";
import {
  AWAY_AFTER_MS,
  farLink,
  link,
  mintLinkCredential,
  serveLink,
  servingNothing,
  type Link,
} from "../link/index";
import {
  machineOf,
  machinesHere,
  type Machines,
  type ThisMachine,
} from "./here";
import { ASK } from "./placer";
import type { FarCommand } from "./start";

const NEW_HOME: NewHome = { kind: "waiting", machines: ["the loft"] };

const devbox = "devbox" as MachineId;
const FAR: FarCommand = {
  helper: ["/opt/bun", "/tend/helper.ts"],
  daemon: ["/opt/bun", "/tend/daemon.ts"],
  log: "/far/daemon.log",
};
const OK: Output = {
  exit: { kind: "code", code: 0 },
  stdout: new Uint8Array(),
  stderr: new Uint8Array(),
};

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 100; tick += 1) await Promise.resolve();
};

type Bench = {
  readonly machines: Machines;
  readonly clock: ManualClock;
  readonly reported: string[];
  readonly reached: string[];
  readonly scripts: string[];
  readonly life: AbortController;
};

const bench = (
  here: (reach: (alias: string) => Pipe) => ThisMachine,
): Bench => {
  const reported: string[] = [];
  const reached: string[] = [];
  const scripts: string[] = [];
  const pipe = fakePipe();
  pipe.shell(devbox, (script) => {
    scripts.push(new TextDecoder().decode(script));
    return OK;
  });
  const life = new AbortController();
  const clock = manualClock(FAKE_START);
  const machines = machinesHere(
    here((alias) => {
      reached.push(alias);
      return pipe;
    }),
    {
      world: {
        clock,
        ids: seqIds(),
        random: seededRandom(3n),
        files: memFiles(),
      },
      own: async () => ({ kind: "none" }),
      report: (what, error) =>
        reported.push(
          `${what}: ${error instanceof Error ? error.message : String(error)}`,
        ),
      life: life.signal,
      listings: {
        follow: () => {},
        keepOnly: async () => {},
        tendies: () => [],
      },
      heard: {
        seen: () => null,
        keep: async () => {},
        keepOnly: async () => {},
        stopped: () => null,
        markStopped: async () => {},
      },
      serves: servingNothing(devbox),
      upward: () => null,
      build: BuildId.spelled("home-1"),
      log: () => {},
      newHome: () => NEW_HOME,
      unreached: () => null,
      touched: () => {},
    },
  );
  return { machines, clock, reported, reached, scripts, life };
};

const told = (reach: (alias: string) => Pipe): ThisMachine => ({
  kind: "dialing",
  far: { kind: "told", far: FAR, reach },
});

const untold = (): ThisMachine => ({
  kind: "dialing",
  far: { kind: "not-told" },
});

const linked = (): ThisMachine => ({
  kind: "linked",
  machine: devbox,
  credential: mintLinkCredential({ random: seededRandom(4n) }),
  askToStop: () => {},
  own: null,
});

describe("which machine a daemon is", () => {
  test("Home is the protocol's Home machine, and a linked daemon is the machine it was named", () => {
    expect<readonly string[]>([
      machineOf(untold()),
      machineOf(linked()),
    ]).toEqual(["local", "devbox"]);
  });
});

describe("Home told how a linked machine runs Tend", () => {
  test("links the machines the setting names at start, starting each one's daemon at its host", async () => {
    const b = bench(told);
    await b.machines.start({ devbox: "devbox-host" });
    await settle();
    expect([
      b.reached,
      b.scripts.length,
      b.machines.links().map((one) => one.machine),
      b.machines.reaches(),
      b.machines.link(devbox) === null,
    ]).toEqual([["devbox-host"], 1, ["devbox"], ["devbox"], false]);
    expect(b.reported).toEqual([]);
    b.life.abort();
  });

  test("a value that is not a map of machines to hosts is refused before it is written, naming why, and links nothing", async () => {
    const b = bench(told);
    expect(b.machines.refusal({ local: "home-host" })).toContain(
      "which is this machine, the one you sit at",
    );
    expect(b.machines.refusal({ devbox: "devbox-host" })).toBeNull();
    await b.machines.start("devbox");
    expect([b.reached, b.reported.length]).toEqual([[], 1]);
    b.life.abort();
  });
});

describe("Home started with neither --ships nor --far", () => {
  test("refuses a value naming a machine, saying it has nothing to put there, and takes one naming none", () => {
    const b = bench(untold);
    expect(b.machines.refusal({ devbox: "devbox-host" })).toBe(
      "machines.linked names devbox, but this daemon was started with neither --ships nor --far, so it has nothing to put on another machine and links none",
    );
    expect(b.machines.refusal({})).toBeNull();
  });

  test("a setting that already names a machine is reported once at start, its row says Home has nothing to put there, and nothing is linked or reached", async () => {
    const b = bench(untold);
    await b.machines.start({ devbox: "devbox-host" });
    const named = b.machines.links();
    await b.machines.start({});
    expect([
      b.reported,
      b.reached,
      b.machines.links(),
      b.machines.reaches(),
    ]).toEqual([
      [
        "machines.linked as it stands is not followed: machines.linked names devbox, but this daemon was started with neither --ships nor --far, so it has nothing to put on another machine and links none",
      ],
      [],
      [],
      [],
    ]);
    expect(named).toEqual([
      {
        machine: "devbox",
        host: "devbox-host",
        link: { kind: "down", since: new Date(FAKE_START).toISOString() },
        seen: null,
        build: null,
        start: { kind: "nothingToPlace" },
        ownHandOff: { kind: "clear" },
      },
    ]);
    expect(
      (await b.machines.press({ machine: "devbox", verb: "reconnect" })).kind,
    ).toBe("refused");
  });
});

describe("Home started with neither --ships nor --far, a machine named", () => {
  test("answers the ssh host the setting names for it, and a changed host keeps when it was named", async () => {
    const b = bench(untold);
    await b.machines.start({ devbox: "devbox-host" });
    b.reported.splice(0);
    b.clock.advance(5_000);
    await b.machines.follow({ devbox: "devbox-host-2" });
    expect(
      b.machines.links().map((one) => [one.machine, one.host, one.link]),
    ).toEqual([
      [
        "devbox",
        "devbox-host-2",
        { kind: "down", since: new Date(FAKE_START).toISOString() },
      ],
    ]);
  });
});

describe("Home told by --ships what it can put on other machines", () => {
  test("links each machine the setting names, and before starting it asks the machine its home and system over the machine's ssh", async () => {
    const ships = (reach: (alias: string) => Pipe): ThisMachine => ({
      kind: "dialing",
      far: {
        kind: "ships",
        ships: {
          folder: "/ships",
          build: BuildId.spelled("home-1"),
          archives: [],
          from: null,
        },
        shell: reach,
        lanes: () => reach,
        local: null,
        cache: null,
        fetchArchive: null,
      },
    });
    const b = bench(ships);
    await b.machines.start({ devbox: "devbox-host" });
    await settle();
    expect([b.reached, b.scripts, b.machines.reaches()]).toEqual([
      ["devbox-host"],
      [ASK],
      ["devbox"],
    ]);
    expect(b.machines.links()[0]?.start).toEqual({
      kind: "failed",
      why: 'devbox did not say where its home folder is: it said ""',
    });
    b.reported.splice(0);
    b.life.abort();
  });
});

describe("a daemon on a linked machine", () => {
  test("lists no links and reaches Home alone, refuses the setting and every press saying links run from Home, and follows nothing at start", async () => {
    const b = bench(linked);
    await b.machines.start({ devbox: "devbox-host" });
    const pressed = await b.machines.press({
      machine: "devbox",
      verb: "reconnect",
    });
    expect([
      b.machines.links(),
      b.machines.reaches(),
      b.reported,
      b.reached,
    ]).toEqual([[], ["local"], [], []]);
    expect(b.machines.refusal({})).toContain(
      "links run from the machine you sit at",
    );
    expect(pressed.kind === "refused" ? pressed.refusal.why : "").toBe(
      "devbox is not pressed here: links run from the machine you sit at, and this daemon is devbox's",
    );
  });

  test("refuses Stop, Start and Force stop of the machine you sit at as it refuses every press", async () => {
    const b = bench(linked);
    await b.machines.start({});
    const presses = await Promise.all(
      (["stop", "start", "forceStop"] as const).map((verb) =>
        b.machines.press({ machine: "local", verb }),
      ),
    );
    expect(
      presses.map((one) =>
        one.kind === "refused" ? one.refusal.why : one.kind,
      ),
    ).toEqual(
      ["stop", "start", "forceStop"].map(
        () =>
          "local is not pressed here: links run from the machine you sit at, and this daemon is devbox's",
      ),
    );
    expect(b.reached).toEqual([]);
  });
});

describe("a linked daemon's handle on Home", () => {
  test("is the link it serves to Home, handed out for Home alone, and at start it follows Home's listing over it", async () => {
    const life = new AbortController();
    const clock = manualClock(FAKE_START);
    const credential = mintLinkCredential({ random: seededRandom(8n) });
    const up = link(
      "local" as MachineId,
      fakePipe(),
      credential,
      { clock },
      () => {},
      life.signal,
    );
    const followed: (readonly [MachineId, Link])[] = [];
    let upward: Link | null = null;
    const machines = machinesHere(linked(), {
      world: {
        clock,
        ids: seqIds(),
        random: seededRandom(3n),
        files: memFiles(),
      },
      own: async () => ({ kind: "none" }),
      report: () => {},
      life: life.signal,
      listings: {
        tendies: () => [],
        follow: (machine, over) => {
          followed.push([machine, over]);
        },
        keepOnly: async () => {},
      },
      heard: {
        seen: () => null,
        keep: async () => {},
        keepOnly: async () => {},
        stopped: () => null,
        markStopped: async () => {},
      },
      serves: servingNothing(devbox),
      upward: () => upward,
      build: BuildId.spelled("devbox-1"),
      log: () => {},
      newHome: () => NEW_HOME,
      unreached: () => null,
      touched: () => {},
    });
    const before = machines.link("local" as MachineId);
    upward = up;
    await machines.start({});
    const handed = [
      machines.link("local" as MachineId) === up,
      machines.link(devbox),
      machines.link("vm" as MachineId),
    ];
    life.abort();
    expect<readonly unknown[]>([
      before,
      handed,
      followed.map(([machine, over]) => [String(machine), over === up]),
    ]).toEqual([null, [true, null, null], [["local", true]]]);
  });
});

describe("the machines a daemon names in the app's data", () => {
  test("Home with no link names itself alone", async () => {
    const b = bench(untold);
    await b.machines.start({});
    expect(b.machines.entries()).toEqual([
      { kind: "here", machine: "local", newHome: NEW_HOME, unreached: null },
    ]);
  });

  test("Home names itself first, then each machine it links with its link's state", async () => {
    const b = bench(told);
    const before = b.machines.entries();
    await b.machines.start({ devbox: "devbox-host" });
    await settle();
    expect<readonly unknown[]>([before, b.machines.entries()]).toEqual([
      [{ kind: "here", machine: "local", newHome: NEW_HOME, unreached: null }],
      [
        { kind: "here", machine: "local", newHome: NEW_HOME, unreached: null },
        {
          kind: "notConnected",
          machine: "devbox",
          lastConnected: null,
          reach: {
            kind: "down",
            since: new Date(FAKE_START).toISOString(),
            cause: "no connection could be opened",
            alerting: false,
          },
          redials: true,
        },
      ],
    ]);
    b.life.abort();
  });

  test("a linked daemon names itself, then Home with the state of the link Home dials, touching the pulse when it connects, when it is cut and when Home has been out of reach for ten minutes", async () => {
    const life = new AbortController();
    const clock = manualClock(FAKE_START);
    const credential = mintLinkCredential({ random: seededRandom(8n) });
    const pipe = fakePipe();
    const up = farLink(
      pipe.serve(devbox),
      "local" as MachineId,
      credential,
      servingNothing(devbox),
      { clock },
      () => {},
      life.signal,
    );
    let touches = 0;
    const machines = machinesHere(linked(), {
      world: {
        clock,
        ids: seqIds(),
        random: seededRandom(3n),
        files: memFiles(),
      },
      own: async () => ({ kind: "none" }),
      report: () => {},
      life: life.signal,
      listings: {
        follow: () => {},
        keepOnly: async () => {},
        tendies: () => [],
      },
      heard: {
        seen: () => null,
        keep: async () => {},
        keepOnly: async () => {},
        stopped: () => null,
        markStopped: async () => {},
      },
      serves: servingNothing(devbox),
      upward: () => up.link,
      build: BuildId.spelled("devbox-1"),
      log: () => {},
      newHome: () => NEW_HOME,
      unreached: () => null,
      touched: () => {
        touches += 1;
      },
    });
    await machines.start({});
    const unheard = [machines.entries(), touches];
    link(devbox, pipe, credential, { clock }, () => {}, life.signal);
    await settle();
    clock.advance(1_000);
    await settle();
    const heard = [machines.entries(), touches];
    clock.advance(5_000);
    pipe.refuse(devbox, { kind: "unreachable" });
    pipe.cut(devbox);
    await settle();
    const cut = [machines.entries(), touches];
    clock.advance(AWAY_AFTER_MS);
    await settle();
    const alerting = [machines.entries(), touches];
    life.abort();
    const self = {
      kind: "here",
      machine: "devbox",
      newHome: NEW_HOME,
      unreached: null,
    };
    const away = {
      kind: "down",
      since: new Date(FAKE_START + 6_000).toISOString(),
      cause: "it has not reached this machine again",
      alerting: false,
    };
    expect<readonly unknown[]>([unheard, heard, cut, alerting]).toEqual([
      [
        [
          self,
          {
            kind: "notConnected",
            machine: "local",
            lastConnected: null,
            reach: { kind: "trying" },
            redials: false,
          },
        ],
        0,
      ],
      [[self, { kind: "connected", machine: "local" }], 1],
      [
        [
          self,
          {
            kind: "notConnected",
            machine: "local",
            lastConnected: new Date(FAKE_START + 6_000).toISOString(),
            reach: away,
            redials: false,
          },
        ],
        2,
      ],
      [
        [
          self,
          {
            kind: "notConnected",
            machine: "local",
            lastConnected: new Date(FAKE_START + 6_000).toISOString(),
            reach: { ...away, alerting: true },
            redials: false,
          },
        ],
        3,
      ],
    ]);
  });
  test("at start it shows Home as last heard at the time kept before the restart, while the link to Home is not back", async () => {
    const life = new AbortController();
    const clock = manualClock(FAKE_START);
    const credential = mintLinkCredential({ random: seededRandom(8n) });
    const up = link(
      "local" as MachineId,
      fakePipe(),
      credential,
      { clock },
      () => {},
      life.signal,
    );
    const kept = "2026-11-19T10:05:00.000Z";
    const machines = machinesHere(linked(), {
      world: {
        clock,
        ids: seqIds(),
        random: seededRandom(3n),
        files: memFiles(),
      },
      own: async () => ({ kind: "none" }),
      report: () => {},
      life: life.signal,
      listings: {
        follow: () => {},
        keepOnly: async () => {},
        tendies: () => [],
      },
      heard: {
        seen: (machine) => (machine === "local" ? kept : null),
        keep: async () => {},
        keepOnly: async () => {},
        stopped: () => null,
        markStopped: async () => {},
      },
      serves: servingNothing(devbox),
      upward: () => up,
      build: BuildId.spelled("devbox-1"),
      log: () => {},
      newHome: () => NEW_HOME,
      unreached: () => null,
      touched: () => {},
    });
    await machines.start({});
    const shown = machines.entries();
    life.abort();
    expect(shown).toEqual([
      { kind: "here", machine: devbox, newHome: NEW_HOME, unreached: null },
      {
        kind: "notConnected",
        machine: "local" as MachineId,
        lastConnected: kept,
        reach: { kind: "trying" },
        redials: false,
      },
    ]);
  });

  test("hears when its link to Home connects, once it has started", async () => {
    const life = new AbortController();
    const clock = manualClock(FAKE_START);
    const credential = mintLinkCredential({ random: seededRandom(8n) });
    const pipe = fakePipe();
    void serveLink(
      pipe.serve("local" as MachineId),
      devbox,
      credential,
      servingNothing("local" as MachineId),
      { clock },
      () => {},
      life.signal,
    );
    const up = link(
      "local" as MachineId,
      pipe,
      credential,
      { clock },
      () => {},
      life.signal,
    );
    const heard: string[] = [];
    const machines = machinesHere(linked(), {
      world: {
        clock,
        ids: seqIds(),
        random: seededRandom(3n),
        files: memFiles(),
      },
      own: async () => ({ kind: "none" }),
      report: () => {},
      life: life.signal,
      listings: {
        follow: () => {},
        keepOnly: async () => {},
        tendies: () => [],
      },
      heard: {
        seen: () => null,
        keep: async () => {},
        keepOnly: async () => {},
        stopped: () => null,
        markStopped: async () => {},
      },
      serves: servingNothing(devbox),
      upward: () => up,
      build: BuildId.spelled("devbox-1"),
      log: () => {},
      newHome: () => NEW_HOME,
      unreached: () => null,
      touched: () => {},
    });
    machines.connected(() => heard.push("connected"), life.signal);
    await machines.start({});
    for (let tick = 0; tick < 300 && heard.length === 0; tick += 1)
      await Promise.resolve();
    life.abort();
    expect(heard).toEqual(["connected"]);
  });
});

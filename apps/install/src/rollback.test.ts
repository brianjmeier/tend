import { describe, expect, test } from "bun:test";

import { BUILD_KEY, infoPlist } from "../../pack/src/app";
import { BuildId, type Json } from "../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type ManualClock,
} from "../../../packages/world/src/fake";
import {
  FileError,
  type Files,
  type Output,
  type Processes,
} from "../../../packages/world/src/index";
import {
  installForHome,
  launchAgentOf,
  systemdUnitOf,
} from "../../../packages/world/src/install";
import {
  beforeSlotOf,
  openBuildWriter,
  parsePartKey,
  readState,
  type PartKey,
} from "../../daemon/src/state/index";
import {
  rollback,
  type RollbackAsked,
  type RollbackWorld,
  type Said,
} from "./rollback";

const HOME = "/Users/someone";
const REPO = "/checkout";
const APPS = "/Applications";
const UID = 501;
const CONF = { name: "Tend", identifier: "dev.tend.window" };
const APP = `${APPS}/Tend.app`;
const AGENT = launchAgentOf(HOME);
const PLACED = installForHome(HOME, "macos");
const DATA = PLACED.kind === "placed" ? PLACED.install.dataDir : "";
const STATE = `${DATA}/state`;
const PREVIOUS = `${DATA}/installs/previous/Tend.app`;
const A = BuildId.spelled("0.1.4+aaaaaaa");
const B = BuildId.spelled("0.1.5+bbbbbbb");
const SLOT = beforeSlotOf(STATE, A);
const ASIDE = `${STATE}/rolled-back-${B}`;
const ROLLED_BACK = `${DATA}/installs/rolled-back/Tend-${B}.app`;

const ASKED: RollbackAsked = {
  repo: REPO,
  applications: APPS,
  machine: { platform: "darwin", arch: "arm64", uid: UID, home: HOME },
  tools: {
    launchctl: "/bin/launchctl",
    pgrep: "/usr/bin/pgrep",
    ditto: "/usr/bin/ditto",
    osascript: "/usr/bin/osascript",
    open: "/usr/bin/open",
  },
  env: [["PATH", "/usr/bin:/bin"]],
};

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);
const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const ended = (code: number, stdout = "", stderr = ""): Output => ({
  exit: { kind: "code", code },
  stdout: encoded(stdout),
  stderr: encoded(stderr),
});
const key = (name: string): PartKey => parsePartKey(name) as PartKey;

type Launchd = {
  loaded: boolean;
  holdsAfterBootout: boolean;
  booted: number;
  refusesBootstrap: boolean;
  windowQuit: boolean;
  movedWhileHeld: boolean;
  opened: string[];
};

type Systemd = { running: boolean; stops: number; starts: number };

type MoveStep = "writePrivate" | "rename";

type Bench = {
  readonly bench: FakeWorld;
  readonly world: RollbackWorld;
  readonly out: string[];
  readonly err: string[];
  readonly launchd: Launchd;
  failOnce(step: MoveStep, path: string): void;
};

const written = async (
  fake: FakeWorld,
  build: BuildId,
  values: readonly (readonly [string, Json])[],
): Promise<void> => {
  const opened = await openBuildWriter(
    fake.world,
    STATE,
    `build ${build}`,
    build,
  );
  if (opened.kind !== "opened") throw new Error(JSON.stringify(opened));
  for (const [name, value] of values)
    await opened.writer.commit(() => new Map([[key(name), value]]));
  await opened.writer.close();
};

const appAt = async (
  fake: FakeWorld,
  path: string,
  build: string,
): Promise<void> => {
  await fake.files.writeAtomic(
    `${path}/Contents/Info.plist`,
    encoded(infoPlist(CONF, build)),
  );
  await fake.files.writeProgram(
    `${path}/Contents/MacOS/tend-window`,
    encoded(`the window of ${build}`),
  );
};

const tree = async (
  files: Files,
  path: string,
): Promise<Record<string, string>> => {
  const found = await files.kind(path);
  if (found.kind === "missing") return {};
  if (found.kind === "file") return { [path]: text(await files.read(path)) };
  const nested = await Promise.all(
    (await files.list(path)).map((child) => tree(files, child)),
  );
  return Object.assign({}, ...nested);
};

const benched = async (launchd: Partial<Launchd> = {}): Promise<Bench> => {
  const bench = fakeWorld(FAKE_START);
  await bench.files.writeAtomic(
    `${REPO}/native/shell/tauri.conf.json`,
    encoded(
      JSON.stringify({ productName: CONF.name, identifier: CONF.identifier }),
    ),
  );
  await written(bench, A, [["notes/a", "by A"]]);
  await written(bench, B, [
    ["notes/a", "by B"],
    ["notes/b", "by B"],
    ["notes/c", "by B"],
    ["notes/d", "by B"],
    ["notes/e", "by B"],
  ]);
  await appAt(bench, APP, B);
  await appAt(bench, PREVIOUS, A);
  const state: Launchd = {
    loaded: true,
    holdsAfterBootout: false,
    booted: 0,
    refusesBootstrap: false,
    windowQuit: false,
    movedWhileHeld: false,
    opened: [],
    ...launchd,
  };
  const launchctl = (args: readonly string[]): Output => {
    const domain = `gui/${UID}`;
    if (
      args[0] === "bootstrap"
        ? args[1] !== domain || args[2] !== AGENT.plist
        : args.at(-1) !== `${domain}/dev.tend.daemon`
    )
      return ended(64, "", "wrong launch agent");
    if (args[0] === "print")
      return state.loaded
        ? ended(0, "\tstate = running\n\tpid = 4242\n")
        : ended(113, "", "Could not find service");
    if (args[0] === "bootout") {
      state.loaded = state.holdsAfterBootout;
      return ended(0);
    }
    if (args[0] === "kill") return ended(0);
    if (args[0] === "bootstrap") {
      if (state.refusesBootstrap)
        return ended(5, "", "Bootstrap failed: 5: Input/output error");
      state.loaded = true;
      state.booted += 1;
      return ended(0);
    }
    return ended(64, "", "unknown");
  };
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd, signal) => {
      if (cmd.program === ASKED.tools.launchctl) return launchctl(cmd.args);
      if (cmd.program === ASKED.tools.osascript) {
        state.windowQuit = true;
        return ended(0);
      }
      if (cmd.program === ASKED.tools.open) {
        state.opened.push(...cmd.args);
        return ended(0);
      }
      return bench.processes.run(cmd, signal);
    },
  };
  let failing: { step: MoveStep; path: string } | null = null;
  const failIfAsked = (step: MoveStep, path: string) => {
    if (failing?.step !== step || failing.path !== path) return;
    failing = null;
    throw new FileError("other", path, "the disk refused this step");
  };
  const files: RollbackWorld["files"] = {
    ...bench.files,
    writePrivate: async (path, bytes) => {
      failIfAsked("writePrivate", path);
      await bench.files.writePrivate(path, bytes);
    },
    rename: async (from, to) => {
      failIfAsked("rename", to);
      if (state.loaded || !state.windowQuit) state.movedWhileHeld = true;
      await bench.files.rename(from, to);
    },
  };
  return {
    bench,
    world: {
      files,
      processes,
      http: bench.http,
      clock: bench.clock,
      databases: bench.world.databases,
    },
    out: [],
    err: [],
    launchd: state,
    failOnce: (step, path) => {
      failing = { step, path };
    },
  };
};

const settled = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

const driven = async (
  clock: ManualClock,
  work: Promise<number>,
): Promise<number> => {
  let done: number | null = null;
  void work.then((value) => {
    done = value;
  });
  for (let steps = 0; steps < 100_000 && done === null; steps += 1) {
    await settled();
    if (done === null) clock.advance(50);
  }
  return done ?? -1;
};

const rolled = (
  held: Bench,
  args: readonly string[],
  asked: RollbackAsked = ASKED,
): Promise<number> => {
  const say: Said = (to, line) =>
    (to === "out" ? held.out : held.err).push(line);
  return driven(held.bench.clock, rollback(held.world, asked, args, say));
};

const untouched = (held: Bench): readonly unknown[] => [
  held.launchd.loaded,
  held.launchd.booted,
  held.launchd.windowQuit,
  held.launchd.opened,
];

const PLAN = [
  `bun run rollback:local returns this Mac to Tend ${A} from ${B}.`,
  `  The state database goes back from revision 6 to revision 1, written by Tend ${A}.`,
  `  Conversations and changes made under Tend ${B} will be lost from the app; they stay on disk in ${ASIDE}.`,
];

const docOf = async (
  fake: FakeWorld,
  dir: string,
): Promise<Record<string, Json>> => {
  const state = await readState(fake.world, dir);
  if (state === null) throw new Error(`${dir} holds no state database`);
  return Object.fromEntries(state.values);
};

const ran = (
  fake: FakeWorld,
  path: string,
  sql: string,
  parameters: readonly unknown[],
): void => {
  const database = fake.world.databases.open(path);
  database.run({ sql, parameters });
  database.close();
};

describe("bun run rollback:local (from apps/cli/src/rollback.ts)", () => {
  test("without --yes it prints the plan and the way to go ahead, and nothing moves", async () => {
    const held = await benched();
    const before = await tree(held.bench.files, "/");
    expect(await rolled(held, [])).toBe(1);
    expect(held.out).toEqual([
      ...PLAN,
      "Run bun run rollback:local --yes to go ahead.",
    ]);
    expect(held.err).toEqual([]);
    expect(untouched(held)).toEqual([true, 0, false, []]);
    expect(await tree(held.bench.files, "/")).toEqual(before);
  });

  test("it says that the earlier version deletes the databases that are stopped now, and says nothing when none is or when that version keeps them", async () => {
    const says = async (states: readonly string[], keeps: boolean) => {
      const held = await benched();
      await held.bench.files.writeAtomic(
        `${DATA}/leasehold/state.json`,
        encoded(
          JSON.stringify({
            leases: Object.fromEntries(
              states.map((state, at) => [
                `l-${at}`,
                { pool: "supabase", state },
              ]),
            ),
          }),
        ),
      );
      if (keeps)
        await held.bench.files.writeAtomic(
          `${PREVIOUS}/Contents/Resources/code/node_modules/leasehold/src/contracts/leases.ts`,
          encoded("export const keeps = true"),
        );
      expect(await rolled(held, [])).toBe(1);
      return held.out.slice(PLAN.length, -1);
    };
    const words = (stopped: string) =>
      `  ${stopped} Tend ${A} deletes a stopped database, with its data, a day after it was last used. Start it again under Resources in Tend and save what you need before you go on.`;
    expect([
      await says(["ready", "stopped", "released"], false),
      await says(["stopped", "stopped"], false),
      await says(["ready"], false),
      await says(["stopped"], true),
    ]).toEqual([
      [words("1 database is stopped now.")],
      [words("2 databases are stopped now.")],
      [],
      [],
    ]);
  });

  test("a record of the leases that cannot be read stops no way back, and the plan says so", async () => {
    const held = await benched();
    await held.bench.files.writeAtomic(
      `${DATA}/leasehold/state.json`,
      encoded("{"),
    );
    expect(await rolled(held, ["--yes"])).toBe(0);
    expect(held.out[PLAN.length]).toStartWith(
      `  Which databases are stopped now could not be read. Tend ${A} deletes a stopped database`,
    );
  });

  const returned = `Returned Tend ${A} to ${APP}; Tend ${B} is at ${ROLLED_BACK}.`;
  const restored = `Restored the state database Tend ${A} kept; the one Tend ${B} wrote is beside it in ${ASIDE}.`;
  const putBack = `Put Tend ${B} back at ${APP}.`;

  test("with --yes: the window quits and the agent is booted out before anything moves, the apps trade places, the kept document is back with the newer one beside it, and the agent is booted in and the app opened", async () => {
    const held = await benched();
    const newer = await held.bench.files.read(`${STATE}/state.db`);
    expect(await rolled(held, ["--yes"])).toBe(0);
    expect(held.err).toEqual([]);
    expect([
      held.launchd.windowQuit,
      held.launchd.movedWhileHeld,
      held.launchd.loaded,
      held.launchd.opened,
    ]).toEqual([true, false, true, [APP]]);
    expect(held.out).toEqual([
      ...PLAN,
      "Stopping the daemon's launch agent dev.tend.daemon.",
      returned,
      restored,
    ]);
    const files = held.bench.files;
    expect(text(await files.read(`${APP}/Contents/Info.plist`))).toContain(
      `<key>${BUILD_KEY}</key>\n  <string>${A}</string>`,
    );
    expect(
      text(await files.read(`${ROLLED_BACK}/Contents/Info.plist`)),
    ).toContain(`<string>${B}</string>`);
    expect(await docOf(held.bench, STATE)).toEqual({ "notes/a": "by A" });
    expect((await readState(held.bench.world, STATE))?.build).toBe(A);
    expect(await files.read(`${ASIDE}/state.db`)).toEqual(newer);
    expect(await docOf(held.bench, ASIDE)).toEqual({
      "notes/a": "by B",
      "notes/b": "by B",
      "notes/c": "by B",
      "notes/d": "by B",
      "notes/e": "by B",
    });
    expect(
      (await files.list(STATE)).map((path) => path.slice(STATE.length + 1)),
    ).toEqual([`rolled-back-${B}`, "state.db", "writer.lock"]);
    expect(held.launchd.booted).toBe(1);
  });

  test("the earlier Tend is started at the priority it was made for, and a value a person set stays", async () => {
    const agentOf = (type: string): string =>
      `<dict>\n\t<key>ProcessType</key>\n\t<string>${type}</string>\n\t<key>Nice</key>\n\t<integer>3</integer>\n</dict>`;
    for (const [before, after] of [
      ["Interactive", "Standard"],
      ["Standard", "Standard"],
      ["Background", "Background"],
    ] as const) {
      const held = await benched();
      await held.bench.files.writeAtomic(AGENT.plist, encoded(agentOf(before)));
      expect(await rolled(held, ["--yes"])).toBe(0);
      expect(text(await held.bench.files.read(AGENT.plist))).toBe(
        agentOf(after),
      );
    }
  });

  test("a launch agent that cannot be written stops the way back before anything moves", async () => {
    const held = await benched();
    const agent = "<key>ProcessType</key><string>Interactive</string>";
    await held.bench.files.writeAtomic(AGENT.plist, encoded(agent));
    const world: RollbackWorld = {
      ...held.world,
      files: {
        ...held.world.files,
        writeAtomic: async (path) => {
          throw new FileError("other", path, "read-only");
        },
      },
    };
    expect(await rolled({ ...held, world }, ["--yes"])).toBe(1);
    expect(held.err).toEqual([
      `${AGENT.plist} could not be set for the earlier Tend, so nothing was moved: ${AGENT.plist}: read-only`,
    ]);
    expect(untouched(held)).toEqual([true, 0, false, []]);
  });

  test("launchd not letting go: nothing was moved, and the words say so", async () => {
    const held = await benched({ holdsAfterBootout: true });
    const before = await tree(held.bench.files, "/");
    expect(await rolled(held, ["--yes"])).toBe(1);
    expect(held.err).toEqual([
      "launchd did not let dev.tend.daemon go: it is still running as pid 4242, so nothing was moved. Run bun run rollback:local --yes again.",
    ]);
    expect(await tree(held.bench.files, "/")).toEqual(before);
  });

  for (const [step, path, changes] of [
    ["createDirAll", `${DATA}/installs/rolled-back`, []],
    ["rename", ROLLED_BACK, []],
    ["rename", APP, []],
    ["writePrivate", `${ASIDE}/state.db`, [returned, putBack]],
    [
      "rename",
      `${ASIDE}/state.db`,
      [
        returned,
        `Left an empty file at ${ASIDE}/state.db. The live state database did not move.`,
        putBack,
      ],
    ],
    ["writePrivate", `${STATE}/state.db`, [returned, putBack]],
    ["rename", `${STATE}/state.db`, [returned, putBack]],
    ["flushFolder", STATE, [returned, restored]],
    ["remove", SLOT, [returned, restored]],
  ] as const) {
    test(`rollback reports exactly the completed changes when ${step} fails at ${path}`, async () => {
      const held = await benched();
      const files = { ...held.world.files };
      if (step === "rename" || step === "writePrivate")
        held.failOnce(step, path);
      else
        files[step] = async (at: string) => {
          throw new FileError("other", at, "the disk refused this step");
        };
      const before = await docOf(held.bench, STATE);
      expect(
        await rolled({ ...held, world: { ...held.world, files } }, ["--yes"]),
      ).toBe(1);
      expect(held.err).toEqual([
        `bun run rollback:local stopped part way: ${path}: the disk refused this step. Only the steps printed above were done; Tend starts again as it stands.`,
      ]);
      const isRestored = step === "flushFolder" || step === "remove";
      const live = isRestored ? A : B;
      const saved = isRestored ? ROLLED_BACK : PREVIOUS;
      expect(text(await files.read(`${APP}/Contents/Info.plist`))).toContain(
        `<string>${live}</string>`,
      );
      expect((await readState(held.bench.world, STATE))?.build).toBe(live);
      expect(text(await files.read(`${saved}/Contents/Info.plist`))).toContain(
        `<string>${isRestored ? B : A}</string>`,
      );
      expect(await docOf(held.bench, isRestored ? ASIDE : STATE)).toEqual(
        before,
      );
      expect(await docOf(held.bench, isRestored ? STATE : SLOT)).toEqual({
        "notes/a": "by A",
      });
      if (step === "rename" && path === `${ASIDE}/state.db`)
        expect(await files.size(path)).toBe(0);
      else if (!isRestored)
        expect((await files.kind(ASIDE)).kind).toBe("missing");
      expect(held.out.slice(PLAN.length)).toEqual([
        "Stopping the daemon's launch agent dev.tend.daemon.",
        ...changes,
      ]);
      expect([
        held.launchd.loaded,
        held.launchd.booted,
        held.launchd.opened,
      ]).toEqual([true, 1, [APP]]);
    });
  }

  test("launchd not taking the agent back says how to start it, and the app still opens", async () => {
    const held = await benched({ refusesBootstrap: true });
    expect(await rolled(held, ["--yes"])).toBe(0);
    expect(held.err).toEqual([
      `launchd did not take ${AGENT.plist} back: Bootstrap failed: 5: Input/output error. Start it with launchctl bootstrap gui/${UID} ${AGENT.plist}.`,
    ]);
    expect(held.launchd.opened).toEqual([APP]);
  });

  test("a second rollback finds a kept app or document taken and picks the next free names", async () => {
    const held = await benched();
    await held.bench.files.writePrivate(
      `${ASIDE}/state.db`,
      encoded("an earlier rollback's"),
    );
    await appAt(held.bench, ROLLED_BACK, B);
    expect(await rolled(held, ["--yes"])).toBe(0);
    expect(held.out.at(-1)).toBe(
      `Restored the state database Tend ${A} kept; the one Tend ${B} wrote is beside it in ${ASIDE}.~2~.`,
    );
    expect(held.out).toContain(
      `Returned Tend ${A} to ${APP}; Tend ${B} is at ${DATA}/installs/rolled-back/Tend-${B}.app.~2~.`,
    );
    expect(text(await held.bench.files.read(`${ASIDE}/state.db`))).toBe(
      "an earlier rollback's",
    );
  });
});

describe("what bun run rollback:local refuses, each in its words", () => {
  const refused = async (
    held: Bench,
    args: readonly string[] = ["--yes"],
  ): Promise<readonly string[]> => {
    const before = await tree(held.bench.files, "/");
    const code = await rolled(held, args);
    expect(await tree(held.bench.files, "/")).toEqual(before);
    expect(untouched(held)).toEqual([true, 0, false, []]);
    expect(held.out).toEqual([]);
    return [String(code), ...held.err];
  };

  test("an argument other than --yes", async () => {
    expect(await refused(await benched(), ["--force"])).toEqual([
      "2",
      "bun run rollback:local takes only --yes, not --force.",
    ]);
  });

  test("an unsupported machine", async () => {
    const held = await benched();
    const code = await rolled(held, [], {
      ...ASKED,
      machine: { ...ASKED.machine, platform: "win32" },
    });
    expect([code, ...held.err]).toEqual([
      2,
      "bun run rollback:local runs on macOS or Linux, and this machine is win32 on arm64.",
    ]);
  });

  test("nothing kept", async () => {
    const held = await benched();
    await held.bench.files.remove(SLOT);
    expect(await refused(held)).toEqual([
      "1",
      `${STATE} keeps no state document from an earlier build; there is nothing to roll back to.`,
    ]);
  });

  test("more than one kept", async () => {
    const held = await benched();
    const other = beforeSlotOf(STATE, BuildId.spelled("0.1.3+0000000"));
    await held.bench.files.writePrivate(`${other}/state.db`, encoded("{}"));
    expect(await refused(held)).toEqual([
      "1",
      `${STATE} keeps more than one earlier state document (before-0.1.3+0000000, before-${A}); keep the one to return to.`,
    ]);
  });

  test("a current database that names no build", async () => {
    const held = await benched();
    ran(
      held.bench,
      `${STATE}/state.db`,
      "update document set build = null",
      [],
    );
    expect(await refused(held)).toEqual([
      "1",
      `The state database at ${STATE}/state.db names no build that wrote it.`,
    ]);
  });

  test("no current database", async () => {
    const held = await benched();
    await held.bench.files.remove(`${STATE}/state.db`);
    expect(await refused(held)).toEqual([
      "1",
      `There is no state database at ${STATE}/state.db.`,
    ]);
  });

  test("a current database that does not read", async () => {
    const held = await benched();
    await held.bench.files.writePrivate(
      `${STATE}/state.db`,
      encoded("these bytes were never a database, and no page of them reads"),
    );
    expect(await refused(held)).toEqual([
      "1",
      `The state database at ${STATE}/state.db does not read as a state database.`,
    ]);
  });

  test("a current database not newer than the kept one", async () => {
    const held = await benched();
    ran(held.bench, `${STATE}/state.db`, "update document set build = ?", [A]);
    expect(await refused(held)).toEqual([
      "1",
      `The state database was written by Tend ${A}, which is not newer than ${A}; there is nothing to roll back.`,
    ]);
  });

  test("a kept database of another build than its slot names", async () => {
    const held = await benched();
    ran(held.bench, `${SLOT}/state.db`, "update document set build = ?", [
      "0.1.3+0000000",
    ]);
    expect(await refused(held)).toEqual([
      "1",
      `${SLOT}/state.db was written by Tend 0.1.3+0000000, not ${A}.`,
    ]);
  });

  test("a kept slot from before SQLite, with the way back by hand", async () => {
    const held = await benched();
    await held.bench.files.remove(SLOT);
    await held.bench.files.writePrivate(`${SLOT}/state.json`, encoded("{}"));
    expect(await refused(held)).toEqual([
      "1",
      `${SLOT} holds a state document from before SQLite, which bun run rollback:local does not return to. By hand: quit Tend, move ${STATE}/state.db and its -wal and -shm files out of ${STATE}, and put the previous app back; it reads ${STATE}/state.json as it was when the database was made, and everything done since is not in it.`,
    ]);
  });

  test("no kept app", async () => {
    const held = await benched();
    await held.bench.files.remove(PREVIOUS);
    expect(await refused(held)).toEqual([
      "1",
      `There is no previous Tend at ${PREVIOUS}.`,
    ]);
  });

  test("a kept app of another build than the kept document", async () => {
    const held = await benched();
    await appAt(held.bench, PREVIOUS, "0.1.3+0000000");
    expect(await refused(held)).toEqual([
      "1",
      `${PREVIOUS} is Tend 0.1.3+0000000, not ${A}, which kept the state document.`,
    ]);
  });

  test("a kept app that names no build", async () => {
    const held = await benched();
    await held.bench.files.writeAtomic(
      `${PREVIOUS}/Contents/Info.plist`,
      encoded("<plist></plist>"),
    );
    expect(await refused(held)).toEqual([
      "1",
      `${PREVIOUS} is Tend of no stated build, not ${A}, which kept the state document.`,
    ]);
  });
});

describe("the Linux rollback pairs the previous app with the state its own build kept", () => {
  const asked = { ...ASKED, machine: { ...ASKED.machine, platform: "linux" } };
  const install = installForHome(HOME, "other");
  if (install.kind === "refused") throw new Error(install.why);
  const data = install.install.dataDir;
  const unit = systemdUnitOf(HOME);
  const previous = unit.appDir + ".previous";
  const setup = async (stop: number, migrated: boolean) => {
    const held = await benched();
    if (!migrated) await held.bench.files.rename(SLOT, DATA + "/untouched");
    await held.bench.files.createDirAll(HOME + "/.local/share");
    await held.bench.files.rename(DATA, data);
    if (!migrated) {
      await held.bench.files.remove(data + "/state");
      await held.bench.files.rename(data + "/untouched", data + "/state");
    }
    for (const [path, build] of [
      [previous, A],
      [unit.appDir, B],
    ] as const) {
      await held.bench.files.writeAtomic(
        path + "/share/tend/build.json",
        encoded(
          JSON.stringify({ ...CONF, build, version: build.split("+")[0] }),
        ),
      );
      for (const program of ["tend-window", "tend-daemon"])
        await held.bench.files.writeProgram(
          path + "/bin/" + program,
          encoded(build),
        );
    }
    await held.bench.files.writeDurable(
      unit.appDir + "/.tend-rollback-from",
      encoded(A),
    );
    const script = (program: string, args: string[], code: number) =>
      held.bench.processes.scriptArgs(program, args, {
        kind: "ends",
        output: ended(code),
      });
    script("pgrep", ["-u", String(UID), "-x", "tend-window"], 1);
    const systemd: Systemd = { running: true, stops: 0, starts: 0 };
    const processes: Processes = {
      ...held.world.processes,
      run: async (cmd, signal) => {
        if (cmd.program !== "systemctl")
          return held.world.processes.run(cmd, signal);
        if (cmd.args[0] !== "--user" || cmd.args[2] !== unit.name)
          return ended(1, "", "wrong user service");
        if (cmd.args[1] === "stop") {
          systemd.stops += 1;
          if (stop !== 0) return ended(stop);
          systemd.running = false;
        }
        if (cmd.args[1] === "start") {
          systemd.starts += 1;
          systemd.running = true;
        }
        return ended(0);
      },
    };
    const http = {
      send: async () => ({
        kind: "response" as const,
        status: 200,
        headers: [],
        body: encoded(JSON.stringify({ build: A })),
      }),
    };
    return { ...held, systemd, world: { ...held.world, processes, http } };
  };
  for (const migrated of [false, true]) {
    test(
      "restores the old app and preserves the new state, migrated = " +
        migrated,
      async () => {
        const held = await setup(0, migrated);
        await held.bench.files.writeAtomic(
          data + "/leasehold/state.json",
          encoded(JSON.stringify({ leases: { l: { state: "stopped" } } })),
        );
        expect(await rolled(held, [], asked)).toBe(1);
        expect(held.out.at(-2)).toStartWith("  1 database is stopped now.");
        await held.bench.files.writeAtomic(
          previous +
            "/share/tend/code/node_modules/leasehold/src/contracts/leases.ts",
          encoded("export const keeps = true"),
        );
        held.out.length = 0;
        expect(await rolled(held, [], asked)).toBe(1);
        expect(held.out.join("\n")).not.toContain("stopped now");
        expect(held.systemd.stops).toBe(0);
        expect(await rolled(held, ["--yes"], asked)).toBe(0);
        expect(
          text(await held.bench.files.read(unit.appDir + "/bin/tend-daemon")),
        ).toBe(A);
        expect(await docOf(held.bench, data + "/state")).toEqual({
          "notes/a": "by A",
        });
        if (migrated)
          expect(
            (await docOf(held.bench, data + "/state/rolled-back-" + B))[
              "notes/b"
            ],
          ).toBe("by B");
        expect([held.systemd.running, held.systemd.starts]).toEqual([true, 1]);
      },
    );
  }
  test("an interrupted update keeps the old app available before the slot is published", async () => {
    const held = await setup(0, true);
    const incoming = unit.appDir.replace(/app$/, ".app.incoming");
    await held.bench.files.rename(previous, incoming);
    await held.bench.files.writeAtomic(
      previous + "/share/tend/build.json",
      encoded("broken"),
    );
    expect(await rolled(held, ["--yes"], asked)).toBe(0);
    expect(
      text(await held.bench.files.read(unit.appDir + "/bin/tend-window")),
    ).toBe(A);
  });

  test("an uncommitted legacy slot is not trusted just because the two executables survived", async () => {
    const held = await setup(0, true);
    await held.bench.files.remove(unit.appDir + "/.tend-rollback-from");
    expect(await rolled(held, ["--yes"], asked)).toBe(1);
    expect(held.systemd.stops).toBe(0);
  });

  test("refused exchange leaves both trees and the database untouched", async () => {
    const held = await setup(0, true);
    const before = await tree(held.bench.files, HOME);
    const files = {
      ...held.world.files,
      exchange: async () => {
        throw new Error("exchange unsupported");
      },
    };
    expect(
      await rolled(
        { ...held, world: { ...held.world, files } },
        ["--yes"],
        asked,
      ),
    ).toBe(1);
    expect(await tree(held.bench.files, HOME)).toEqual(before);
  });

  test("a failed database move reverses with a second durable exchange, never unlinking the live path", async () => {
    const held = await setup(0, true);
    const log: string[] = [];
    const underlying = held.world.files;
    const parent = unit.appDir.slice(0, -4);
    const files: RollbackWorld["files"] = {
      ...underlying,
      exchange: async (one, two) => {
        expect([one, two]).toEqual([unit.appDir, previous]);
        await underlying.exchange(one, two);
        log.push(text(await underlying.read(unit.appDir + "/bin/tend-window")));
      },
      rename: async (from, to) => {
        if (from === unit.appDir || to === unit.appDir)
          throw new Error("live app must not be renamed");
        await underlying.rename(from, to);
      },
      flushFolder: async (path) => {
        if (path === parent) log.push("flushed");
        await underlying.flushFolder(path);
      },
    };
    held.failOnce("rename", data + "/state/rolled-back-" + B + "/state.db");
    expect(
      await rolled(
        { ...held, world: { ...held.world, files } },
        ["--yes"],
        asked,
      ),
    ).toBe(1);
    expect(log.slice(0, 4)).toEqual([A, "flushed", B, "flushed"]);
    expect(text(await files.read(unit.appDir + "/bin/tend-daemon"))).toBe(B);
    expect(text(await files.read(previous + "/bin/tend-daemon"))).toBe(A);
  });

  for (const step of ["flushFolder", "remove"] as const) {
    test(`a late ${step} failure keeps the restored Linux daemon paired with its data and saves the newer work`, async () => {
      const held = await setup(0, true);
      const state = data + "/state";
      const path = step === "flushFolder" ? state : beforeSlotOf(state, A);
      const files = { ...held.world.files };
      files[step] = async (at: string) => {
        if (at === path) throw new Error("cleanup failed");
        await held.world.files[step](at);
      };
      expect(
        await rolled(
          { ...held, world: { ...held.world, files } },
          ["--yes"],
          asked,
        ),
      ).toBe(1);
      expect(held.err).toContain("cleanup failed");
      expect(text(await files.read(unit.appDir + "/bin/tend-daemon"))).toBe(A);
      expect((await readState(held.bench.world, state))?.build).toBe(A);
      expect(await docOf(held.bench, state)).toEqual({ "notes/a": "by A" });
      expect(text(await files.read(previous + "/bin/tend-daemon"))).toBe(B);
      expect(
        (await docOf(held.bench, state + "/rolled-back-" + B))["notes/b"],
      ).toBe("by B");
      expect([held.systemd.running, held.systemd.starts]).toEqual([true, 1]);
    });
  }

  test("even an interrupted reversal leaves both complete apps in place", async () => {
    const held = await setup(0, true);
    const underlying = held.world.files;
    let exchanges = 0;
    const files: RollbackWorld["files"] = {
      ...underlying,
      exchange: async (one, two) => {
        exchanges++;
        if (exchanges === 2) throw new Error("reversal refused");
        await underlying.exchange(one, two);
      },
    };
    held.failOnce("rename", data + "/state/rolled-back-" + B + "/state.db");
    expect(
      await rolled(
        { ...held, world: { ...held.world, files } },
        ["--yes"],
        asked,
      ),
    ).toBe(1);
    for (const program of ["tend-window", "tend-daemon"]) {
      expect(text(await files.read(unit.appDir + "/bin/" + program))).toBe(A);
      expect(text(await files.read(previous + "/bin/" + program))).toBe(B);
    }
  });

  test("refuses a foreign rollback folder without stopping the service", async () => {
    const held = await setup(0, true);
    await held.bench.files.writeAtomic(
      previous + "/share/tend/build.json",
      encoded(
        JSON.stringify({
          ...CONF,
          identifier: "dev.other.app",
          build: A,
          version: "0.1.4",
        }),
      ),
    );
    expect(await rolled(held, ["--yes"], asked)).toBe(1);
    expect(held.err[0]).toContain("No matching Tend installation");
    expect(held.systemd.stops).toBe(0);
  });
  test("a failed service stop leaves the database and app alone", async () => {
    const held = await setup(1, true);
    const before = await tree(held.bench.files, HOME);
    expect(await rolled(held, ["--yes"], asked)).toBe(1);
    expect(await tree(held.bench.files, HOME)).toEqual(before);
  });
});

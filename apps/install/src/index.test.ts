import { describe, expect, test } from "bun:test";

import { infoPlist } from "../../pack/src/app";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type ManualClock,
  type Script,
} from "../../../packages/world/src/fake";
import {
  installedTendFolders,
  installForHome,
  installUnder,
  launchAgentOf,
  UTILITY,
} from "../../../packages/world/src/install";
import type {
  Command,
  Files,
  Output,
  Processes,
} from "../../../packages/world/src/index";
import {
  daemonArguments,
  DATA_BUILD_WITHIN_MS,
  GIVE_UP_AFTER_MS,
  HEALTH_WITHIN_MS,
  place,
  KILL_AFTER_MS,
  olderThanData,
  QUIT_FIRST,
  remove,
  type Asked,
  type Done,
  type InstallWorld,
} from "./index";
import { agentDocument } from "./agent-document";

const HOME = "/Users/someone";
const REPO = "/checkout";
const APPS = "/Applications";
const UID = 501;
const CONF = { name: "Tend", identifier: "dev.tend.window" };
const PACKED = `${REPO}/.cache/tend/build/abc1234/Tend.app`;
const DEST = `${APPS}/Tend.app`;
const AGENT = launchAgentOf(HOME);
const PLACED = installForHome(HOME, "macos");
const SOCKET = PLACED.kind === "placed" ? PLACED.install.socket : "";
const DATA = PLACED.kind === "placed" ? PLACED.install.dataDir : "";

const ASKED: Asked = {
  repo: REPO,
  applications: APPS,
  machine: { platform: "darwin", arch: "arm64", uid: UID, home: HOME },
  tools: {
    launchctl: "/bin/launchctl",
    pgrep: "/usr/bin/pgrep",
    ditto: "/usr/bin/ditto",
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

type Launchd = {
  loaded: boolean;
  drains: number;
  holds: boolean;
  draining: number;
  holdsAfterBootout: boolean;
  booted: number;
  killed: number;
  replacedWhileHeld: boolean;
  open: boolean;
};

type Bench = {
  readonly bench: FakeWorld;
  readonly world: InstallWorld;
  readonly ran: Command[];
  readonly said: string[];
  readonly launchd: Launchd;
};

const filesUnder = async (
  files: Files,
  folder: string,
): Promise<readonly string[]> => {
  const found: string[] = [];
  for (const path of await files.list(folder)) {
    if ((await files.kind(path)).kind === "folder")
      found.push(...(await filesUnder(files, path)));
    else found.push(path);
  }
  return found;
};

const benched = async (launchd: Partial<Launchd> = {}): Promise<Bench> => {
  const bench = fakeWorld(FAKE_START);
  const write = (path: string, body: string) =>
    bench.files.writeAtomic(path, encoded(body));
  await write(
    `${REPO}/native/shell/tauri.conf.json`,
    JSON.stringify({ productName: CONF.name, identifier: CONF.identifier }),
  );
  await write(`${PACKED}/Contents/Info.plist`, infoPlist(CONF, "abc1234"));
  await bench.files.writeProgram(
    `${PACKED}/Contents/MacOS/tend-daemon`,
    encoded("abc1234"),
  );
  await write(
    `${PACKED}/Contents/Resources/code/roles/builder.ts`,
    "export default 1\n",
  );
  const bootstrap = async (plist: string) => {
    const agent = text(await bench.files.read(plist));
    const argumentsList =
      /<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(
        agent,
      )?.[1] ?? "";
    const args = [...argumentsList.matchAll(/<string>(.*?)<\/string>/g)].map(
      (entry) => entry[1]!,
    );
    const [program] = args;
    const under = args.indexOf("--under");
    if (!program || !(await bench.files.isProgram(program)) || under < 0)
      return ended(1, "", "No daemon or data folder");
    const build = text(await bench.files.read(program));
    const socket = installUnder(args[under + 1]!).socket;
    await bench.sockets.listen(socket, async (arrived) =>
      arrived.method === "GET" && arrived.path === "/v1/health"
        ? {
            kind: "whole",
            status: 200,
            headers: [],
            body: encoded(
              JSON.stringify({
                status: "ok",
                instance: "i-1",
                build,
                startedAt: 0,
              }),
            ),
          }
        : { kind: "whole", status: 404, headers: [], body: encoded("{}") },
    );
    state.loaded = true;
    state.booted += 1;
    return ended(0);
  };
  const ran: Command[] = [];
  const state: Launchd = {
    loaded: false,
    drains: 0,
    holds: true,
    draining: 0,
    holdsAfterBootout: false,
    booted: 0,
    killed: 0,
    replacedWhileHeld: false,
    open: false,
    ...launchd,
  };
  const held: Bench = {
    bench,
    world: {
      files: bench.files,
      processes: bench.processes,
      http: bench.http,
      clock: bench.clock,
    },
    ran,
    said: [],
    launchd: state,
  };
  const launchctl = async (args: readonly string[]): Promise<Output> => {
    const domain = `gui/${UID}`;
    if (
      args[0] === "bootstrap"
        ? args[1] !== domain || args[2] !== AGENT.plist
        : args.at(-1) !== `${domain}/dev.tend.daemon`
    )
      return ended(64, "", "wrong launch agent");
    if (args[0] === "print") {
      if (state.draining > 0) {
        state.draining -= 1;
        return ended(0, "\tstate = SIGTERMed\n\tpid = 4242\n");
      }
      return state.loaded
        ? ended(0, "\tstate = running\n\tpid = 4242\n")
        : ended(
            113,
            "",
            `Could not find service "dev.tend.daemon" in domain for user gui: ${UID}`,
          );
    }
    if (args[0] === "bootout") {
      state.loaded = state.holdsAfterBootout;
      state.draining = state.holdsAfterBootout ? 0 : state.drains;
      return ended(0);
    }
    if (args[0] === "kill") {
      state.killed += 1;
      return ended(0);
    }
    if (args[0] === "bootstrap") return bootstrap(args[2]!);
    return ended(64, "", "unknown");
  };
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd, signal) => {
      ran.push(cmd);
      if (cmd.program === UTILITY[0]) return ended(state.holds ? 0 : 64);
      if (cmd.program === ASKED.tools.launchctl) return launchctl(cmd.args);
      if (cmd.program === ASKED.tools.pgrep)
        return state.open ? ended(0, "777\n") : ended(1);
      if (cmd.program === ASKED.tools.ditto) {
        const [from, to] = cmd.args as [string, string];
        if (state.loaded || state.draining > 0) state.replacedWhileHeld = true;
        for (const path of await filesUnder(bench.files, from)) {
          const bytes = await bench.files.read(path);
          const copy = `${to}${path.slice(from.length)}`;
          if (await bench.files.isProgram(path))
            await bench.files.writeProgram(copy, bytes);
          else await bench.files.writeAtomic(copy, bytes);
        }
        return ended(0);
      }
      return bench.processes.run(cmd, signal);
    },
  };
  return { ...held, world: { ...held.world, processes } };
};

const settled = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

const driven = async (
  clock: ManualClock,
  work: Promise<Done>,
  stepMs: number,
): Promise<Done> => {
  let done: Done | null = null;
  void work.then((value) => {
    done = value;
  });
  for (let steps = 0; steps < 100_000 && done === null; steps += 1) {
    await settled();
    if (done === null) clock.advance(stepMs);
  }
  return done ?? { kind: "failed", why: "the test's clock ran out" };
};

const installed = (
  held: Bench,
  asked: Asked = ASKED,
  stepMs = 50,
): Promise<Done> =>
  driven(
    held.bench.clock,
    place(held.world, asked, (line) => held.said.push(line), {
      app: PACKED,
      build: "abc1234",
    }),
    stepMs,
  );

const removed = (held: Bench, asked: Asked = ASKED): Promise<Done> =>
  driven(
    held.bench.clock,
    remove(held.world, asked, (line) => held.said.push(line)),
    50,
  );

const EXPECTED_AGENT = await Bun.file(
  `${import.meta.dir}/../../../packages/world/src/launch-agent.plist`,
).text();

describe("bun run install:local", () => {
  test("puts the packed app in Applications, writes the launch agent, starts it and waits for the daemon to answer as the packed build, saying each step", async () => {
    const held = await benched();
    expect(await installed(held)).toEqual({ kind: "done" });
    expect([held.launchd.loaded, held.launchd.booted]).toEqual([true, 1]);
    expect(held.said).toEqual([
      `Installing Tend abc1234 from ${PACKED}.`,
      `Putting Tend.app in ${APPS}.`,
      `Writing the launch agent ${AGENT.plist}.`,
      `Starting the daemon with launchctl bootstrap gui/${UID}.`,
      `Waiting for the daemon to answer at ${SOCKET}.`,
      "Tend abc1234 is installed and its daemon answers.",
      `The app is ${DEST}.`,
      `The launch agent dev.tend.daemon is ${AGENT.plist}; it starts the daemon at login and again whenever it stops.`,
      `The daemon keeps its data in ${DATA} and listens on ${SOCKET}.`,
      `Its log is ${AGENT.log}.`,
    ]);
    expect(
      text(await held.bench.files.read(`${DEST}/Contents/MacOS/tend-daemon`)),
    ).toBe("abc1234");
    expect(
      await held.bench.files.isProgram(`${DEST}/Contents/MacOS/tend-daemon`),
    ).toBe(true);
    expect(await held.bench.files.kind(`${APPS}/.Tend.app.installing`)).toEqual(
      { kind: "missing" },
    );
    expect(await held.bench.files.kind(AGENT.logs)).toEqual({ kind: "folder" });
    expect(held.bench.sockets.listening()).toEqual([SOCKET]);
  });

  test("on a clean Mac the first launch starts the packed daemon, never a different build beside it", async () => {
    const held = await benched();
    const { files, sockets } = held.bench;
    expect(sockets.listening()).toEqual([]);
    expect(await files.kind(AGENT.plist)).toEqual({ kind: "missing" });
    await files.writeProgram(
      `${APPS}/Other.app/Contents/MacOS/tend-daemon`,
      encoded("older"),
    );
    expect(await installed(held)).toEqual({ kind: "done" });
    expect(sockets.listening()).toEqual([SOCKET]);
    expect(text(await files.read(AGENT.plist))).toContain(
      `<string>${DEST}/Contents/MacOS/tend-daemon</string>`,
    );
  });

  test("the agent file runs the app's tend-daemon on the person's data folder with the app's code and the archive it ships, kept alive and logging to Logs/dev.tend", async () => {
    const held = await benched();
    await installed(held);
    expect(text(await held.bench.files.read(AGENT.plist))).toBe(EXPECTED_AGENT);
    expect(
      PLACED.kind === "placed"
        ? agentDocument(
            AGENT,
            CONF.identifier,
            daemonArguments(DEST, PLACED.install),
            "Interactive",
          )
        : "",
    ).toBe(EXPECTED_AGENT);
  });

  test("a Mac that cannot hold agents back gets a daemon at the agents' own priority", async () => {
    const held = await benched({ holds: false });
    await installed(held);
    expect(text(await held.bench.files.read(AGENT.plist))).toBe(
      EXPECTED_AGENT.replace("Interactive", "Standard"),
    );
  });

  test("an agent already loaded is stopped and waited for until launchd lets it go, before anything is replaced", async () => {
    const held = await benched({ loaded: true, drains: 3 });
    const before = held.bench.clock.monotonic();
    expect(await installed(held)).toEqual({ kind: "done" });
    expect(held.bench.clock.monotonic() - before).toBeGreaterThanOrEqual(150);
    expect(held.said[1]).toBe(
      "Stopping the daemon's launch agent dev.tend.daemon.",
    );
    expect([
      held.launchd.replacedWhileHeld,
      held.launchd.killed,
      held.launchd.booted,
    ]).toEqual([false, 0, 1]);
  });

  test("an agent that never lets go is killed after 5 seconds, and after 5 more the install stops in words with nothing replaced", async () => {
    const held = await benched({
      loaded: true,
      drains: Number.MAX_SAFE_INTEGER,
    });
    await held.bench.files.writeAtomic(
      `${DEST}/Contents/Info.plist`,
      encoded(infoPlist(CONF, "older")),
    );
    const before = held.bench.clock.monotonic();
    expect(await installed(held)).toEqual({
      kind: "failed",
      why: "dev.tend.daemon did not stop within 10 seconds of being asked: launchd still holds it as pid 4242, so nothing was replaced.",
    });
    expect(held.launchd.killed).toBe(1);
    expect(held.bench.clock.monotonic() - before).toBeGreaterThanOrEqual(
      KILL_AFTER_MS + GIVE_UP_AFTER_MS,
    );
    expect(held.said).toContain(
      "dev.tend.daemon is still stopping after 5 seconds, so it is killed.",
    );
    expect(held.launchd.booted).toBe(0);
    expect(
      text(await held.bench.files.read(`${DEST}/Contents/Info.plist`)),
    ).toContain("older");
  });

  test("an agent launchd still runs after it was booted out is said, and nothing is replaced", async () => {
    const held = await benched({ loaded: true, holdsAfterBootout: true });
    expect(await installed(held)).toEqual({
      kind: "failed",
      why: "launchd did not let dev.tend.daemon go: it is still running as pid 4242, so nothing was replaced.",
    });
    expect([await held.bench.files.kind(DEST), held.launchd.booted]).toEqual([
      { kind: "missing" },
      0,
    ]);
  });

  test("a daemon answering as another build fails with the end of its log", async () => {
    const held = await benched();
    const bench = held.bench;
    const lines = Array.from({ length: 30 }, (_, at) => `line ${at + 1}`);
    await bench.files.writeAtomic(AGENT.log, encoded(`${lines.join("\n")}\n`));
    await bench.files.writeProgram(
      `${PACKED}/Contents/MacOS/tend-daemon`,
      encoded("fffffff"),
    );
    const answer = await installed(held);
    expect(answer).toEqual({
      kind: "failed",
      why: `The daemon at ${SOCKET} answers as build fffffff, not abc1234.\nThe end of its log, ${AGENT.log}:\n${lines.slice(10).join("\n")}`,
    });
  });

  test("a daemon that never answers fails after 30 seconds, saying its log is empty", async () => {
    const held = await benched();
    const http = {
      send: async () => ({ kind: "unreachable" as const, why: "no socket" }),
    };
    const before = held.bench.clock.monotonic();
    const answer = await driven(
      held.bench.clock,
      place({ ...held.world, http }, ASKED, (line) => held.said.push(line), {
        app: PACKED,
        build: "abc1234",
      }),
      250,
    );
    expect(answer).toEqual({
      kind: "failed",
      why: `The daemon did not answer at ${SOCKET} within 30 seconds.\nIts log, ${AGENT.log}, is empty.`,
    });
    expect(held.bench.clock.monotonic() - before).toBeGreaterThanOrEqual(
      HEALTH_WITHIN_MS,
    );
  });
});

describe("what bun run install:local refuses", () => {
  test("anything but a Mac with Apple silicon, before it reads or runs anything", async () => {
    const held = await benched();
    const intel = { ...ASKED, machine: { ...ASKED.machine, arch: "x64" } };
    expect(await installed(held, intel)).toEqual({
      kind: "failed",
      why: "Tend installs on a Mac with Apple silicon, and this machine is darwin on x64.",
    });
    expect(
      await installed(held, {
        ...ASKED,
        machine: { ...ASKED.machine, platform: "linux", arch: "x64" },
      }),
    ).toEqual({
      kind: "failed",
      why: "Tend installs on a Mac with Apple silicon, and this machine is linux on x64.",
    });
    expect([await held.bench.files.kind(DEST), held.launchd.booted]).toEqual([
      { kind: "missing" },
      0,
    ]);
  });

  test("Tend open, before anything is stopped", async () => {
    const held = await benched({ loaded: true, open: true });
    expect(await installed(held)).toEqual({ kind: "failed", why: QUIT_FIRST });
    expect(QUIT_FIRST).toBe("Quit Tend first.");
    expect([held.launchd.loaded, held.launchd.booted]).toEqual([true, 0]);
    expect(await removed(held)).toEqual({ kind: "failed", why: QUIT_FIRST });
  });

  test("a checkout older than the data, with the installed Tend left running as it was", async () => {
    const held = await benched({ loaded: true });
    await held.bench.files.writeAtomic(
      `${DEST}/Contents/Info.plist`,
      encoded(infoPlist(CONF, "0.0.23+aaaaaaaaaaaa")),
    );
    held.bench.processes.scriptArgs(
      `${PACKED}/Contents/MacOS/tend-daemon`,
      ["--data-build", DATA],
      { kind: "ends", output: ended(0, "0.0.23+aaaaaaaaaaaa\n") },
    );
    const answer = await driven(
      held.bench.clock,
      place(held.world, ASKED, (line) => held.said.push(line), {
        app: PACKED,
        build: "0.0.22+bbbbbbbbbbbb-dirty",
      }),
      50,
    );
    expect(answer).toEqual({
      kind: "failed",
      why: "Your gardens were last used with Tend 0.0.23, and this checkout is the older 0.0.22, which cannot open them. Nothing was replaced. Update the checkout with git pull, then install again.",
    });
    expect([held.launchd.loaded, held.launchd.booted]).toEqual([true, 0]);
    expect(
      text(await held.bench.files.read(`${DEST}/Contents/Info.plist`)),
    ).toContain("0.0.23+aaaaaaaaaaaa");
  });

  test("a folder in Applications by that name that is not this app is not replaced", async () => {
    const held = await benched();
    await held.bench.files.writeAtomic(
      `${DEST}/Contents/Info.plist`,
      encoded(
        infoPlist({ name: "Tend", identifier: "com.example.other" }, "x"),
      ),
    );
    await held.bench.files.writeAtomic(
      `${DEST}/Contents/kept.txt`,
      encoded("someone else's"),
    );
    expect(await installed(held)).toEqual({
      kind: "failed",
      why: `${DEST} is not Tend (dev.tend.window), so it was left as it is and nothing was installed.`,
    });
    expect(text(await held.bench.files.read(`${DEST}/Contents/kept.txt`))).toBe(
      "someone else's",
    );
    const bare = await benched();
    await bare.bench.files.writeAtomic(
      `${DEST}/notes.txt`,
      encoded("not an app"),
    );
    expect((await installed(bare)).kind).toBe("failed");
    expect([
      text(await bare.bench.files.read(`${DEST}/notes.txt`)),
      bare.launchd.booted,
    ]).toEqual(["not an app", 0]);
  });

  test("an earlier Tend in Applications is replaced whole", async () => {
    const held = await benched();
    await held.bench.files.writeAtomic(
      `${DEST}/Contents/Info.plist`,
      encoded(infoPlist(CONF, "older")),
    );
    await held.bench.files.writeAtomic(
      `${DEST}/Contents/Resources/gone.txt`,
      encoded("old"),
    );
    expect(await installed(held)).toEqual({ kind: "done" });
    expect(
      await held.bench.files.kind(`${DEST}/Contents/Resources/gone.txt`),
    ).toEqual({ kind: "missing" });
    expect(
      text(await held.bench.files.read(`${DEST}/Contents/Info.plist`)),
    ).toContain("abc1234");
  });
});

describe("bun run install:local remove", () => {
  test("stops and removes the agent and the app, keeps the data and the log, and says so", async () => {
    const held = await benched();
    await installed(held);
    await held.bench.files.writeAtomic(`${DATA}/state/doc`, encoded("kept"));
    await held.bench.files.writeAtomic(AGENT.log, encoded("kept"));
    held.said.splice(0);
    expect(await removed(held)).toEqual({ kind: "done" });
    expect(held.said).toEqual([
      "Stopping the daemon's launch agent dev.tend.daemon.",
      `Removing the launch agent ${AGENT.plist}.`,
      `Removing ${DEST}.`,
      `Tend is removed. Your data is kept in ${DATA}, and the daemon's log in ${AGENT.logs}; delete those folders yourself to remove them too.`,
    ]);
    expect([
      await held.bench.files.kind(AGENT.plist),
      await held.bench.files.kind(DEST),
    ]).toEqual([{ kind: "missing" }, { kind: "missing" }]);
    expect([
      text(await held.bench.files.read(`${DATA}/state/doc`)),
      text(await held.bench.files.read(AGENT.log)),
    ]).toEqual(["kept", "kept"]);
    expect(held.launchd.loaded).toBe(false);
  });

  test("names the app and daemon's launch agent file left in place when the agent will not stop", async () => {
    const held = await benched({ drains: Number.MAX_SAFE_INTEGER });
    await installed(held);
    expect(await removed(held)).toEqual({
      kind: "failed",
      why: "dev.tend.daemon did not stop within 10 seconds of being asked: launchd still holds it as pid 4242, so the app and the daemon's launch agent file were left in place.",
    });
    expect(await held.bench.files.kind(AGENT.plist)).toEqual({ kind: "file" });
    expect(await held.bench.files.kind(DEST)).toEqual({ kind: "folder" });
  });

  test("leaves a folder in Applications that is not this app", async () => {
    const held = await benched();
    await held.bench.files.writeAtomic(
      `${DEST}/Contents/Info.plist`,
      encoded(
        infoPlist({ name: "Other", identifier: "com.example.other" }, "x"),
      ),
    );
    expect(await removed(held)).toEqual({ kind: "done" });
    expect(held.said).toContain(
      `${DEST} is not Tend (dev.tend.window), so it was left as it is.`,
    );
    expect(await held.bench.files.kind(`${DEST}/Contents/Info.plist`)).toEqual({
      kind: "file",
    });
  });
});

describe("the older Tend", () => {
  test("is left as it was: its folders keep their files through an install and a remove, and no command names michiadas or one of its folders", async () => {
    const held = await benched({ loaded: true, drains: 2 });
    const olds = installedTendFolders(HOME);
    for (const folder of olds)
      await held.bench.files.writeAtomic(`${folder}/kept`, encoded(folder));
    await installed(held);
    await removed(held);
    const words = [
      ...held.ran.flatMap((cmd) => [cmd.program, ...cmd.args, cmd.cwd]),
      SOCKET,
    ];
    const inside = (path: string, folder: string): boolean =>
      path === folder || path.startsWith(`${folder}/`);
    expect(
      await Promise.all(
        olds.map(async (folder) =>
          text(await held.bench.files.read(`${folder}/kept`)),
        ),
      ),
    ).toEqual([...olds]);
    expect(
      words.filter(
        (word) =>
          word.includes("michiadas") ||
          olds.some((folder) => inside(word, folder)),
      ),
    ).toEqual([]);
    expect(AGENT.label).not.toBe("dev.michiadas.tend.daemon");
  });
});

describe("whether a build is older than the data", () => {
  const DAEMON = "/build/tend-daemon";
  const olderWhen = (script: Script): Promise<string | null> => {
    const bench = fakeWorld(FAKE_START);
    bench.processes.script(DAEMON, script);
    const asked = olderThanData(
      { processes: bench.processes, clock: bench.clock },
      [],
      DAEMON,
      DATA,
      "0.0.22+bbbbbbbbbbbb",
    );
    bench.clock.advance(DATA_BUILD_WITHIN_MS);
    return asked;
  };

  test("is only so when the daemon names a newer one", async () => {
    const says = (stdout: string, code = 0) =>
      olderWhen({ kind: "ends", output: ended(code, stdout) });
    expect(await says("0.1.0+aaaaaaaaaaaa\n")).toContain("Tend 0.1.0");
    for (const installs of ["0.0.22+aaaaaaaaaaaa", "0.0.9+aaaaaaaaaaaa", ""])
      expect(await says(`${installs}\n`)).toBeNull();
    expect(await says("0.1.0+aaaaaaaaaaaa\n", 1)).toBeNull();
  });

  test("is not so when the daemon never answers", async () => {
    expect(await olderWhen({ kind: "runs" })).toBeNull();
  });
});

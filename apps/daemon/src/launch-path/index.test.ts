import { afterEach, describe, expect, test } from "bun:test";

import type { Output } from "../../../../packages/world/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import {
  createDaemonRuntime,
  type DaemonRuntime,
} from "../scope/daemon-runtime";
import {
  LAUNCH_PATH_BUDGET_MS,
  LAUNCH_PATH_RETRY_FIRST_MS,
  LAUNCH_PATH_RETRY_MAX_MS,
  launchEnv,
} from "./index";

const DAEMON_PATH = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin";
const SHELL = "/bin/person-shell";
const MARK = "__TEND_LAUNCH_PATH__";
const MISSED = "programs launch on the daemon's own PATH until it answers";

const runtimes: DaemonRuntime[] = [];
afterEach(async () => {
  await Promise.all(runtimes.splice(0).map((runtime) => runtime.dispose()));
});

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const said = (stdout: string): Output => ({
  exit: { kind: "code", code: 0 },
  stdout: bytes(stdout),
  stderr: new Uint8Array(),
});

const answering = (path: string): string => `${MARK}${path}${MARK}`;

const until = async (holds: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 1_000 && !holds(); turn += 1)
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  if (!holds()) throw new Error("it never came to hold");
};

const benchOf = (shell: string | null) => {
  const bench: FakeWorld = fakeWorld(FAKE_START);
  bench.env.set("PATH", DAEMON_PATH);
  bench.env.set("HOME", "/Users/person");
  if (shell !== null) bench.env.set("SHELL", shell);
  const runtime = createDaemonRuntime();
  runtimes.push(runtime);
  const lines: string[] = [];
  const reports: string[] = [];
  const launching = () =>
    launchEnv({
      world: bench.world,
      scope: runtime.scope("programs"),
      log: (entry) => {
        lines.push(entry.words);
      },
      report: (what) => {
        reports.push(what);
      },
    });
  return { bench, runtime, lines, reports, launching };
};

describe("the launch PATH a daemon hands its programs", () => {
  test("a program only the person's interactive login shell finds is on it, ahead of the daemon's own directories", async () => {
    const { bench, lines, launching } = benchOf(SHELL);
    bench.processes.script(SHELL, {
      kind: "ends",
      output: said(
        `zoxide: detected a possible configuration issue.\n${answering("/Users/person/.local/bin:/usr/bin:/bin")}`,
      ),
    });

    const env = await launching();

    expect(env.var("PATH")).toBe(
      "/Users/person/.local/bin:/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin",
    );
    expect(env.vars()).toEqual({
      PATH: "/Users/person/.local/bin:/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin",
      HOME: "/Users/person",
      SHELL,
    });
    expect(
      bench.processes.ran().map((cmd) => [cmd.program, cmd.args, cmd.env]),
    ).toEqual([
      [
        SHELL,
        ["-ilc", `printf '${MARK}%s${MARK}' "$PATH"`],
        [
          ["PATH", DAEMON_PATH],
          ["HOME", "/Users/person"],
          ["SHELL", SHELL],
        ],
      ],
    ]);
    expect(lines).toEqual([`${SHELL} told the launch PATH in 0 ms`]);
  });

  test("a shell whose startup leaves something running on its output still answers at once", async () => {
    const { bench, lines, launching } = benchOf(SHELL);
    bench.processes.script(SHELL, { kind: "runs" });

    const answer = launching();
    const shell = await bench.processes.piped();
    await shell.says.write(
      bytes(`left running\n${answering("/Users/person/.local/bin")}`),
    );
    const env = await answer;

    expect(env.var("PATH")).toBe(`/Users/person/.local/bin:${DAEMON_PATH}`);
    expect(bench.processes.live()).toEqual([]);
    expect(lines).toEqual([`${SHELL} told the launch PATH in 0 ms`]);
  });

  test("a shell that hangs is given up on after its budget and leaves the daemon's own", async () => {
    const { bench, lines, launching } = benchOf(SHELL);
    bench.processes.script(SHELL, { kind: "runs" });

    const answer = launching();
    await bench.processes.piped();
    await until(() => bench.clock.pending().includes(LAUNCH_PATH_BUDGET_MS));
    bench.clock.advance(LAUNCH_PATH_BUDGET_MS);
    const env = await answer;

    expect(env.var("PATH")).toBe(DAEMON_PATH);
    expect(bench.processes.live()).toEqual([]);
    expect(lines).toEqual([
      `${SHELL} did not tell the launch PATH within ${LAUNCH_PATH_BUDGET_MS} ms; ${MISSED}`,
    ]);
  });

  test("a shell too slow at boot is asked again, and once it answers every program launches on its PATH", async () => {
    const { bench, lines, launching } = benchOf(SHELL);
    bench.processes.scriptOnce(SHELL, [], { kind: "runs" });
    bench.processes.scriptOnce(SHELL, [], { kind: "ends", output: said("") });
    bench.processes.script(SHELL, {
      kind: "ends",
      output: said(answering("/Users/person/.local/bin")),
    });

    const answer = launching();
    await bench.processes.piped();
    await until(() => bench.clock.pending().includes(LAUNCH_PATH_BUDGET_MS));
    bench.clock.advance(LAUNCH_PATH_BUDGET_MS);
    const env = await answer;
    expect(env.vars()).toEqual({
      PATH: DAEMON_PATH,
      HOME: "/Users/person",
      SHELL,
    });

    await until(() =>
      bench.clock.pending().includes(LAUNCH_PATH_RETRY_FIRST_MS),
    );
    bench.clock.advance(LAUNCH_PATH_RETRY_FIRST_MS);
    await until(() =>
      bench.clock.pending().includes(LAUNCH_PATH_RETRY_FIRST_MS * 2),
    );
    expect(env.var("PATH")).toBe(DAEMON_PATH);
    bench.clock.advance(LAUNCH_PATH_RETRY_FIRST_MS * 2);
    await until(() => lines.length === 2);

    expect(env.vars()).toEqual({
      PATH: `/Users/person/.local/bin:${DAEMON_PATH}`,
      HOME: "/Users/person",
      SHELL,
    });
    expect(lines).toEqual([
      `${SHELL} did not tell the launch PATH within ${LAUNCH_PATH_BUDGET_MS} ms; ${MISSED}`,
      `${SHELL} told the launch PATH on a later ask; programs launch on it from now on`,
    ]);
    expect([bench.clock.pending(), bench.processes.ran().length]).toEqual([
      [],
      3,
    ]);
  });

  test("the asks again wait twice as long each time, to five minutes at most", async () => {
    const { bench, launching } = benchOf(SHELL);
    bench.processes.script(SHELL, { kind: "ends", output: said("") });

    await launching();
    const waits: number[] = [];
    for (let ask = 0; ask < 7; ask += 1) {
      await until(() => bench.clock.pending().length === 1);
      const wait = bench.clock.pending()[0]!;
      waits.push(wait);
      bench.clock.advance(wait);
      await until(() => bench.processes.ran().length === ask + 2);
    }

    expect(waits).toEqual([
      15_000,
      30_000,
      60_000,
      120_000,
      240_000,
      LAUNCH_PATH_RETRY_MAX_MS,
      LAUNCH_PATH_RETRY_MAX_MS,
    ]);
  });

  test("a daemon stopping while it waits to ask again stops asking", async () => {
    const { bench, runtime, lines, launching } = benchOf(SHELL);
    bench.processes.script(SHELL, { kind: "ends", output: said("") });

    const env = await launching();
    await until(() =>
      bench.clock.pending().includes(LAUNCH_PATH_RETRY_FIRST_MS),
    );
    await runtime.dispose();
    bench.clock.advance(LAUNCH_PATH_RETRY_MAX_MS);

    expect([
      env.var("PATH"),
      lines.length,
      bench.processes.ran().length,
      bench.clock.pending(),
    ]).toEqual([DAEMON_PATH, 1, 1, []]);
  });

  test("a daemon stopping while the shell hangs stops waiting for it, and its process group is ended", async () => {
    const { bench, runtime, lines, reports, launching } = benchOf(SHELL);
    bench.processes.script(SHELL, { kind: "runs" });

    const answer = launching();
    await bench.processes.piped();
    await until(() => bench.clock.pending().includes(LAUNCH_PATH_BUDGET_MS));
    await runtime.dispose();
    const env = await answer;

    expect([
      env.var("PATH"),
      bench.processes.live(),
      bench.clock.pending(),
      lines,
      reports,
    ]).toEqual([DAEMON_PATH, [], [], [], []]);
  });

  test("a shell that answers no PATH leaves the daemon's own and says why", async () => {
    const { bench, lines, launching } = benchOf(SHELL);
    bench.processes.script(SHELL, {
      kind: "ends",
      output: {
        exit: { kind: "code", code: 1 },
        stdout: new Uint8Array(),
        stderr: new Uint8Array(),
      },
    });

    const env = await launching();

    expect(env.var("PATH")).toBe(DAEMON_PATH);
    expect(lines).toEqual([`${SHELL} answered no PATH; ${MISSED}`]);
  });

  test("a shell whose start-up prints more than 64 KiB before any answer is read no further", async () => {
    const { bench, lines, launching } = benchOf(SHELL);
    bench.processes.script(SHELL, { kind: "runs" });

    const answer = launching();
    const shell = await bench.processes.piped();
    await shell.says.write(bytes("x".repeat(64 * 1024 + 1)));
    const env = await answer;

    expect(env.var("PATH")).toBe(DAEMON_PATH);
    expect(lines).toEqual([`${SHELL} answered no PATH; ${MISSED}`]);
  });

  test("a shell that cannot start leaves the daemon's own and says why", async () => {
    const { lines, launching } = benchOf(SHELL);

    const env = await launching();

    expect(env.var("PATH")).toBe(DAEMON_PATH);
    expect(lines).toEqual([
      `${SHELL} could not start (it is not there); ${MISSED}`,
    ]);
  });

  test("with no shell named the daemon's own stands", async () => {
    const { bench, lines, launching } = benchOf(null);

    const env = await launching();

    expect([
      env.vars(),
      bench.processes.ran(),
      bench.clock.pending(),
      lines,
    ]).toEqual([{ PATH: DAEMON_PATH, HOME: "/Users/person" }, [], [], []]);
  });
});

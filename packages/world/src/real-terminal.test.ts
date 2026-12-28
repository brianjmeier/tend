import { afterAll, expect, test } from "bun:test";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FAKE_START, manualClock } from "./fake";
import {
  command,
  TERMINAL_STOP_GRACE_MS,
  type Command,
  type Heard,
  type Terminal,
} from "./index";
import { realTerminal, realWorld } from "./real";
import { asTend } from "./real-launch";

const folders: string[] = [];

afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const scratch = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "tend-terminal-"));
  folders.push(folder);
  return folder;
};

const NONCES = (): (() => string) => {
  let next = 0;
  return () => {
    next += 1;
    return `nonce-${next}`;
  };
};

const wallTimers = realWorld().clock;

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const turn = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

const withEnv = (
  cmd: Command,
  env: readonly (readonly [string, string])[],
): Command => ({ ...cmd, env });

const started = async (
  opening: Promise<Awaited<ReturnType<ReturnType<typeof realTerminal>>>>,
): Promise<Terminal> => {
  const opened = await opening;
  if (opened.kind !== "started")
    throw new Error(`the terminal did not start: ${JSON.stringify(opened)}`);
  return opened.terminal;
};

test("a command that prints and exits at once ends its terminal with all its output, while the terminal's leader still holds the terminal", async () => {
  const cwd = await scratch();
  const ended = Promise.withResolvers<boolean>();
  let output = "";
  const env = [
    ["PATH", "/launch/bin:/usr/bin:/bin"],
    ["TERM", "xterm-256color"],
    ["LAUNCH_ONLY", "kept"],
  ] as const;
  const heard: Heard = {
    data: (bytes) => {
      output += new TextDecoder().decode(bytes);
    },
    end: () => ended.resolve(alive(Number(output.trim().split("|").at(-1)))),
  };
  const terminal = await started(
    realTerminal(wallTimers, NONCES(), asTend)(
      withEnv(
        command(
          "/bin/sh",
          [
            "-c",
            `printf '%s|%s|%s|%s|%s|%s\\n' "$PATH" "$TERM" "$LAUNCH_ONLY" "$(pwd -P)" "$$" "$PPID"`,
          ],
          cwd,
        ),
        env,
      ),
      { rows: 24, cols: 80 },
      heard,
    ),
  );
  try {
    const leaderHeld = await ended.promise;
    const [path, term, launchOnly, where, pid, leader] = output
      .trim()
      .split("|");
    expect([path, term, launchOnly, where]).toEqual([
      "/launch/bin:/usr/bin:/bin",
      "xterm-256color",
      "kept",
      await realpath(cwd),
    ]);
    expect(output).not.toContain("tend-terminal-ended");
    expect(leader).not.toBe(pid);
    expect(leaderHeld).toBe(true);
    await terminal.stop();
    while (alive(Number(leader))) await turn();
  } finally {
    await terminal.stop();
  }
});

test("a real terminal's command runs in its terminal's foreground group beneath a separate leader and receives SIGWINCH with the resized dimensions", async () => {
  type Observation = {
    kind: string;
    pid: number;
    group: number;
    session: number;
    foreground: number;
    rows: number;
    cols: number;
    value?: string;
  };
  const events = {
    ready: Promise.withResolvers<Observation>(),
    winch: Promise.withResolvers<Observation>(),
    echo: Promise.withResolvers<Observation>(),
  };
  for (const event of Object.values(events))
    void event.promise.catch(() => undefined);
  const ended = Promise.withResolvers<void>();
  const decoder = new TextDecoder();
  let text = "";
  let buffered = "";
  const observed = (line: string): void => {
    if (!line.startsWith("TEND_PTY:")) return;
    const event = JSON.parse(line.slice("TEND_PTY:".length)) as Observation;
    if (event.kind in events)
      events[event.kind as keyof typeof events].resolve(event);
  };
  const program = `
      import { dlopen, FFIType } from "bun:ffi";
      const libc = dlopen(process.platform === "darwin" ? "/usr/lib/libSystem.B.dylib" : "libc.so.6", {
        getpgrp: { args: [], returns: FFIType.i32 },
        getsid: { args: [FFIType.i32], returns: FFIType.i32 },
        tcgetpgrp: { args: [FFIType.i32], returns: FFIType.i32 },
      });
      const observation = (kind, value) => {
        const size = Bun.spawnSync([${JSON.stringify(Bun.which("stty") ?? "/bin/stty")}, "size"], { stdin: "inherit", stdout: "pipe", stderr: "pipe", timeout: 1_000 });
        if (size.exitCode !== 0) throw new Error("Could not read PTY dimensions: " + size.stderr.toString());
        const [rows, cols] = size.stdout.toString().trim().split(" ").filter(Boolean).map(Number);
        return { kind, value, pid: process.pid, group: libc.symbols.getpgrp(),
          session: libc.symbols.getsid(0), foreground: libc.symbols.tcgetpgrp(0), rows, cols };
      };
      const emit = (kind, value) => console.log("TEND_PTY:" + JSON.stringify(observation(kind, value)));
      process.on("SIGWINCH", () => emit("winch"));
      process.stdin.setEncoding("utf8");
      let input = "";
      process.stdin.on("data", chunk => {
        input += chunk;
        let newline;
        while ((newline = input.indexOf("\\n")) >= 0) {
          const value = input.slice(0, newline); input = input.slice(newline + 1);
          emit("echo", value);
        }
      });
      emit("ready");
    `;
  const terminal = await started(
    realTerminal(wallTimers, NONCES(), asTend)(
      withEnv(command(process.execPath, ["-e", program], await scratch()), [
        ["PATH", process.env.PATH ?? "/usr/bin:/bin"],
      ]),
      { rows: 24, cols: 80 },
      {
        data: (bytes) => {
          try {
            const chunk = decoder.decode(bytes, { stream: true });
            if (text.length + chunk.length > 64 * 1024)
              throw new Error("PTY proof exceeded its output bound");
            text += chunk;
            buffered += chunk;
            const lines = buffered.split("\n");
            buffered = lines.pop()!;
            lines.map((line) => line.trim()).forEach(observed);
          } catch (error) {
            for (const event of Object.values(events)) event.reject(error);
          }
        },
        end: () => {
          ended.resolve();
          for (const event of Object.values(events))
            event.reject(
              new Error(`PTY ended before its observation: ${text}`),
            );
        },
      },
    ),
  );
  try {
    const ready = await events.ready.promise;
    expect([ready.rows, ready.cols]).toEqual([24, 80]);
    expect(terminal.resize({ rows: 30, cols: 100 })).toBe(true);
    const resized = await events.winch.promise;
    expect([resized.rows, resized.cols]).toEqual([30, 100]);
    expect(ready.pid).toBeGreaterThan(0);
    expect(ready.foreground).toBe(ready.group);
    expect(ready.session).toBe(ready.group);
    expect(ready.session).not.toBe(ready.pid);
    expect([
      resized.pid,
      resized.group,
      resized.session,
      resized.foreground,
    ]).toEqual([ready.pid, ready.group, ready.session, ready.foreground]);
    const nonce = "typed-through-the-terminal";
    expect(terminal.write(new TextEncoder().encode(`${nonce}\n`))).toBe(true);
    const echoed = await events.echo.promise;
    expect(echoed.value).toBe(nonce);
    expect([echoed.rows, echoed.cols]).toEqual([30, 100]);
    await terminal.stop();
    while (alive(ready.pid)) await turn();
  } finally {
    await terminal.stop();
  }
}, 20_000);

test("a real child ignoring TERM and hangup is killed with its leader after five seconds, and stop waits for the group to be gone", async () => {
  const directory = await scratch();
  const marker = join(directory, "term-observed");
  const ready = Promise.withResolvers<number>();
  let output = "";
  const clock = manualClock(FAKE_START);
  const program = `
      import { writeFileSync } from "node:fs";
      process.on("SIGTERM", () => writeFileSync(process.env.TEND_TERM_MARKER, "TERM"));
      process.on("SIGHUP", () => {});
      setInterval(() => {}, 1000);
      console.log("READY:" + process.pid);
    `;
  const terminal = await started(
    realTerminal(clock, NONCES(), asTend)(
      withEnv(command(process.execPath, ["-e", program], directory), [
        ["PATH", process.env.PATH ?? "/usr/bin:/bin"],
        ["TEND_TERM_MARKER", marker],
      ]),
      { rows: 24, cols: 80 },
      {
        data: (bytes) => {
          output += new TextDecoder().decode(bytes);
          const found = /READY:(\d+)/.exec(output);
          if (found !== null) ready.resolve(Number(found[1]));
        },
        end: () => {},
      },
    ),
  );
  const pid = await ready.promise;
  let stopped = false;
  const stopping = terminal.stop();
  expect(terminal.stop()).toBe(stopping);
  void stopping.then(() => {
    stopped = true;
  });
  try {
    while ((await readFile(marker, "utf8").catch(() => "")) !== "TERM")
      await turn();
    for (let waited = 0; waited < TERMINAL_STOP_GRACE_MS - 50; waited += 50) {
      clock.advance(50);
      await turn();
    }
    expect(stopped).toBe(false);
    expect(alive(pid)).toBe(true);
    while (!stopped) {
      clock.advance(50);
      await turn();
    }
    while (alive(pid)) await turn();
  } finally {
    if (alive(pid)) process.kill(pid, "SIGKILL");
  }
}, 20_000);

test("a login shell in a terminal is ended by a stop's hangup with no time passing, and the stop returns after at most one look for its group", async () => {
  const home = await scratch();
  let output = "";
  const shown = Promise.withResolvers<void>();
  const clock = manualClock(FAKE_START);
  const terminal = await started(
    realTerminal(clock, NONCES(), asTend)(
      withEnv(command("/bin/sh", ["-l"], home), [
        ["PATH", process.env.PATH ?? "/usr/bin:/bin"],
        ["HOME", home],
        ["ENV", "/dev/null"],
        ["TERM", "xterm-256color"],
      ]),
      { rows: 24, cols: 80 },
      {
        data: (bytes) => {
          output += new TextDecoder().decode(bytes);
          if (/SHELL:\d+/.test(output)) shown.resolve();
        },
        end: () => {},
      },
    ),
  );
  terminal.write(new TextEncoder().encode("echo SHELL:$$\n"));
  await shown.promise;
  const pid = Number(/SHELL:(\d+)/.exec(output)![1]);
  expect(alive(pid)).toBe(true);
  let stopped = false;
  void terminal.stop().then(() => {
    stopped = true;
  });
  while (alive(pid)) await turn();
  expect(clock.now()).toBe(FAKE_START);
  let looks = 0;
  while (!stopped) {
    const armed = clock.pending();
    if (armed.length > 1) {
      looks += 1;
      clock.advance(armed[0]!);
    }
    await turn();
  }
  expect(looks).toBeLessThanOrEqual(1);
  expect(clock.now() - FAKE_START).toBeLessThan(TERMINAL_STOP_GRACE_MS);
}, 20_000);

test("when the daemon dies, its terminal's command gets the terminal's hangup and dies with it", async () => {
  const daemon = Bun.spawn(
    [
      process.execPath,
      "-e",
      `
    import { realTerminal, realWorld } from ${JSON.stringify(join(import.meta.dir, "real"))};
    import { asTend } from ${JSON.stringify(join(import.meta.dir, "real-launch"))};
    await realTerminal(realWorld().clock, () => "nonce", asTend)(
      { program: "/bin/sh", args: ["-c", "echo READY:$$; exec sleep 60"], cwd: "/", env: [["PATH", ${JSON.stringify(process.env.PATH ?? "/usr/bin:/bin")}]], stdin: new Uint8Array() },
      { rows: 24, cols: 80 },
      { data: (bytes) => process.stdout.write(bytes), end: () => {} },
    );
    setInterval(() => {}, 1000);
  `,
    ],
    { stdout: "pipe", stderr: "inherit" },
  );
  let pid = 0;
  try {
    let output = "";
    for await (const chunk of daemon.stdout) {
      output += new TextDecoder().decode(chunk);
      const found = /READY:(\d+)/.exec(output);
      if (found !== null) {
        pid = Number(found[1]);
        break;
      }
    }
    expect(alive(pid)).toBe(true);
    daemon.kill("SIGKILL");
    await daemon.exited;
    while (alive(pid)) await turn();
  } finally {
    daemon.kill("SIGKILL");
    if (pid > 0 && alive(pid)) process.kill(pid, "SIGKILL");
  }
});

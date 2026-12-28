import { dlopen, FFIType, ptr as pointerTo } from "bun:ffi";
import { closeSync, openSync, readSync, statSync } from "node:fs";
import { resolve } from "node:path";

import {
  command,
  outputWords,
  succeeded,
  within,
  type AgentProcesses,
  type Command,
  type Output,
  type World,
} from "./index";
import { UTILITY, UTILITY_TRIAL } from "./install";
import { bunWhich, pathVarOf } from "./real-which";

/** The words that start a command's program. */
export type Launch = (cmd: Command) => readonly string[];

/** Never starts an agent above the priority of a Standard job, where this machine can tell the two apart. */
export type AgentLaunch = Launch & { readonly isForAgents: true };

/** Starts programs for agents, and gives the words to a library that starts one itself. */
export type AgentStarts = AgentProcesses & { readonly words: AgentLaunch };

export const asTend: Launch = (cmd) => [cmd.program, ...cmd.args];

export const forAgents = (launch: Launch): AgentLaunch =>
  Object.assign((cmd: Command) => launch(cmd), { isForAgents: true as const });

/** For a daemon that runs at its agents' own priority. */
export const besideTend: AgentLaunch = forAgents(asTend);

const START_SUSPENDED = 0x0080;
const CLOSES_FILES = 0x4000;
const WITHOUT_WAITING = 1;

// The words Bun gives the same refusals.
const REFUSALS: Readonly<Record<number, readonly [string, string]>> = {
  2: ["ENOENT", "no such file or directory"],
  8: ["ENOEXEC", "unknown error"],
  13: ["EACCES", "permission denied"],
  85: ["EBADEXEC", "unknown error"],
  86: ["EBADARCH", "unknown error"],
  88: ["EBADMACHO", "unknown error"],
};

type Report = (what: string, error: unknown) => void;

/** Why macOS would not start the program at that path from that folder, or 0. */
type Refusing = (path: string, cwd: string) => number;

/** Kills it again until it is gone. macOS loses about one in 50,000 of the kills sent to a program that was started suspended. */
export const killUntilGone = (kill: () => void, gone: () => boolean): void => {
  do kill();
  while (!gone());
};

/** Asks macOS itself, with a copy that never runs. */
export const askingMacOS = (): Refusing => {
  const { i32, i16, ptr: at } = FFIType;
  const { symbols: c } = dlopen("/usr/lib/libSystem.B.dylib", {
    posix_spawnattr_init: { args: [at], returns: i32 },
    posix_spawnattr_setflags: { args: [at, i16], returns: i32 },
    posix_spawnattr_destroy: { args: [at], returns: i32 },
    posix_spawn_file_actions_init: { args: [at], returns: i32 },
    posix_spawn_file_actions_addchdir_np: { args: [at, at], returns: i32 },
    posix_spawn_file_actions_destroy: { args: [at], returns: i32 },
    posix_spawn: { args: [at, at, at, at, at, at], returns: i32 },
    waitpid: { args: [i32, at, i32], returns: i32 },
  });
  const text = (words: string): Buffer => Buffer.from(`${words}\0`);
  return (path, cwd) => {
    const attributes = new BigUint64Array(1);
    const actions = new BigUint64Array(1);
    c.posix_spawnattr_init(attributes);
    c.posix_spawn_file_actions_init(actions);
    try {
      c.posix_spawnattr_setflags(attributes, START_SUSPENDED | CLOSES_FILES);
      const folder = text(cwd);
      c.posix_spawn_file_actions_addchdir_np(actions, folder);
      const program = text(path);
      const args = new BigUint64Array([BigInt(pointerTo(program)), 0n]);
      const env = new BigUint64Array(1);
      const pid = new Int32Array(1);
      const refused = c.posix_spawn(
        pid,
        program,
        actions,
        attributes,
        args,
        env,
      );
      if (refused === 0) {
        const copy = pid[0]!;
        // 0 names Tend's own group and 1 is launchd.
        if (copy <= 1) throw new Error(`the copy has the process id ${copy}`);
        killUntilGone(
          () => process.kill(copy, "SIGKILL"),
          () => c.waitpid(copy, null, WITHOUT_WAITING) !== 0,
        );
      }
      return refused;
    } finally {
      c.posix_spawnattr_destroy(attributes);
      c.posix_spawn_file_actions_destroy(actions);
    }
  };
};

/** What a program file is until it changes, or null for a script and for a file Tend may not read. */
const versionOf = (path: string): string | null => {
  try {
    const { dev, ino, size, ctimeNs } = statSync(path, { bigint: true });
    const file = openSync(path, "r");
    try {
      const start = Buffer.alloc(2);
      readSync(file, start);
      if (start.toString() === "#!") return null;
    } finally {
      closeSync(file);
    }
    return [dev, ino, size, ctimeNs].join(" ");
  } catch {
    return null;
  }
};

/** Asks once for each version of a program. A script is asked for at every start, as its interpreter may go while it stays the same. */
const askingOnce = (ask: Refusing): Refusing => {
  const known = new Map<string, string>();
  return (path, cwd) => {
    const version = versionOf(path);
    if (version !== null && known.get(path) === version) return 0;
    const refused = ask(path, cwd);
    if (refused === 0 && version !== null) known.set(path, version);
    return refused;
  };
};

const SOUND = "/usr/bin/true";

/** Only better words depend on asking, so a macOS that cannot be asked, now or later, stops no start. */
const askingWhileItCan = (asks: () => Refusing, report: Report): Refusing => {
  let ask: Refusing | null = null;
  const givenUp = (error: unknown): number => {
    ask = null;
    report(
      "asking macOS whether a program can start, before it is started for an agent",
      error,
    );
    return 0;
  };
  try {
    ask = askingOnce(asks());
    const refused = ask(SOUND, "/");
    if (refused !== 0) givenUp(new Error(`it refused ${SOUND}: ${refused}`));
  } catch (error) {
    givenUp(error);
  }
  return (path, cwd) => {
    try {
      return ask === null ? 0 : ask(path, cwd);
    } catch (error) {
      return givenUp(error);
    }
  };
};

const TRIED_WITHIN_MS = 5_000;

/** Starts what it is given behind Tend itself, or says why this Mac cannot. Only macOS runs the two apart. */
export const behindTend = async (
  { processes, clock }: Pick<World, "processes" | "clock">,
  asks: () => Refusing,
  report: Report,
): Promise<AgentLaunch> => {
  if (process.platform !== "darwin") return besideTend;
  const [program, ...args] = UTILITY_TRIAL;
  const over = new AbortController();
  const tried = await within<Output | null>(
    clock,
    TRIED_WITHIN_MS,
    processes.run(command(program, args, "/"), over.signal).catch(() => null),
    () => null,
  );
  over.abort();
  // No answer in time is a busy Mac, where holding agents back matters most.
  if (tried !== null && !succeeded(tried)) {
    report(
      "agents run at Tend's own priority on this Mac",
      new Error(outputWords(tried)),
    );
    return besideTend;
  }
  const refusal = askingWhileItCan(asks, report);
  return forAgents((cmd) => {
    const path = pathVarOf(cmd) ?? null;
    // Looked up afresh, as taskpolicy does it again: what macOS is asked about has to be what runs.
    const located = cmd.program.includes("/")
      ? cmd.program
      : (bunWhich(cmd.program, cmd.cwd, path) ?? cmd.program);
    // taskpolicy has started by the time it finds out that the program cannot, so macOS is asked first, with a copy that never runs.
    const refused = refusal(resolve(cmd.cwd, located), cmd.cwd);
    if (refused !== 0) {
      const [code, why] = REFUSALS[refused] ?? [
        `errno ${refused}`,
        "unknown error",
      ];
      const named = why === "unknown error" ? located : cmd.program;
      throw Object.assign(
        new Error(`${code}: ${why}, posix_spawn '${named}'`),
        { code },
      );
    }
    // macOS takes these out of the environment of its own programs, and taskpolicy is one.
    const loader = cmd.env.filter(([name]) => name.startsWith("DYLD_"));
    const program = path === null ? located : cmd.program;
    if (loader.length > 0 && program.includes("="))
      throw new Error(
        `with a = in its path it cannot be given ${loader[0]![0]}`,
      );
    return [
      ...UTILITY,
      ...(loader.length === 0
        ? []
        : [
            "/usr/bin/env",
            ...loader.map(([name, value]) => `${name}=${value}`),
          ]),
      program,
      ...cmd.args,
    ];
  });
};

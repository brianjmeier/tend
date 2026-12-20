import {
  sleep,
  within,
  type Clock,
  type Env,
  type Processes,
  type SpawnFault,
} from "../../../../packages/world/src/index";
import type { Entry } from "../diagnostics/index";
import type { DaemonScope } from "../scope/daemon-runtime";
import { ownTask, type Report } from "../scope/task";

export const LAUNCH_PATH_BUDGET_MS = 10_000;
export const LAUNCH_PATH_RETRY_FIRST_MS = 15_000;
export const LAUNCH_PATH_RETRY_MAX_MS = 300_000;
const STOP_BOUND_MS = 1_000;
const OUTPUT_LIMIT = 64 * 1024;
const MARK = "__TEND_LAUNCH_PATH__";
const ANSWER = new RegExp(`${MARK}([^\\n]*?)${MARK}`);
const ASKED = `printf '${MARK}%s${MARK}' "$PATH"`;
const MISSED = "programs launch on the daemon's own PATH until it answers";

export type LaunchPathWorld = {
  readonly clock: Clock;
  readonly env: Env;
  readonly processes: Processes;
};

export type LaunchPathInput = {
  readonly world: LaunchPathWorld;
  readonly scope: DaemonScope;
  readonly log: (entry: Entry) => void;
  readonly report: Report;
};

type Heard =
  | { readonly kind: "heard"; readonly text: string }
  | { readonly kind: "unreadable" }
  | { readonly kind: "expired" }
  | { readonly kind: "stopped" };

type Asked =
  | { readonly kind: "told"; readonly directories: readonly string[] }
  | { readonly kind: "missed"; readonly why: string }
  | { readonly kind: "stopped" };

const directoriesOf = (path: string | null): readonly string[] =>
  (path ?? "").split(":").filter((directory) => directory.length > 0);

const faultWords = (fault: SpawnFault): string => {
  if (fault.kind === "not-found") return "it is not there";
  if (fault.kind === "denied") return "it may not be run";
  return fault.why;
};

const listen = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<Heard> => {
  const decoder = new TextDecoder();
  let text = "";
  try {
    for (;;) {
      const read = await reader.read();
      if (read.done) return { kind: "heard", text };
      text += decoder.decode(read.value, { stream: true });
      if (ANSWER.test(text) || text.length > OUTPUT_LIMIT)
        return { kind: "heard", text };
    }
  } catch {
    return { kind: "unreadable" };
  }
};

const heardWithin = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  clock: Clock,
  signal: AbortSignal,
): Promise<Heard> => {
  const limit = new AbortController();
  const stop = (): void => {
    limit.abort();
  };
  signal.addEventListener("abort", stop, { once: true });
  const expiry = sleep(clock, LAUNCH_PATH_BUDGET_MS, limit.signal).then(
    (): Heard => ({ kind: "expired" }),
    (): Heard => ({ kind: "stopped" }),
  );
  try {
    return await Promise.race([listen(reader), expiry]);
  } finally {
    signal.removeEventListener("abort", stop);
    limit.abort();
  }
};

const askShell = async (
  shell: string,
  input: LaunchPathInput,
  signal: AbortSignal,
): Promise<Asked> => {
  const { clock, env, processes } = input.world;
  if (signal.aborted) return { kind: "stopped" };
  const started = await processes.pipe({
    program: shell,
    args: ["-ilc", ASKED],
    cwd: "/",
    env: Object.entries(env.vars()),
    stdin: new Uint8Array(),
  });
  if (started.kind !== "started")
    return { kind: "missed", why: `could not start (${faultWords(started)})` };
  const { piped } = started;
  await piped.input.close();
  const reader = piped.output.getReader();
  const heard = await heardWithin(reader, clock, signal);
  const ended = await within(
    clock,
    STOP_BOUND_MS,
    piped.group.kill().then(() => true),
    () => false,
  );
  await reader.cancel();
  if (!ended)
    input.log({
      kind: "launch-path",
      reason: "not stopped",
      subject: shell,
      words: `${shell} was not stopped cleanly after telling the launch PATH`,
    });
  if (heard.kind === "stopped") return heard;
  if (heard.kind === "expired")
    return {
      kind: "missed",
      why: `did not tell the launch PATH within ${LAUNCH_PATH_BUDGET_MS} ms`,
    };
  if (heard.kind === "unreadable")
    return { kind: "missed", why: "could not tell the launch PATH" };
  const directories = directoriesOf(ANSWER.exec(heard.text)?.[1] ?? null);
  if (directories.length === 0)
    return { kind: "missed", why: "answered no PATH" };
  return { kind: "told", directories };
};

export const launchEnv = async (input: LaunchPathInput): Promise<Env> => {
  const { world, scope, log } = input;
  const own = world.env;
  const shell = own.var("SHELL") ?? "";
  if (shell === "" || !scope.accepting) return own;
  let learned: string | null = null;
  const vars = (): Readonly<Record<string, string>> =>
    learned === null ? own.vars() : { ...own.vars(), PATH: learned };
  const learn = (told: readonly string[]): void => {
    learned = [...new Set([...told, ...directoriesOf(own.var("PATH"))])].join(
      ":",
    );
  };
  const first = Promise.withResolvers<void>();
  ownTask(
    scope,
    `asking ${shell} for the launch PATH`,
    input.report,
    async (signal) => {
      try {
        const startedAt = world.clock.monotonic();
        const asked = await askShell(shell, input, signal);
        if (asked.kind === "stopped") return;
        if (asked.kind === "told") {
          learn(asked.directories);
          log({
            kind: "start",
            reason: "launch PATH",
            subject: shell,
            words: `${shell} told the launch PATH in ${Math.round(world.clock.monotonic() - startedAt)} ms`,
          });
          return;
        }
        log({
          kind: "launch-path",
          reason: "missed",
          subject: shell,
          words: `${shell} ${asked.why}; ${MISSED}`,
        });
      } finally {
        first.resolve();
      }
      let delayMs = LAUNCH_PATH_RETRY_FIRST_MS;
      for (;;) {
        await sleep(world.clock, delayMs, signal);
        const asked = await askShell(shell, input, signal);
        if (asked.kind === "stopped") return;
        if (asked.kind === "told") {
          learn(asked.directories);
          log({
            kind: "launch-path",
            reason: "told later",
            subject: shell,
            words: `${shell} told the launch PATH on a later ask; programs launch on it from now on`,
          });
          return;
        }
        delayMs = Math.min(delayMs * 2, LAUNCH_PATH_RETRY_MAX_MS);
      }
    },
  );
  await first.promise;
  return { vars, var: (name) => vars()[name] ?? null };
};

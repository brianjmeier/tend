import {
  within,
  type Exit,
  type SpawnFault,
  type World,
} from "../../../packages/world/src/index";
import { lockPath } from "../../daemon/src/state/paths";

export const LISTENING = "tend-listening";

export const LEFT = "left";

export const IF_FREE = "--if-free";

export const LISTEN_WAIT_MS = 30_000;

export type Said = {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
};

const NEWLINE = 10;

const APART = `log=$1; shift; exec "$@" 2>>"$log"`;

const DAEMON_PUSH_NAMES = new Set([
  "TEND_APNS_TEAM_ID",
  "TEND_APNS_KEY_ID",
  "TEND_APNS_KEY_FILE",
  "TEND_APNS_ENVIRONMENT",
  "TEND_FCM_CREDENTIALS",
]);

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const refused = (code: number, why: string): Said => ({
  code,
  stdout: "",
  stderr: `${why}\n`,
});

const firstLine = async (
  from: ReadableStream<Uint8Array>,
): Promise<string | null> => {
  const reader = from.getReader();
  let held: Uint8Array = new Uint8Array();
  try {
    let chunk = await reader.read();
    while (!chunk.done) {
      const whole = new Uint8Array(held.length + chunk.value.length);
      whole.set(held);
      whole.set(chunk.value, held.length);
      held = whole;
      const at = held.indexOf(NEWLINE);
      if (at >= 0) return decoder.decode(held.subarray(0, at));
      chunk = await reader.read();
    }
    return null;
  } finally {
    void reader.cancel().catch(() => undefined);
  }
};

const exitWords = (exit: Exit): string => {
  if (exit.kind === "code") return `with code ${exit.code}`;
  if (exit.kind === "signal") return `on signal ${exit.signal}`;
  return `unstarted: ${exit.why}`;
};

const spawnWords = (fault: SpawnFault): string => {
  if (fault.kind === "not-found") return `${fault.program} was not found`;
  if (fault.kind === "denied") return `${fault.program} may not be run`;
  return fault.why;
};

type Heard =
  | { readonly kind: "line"; readonly line: string }
  | { readonly kind: "ended" }
  | { readonly kind: "late" };

export type IfFree = { readonly state: string; readonly holder: string };

const held = async (
  files: World["files"],
  { state, holder }: IfFree,
): Promise<boolean> => {
  const lock = lockPath(state);
  if ((await files.kind(lock)).kind === "missing") return false;
  const taken = await files.lock(lock, holder);
  if (taken.kind === "held") return true;
  await taken.lock.release();
  return false;
};

export const startApart = async (
  world: Pick<World, "processes" | "clock" | "env" | "files">,
  log: string,
  daemon: readonly string[],
  input: ReadableStream<Uint8Array>,
  ifFree: IfFree | null,
): Promise<Said> => {
  const credential = await firstLine(input);
  if (credential === null || credential === "")
    return refused(
      2,
      "the start job reads the link's credential as the first line of its input, and found none",
    );
  if (ifFree !== null && (await held(world.files, ifFree)))
    return { code: 0, stdout: `${LEFT}\n`, stderr: "" };
  const started = await world.processes.pipe({
    program: "/bin/sh",
    args: ["-c", APART, "tend-start", log, ...daemon],
    cwd: "/",
    env: Object.entries(world.env.vars()).filter(
      ([name]) => !name.startsWith("TEND_") || DAEMON_PUSH_NAMES.has(name),
    ),
    stdin: new Uint8Array(),
  });
  if (started.kind !== "started")
    return refused(1, `the daemon could not start: ${spawnWords(started)}`);
  const { piped } = started;
  await piped.input.write(encoder.encode(`${credential}\n`));
  await piped.input.close();
  const heard = await within<Heard>(
    world.clock,
    LISTEN_WAIT_MS,
    firstLine(piped.output).then((line) =>
      line === null ? { kind: "ended" } : { kind: "line", line },
    ),
    () => ({ kind: "late" }),
  );
  if (heard.kind === "line" && heard.line === LISTENING)
    return { code: 0, stdout: "started\n", stderr: "" };
  if (heard.kind === "ended")
    return refused(
      1,
      `the daemon ended ${exitWords(await piped.group.wait())} before it said it listens; its errors are in ${log}`,
    );
  await piped.group.kill();
  if (heard.kind === "late")
    return refused(
      1,
      `the daemon it started did not say it listens within ${LISTEN_WAIT_MS / 1000} s, so that one was stopped`,
    );
  return refused(1, `the daemon did not start: ${heard.line}`);
};

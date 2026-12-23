import {
  machineFaultWords,
  type Answer,
  type MachineFault,
  type MachineReason,
} from "../../../../packages/protocol/src/index";
import type { LinkFault, Pipe } from "../../../../packages/pipe/src/index";
import { IF_FREE, LEFT } from "../../../helper/src/start";
import { done, refused } from "../../../../packages/tend/src/answers";
import {
  shellWord,
  type Clock,
  type MachineId,
  type Timers,
} from "../../../../packages/world/src/index";
import type { Entry } from "../diagnostics/index";
import {
  PING_WAIT_MS,
  type Link,
  type LinkCredential,
  type LinkState,
} from "../link/index";
import type { Report } from "../scope/task";
import { stateOfDaemon, type Parking } from "./stop";

export type FarCommand = {
  readonly helper: readonly string[];
  readonly daemon: readonly string[];
  readonly log: string;
};

export const START_PATIENCE_MS = 60_000;

export const RETRY_MOST_MS = 15 * 60_000;

export const MACHINE_FLAG = "--machine";

export const CREDENTIAL_FLAG = "--link-credential-on-input";

const WHAT = "the start";

export type Started = Answer | { readonly kind: "left" };

export const SILENT_MS = 5 * 60_000;

export const startScript = (
  machine: MachineId,
  far: FarCommand,
  credential: LinkCredential,
  ifFreeOf: string | null,
): Uint8Array => {
  const free = ifFreeOf === null ? [] : [IF_FREE, ifFreeOf];
  const job = [
    ...far.helper,
    "start",
    "--log",
    far.log,
    ...free,
    "--",
    ...far.daemon,
    MACHINE_FLAG,
    machine,
    CREDENTIAL_FLAG,
  ]
    .map(shellWord)
    .join(" ");
  return new TextEncoder().encode(
    `exec ${job} <<'TEND'\n${credential.line()}\nTEND\n`,
  );
};

const reasonOf = (fault: LinkFault): MachineReason => {
  if (fault.kind === "signed-out") return { kind: "signedOut" };
  if (fault.kind === "refused") return { kind: "refused", why: fault.why };
  return { kind: "deadline" };
};

type Said = { readonly kind: "said"; readonly line: string };

const runStart = async (
  pipe: Pipe,
  machine: MachineId,
  far: FarCommand,
  credential: LinkCredential,
  ifFreeOf: string | null,
  clock: Clock,
  signal: AbortSignal,
): Promise<Answer | Said> => {
  const began = clock.now();
  const ran = await pipe
    .run(machine, startScript(machine, far, credential, ifFreeOf), signal)
    .catch((error: unknown) => {
      if (signal.aborted) return null;
      throw error;
    });
  if (ran === null)
    return refused("invalid", `the start of ${machine} was stopped`);
  if (ran.kind !== "ran") {
    const fault: MachineFault = {
      id: machine,
      procedure: WHAT,
      reason: reasonOf(ran),
      waited: clock.now() - began,
    };
    return refused({ kind: "machine", fault }, machineFaultWords(fault));
  }
  if (ran.output.exit.kind === "code" && ran.output.exit.code === 0)
    return {
      kind: "said",
      line: new TextDecoder().decode(ran.output.stdout).trim(),
    };
  return refused(
    "invalid",
    `${machine} refused ${WHAT}: ${new TextDecoder().decode(ran.output.stderr).trim()}`,
  );
};

export const startFar = async (
  pipe: Pipe,
  machine: MachineId,
  far: FarCommand,
  credential: LinkCredential,
  clock: Clock,
  signal: AbortSignal,
): Promise<Answer> => {
  const ran = await runStart(
    pipe,
    machine,
    far,
    credential,
    null,
    clock,
    signal,
  );
  return ran.kind === "said" ? done("started", machine) : ran;
};

export const lookFar = async (
  pipe: Pipe,
  machine: MachineId,
  far: FarCommand,
  credential: LinkCredential,
  clock: Clock,
  signal: AbortSignal,
): Promise<Started> => {
  const state = stateOfDaemon(far.daemon);
  if (state.kind === "refused") return refused("invalid", state.why);
  const ran = await runStart(
    pipe,
    machine,
    far,
    credential,
    state.state,
    clock,
    signal,
  );
  if (ran.kind !== "said") return ran;
  return ran.line === LEFT ? { kind: "left" } : done("started", machine);
};

type Waited = "up" | "late" | "stopped";

const connected = (state: LinkState): boolean => state.kind === "connected";

const notConnected = (state: LinkState): boolean => state.kind !== "connected";

type Watched = Pick<Link, "state" | "watch">;

const until = (
  link: Watched,
  timers: Timers,
  waitMs: number | null,
  signal: AbortSignal,
  wanted: (state: LinkState) => boolean,
): Promise<Waited> =>
  new Promise((resolve) => {
    const watching = new AbortController();
    let timer: unknown = null;
    const finish = (waited: Waited): void => {
      if (watching.signal.aborted) return;
      watching.abort();
      if (timer !== null) timers.clearTimeout(timer);
      signal.removeEventListener("abort", stopped);
      resolve(waited);
    };
    const stopped = (): void => finish("stopped");
    if (signal.aborted) finish("stopped");
    else if (wanted(link.state())) finish("up");
    else {
      signal.addEventListener("abort", stopped, { once: true });
      link.watch((state) => {
        if (wanted(state)) finish("up");
      }, watching.signal);
      if (waitMs !== null)
        timer = timers.setTimeout(() => finish("late"), waitMs);
    }
  });

export type Starts = {
  start(signal: AbortSignal): Promise<Answer>;
  look(signal: AbortSignal): Promise<Started>;
  starting(): boolean;
};

export type Watch =
  | { readonly kind: "waiting" }
  | { readonly kind: "started" }
  | { readonly kind: "alive"; readonly since: number; readonly last: number };

export type Decision = "start" | "look" | "replace" | "nothing";

export type Event =
  | { readonly kind: "due"; readonly starting: boolean }
  | { readonly kind: "connected" }
  | {
      readonly kind: "answered";
      readonly decision: Decision;
      readonly answer: Started["kind"];
    };

export type Stepped = { readonly watch: Watch; readonly decision: Decision };

export const LOOKS_APART_MS = 2 * START_PATIENCE_MS;

const STARTED: Watch = { kind: "started" };

const CONNECTED: Event = { kind: "connected" };

const nothing = (watch: Watch): Stepped => ({ watch, decision: "nothing" });

export const next = (watch: Watch, event: Event, now: number): Stepped => {
  if (event.kind === "connected") return nothing(STARTED);
  if (event.kind === "due" && event.starting) return nothing(watch);
  if (event.kind === "due")
    return { watch, decision: watch.kind === "waiting" ? "start" : "look" };
  if (event.answer === "done") return nothing(STARTED);
  if (event.answer !== "left")
    return nothing(event.decision === "look" ? STARTED : watch);
  const since =
    watch.kind === "alive" && now - watch.last < LOOKS_APART_MS
      ? watch.since
      : now;
  return {
    watch: { kind: "alive", since, last: now },
    decision: now - since >= SILENT_MS ? "replace" : "nothing",
  };
};

const SAID: Record<Exclude<Decision, "nothing">, string> = {
  start: "start",
  look: "start if free, link down",
  replace: `replace, alive ${SILENT_MS / 60_000} min with no link`,
};

const patienceOf = (failures: number): number =>
  failures <= 1
    ? START_PATIENCE_MS
    : Math.min(START_PATIENCE_MS * 2 ** (failures - 1), RETRY_MOST_MS);

export const keepStarted = async (
  machine: MachineId,
  link: Watched,
  starts: Starts,
  parked: Parking,
  clock: Clock,
  log: (entry: Entry) => void,
  report: Report,
  signal: AbortSignal,
): Promise<void> => {
  let watch: Watch = { kind: "waiting" };
  let failures = 0;
  const step = async (event: Event): Promise<void> => {
    const { watch: stepped, decision } = next(watch, event, clock.now());
    watch = stepped;
    if (decision === "nothing") return;
    const state = link.state();
    log({
      kind: "link",
      reason: decision,
      subject: machine,
      words: `${machine}: ${SAID[decision]}${"why" in state ? `; ${state.why}` : ""}`,
    });
    const answer =
      decision === "look"
        ? await starts.look(signal)
        : await starts.start(signal);
    if (answer.kind === "refused") {
      failures += 1;
      if (!signal.aborted && !parked.parked())
        report(
          `${machine}: ${SAID[decision]} refused`,
          new Error(answer.refusal.why),
        );
    } else {
      failures = 0;
    }
    await step({ kind: "answered", decision, answer: answer.kind });
  };
  while (!signal.aborted) {
    if (parked.parked()) {
      failures = 0;
      await parked.until(signal).catch(() => undefined);
    } else {
      await step({ kind: "due", starting: starts.starting() });
    }
    let waited = await until(
      link,
      clock,
      patienceOf(failures),
      signal,
      connected,
    );
    while (waited === "up") {
      failures = 0;
      watch = next(watch, CONNECTED, clock.now()).watch;
      const left = await until(link, clock, null, signal, notConnected);
      waited =
        left === "up"
          ? await until(link, clock, PING_WAIT_MS, signal, connected)
          : left;
    }
  }
};

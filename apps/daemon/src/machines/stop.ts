import {
  machineFaultWords,
  type MachineFault,
  type MachineReason,
} from "../../../../packages/protocol/src/index";
import type { LinkFault, Pipe } from "../../../../packages/pipe/src/index";
import {
  shellWord,
  type Clock,
  type MachineId,
} from "../../../../packages/world/src/index";
import {
  NOTHING_RUNNING,
  STILL_HELD,
  STILL_HELD_CODE,
  STOPPED,
  type StopHow,
} from "../../../helper/src/stop";

export type { StopHow };

export type Stopper = {
  readonly helper: readonly string[];
  readonly state: string;
};

export type Stopping =
  | { readonly kind: "ready"; readonly stopper: Stopper }
  | { readonly kind: "refused"; readonly why: string };

export type FarStopped =
  | { readonly kind: "stopped" }
  | { readonly kind: "nothingRunning" }
  | { readonly kind: "stillHeld"; readonly pid: number }
  | { readonly kind: "refused"; readonly why: string };

const UNDER = "--under";

export const stateOfDaemon = (
  daemon: readonly string[],
):
  | { readonly kind: "read"; readonly state: string }
  | { readonly kind: "refused"; readonly why: string } => {
  const at = daemon.indexOf(UNDER);
  const under = at < 0 ? undefined : daemon[at + 1];
  return under === undefined
    ? {
        kind: "refused",
        why: `the command that starts the linked machine's daemon names no ${UNDER} folder`,
      }
    : { kind: "read", state: `${under}/state` };
};

const howWords = (how: StopHow): readonly string[] =>
  how.kind === "ask" ? ["--ask"] : ["--kill", String(how.pid)];

export const stopScript = (stopper: Stopper, how: StopHow): Uint8Array =>
  new TextEncoder().encode(
    `exec ${[...stopper.helper, "stop", "--state", stopper.state, ...howWords(how)].map(shellWord).join(" ")}\n`,
  );

const WHAT = "the stop";

const reasonOf = (fault: LinkFault): MachineReason => {
  if (fault.kind === "signed-out") return { kind: "signedOut" };
  if (fault.kind === "refused") return { kind: "refused", why: fault.why };
  return { kind: "deadline" };
};

const STILL = new RegExp(`^${STILL_HELD} (\\d+)$`);

const decoder = new TextDecoder();

export const stopFar = async (
  pipe: Pipe,
  machine: MachineId,
  stopper: Stopper,
  how: StopHow,
  clock: Clock,
  signal: AbortSignal,
): Promise<FarStopped> => {
  const began = clock.now();
  const ran = await pipe.run(machine, stopScript(stopper, how), signal);
  if (ran.kind !== "ran") {
    const fault: MachineFault = {
      id: machine,
      procedure: WHAT,
      reason: reasonOf(ran),
      waited: clock.now() - began,
    };
    return { kind: "refused", why: machineFaultWords(fault) };
  }
  const { exit } = ran.output;
  const line = decoder.decode(ran.output.stdout).trim();
  const code = exit.kind === "code" ? exit.code : null;
  if (code === 0 && line === STOPPED) return { kind: "stopped" };
  if (code === 0 && line === NOTHING_RUNNING) return { kind: "nothingRunning" };
  const still = code === STILL_HELD_CODE ? STILL.exec(line) : null;
  if (still !== null) return { kind: "stillHeld", pid: Number(still[1]) };
  return {
    kind: "refused",
    why: `${machine} refused ${WHAT}: ${decoder.decode(ran.output.stderr).trim()}`,
  };
};

export type Parking = {
  parked(): boolean;
  park(): void;
  unpark(): void;
  until(signal: AbortSignal | null): Promise<void>;
};

export const parking = (first: boolean): Parking => {
  let held = first;
  const waiting = new Set<() => void>();
  return {
    parked: () => held,
    park: () => {
      held = true;
    },
    unpark: () => {
      held = false;
      for (const wake of [...waiting]) wake();
    },
    until: (signal) =>
      new Promise<void>((resolve, reject) => {
        if (!held) {
          resolve();
          return;
        }
        if (signal !== null && signal.aborted) {
          reject(signal.reason);
          return;
        }
        const wake = (): void => {
          waiting.delete(wake);
          signal?.removeEventListener("abort", ended);
          resolve();
        };
        const ended = (): void => {
          waiting.delete(wake);
          reject(signal?.reason);
        };
        waiting.add(wake);
        signal?.addEventListener("abort", ended, { once: true });
      }),
  };
};

export const STOPPED_WORDS =
  "it was stopped from the machine you sit at, and Start in its settings starts it again";

export const parkedPipe = (pipe: Pipe, held: Parking): Pipe => ({
  open: (machine, lane, signal) =>
    held.parked()
      ? Promise.resolve({ kind: "refused", why: STOPPED_WORDS })
      : pipe.open(machine, lane, signal),
  run: (machine, script, signal) => pipe.run(machine, script, signal),
  hand: (machine, bytes, path, signal) =>
    pipe.hand(machine, bytes, path, signal),
});

import type { World } from "../../../packages/world/src/index";
import { lockPath } from "../../daemon/src/state/paths";
import { holderOf, holderWords } from "../../daemon/src/state/holder";
import { takeOver, type Held } from "../../daemon/src/machines/take-over";
import type { Said } from "./start";

export type { Said };

export type StopHow =
  { readonly kind: "ask" } | { readonly kind: "kill"; readonly pid: number };

export type Signals = {
  ask(pid: number): void;
  kill(pid: number): void;
};

const signalled = (pid: number, signal: NodeJS.Signals): void => {
  try {
    process.kill(pid, signal);
  } catch (error) {
    if ((error as { readonly code?: string }).code !== "ESRCH") throw error;
  }
};

export const REAL_SIGNALS: Signals = {
  ask: (pid) => signalled(pid, "SIGTERM"),
  kill: (pid) => {
    signalled(-pid, "SIGKILL");
    signalled(pid, "SIGKILL");
  },
};

export const STOPPED = "stopped";

export const NOTHING_RUNNING = "nothing-running";

export const STILL_HELD = "still-held";

export const STILL_HELD_CODE = 3;

type Free = { readonly kind: "free" };

const said = (line: string): Said => ({
  code: 0,
  stdout: `${line}\n`,
  stderr: "",
});

const stillHeld = (pid: number, why: string): Said => ({
  code: STILL_HELD_CODE,
  stdout: `${STILL_HELD} ${pid}\n`,
  stderr: `${why}\n`,
});

export const stopHere = async (
  world: Pick<World, "files" | "clock">,
  state: string,
  how: StopHow,
  signals: Signals,
  holder: string,
  waitMs: number,
): Promise<Said> => {
  const lock = lockPath(state);
  if ((await world.files.kind(lock)).kind === "missing")
    return said(NOTHING_RUNNING);
  const open = async (): Promise<Free | Held> => {
    const taken = await world.files.lock(lock, holder);
    if (taken.kind === "held") return { kind: "held", holder: taken.by };
    await taken.lock.release();
    return { kind: "free" };
  };
  const first = await open();
  if (first.kind === "free") return said(NOTHING_RUNNING);
  const held = holderOf(first.holder);
  if (held === null)
    return {
      code: 1,
      stdout: "",
      stderr: `${state} is held by ${holderWords(first.holder)}, which names no pid to stop\n`,
    };
  if (how.kind === "kill" && held.pid !== how.pid)
    return stillHeld(
      held.pid,
      `${state} is held by the daemon with pid ${held.pid}, not ${how.pid}, so nothing was killed`,
    );
  const signal =
    how.kind === "ask"
      ? signals.ask
      : (pid: number): void => {
          if (pid === how.pid) signals.kill(pid);
        };
  const taken = await takeOver(open, signal, () => {}, world.clock, waitMs);
  if (taken.kind === "free") return said(STOPPED);
  const still = holderOf(taken.holder)?.pid ?? held.pid;
  const verb = how.kind === "ask" ? "was asked to stop" : "was killed";
  return stillHeld(
    still,
    `the daemon with pid ${still} ${verb} and still holds ${state} after ${waitMs / 1000} s`,
  );
};

import type { Call } from "../../../../packages/client/src/index";
import { HERE_AGAIN_MS } from "../../../../packages/protocol/src/overlay";
import type { Timers } from "../kit/timers";
import { outcomeOf } from "../outcome";
import { OVERLAY_OUT_OF_CAPTURES } from "./switch";

export const CAPTURES_REFUSED =
  "Tend could not keep Home's Tendy out of screen recordings, so what Home says and its cards wait until it can. It tries again.";

export const CAPTURES_UNREAD =
  "Tend could not read whether to keep Home's Tendy out of screen recordings, so what Home says and its cards wait until it can. It tries again.";

/** Whether the window is as the latest reading of the setting says, and so may show what Home says. */
export type Captures =
  | { readonly kind: "reading" }
  | { readonly kind: "kept" }
  | { readonly kind: "failed"; readonly words: string };

export type CapturesFollower = {
  readonly read: () => Promise<void>;
  readonly stop: () => void;
};

/**
 * Reads the setting afresh each time `read` is called, and tells the shell after the first reading that answers,
 * and after each that changes it, whether to keep the window out of screen recordings and shares: out while the
 * setting is listed and on. The window is `kept` only once the shell has done as the latest reading says. A reading or
 * a shell that fails is `failed`, and is tried again.
 */
export const capturesFollowed = (
  call: Call,
  keep: (out: boolean) => Promise<void>,
  clock: Pick<Timers, "setTimeout" | "clearTimeout">,
  seen: (captures: Captures) => void,
): CapturesFollower => {
  let told: boolean | null = null;
  let reads = 0;
  let again: unknown = null;
  let settled: Promise<void> = Promise.resolve();
  let isKept = false;
  const see = (captures: Captures): void => {
    isKept = captures.kind === "kept";
    seen(captures);
  };
  const failed = (words: string): void => {
    see({ kind: "failed", words });
    again = clock.setTimeout(() => void read(), HERE_AGAIN_MS);
  };
  const settle = async (out: boolean, run: number): Promise<void> => {
    if (run !== reads) return;
    if (out !== told) {
      if (isKept) see({ kind: "reading" });
      const kept = await keep(out).then(
        () => true,
        () => false,
      );
      if (!kept) {
        if (run === reads) failed(CAPTURES_REFUSED);
        return;
      }
      told = out;
    }
    if (run === reads) see({ kind: "kept" });
  };
  const read = async (): Promise<void> => {
    clock.clearTimeout(again);
    reads += 1;
    const run = reads;
    const listed = outcomeOf(await call("settings.listHere", {}));
    if (run !== reads) return;
    if (listed.kind !== "answer") return failed(CAPTURES_UNREAD);
    const out =
      listed.answer.find((one) => one.setting.id === OVERLAY_OUT_OF_CAPTURES)
        ?.setting.value === true;
    settled = settled.then(() => settle(out, run));
    await settled;
  };
  return {
    read,
    stop: () => {
      clock.clearTimeout(again);
      reads += 1;
    },
  };
};

import type { Glance } from "../../../../packages/protocol/src/overlay";
import type { Seen } from "../../../../packages/protocol/src/transcript";
import { within, type Timers } from "../../../../packages/world/src/index";
import { plain } from "../../../../toolkits/computer/words";
import type { Read } from "../serve/index";
import type { HomeSaw } from "./forgotten";
import type { HomeSees, Overlay, ScreenRead } from "./index";
import { LISTS_UNREAD } from "./look";
import { isSame, mayAll } from "./may";

export type Sights = {
  /** Reads the screen. The page gets what was read with a number, and sends that number back. */
  glance(signal: AbortSignal): Promise<Read<Glance>>;
  /** What Home may be told of a reading now: all of it, only the app's name, or nothing. */
  told(n: number | null, signal: AbortSignal): Promise<Seen | null>;
  /** Sends what Home may be told of a reading now, and has it dropped when the person took an app back while it went. While what went before is not dropped, only the app's name goes, and `undropped` says why. */
  sending<T>(
    n: number | null,
    signal: AbortSignal,
    send: (seen: Seen | null, undropped: string | null) => Promise<T>,
  ): Promise<T>;
};

const KEPT = 16;

/** How long the person's words may wait for what goes beside them. */
export const TOLD_WITHIN_MS = 2_000;

export const LATE = "it did not answer in time";

type Kept = {
  readonly read: Exclude<ScreenRead, { readonly kind: "hidden" }>;
  readonly exclude: readonly string[];
};

export const sightsOn = ({
  overlay,
  clock,
  sees,
  saw,
}: {
  readonly overlay: Pick<Overlay, "glance" | "still">;
  readonly clock: Timers;
  readonly sees: () => HomeSees | null;
  readonly saw: Pick<HomeSaw, "followed" | "went">;
}): Sights => {
  const kept = new Map<number, Kept>();
  let count = 0;
  const keep = (one: Kept): number => {
    count += 1;
    kept.set(count, one);
    kept.delete(count - KEPT);
    return count;
  };
  const isTaken = ({ read, exclude }: Kept): boolean => {
    const now = sees();
    return (
      now === null ||
      !isSame(now.exclude, exclude) ||
      (read.kind === "seen" && !mayAll(read.of, now.allowed))
    );
  };

  const inTime = <T>(
    signal: AbortSignal,
    work: (signal: AbortSignal) => Promise<T>,
    late: T,
  ): Promise<T> => {
    const letGo = new AbortController();
    return within(
      clock,
      TOLD_WITHIN_MS,
      work(AbortSignal.any([signal, letGo.signal])),
      () => {
        letGo.abort();
        return late;
      },
    );
  };

  const told: Sights["told"] = async (n, signal) => {
    const one = n === null ? undefined : kept.get(n);
    const now = sees();
    if (one === undefined || now === null) return null;
    if (!isSame(now.exclude, one.exclude)) return null;
    const { read } = one;
    const named = { app: plain(read.app, 60), title: "", text: "" };
    if (read.kind === "named" || isTaken(one)) return named;
    const still = await inTime(
      signal,
      (inTimeOnly) => overlay.still(now, read.pid, inTimeOnly),
      null,
    );
    return still?.kind === "read" && still.answer.still && !isTaken(one)
      ? { ...named, title: read.title, text: read.text }
      : named;
  };

  return {
    told,
    sending: async (n, signal, send) => {
      const before = sees();
      const seen = await told(n, signal);
      if (seen === null) return send(null, null);
      const undropped = await inTime(signal, saw.followed, LATE);
      const sent = await send(
        undropped === null ? seen : { app: seen.app, title: "", text: "" },
        undropped,
      );
      await inTime(signal, () => saw.went(before), null);
      return sent;
    },
    glance: async (signal) => {
      const given = sees();
      if (given === null)
        return { kind: "refused", error: "invalid", why: LISTS_UNREAD };
      const glanced = await overlay.glance(given, signal);
      if (glanced.kind !== "read") return glanced;
      const read = glanced.answer;
      const any = given.allowed.length > 0;
      if (read.kind === "hidden" || isTaken({ read, exclude: given.exclude }))
        return { kind: "read", answer: { kind: "hidden", any } };
      const n = keep({ read, exclude: given.exclude });
      if (read.kind === "named")
        return {
          kind: "read",
          answer: { kind: "named", app: read.app, n, any },
        };
      const { fingerprint, app, title, text } = read;
      return {
        kind: "read",
        answer: { kind: "seen", fingerprint, app, title, text, n },
      };
    },
  };
};

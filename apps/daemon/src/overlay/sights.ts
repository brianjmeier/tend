import type { Glance } from "../../../../packages/protocol/src/overlay";
import type { Seen } from "../../../../packages/protocol/src/transcript";
import type { Read } from "../serve/index";
import type { HomeSees, Overlay, ScreenRead } from "./index";
import { LISTS_UNREAD } from "./look";
import { isAsMuch, isSame, mayAll } from "./may";

export type Sights = {
  /** Reads the screen. The page gets what was read with a number, and sends that number back. */
  glance(signal: AbortSignal): Promise<Read<Glance>>;
  /** What Home may be told of a reading now: all of it, only the app's name, or nothing. */
  told(n: number | null, signal: AbortSignal): Promise<Seen | null>;
  /** Sends what Home may be told of a reading now, and has it forgotten when the person took an app back while it went. */
  sending<T>(
    n: number | null,
    signal: AbortSignal,
    send: (seen: Seen | null) => Promise<T>,
  ): Promise<T>;
};

const KEPT = 16;

type Kept = {
  readonly read: Exclude<ScreenRead, { readonly kind: "hidden" }>;
  readonly exclude: readonly string[];
};

export const sightsOn = ({
  overlay,
  sees,
  notes,
  forget,
}: {
  readonly overlay: Pick<Overlay, "glance" | "still">;
  readonly sees: () => HomeSees | null;
  /** Keeps what Home may see now, for when that becomes less. */
  readonly notes: () => Promise<void>;
  /** Drops what waits of the screen for Home. */
  readonly forget: () => Promise<void>;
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

  const told: Sights["told"] = async (n, signal) => {
    const one = n === null ? undefined : kept.get(n);
    const now = sees();
    if (one === undefined || now === null) return null;
    if (!isSame(now.exclude, one.exclude)) return null;
    const { read } = one;
    const named = { app: read.app, title: "", text: "" };
    if (read.kind === "named" || isTaken(one)) return named;
    const still = await overlay.still(now, read.pid, signal);
    return still.kind === "read" && still.answer.still && !isTaken(one)
      ? { app: read.app, title: read.title, text: read.text }
      : named;
  };

  return {
    told,
    sending: async (n, signal, send) => {
      const seen = await told(n, signal);
      if (seen === null) return send(null);
      const before = sees();
      await notes();
      const sent = await send(seen);
      if (!isAsMuch(sees(), before)) await forget();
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

import type { Call, Called } from "../../../../packages/client/src/index";
import type {
  Heard,
  Json,
  StoredChange,
} from "../../../../packages/protocol/src/index";
import { STORED_FOLLOWS } from "../../../../packages/protocol/src/index";
import type { Timers } from "../../../../packages/world/src/index";
import { noticeOf, outcomeOf } from "../outcome";

export type StoredRead =
  | { readonly kind: "read"; readonly value: Json | null }
  | { readonly kind: "refused"; readonly why: string };

export type Stored = {
  readonly read: (key: string) => Promise<StoredRead>;
  readonly write: (key: string, value: Json | null) => Promise<string | null>;
  readonly follow: (
    key: string,
    heard: (read: StoredRead) => void,
  ) => () => void;
};

export const STORED_PACE_MS: readonly number[] = [
  1_000, 2_000, 4_000, 8_000, 15_000,
];

type Listener = { readonly heard: (read: StoredRead) => void };

type Followed = { readonly listeners: Set<Listener>; heard: Heard };

const readOf = (called: Called<"stored.read">): StoredRead => {
  const outcome = outcomeOf(called);
  return outcome.kind === "answer"
    ? { kind: "read", value: outcome.answer.value }
    : { kind: "refused", why: outcome.why };
};

export const storedOver = (
  call: Call,
  timers: Timers,
  follower: string,
): Stored => {
  const waits = [waitOver(call, timers, follower)];
  return {
    read: async (key) => readOf(await call("stored.read", { key })),
    write: async (key, value) =>
      noticeOf(await call("stored.write", { key, value })),
    follow: (key, heard) => {
      let wait =
        waits.find((one) => one.followed.has(key)) ??
        waits.find((one) => one.followed.size < STORED_FOLLOWS);
      if (!wait) {
        wait = waitOver(call, timers, follower + "." + waits.length);
        waits.push(wait);
      }
      return wait.follow(key, heard);
    },
  };
};

const waitOver = (call: Call, timers: Timers, follower: string) => {
  const followed = new Map<string, Followed>();
  let asked = 0;
  let cuts = 0;
  let retry: unknown = null;

  const changed = (change: StoredChange): void => {
    if (change.kind !== "changed") return;
    const one = followed.get(change.key);
    if (one === undefined) return;
    one.heard = { kind: "heard", value: change.value };
    one.listeners.forEach((listener) =>
      listener.heard({ kind: "read", value: change.value }),
    );
  };

  const ended = (why: string): void => {
    const all = [...followed.values()];
    followed.clear();
    all.forEach((one) =>
      one.listeners.forEach((listener) =>
        listener.heard({ kind: "refused", why }),
      ),
    );
  };

  const ask = (): void => {
    timers.clearTimeout(retry);
    asked += 1;
    const mine = asked;
    const held = [...followed].map(([key, one]) => ({ key, heard: one.heard }));
    void call("stored.next", { follower, held }).then((called) => {
      if (mine !== asked) return;
      const outcome = outcomeOf(called);
      if (outcome.kind === "answer") {
        cuts = 0;
        changed(outcome.answer);
        if (outcome.answer.kind !== "replaced" && followed.size > 0) ask();
        return;
      }
      if (outcome.kind === "refused" && outcome.cause === "unreachable") {
        if (followed.size > 0)
          retry = timers.setTimeout(
            ask,
            STORED_PACE_MS[Math.min(cuts, STORED_PACE_MS.length - 1)]!,
          );
        cuts += 1;
        return;
      }
      ended(outcome.why);
    });
  };

  const follow: Stored["follow"] = (key, heard) => {
    const listener: Listener = { heard };
    const kept = followed.get(key);
    if (kept === undefined) {
      followed.set(key, {
        listeners: new Set([listener]),
        heard: { kind: "nothing" },
      });
      ask();
    } else {
      kept.listeners.add(listener);
      if (kept.heard.kind === "heard")
        heard({ kind: "read", value: kept.heard.value });
    }
    return () => {
      const one = followed.get(key);
      if (
        one === undefined ||
        !one.listeners.delete(listener) ||
        one.listeners.size > 0
      )
        return;
      followed.delete(key);
      ask();
    };
  };
  return { followed, follow };
};

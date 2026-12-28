import type { Call } from "../../../../packages/client/src/index";
import type {
  Heard,
  Json,
  StoredChange,
} from "../../../../packages/protocol/src/index";
import {
  sameJson,
  STORED_FOLLOWS,
} from "../../../../packages/protocol/src/index";
import { sleep, type Timers } from "../../../../packages/world/src/index";
import { isLineDown, noticeOf, outcomeOf, type Outcome } from "../outcome";
import { patient, retryIn } from "../retry";

export type StoredRead =
  | { readonly kind: "read"; readonly value: Json | null }
  | { readonly kind: "refused"; readonly why: string };

/** What a fact becomes, given the one that was read. One that stays may say why. */
export type Next =
  | { readonly kind: "becomes"; readonly value: Json | null }
  | { readonly kind: "stays"; readonly why: string | null };

/** While the line is down: give up after one try, or go on until the signal ends the waiting. A try under way is always finished. */
export type Tries = "once" | AbortSignal;

/** The person's facts on the computer. A fact is only changed from the value just read, so what a page has not read it cannot save over. */
export type Stored = {
  readonly read: (key: string, tries: Tries) => Promise<StoredRead>;
  readonly change: (
    key: string,
    next: (value: Json | null) => Next,
    tries: Tries,
  ) => Promise<string | null>;
  readonly follow: (
    key: string,
    heard: (read: StoredRead) => void,
  ) => () => void;
};

export const becomes = (value: Json | null): Next => ({
  kind: "becomes",
  value,
});

export const stays = (why: string | null): Next => ({
  kind: "stays",
  why,
});

type Listener = { readonly heard: (read: StoredRead) => void };

type Followed = { readonly listeners: Set<Listener>; heard: Heard };

export const storedOver = (
  call: Call,
  timers: Timers,
  follower: string,
): Stored => {
  const waits = [waitOver(call, timers, follower)];
  const turns = new Map<string, Promise<unknown>>();

  const tried = async <A>(
    attempt: () => Promise<Outcome<A>>,
    tries: Tries,
  ): Promise<Outcome<A>> => {
    for (let cuts = 0; ; cuts += 1) {
      const outcome = await attempt();
      if (!isLineDown(outcome) || tries === "once") return outcome;
      await sleep(timers, retryIn(cuts), tries).catch(() => null);
      if (tries.aborted) return outcome;
    }
  };

  const readOnce = async (key: string) =>
    outcomeOf(await patient(timers, call("stored.read", { key }), null));

  const changedOnce = async (
    key: string,
    next: (value: Json | null) => Next,
  ): Promise<Outcome<string | null>> => {
    const read = await readOnce(key);
    if (read.kind !== "answer") return read;
    const { value } = read.answer;
    const change = next(value);
    if (change.kind === "stays") return { kind: "answer", answer: change.why };
    if (sameJson(change.value, value)) return { kind: "answer", answer: null };
    const written = await patient(
      timers,
      call("stored.write", { key, value: change.value }),
      null,
    );
    const outcome = outcomeOf(written);
    return outcome.kind === "refused" && isLineDown(outcome)
      ? outcome
      : { kind: "answer", answer: noticeOf(written) };
  };

  // Two changes of one fact go one after the other, so the second reads what the first wrote.
  const inTurn = <T>(key: string, run: () => Promise<T>): Promise<T> => {
    const mine = (turns.get(key) ?? Promise.resolve()).then(run, run);
    const over = (): void => {
      if (turns.get(key) === mine) turns.delete(key);
    };
    turns.set(key, mine);
    void mine.then(over, over);
    return mine;
  };

  return {
    read: async (key, tries) => {
      const outcome = await tried(() => readOnce(key), tries);
      return outcome.kind === "answer"
        ? { kind: "read", value: outcome.answer.value }
        : { kind: "refused", why: outcome.why };
    },
    change: (key, next, tries) =>
      inTurn(key, async () => {
        const outcome = await tried(() => changedOnce(key, next), tries);
        return outcome.kind === "answer" ? outcome.answer : outcome.why;
      }),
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
      if (isLineDown(outcome)) {
        if (followed.size > 0) retry = timers.setTimeout(ask, retryIn(cuts));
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

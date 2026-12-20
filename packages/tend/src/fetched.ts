import { placeWordsOf } from "../../protocol/src/index";
import type { Clock } from "../../world/src/index";
import type { Works } from "./repository";

export const FETCHED_KEPT_MS = 60_000;

export const FETCH_CUT_MS = 30_000;

export const QUEUE_WAIT_MS = 20_000;

export type Fetched =
  | { readonly kind: "fetched"; readonly at: number }
  | {
      readonly kind: "not fetched";
      readonly why: string;
      readonly last: number | null;
    }
  | { readonly kind: "elsewhere"; readonly why: string }
  | { readonly kind: "refused"; readonly why: string };

export type Fetching =
  | { readonly kind: "fetched" }
  | { readonly kind: "uncloned" }
  | { readonly kind: "failed"; readonly why: string };

export type Fetch = (
  remote: string,
  signal: AbortSignal,
  started: () => void,
) => Promise<Fetching>;

export type Fetches = {
  fetched(remote: string): Promise<Fetched>;
  noted(remote: string): void;
};

export const NO_REPOSITORY_TO_FETCH =
  "this garden has no repository to fetch: the person chooses one on its board";

export const NOT_CLONED_WORDS =
  "this garden's repository is not cloned on this machine yet: Tend clones it when a Tendy of this garden first works or reads in it";

export const UNREACHED_WORDS = "the repository's remote could not be reached";

export const SIGNED_OUT_WORDS =
  "GitHub's CLI is not signed in on this machine, so Tend cannot fetch from GitHub here";

export const CLONE_FAULT_WORDS =
  "this machine's clone of the repository could not be fetched";

export const QUEUED_WORDS = `other repository work on this machine was still ahead of this fetch after ${QUEUE_WAIT_MS / 1000} s, so it did not start: ask again later`;

export const CUT_WORDS = `the fetch did not end within ${FETCH_CUT_MS / 1000} s of starting, so it was stopped`;

const THREW_WORDS = "the fetch stopped with an error";

export const elsewhereWords = (machine: string): string =>
  `this garden stands on ${placeWordsOf(machine)}, so its repository is fetched there, not here`;

type Ended = Fetching | { readonly kind: "queued" } | { readonly kind: "cut" };

type Tried = { readonly at: number; readonly answer: Fetched };

const fresh = (now: number, then: number): boolean =>
  now - then >= 0 && now - then < FETCHED_KEPT_MS;

export const fetchesOf = (
  clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">,
  fetch: Fetch,
): Fetches => {
  const good = new Map<string, number>();
  const tried = new Map<string, Tried>();
  const running = new Map<string, Promise<Fetched>>();

  const noted = (remote: string): void => {
    good.set(remote, clock.now());
  };

  const lastOf = (remote: string): number | null => {
    const last = good.get(remote);
    return last === undefined ? null : last;
  };

  const answerOf = (remote: string, ended: Ended): Fetched => {
    if (ended.kind === "fetched") {
      noted(remote);
      return { kind: "fetched", at: clock.now() };
    }
    if (ended.kind === "uncloned")
      return {
        kind: "not fetched",
        why: NOT_CLONED_WORDS,
        last: lastOf(remote),
      };
    if (ended.kind === "queued")
      return { kind: "not fetched", why: QUEUED_WORDS, last: lastOf(remote) };
    if (ended.kind === "cut")
      return { kind: "not fetched", why: CUT_WORDS, last: lastOf(remote) };
    return { kind: "not fetched", why: ended.why, last: lastOf(remote) };
  };

  const run = async (remote: string): Promise<Fetched> => {
    const stop = new AbortController();
    const ended = Promise.withResolvers<Ended>();
    const timer = {
      handle: clock.setTimeout(
        () => ended.resolve({ kind: "queued" }),
        QUEUE_WAIT_MS,
      ),
    };
    const started = (): void => {
      clock.clearTimeout(timer.handle);
      timer.handle = clock.setTimeout(
        () => ended.resolve({ kind: "cut" }),
        FETCH_CUT_MS,
      );
    };
    fetch(remote, stop.signal, started).then(ended.resolve, () =>
      ended.resolve({ kind: "failed", why: THREW_WORDS }),
    );
    const outcome = await ended.promise;
    clock.clearTimeout(timer.handle);
    if (outcome.kind === "queued" || outcome.kind === "cut")
      stop.abort(
        new Error(outcome.kind === "queued" ? QUEUED_WORDS : CUT_WORDS),
      );
    const answer = answerOf(remote, outcome);
    if (outcome.kind !== "queued")
      tried.set(remote, { at: clock.now(), answer });
    return answer;
  };

  const kept = (remote: string): Fetched | null => {
    const now = clock.now();
    const last = good.get(remote);
    if (last !== undefined && fresh(now, last))
      return { kind: "fetched", at: last };
    const recent = tried.get(remote);
    return recent !== undefined && fresh(now, recent.at) ? recent.answer : null;
  };

  return {
    noted,
    fetched: (remote) => {
      const answer = kept(remote);
      if (answer !== null) return Promise.resolve(answer);
      const going = running.get(remote);
      if (going !== undefined) return going;
      const started = run(remote).finally(() => running.delete(remote));
      running.set(remote, started);
      return started;
    },
  };
};

export const fetchedIn = (
  works: Works,
  on: string,
  here: string,
  fetches: Fetches,
): Promise<Fetched> => {
  if (works.kind === "none")
    return Promise.resolve({ kind: "refused", why: NO_REPOSITORY_TO_FETCH });
  if (on !== here)
    return Promise.resolve({ kind: "elsewhere", why: elsewhereWords(on) });
  return fetches.fetched(works.repository);
};

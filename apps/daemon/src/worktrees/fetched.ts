import {
  parseRemote,
  type Remote,
  type Repo,
  type RepoFault,
} from "../../../../packages/repo/src/index";
import {
  CLONE_FAULT_WORDS,
  fetchesOf,
  SIGNED_OUT_WORDS,
  UNREACHED_WORDS,
  type Fetch,
  type Fetches,
} from "../../../../packages/tend/src/fetched";
import { durationWords } from "../../../../packages/view/src/age";
import { thrownWords, type Clock } from "../../../../packages/world/src/index";
import type { Diagnostics } from "../diagnostics/index";
import { faultWords } from "./index";

export type FetchedRepo = { readonly repo: Repo; readonly fetches: Fetches };

const faultWordsOf = (fault: RepoFault): string => {
  if (fault.kind === "unreachable") return UNREACHED_WORDS;
  if (fault.kind === "signed-out") return SIGNED_OUT_WORDS;
  return CLONE_FAULT_WORDS;
};

type Log = Diagnostics["log"];

const firstCopies = (held: Repo, clock: Clock, log: Log): Repo["ensure"] => {
  const copying = new Set<Remote>();

  const say = (reason: string, remote: Remote, words: string): void =>
    log({ kind: "repository", reason, subject: remote, words });

  const said = async (
    remote: Remote,
    copied: ReturnType<Repo["ensure"]>,
  ): Promise<void> => {
    const since = clock.monotonic();
    const took = (): string => durationWords(clock.monotonic() - since);
    say("preparing", remote, `preparing ${remote}: Tend makes its own copy`);
    const why = await copied.then(
      (ensured) => (ensured.kind === "ensured" ? null : faultWords(ensured)),
      thrownWords,
    );
    if (why === null)
      say("prepared", remote, `prepared ${remote} in ${took()}`);
    else
      say(
        "unprepared",
        remote,
        `could not prepare ${remote}, after ${took()}: ${why}`,
      );
  };

  // The ensure takes its place in the repository's queue at once, so whether a copy is held is asked beside it, not before it.
  return async (remote, need, signal) => {
    const holds = copying.has(remote) || held.holdsCopy(remote);
    const copied = held.ensure(remote, need, signal);
    if (holds === true) return copied;
    copying.add(remote);
    try {
      const [ensured] = await Promise.all([
        copied,
        holds.then((one) => (one ? undefined : said(remote, copied))),
      ]);
      return ensured;
    } finally {
      copying.delete(remote);
    }
  };
};

export const fetchedRepo = (
  held: Repo,
  clock: Clock,
  log: Log,
): FetchedRepo => {
  const fetchOnly: Fetch = async (remote, signal, started) => {
    const parsed = parseRemote(remote);
    if (typeof parsed !== "string")
      return { kind: "failed", why: CLONE_FAULT_WORDS };
    const fetched = await held.fetchHeld(parsed, signal, started);
    if (fetched.kind === "fetched" || fetched.kind === "uncloned")
      return fetched;
    return { kind: "failed", why: faultWordsOf(fetched) };
  };
  const fetches = fetchesOf(clock, fetchOnly);
  const copied = firstCopies(held, clock, log);
  const ensure: Repo["ensure"] = async (remote, need, signal) => {
    const ensured = await copied(remote, need, signal);
    if (ensured.kind === "ensured" && ensured.fetched) fetches.noted(remote);
    return ensured;
  };
  return { fetches, repo: { ...held, ensure } };
};

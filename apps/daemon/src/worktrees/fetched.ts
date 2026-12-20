import {
  parseRemote,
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
import type { Clock } from "../../../../packages/world/src/index";

export type FetchedRepo = { readonly repo: Repo; readonly fetches: Fetches };

const faultWordsOf = (fault: RepoFault): string => {
  if (fault.kind === "unreachable") return UNREACHED_WORDS;
  if (fault.kind === "signed-out") return SIGNED_OUT_WORDS;
  return CLONE_FAULT_WORDS;
};

export const fetchedRepo = (held: Repo, clock: Clock): FetchedRepo => {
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
  const ensure: Repo["ensure"] = async (remote, signal) => {
    const ensured = await held.ensure(remote, signal);
    if (ensured.kind === "ensured") fetches.noted(remote);
    return ensured;
  };
  return { fetches, repo: { ...held, ensure } };
};

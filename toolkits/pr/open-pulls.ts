import {
  callerOf,
  decodeWith,
  flag,
  list,
  struct,
  text,
  whole,
  type ListenerDeclaration,
  type Outcome,
  type Tend,
  type TendyId,
} from "tend";

import { failedOf, find, SETTLED, type PrRef } from "./reads";
import { gardenRepository } from "./reviewing";

export const OPEN_PULLS = "open";

export const OPEN_PULLS_LOOK_MS = 15 * 60_000;

const PREFIX = "open:";

/** GitHub's word for whoever is signed in, which is the login Tend opens pull requests under. */
const TENDS_LOGIN = "@me";

export type OpenPull = {
  readonly number: number;
  readonly title: string;
  readonly draft: boolean;
  readonly head: string;
};

type Listing = {
  readonly owner: string;
  readonly repo: string;
  /** Who reads it: once that Tendy ends the list goes, and the next garden there reads its own. */
  readonly by: string;
  readonly at: number;
  readonly pulls: readonly OpenPull[];
  readonly more: number;
};

const listing = struct<Listing>({
  owner: text,
  repo: text,
  by: text,
  at: whole,
  pulls: list(
    struct<OpenPull>({ number: whole, title: text, draft: flag, head: text }),
  ),
  more: whole,
});

const keyFor = ({ owner, repo }: Pick<PrRef, "owner" | "repo">): string =>
  `${PREFIX}${owner.toLowerCase()}/${repo.toLowerCase()}`;

const listingAt = async (
  tend: Pick<Tend, "store">,
  key: string,
): Promise<Listing | null> => {
  const read = decodeWith(listing, await tend.store.get(key));
  return read.kind === "decoded" ? read.value : null;
};

export const openPulls = async (
  tend: Pick<Tend, "store">,
): Promise<readonly Listing[]> => {
  const keys = (await tend.store.keys())
    .filter((key) => key.startsWith(PREFIX))
    .sort();
  return (await Promise.all(keys.map((key) => listingAt(tend, key)))).filter(
    (one) => one !== null,
  );
};

export const noLongerOpen = async (tend: Tend, ref: PrRef): Promise<void> => {
  const key = keyFor(ref);
  const kept = await listingAt(tend, key);
  if (kept === null || !kept.pulls.some((one) => one.number === ref.number))
    return;
  await tend.store.put(key, {
    ...kept,
    pulls: kept.pulls.filter((one) => one.number !== ref.number),
  });
};

export const endOpenPulls = async (
  tend: Tend,
  tendy: TendyId,
): Promise<void> => {
  for (const one of await openPulls(tend))
    if (one.by === tendy) await tend.store.remove(keyFor(one));
};

type Due = {
  readonly by: TendyId;
  readonly owner: string;
  readonly repo: string;
};

// A Tendy with a worktree has a change of its own; the one that works in the garden itself reads for all of them.
const dueNow = async (tend: Tend): Promise<Due | null> => {
  const by = callerOf(tend);
  if (by === null || (await tend.worktree()).kind === "worktree") return null;
  const mine = await gardenRepository(tend);
  if (mine.kind !== "mine") return null;
  const [owner, repo] = mine.name.split("/") as [string, string];
  const kept = await listingAt(tend, keyFor({ owner, repo }));
  const age = kept === null ? null : tend.world.clock.now() - kept.at;
  return age !== null && age >= 0 && age < OPEN_PULLS_LOOK_MS
    ? null
    : { by, owner, repo };
};

const readOpen = async (
  tend: Tend,
  { by, owner, repo }: Due,
): Promise<Outcome> => {
  const found = await find(
    tend,
    { owner, repo },
    { author: TENDS_LOGIN, head: null, base: null, label: null },
  );
  if (found.kind === "delayed") return SETTLED;
  if (found.kind === "refused") return failedOf(found);
  await tend.store.put(keyFor({ owner, repo }), {
    owner,
    repo,
    by,
    at: tend.world.clock.now(),
    pulls: found.rows.map(({ number, title, draft, head }) => ({
      number,
      title,
      draft,
      head,
    })),
    more: found.total - found.shown,
  });
  return SETTLED;
};

export const readingOpen: ListenerDeclaration<Due> = {
  id: OPEN_PULLS,
  every: OPEN_PULLS_LOOK_MS,
  when: dueNow,
  then: readOpen,
};

import {
  alive,
  callerOf,
  decodeWith,
  flag,
  list,
  struct,
  text,
  whole,
  type Json,
  type ListenerDeclaration,
  type Outcome,
  type Tend,
  type TendyId,
} from "tend";

import { delayedRead } from "../github/client";
import { openPullsOf } from "../github/looks";
import {
  failedOf,
  faultRefusal,
  find,
  FIND_LIMIT,
  SETTLED,
  type PrRef,
} from "./reads";
import type { PrRecord } from "./record";
import { sameRepository } from "./depends";
import { askUntended, manualCard } from "./manual-list";
import { gardenRepository } from "./reviewing";
import { canKeep, known, lookerOf } from "./tender";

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
  /** The reader responsible for the listing, preferring one that can enforce holds. */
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

const listingOf = (value: Json | null): Listing | null => {
  const read = decodeWith(listing, value);
  return read.kind === "decoded" ? read.value : null;
};

const listingAt = async (
  tend: Pick<Tend, "store">,
  key: string,
): Promise<Listing | null> => listingOf(await tend.store.get(key));

const keeper = (tend: Tend, kept: Listing | null): TendyId | null => {
  const by = kept?.by ?? null;
  return alive(tend, by) && canKeep(tend, by) ? by : null;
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

/** Who looks after what holds a pull request: once everyone it names has ended, whoever reads its repository's open ones. */
export const watcherOf = async (
  tend: Tend,
  ref: PrRef,
  record: PrRecord,
): Promise<TendyId | null> => {
  const looker = lookerOf(tend, record);
  if (looker !== null) return looker;
  return keeper(tend, await listingAt(tend, keyFor(ref)));
};

export const noLongerOpen = async (tend: Tend, ref: PrRef): Promise<void> => {
  const key = keyFor(ref);
  await tend.store.update(key, (raw) => {
    const kept = listingOf(raw);
    if (kept === null || !kept.pulls.some((one) => one.number === ref.number))
      return raw;
    return {
      ...kept,
      pulls: kept.pulls.filter((one) => one.number !== ref.number),
    };
  });
};

export const endOpenPulls = async (
  tend: Tend,
  tendy: TendyId,
): Promise<void> => {
  for (const one of await openPulls(tend))
    if (one.by === tendy)
      await tend.store.update(keyFor(one), (raw) =>
        listingOf(raw)?.by === tendy ? null : raw,
      );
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
  const key = keyFor({ owner, repo });
  const kept = await listingAt(tend, key);
  if (kept === null) return { by, owner, repo };
  const age = tend.world.clock.now() - kept.at;
  if (age < 0 || age >= OPEN_PULLS_LOOK_MS) return { by, owner, repo };
  if (canKeep(tend, by) && keeper(tend, kept) === null)
    await tend.store.update(key, (raw) => {
      const now = listingOf(raw);
      return now !== null && keeper(tend, now) === null ? { ...now, by } : raw;
    });
  return null;
};

// A repository with more open pull requests than a look lists is searched for the login's own.
const searched = async (tend: Tend, ref: Pick<Due, "owner" | "repo">) => {
  const found = await find(tend, ref, {
    author: TENDS_LOGIN,
    head: null,
    base: null,
    label: null,
  });
  return found.kind === "found"
    ? { pulls: found.rows, more: found.total - found.shown }
    : found;
};

const readOpen = async (
  tend: Tend,
  { by, owner, repo }: Due,
): Promise<Outcome> => {
  const open = await openPullsOf(tend, { owner, repo });
  if (open.kind === "fault")
    return delayedRead(tend, open.fault)
      ? SETTLED
      : failedOf(faultRefusal(open.fault));
  const listed = open.value.whole
    ? {
        pulls: open.value.pulls.filter((one) => one.ours),
        more: 0,
      }
    : await searched(tend, { owner, repo });
  if ("kind" in listed)
    return listed.kind === "delayed" ? SETTLED : failedOf(listed);
  const { pulls } = listed;
  const at = tend.world.clock.now();
  await tend.store.update(keyFor({ owner, repo }), (raw) => ({
    owner,
    repo,
    by: canKeep(tend, by) ? by : (keeper(tend, listingOf(raw)) ?? by),
    at,
    pulls: pulls.slice(0, FIND_LIMIT).map(({ number, title, draft, head }) => ({
      number,
      title,
      draft,
      head,
    })),
    more: listed.more + Math.max(pulls.length - FIND_LIMIT, 0),
  }));
  // Whoever opened one a Tendy took up, the person is asked about it all the same.
  const tended = new Set(
    (await known(tend)).flatMap(({ tending: { pull } }) =>
      sameRepository(pull, { ...pull, owner, repo }) ? [pull.number] : [],
    ),
  );
  const asks = [
    ...pulls,
    ...open.value.pulls.filter((one) => !one.ours && tended.has(one.number)),
  ];
  const card = await manualCard(tend, { owner, repo }, asks, listed.more);
  const asked = await askUntended(tend, { owner, repo }, asks);
  return card.kind === "settled" ? asked : card;
};

export const readingOpen: ListenerDeclaration<Due> = {
  id: OPEN_PULLS,
  every: OPEN_PULLS_LOOK_MS,
  when: dueNow,
  then: readOpen,
};

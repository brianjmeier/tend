import {
  alive,
  callerOf,
  getTendy,
  nullable,
  text,
  valueOf,
  parseBranch,
  tendyAbove,
  type Answer,
  type Json,
  type Branch,
  type Ending,
  type Tend,
  type TendyId,
  type WorktreeLeaving,
} from "tend";

import { actingOf, byBuildAndLand, TENDY, UNDRAWN_WORDS } from "./acting";
import { withChangeRecords } from "../build-and-land/change-records";
import { commitWaits, type Edited, type Repo } from "./depends";

import {
  byHeadWords,
  byTenderWords,
  byPersonWords,
  leftByYouWords,
  pickedUpWords,
  toldTenderWords,
  untendedLeftWords,
} from "./left";
import {
  fresh,
  repositoryIn,
  type PrRef,
  type Refused,
  invalid,
} from "./reads";
import {
  changeAt,
  decodeRecord,
  keyOf,
  readRecord,
  RECORD_PREFIX,
  type Fixers,
  type Tending,
  type PrRecord,
} from "./record";
import { blank, denied, named, wrote, type Wrote } from "./send";
import { dropWaits } from "./upstream";

export type Tended = PrRef & { readonly link: string };

export type Known = {
  readonly key: string;
  readonly record: PrRecord;
  readonly tending: Tending;
};

export const linkOf = (ref: PrRef): string =>
  `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`;

export const tendedOf = (ref: PrRef): Tended => ({
  owner: ref.owner,
  repo: ref.repo,
  number: ref.number,
  link: linkOf(ref),
});

export const tenderOf = (
  tend: Pick<Tend, "roster">,
  tending: Tending | null,
): TendyId | null =>
  tending !== null && alive(tend, tending.tendy) ? tending.tendy : null;

const managedGarden = async (
  tend: Tend,
  ref: PrRef,
): Promise<TendyId | null> => {
  const lookup = "build-and-land.garden";
  if (!tend.hasTool(lookup)) return null;
  const owner = valueOf(await tend.call(lookup, ref), "garden", nullable(text));
  if (owner.kind !== "value")
    throw new Error(
      owner.kind === "refused"
        ? owner.refusal.why
        : "The garden lookup is still waiting. Try again.",
    );
  return owner.value as TendyId | null;
};

export const commitWaitEdit = <T>(
  tend: Tend,
  ref: PrRef,
  edit: (repo: Repo, garden: TendyId | null) => Edited<T> | Refused,
) =>
  withChangeRecords(tend, async () => {
    const garden = await managedGarden(tend, ref);
    return commitWaits(tend, ref, (repo) => edit(repo, garden));
  });

export const gardenOf = async (
  tend: Tend,
  tending: Tending | null,
  followTender = false,
): Promise<TendyId | null> => {
  if (tending === null) return null;
  const owner = await managedGarden(tend, tending.pull);
  if (owner !== null) {
    if (tending.garden !== null)
      await changeAt(tend, keyOf(tending.pull), (record) => ({
        record:
          record.tending === null
            ? record
            : {
                ...record,
                tending: { ...record.tending, garden: null },
              },
        value: null,
      }));
    return owner;
  }
  if (tending.garden === null) return null;
  const tender = followTender ? tenderOf(tend, tending) : null;
  const entry = tender === null ? null : getTendy(tend.roster(), tender);
  return (entry === null ? tending.garden : tendyAbove(entry)) as TendyId;
};

export const rewriteBy = (
  tend: Tend,
  tending: Tending | null,
  branch: string,
): TendyId | null =>
  tending?.branch === branch && tending.left === null
    ? tenderOf(tend, tending)
    : null;

export const nameOf = (tend: Tend, tendy: TendyId): string =>
  getTendy(tend.roster(), tendy)?.name ?? tendy;

const KEEPS = "pr.keepBlocks";

export const canKeep = (tend: Tend, tendy: TendyId): boolean => {
  const role = getTendy(tend.roster(), tendy)?.role;
  return tend
    .startable()
    .some(
      (one) =>
        one.role === role && one.picks.some((call) => String(call) === KEEPS),
    );
};

const holdersOf = (tend: Tend, record: PrRecord): readonly TendyId[] => {
  const hands = [
    ...(record.blocked?.blocks ?? []).flatMap((set) => set.reasons),
    ...record.carried.flatMap((one) => one.reasons),
  ].map((one) => one.by);
  const doers = record.carried.flatMap((one) => one.doer ?? []);
  const holders = [...hands, ...doers].flatMap((hand) =>
    hand.startsWith(TENDY) ? [hand.slice(TENDY.length)] : [],
  );
  return tend
    .roster()
    .entries.flatMap((entry) => (holders.includes(entry.id) ? [entry.id] : []));
};

export const lookerOf = async (
  tend: Tend,
  record: PrRecord,
): Promise<TendyId | null> => {
  const { tending } = record;
  const candidates = [
    tenderOf(tend, tending),
    ...holdersOf(tend, record),
    await gardenOf(tend, tending),
  ];
  return (
    candidates.find(
      (one): one is TendyId => alive(tend, one) && canKeep(tend, one),
    ) ?? null
  );
};

export const forTender = (tend: Tend, record: PrRecord): boolean => {
  const me = callerOf(tend);
  return me !== null && tenderOf(tend, record.tending) === me;
};

export const looksAfter = (
  tend: Tend,
  record: PrRecord,
  garden: TendyId | null,
): boolean => {
  const actor = actingOf(tend);
  return (
    actor.kind === "tendy" &&
    (actor.tendy === tenderOf(tend, record.tending) ||
      actor.tendy === (garden ?? record.tending?.garden))
  );
};

export const sameRef = (one: PrRef, other: PrRef): boolean =>
  keyOf(one) === keyOf(other);

export const lookInTurn = async <Item, Result>(
  tend: Tend,
  cursor: string,
  pulls: readonly Item[],
  key: (item: Item) => string,
  look: (item: Item) => Promise<Result>,
  unkept: Result,
): Promise<readonly Result[]> => {
  const from = await tend.store.get(cursor);
  const at = Math.max(
    0,
    pulls.findIndex((one) => key(one) === from),
  );
  const order = [...pulls.slice(at), ...pulls.slice(0, at)];
  const results: Result[] = [];
  const started = tend.world.clock.now();
  for (const one of order) {
    if (results.length > 0 && tend.world.clock.now() - started >= 20_000) break;
    results.push(await look(one));
  }
  const left =
    results.length === order.length ? null : key(order[results.length]!);
  if (from !== left && (await tend.store.put(cursor, left)).kind !== "written")
    results.push(unkept);
  return results;
};

const knownAt = async (
  tend: Tend,
  ending: string,
): Promise<readonly Known[]> => {
  const keys = (await tend.store.keys())
    .filter((key) => key.startsWith(RECORD_PREFIX) && key.endsWith(ending))
    .sort();
  const read = await Promise.all(
    keys.map(async (key) => ({
      key,
      kept: decodeRecord(key, await tend.store.get(key)),
    })),
  );
  return read.flatMap(({ key, kept }) =>
    kept.kind === "kept" && kept.record.tending !== null
      ? [{ key, record: kept.record, tending: kept.record.tending }]
      : [],
  );
};

export const known = (tend: Tend): Promise<readonly Known[]> =>
  knownAt(tend, "");

export const knownNumbered = (
  tend: Tend,
  number: number,
): Promise<readonly Known[]> => knownAt(tend, `#${number}`);

const tendedAmong = (
  tend: Tend,
  all: readonly Known[],
  tendy: TendyId,
): readonly Tended[] =>
  alive(tend, tendy)
    ? all
        .filter((one) => one.tending.tendy === tendy)
        .map((one) => tendedOf(one.tending.pull))
    : [];

export const tendedBy = async (
  tend: Tend,
  tendy: TendyId,
): Promise<readonly Tended[]> => tendedAmong(tend, await known(tend), tendy);

export type Tends = { readonly tendy: TendyId; readonly tended: Tended };

export const allTended = async (tend: Tend): Promise<readonly Tends[]> => {
  const byTendy = new Map<string, PrRef[]>();
  for (const { tending } of await known(tend)) {
    const { tendy, pull } = tending;
    if (tendy === null) continue;
    const pulls = byTendy.get(tendy);
    if (pulls === undefined) byTendy.set(tendy, [pull]);
    else pulls.push(pull);
  }
  if (byTendy.size === 0) return [];
  const listed: Tends[] = [];
  for (const { id } of tend.roster().entries)
    for (const pull of byTendy.get(id) ?? [])
      listed.push({ tendy: id, tended: tendedOf(pull) });
  return listed;
};

export type WatchedTending = Tends & {
  readonly fork: boolean | null;
  readonly record: PrRecord;
};

export const watchedTendings = async (
  tend: Tend,
): Promise<readonly WatchedTending[]> =>
  (await known(tend)).flatMap(({ tending, record }) => {
    const tendy = tenderOf(tend, tending);
    return tendy !== null && tending.watching && tending.left === null
      ? [{ tendy, tended: tendedOf(tending.pull), fork: tending.fork, record }]
      : [];
  });

export const liveTender = async (
  tend: Tend,
  ref: PrRef,
): Promise<TendyId | null> => {
  const kept = await readRecord(tend, ref);
  if (kept.kind !== "kept" || kept.record.tending === null) return null;
  const tending = kept.record.tending;
  if (tending.garden !== null) await gardenOf(tend, tending);
  return tenderOf(tend, tending);
};

export const tendedByCaller = async (
  tend: Tend,
): Promise<readonly Tended[]> => {
  const me = callerOf(tend);
  return me === null ? [] : tendedBy(tend, me);
};

export const isTending = async (
  tend: Tend,
  tendy: TendyId,
  ref: PrRef,
): Promise<boolean> =>
  (await tendedBy(tend, tendy)).some((one) => sameRef(one, ref));

const pullOf = (ref: PrRef): PrRef => ({
  owner: ref.owner,
  repo: ref.repo,
  number: ref.number,
});

export type FixersOf = (was: Tending | null) => Fixers | null;

export const keptFixers: FixersOf = (was) => was?.fixers ?? null;

const tendedNow = (
  ref: PrRef,
  garden: string | null,
  tendy: TendyId | null,
  was: Tending | null,
  fixersOf: FixersOf,
  branch: Branch | null,
): Tending => ({
  pull: pullOf(ref),
  garden,
  tendy,
  was: was?.tendy ?? was?.was ?? null,
  watching: true,
  left: null,
  fixers: fixersOf(was),
  branch,
  fork: was?.fork ?? null,
});

export const startTending = async (
  tend: Tend,
  ref: PrRef,
  garden: string,
  tendy: TendyId | null,
  head: string,
): Promise<Refused | null> => {
  const here = tendy === null ? null : await tend.worktree();
  const branch =
    here?.kind === "worktree" &&
    here.branch === head &&
    isRepository(here.remote, ref)
      ? here.branch
      : null;
  const changed = await changeAt(tend, keyOf(ref), (record) => ({
    record: {
      ...record,
      tending: tendedNow(
        ref,
        garden,
        tendy,
        record.tending,
        keptFixers,
        branch,
      ),
    },
    value: null,
  }));
  return changed.kind === "refused" ? changed : null;
};

type Adopted =
  | { readonly kind: "tended" }
  | { readonly kind: "taken"; readonly by: TendyId }
  | Refused;

const TENDED: Adopted = { kind: "tended" };

export const tendIfNobody = async (
  tend: Tend,
  ref: PrRef,
  garden: string,
  tendy: TendyId,
  fixersOf: FixersOf,
  branch: Branch | null,
): Promise<Adopted> => {
  const byWords = await liveTender(tend, ref);
  if (byWords !== null && byWords !== tendy)
    return { kind: "taken", by: byWords };
  const externalGarden =
    (await managedGarden(tend, ref)) === null ? garden : null;
  const changed = await changeAt<Adopted>(tend, keyOf(ref), (record) => {
    const tending = record.tending;
    const tender = tenderOf(tend, tending);
    if (tender === tendy)
      return {
        record:
          tending === null
            ? record
            : {
                ...record,
                tending: {
                  ...tending,
                  garden: externalGarden,
                  branch: branch ?? tending.branch,
                },
              },
        value: TENDED,
      };
    if (tender !== null)
      return { record, value: { kind: "taken", by: tender } };
    if (tending !== null && tending.left !== null && tending.was === tendy)
      return {
        record,
        value: {
          kind: "refused",
          missingPull: false,
          refusing: "denied",
          why: leftByYouWords(ref, tending.left.why),
        },
      };
    return {
      record: {
        ...record,
        tending: tendedNow(
          ref,
          externalGarden,
          tendy,
          tending,
          fixersOf,
          branch,
        ),
      },
      value: TENDED,
    };
  });
  return changed.kind === "refused" ? changed : changed.value;
};

export const letGoIfNobody = async (
  tend: Tend,
  key: string,
): Promise<Refused | null> => {
  const changed = await changeAt(tend, key, (record) => ({
    record:
      tenderOf(tend, record.tending) === null
        ? { ...record, tending: null }
        : record,
    value: null,
  }));
  return changed.kind === "refused" ? changed : null;
};

export const tendedWords = (tend: Tend, ref: PrRef, tender: TendyId): string =>
  `${nameOf(tend, tender)} tends ${named(ref)}: a pull request has one tender while it lives`;

const pickUp = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const changed = await changeAt<boolean>(tend, keyOf(ref), (record) => {
    const tending = record.tending;
    if (tending === null || tending.left === null)
      return { record, value: false };
    return {
      record: { ...record, tending: { ...tending, left: null, fixers: null } },
      value: true,
    };
  });
  if (changed.kind === "refused") return changed;
  if (changed.value) return wrote({ pickedUp: pickedUpWords(ref) });
  return invalid(
    `only a Tendy tends a pull request, and the person called pr.take: the person's take picks up only a pull request left alone, and ${named(ref)} is not`,
  );
};

export const refusingOf = (answer: Answer): Refused["refusing"] => {
  if (answer.kind !== "refused") return "unreachable";
  const { kind: refusedAs } = answer.refusal;
  if (refusedAs.kind === "resting") return refusedAs;
  const kind = refusedAs.kind;
  return kind === "invalid" || kind === "denied" || kind === "gone"
    ? kind
    : "unreachable";
};

const whyOf = (answer: Answer): string =>
  answer.kind === "refused"
    ? answer.refusal.why
    : "Tend did not answer whether the worktree moved";

const matchesRepository = (repo: string | null, ref: PrRef) =>
  repo?.toLowerCase() === `${ref.owner}/${ref.repo}`.toLowerCase();
export const isRepository = (remote: string, ref: PrRef): boolean =>
  matchesRepository(repositoryIn(remote), ref);

export type BranchHeld =
  | { readonly kind: "free" }
  | { readonly kind: "yours" }
  | { readonly kind: "taken"; readonly why: string };

export const branchHeld = async (
  tend: Tend,
  by: string,
  repository: string,
  branch: string,
): Promise<BranchHeld> => {
  let held: BranchHeld = { kind: "free" };
  for (const { tending } of await known(tend)) {
    if (
      tending.branch !== branch ||
      !matchesRepository(repository, tending.pull)
    )
      continue;
    const owner = tenderOf(tend, tending);
    if (owner !== null && owner !== by)
      return {
        kind: "taken",
        why: `${nameOf(tend, owner)} tends ${named(tending.pull)} on ${branch}. Leave the pull request before handing off its branch.`,
      };
    if (owner === by) held = { kind: "yours" };
  }
  return held;
};

const staysWords = (ref: PrRef, branch: Branch, remote: string): string =>
  `you tend ${named(ref)}, but your worktree stays on ${branch}: it is a worktree of ${remote}, not of ${ref.owner}/${ref.repo}, so branch.push cannot push ${named(ref)}'s branch from it`;

const unmovedWords = (ref: PrRef, why: string): string =>
  `you tend ${named(ref)}, but no worktree of yours moved onto its branch: ${why}`;

const forkWords = (ref: PrRef): string =>
  `${named(ref)} comes from a fork, so its branch lives in another repository than ${ref.owner}/${ref.repo}: your worktree cannot push it, so it is not taken and your worktree stays where it was`;

type Landing =
  | {
      readonly kind: "read";
      readonly leaving: WorktreeLeaving;
      readonly head: string;
    }
  | { readonly kind: "unread"; readonly why: string };

const unreadWords = (ref: PrRef, why: string): string =>
  `GitHub could not be read, so pr cannot tell whether ${named(ref)} landed, and moves no worktree off its branch: ${why}. Try again once GitHub answers`;

const landingOf = async (tend: Tend, ref: PrRef): Promise<Landing> => {
  const found = await fresh(tend, ref, "all");
  if (found.kind !== "found")
    return { kind: "unread", why: unreadWords(ref, found.why) };
  return {
    kind: "read",
    leaving: found.facts.state === "merged" ? "landed" : "open",
    head: found.facts.headRef,
  };
};

const OPEN_HERE: Landing = { kind: "read", leaving: "open", head: "" };

const leavingFrom = async (
  tend: Tend,
  me: TendyId,
  from: Branch,
): Promise<Landing> => {
  const standing = (await known(tend)).find(
    (one) => one.tending.tendy === me && one.tending.branch === from,
  );
  return standing === undefined
    ? OPEN_HERE
    : landingOf(tend, standing.tending.pull);
};

const leavingIn = (landing: Landing): WorktreeLeaving =>
  landing.kind === "read" ? landing.leaving : "open";

const movedWhy = (landing: Landing, moved: Answer): string =>
  landing.kind === "unread" ? landing.why : whyOf(moved);

const movedRefusing = (landing: Landing, moved: Answer): Refused["refusing"] =>
  landing.kind === "unread" ? "unreachable" : refusingOf(moved);

const unopenWords = (ref: PrRef, state: string): string =>
  `${named(ref)} is ${state}, so it is not taken: a worktree stands only on the branch of an open pull request, and yours stays where it was`;

const letGoOf = async (
  tend: Tend,
  ref: PrRef,
  me: TendyId,
  was: Tending | null,
): Promise<Refused | null> => {
  const changed = await changeAt(tend, keyOf(ref), (record) => ({
    record: record.tending?.tendy === me ? { ...record, tending: was } : record,
    value: null,
  }));
  return changed.kind === "refused" ? changed : null;
};

const takeOnto = async (
  tend: Tend,
  ref: PrRef,
  me: TendyId,
  from: Branch,
): Promise<Wrote> => {
  const other = await liveTender(tend, ref);
  if (other !== null && other !== me)
    return {
      kind: "refused",
      missingPull: false,
      refusing: "denied",
      why: tendedWords(tend, ref, other),
    };
  const found = await fresh(tend, ref, "all");
  if (found.kind !== "found") return found;
  if (found.facts.fork) return invalid(forkWords(ref));
  if (found.facts.state !== "open")
    return invalid(unopenWords(ref, found.facts.state));
  const branch = parseBranch(found.facts.headRef);
  if (typeof branch !== "string")
    return invalid(
      `${named(ref)}'s head, ${found.facts.headRef}, names no branch a worktree can stand on, so it is not taken`,
    );
  const landing =
    from === branch ? OPEN_HERE : await leavingFrom(tend, me, from);
  const was =
    (await known(tend)).find((one) => sameRef(one.tending.pull, ref))
      ?.tending ?? null;
  const took = await takeAs(tend, ref, me, branch);
  if (took.kind !== "done") return took;
  const moved = await tend.moveWorktree(
    me,
    { kind: "branch", branch },
    leavingIn(landing),
  );
  if (moved.kind === "done") return wrote({ ...took.done, branch });
  const why = `${named(ref)} is not taken: ${movedWhy(landing, moved)}`;
  const untended = await letGoOf(tend, ref, me, was);
  return {
    kind: "refused",
    missingPull: false,
    refusing: movedRefusing(landing, moved),
    why:
      untended === null
        ? why
        : `${why}; and pr could not let go of it: ${untended.why}`,
  };
};

export const take = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const me = callerOf(tend);
  if (me === null && tend.caller.kind === "person") return pickUp(tend, ref);
  if (me === null)
    return invalid(
      "only a Tendy tends a pull request, and Tend's own code called pr.take",
    );
  const here = await tend.worktree();
  if (here.kind === "worktree" && isRepository(here.remote, ref))
    return takeOnto(tend, ref, me, here.branch);
  const took = await takeAs(tend, ref, me, null);
  const stays =
    here.kind === "worktree"
      ? staysWords(ref, here.branch, here.remote)
      : unmovedWords(ref, here.why);
  return took.kind === "done" ? wrote({ ...took.done, stays }) : took;
};

const takeAs = async (
  tend: Tend,
  ref: PrRef,
  me: TendyId,
  branch: Branch | null,
): Promise<Wrote> => {
  const took = await tendIfNobody(
    tend,
    ref,
    tend.caller.garden,
    me,
    keptFixers,
    branch,
  );
  if (took.kind === "tended") return wrote({ tends: linkOf(ref) });
  if (took.kind === "taken")
    return {
      kind: "refused",
      missingPull: false,
      refusing: "denied",
      why: tendedWords(tend, ref, took.by),
    };
  return took;
};

const leftNow = (tending: Tending, why: string): Tending => ({
  ...tending,
  tendy: null,
  was: tending.tendy ?? tending.was,
  left: { why, owes: null },
});

const endedIn = (
  tend: Tend,
  tending: Tending | null,
  ending: Ending,
  name: string,
  garden: TendyId | null,
): Tending | null => {
  if (tending === null) return null;
  if (tending.tendy !== ending.tendy)
    return garden === ending.tendy && tenderOf(tend, tending) === null
      ? null
      : tending;
  return ending.by.kind === "person"
    ? leftNow(tending, byPersonWords(name))
    : { ...tending, tendy: null, was: ending.tendy };
};

const endedName = (tend: Tend, tendy: TendyId): string =>
  tend.archived().find((one) => one.id === tendy)?.name ?? nameOf(tend, tendy);

export const endTendings = async (
  tend: Tend,
  ending: Ending,
): Promise<void> => {
  const keys = (await tend.store.keys()).filter((key) =>
    key.startsWith(RECORD_PREFIX),
  );
  const name = endedName(tend, ending.tendy);
  await Promise.all(
    keys.map(async (key) => {
      const read = decodeRecord(key, await tend.store.get(key));
      const garden =
        read.kind === "kept" ? await gardenOf(tend, read.record.tending) : null;
      return changeAt(tend, key, (record) => ({
        record: {
          ...record,
          tending: endedIn(tend, record.tending, ending, name, garden),
        },
        value: null,
      }));
    }),
  );
};

type Leaving =
  | {
      readonly kind: "left";
      readonly tending: Tending;
      readonly told: TendyId | null;
    }
  | Refused;

const leavingOf = (
  tend: Tend,
  me: TendyId,
  ref: PrRef,
  tending: Tending | null,
  why: string,
  garden: TendyId | null,
): Leaving => {
  if (tending === null)
    return invalid(
      `pr keeps no tender for ${named(ref)}: it knows a pull request a Tendy opened with pr.open or took with pr.take`,
    );
  if (tending.left !== null)
    return invalid(`${named(ref)} is left alone already: ${tending.left.why}`);
  const tender = tenderOf(tend, tending);
  const mine = nameOf(tend, me);
  if (tender === me)
    return {
      kind: "left",
      tending: leftNow(tending, byTenderWords(mine, why)),
      told: null,
    };
  const tenderEntry = tender === null ? null : getTendy(tend.roster(), tender);
  if (tender !== null && tenderEntry !== null && tendyAbove(tenderEntry) === me)
    return {
      kind: "left",
      tending: leftNow(tending, byHeadWords(mine, nameOf(tend, tender), why)),
      told: tender,
    };
  if (tender !== null)
    return denied(
      `${nameOf(tend, tender)} tends ${named(ref)}: only its tender, or the Tendy whose garden its tender grows in, leaves it alone`,
    );
  if (garden === me)
    return {
      kind: "left",
      tending: leftNow(tending, untendedLeftWords(mine, why)),
      told: null,
    };
  return denied(
    `nobody tends ${named(ref)}, and it is kept in ${nameOf(tend, garden as TendyId)}'s garden: only the Tendy at its head leaves it alone`,
  );
};

const tellTender = async (
  tend: Tend,
  me: TendyId,
  tender: TendyId,
  ref: PrRef,
  why: string,
): Promise<Wrote> => {
  const mailed = await tend.mail(
    tender,
    toldTenderWords(nameOf(tend, me), linkOf(ref), why),
  );
  if (mailed.kind === "done")
    return wrote({ left: linkOf(ref), told: nameOf(tend, tender) });
  return wrote({
    left: linkOf(ref),
    untold: `${nameOf(tend, tender)} was not told: ${mailed.kind === "refused" ? mailed.refusal.why : "the letter waits to be let through"}`,
  });
};

const mayWords = (act: string): string =>
  `only its tender or the person's own press ${act} it`;

const keptTending = async (tend: Tend, ref: PrRef): Promise<Tending | null> => {
  const kept = await readRecord(tend, ref);
  return kept.kind === "kept" ? kept.record.tending : null;
};

export const actorRefusal = (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
  act: string,
  garden: TendyId | null,
): Refused | null => {
  const acting = actingOf(tend);
  if (acting.kind === "person") return null;
  if (acting.kind === "undrawn") return denied(UNDRAWN_WORDS);
  const me = acting.kind === "tendy" ? acting.tendy : null;
  const tender = tenderOf(tend, tending);
  if (me !== null && tender === me) return null;
  if (
    me !== null &&
    tender !== null &&
    tend.madeBy.kind === "listener" &&
    getTendy(tend.roster(), tender)?.parent === me
  )
    return null;
  const inMyGarden = me !== null && garden === me;
  if (
    tender === null &&
    inMyGarden &&
    (byBuildAndLand(tend) || tend.madeBy.kind === "offered")
  )
    return null;
  if (tender === null)
    return denied(
      `nobody tends ${named(ref)}, and ${mayWords(act)}: take it first with pr.take`,
    );
  const name = nameOf(tend, tender);
  return denied(
    `${name} tends ${named(ref)}, and ${mayWords(act)}: write to ${name} with messages.mail`,
  );
};

export const actRefusal = async (
  tend: Tend,
  ref: PrRef,
  act: string,
): Promise<Refused | null> => {
  if (actingOf(tend).kind === "person") return null;
  const tending = await keptTending(tend, ref);
  return actorRefusal(tend, ref, tending, act, await gardenOf(tend, tending));
};

const standsOffAnyTake = async (
  tend: Tend,
  ref: PrRef,
  tender: TendyId,
): Promise<boolean> => {
  if (callerOf(tend) !== tender) return true;
  const here = await tend.worktree();
  return (
    here.kind !== "worktree" ||
    !isRepository(here.remote, ref) ||
    (here.branch as string) === tender
  );
};

const backHome = async (
  tend: Tend,
  me: TendyId,
  ref: PrRef,
): Promise<Refused | null> => {
  const tending =
    (await known(tend)).find((one) => sameRef(one.tending.pull, ref))
      ?.tending ?? null;
  const tender = tenderOf(tend, tending);
  const entry = tender === null ? null : getTendy(tend.roster(), tender);
  if (
    tending === null ||
    entry === null ||
    (entry.id !== me && tendyAbove(entry) !== me)
  )
    return null;
  if (tending.branch === null && (await standsOffAnyTake(tend, ref, entry.id)))
    return null;
  const landing = await landingOf(tend, ref);
  if (landing.kind === "unread" && tending.branch === null)
    return {
      kind: "refused",
      missingPull: false,
      refusing: "unreachable",
      why: `${named(ref)} is not left alone: ${landing.why}`,
    };
  const branch = parseBranch(
    tending.branch ?? (landing.kind === "read" ? landing.head : ""),
  );
  if (typeof branch !== "string") return null;
  const moved = await tend.onMachine(entry.machine, OFF_HERE, {
    tendy: entry.id,
    branch,
    leaving: leavingIn(landing),
  });
  return moved.kind === "done"
    ? null
    : {
        kind: "refused",
        missingPull: false,
        refusing: movedRefusing(landing, moved),
        why: `${named(ref)} is not left alone: ${movedWhy(landing, moved)}`,
      };
};

export const LEAVE_FOR = "pr.leaveFor";

const wroteOf = (answer: Answer): Wrote =>
  answer.kind === "done"
    ? wrote(answer.done as { readonly [field: string]: Json })
    : {
        kind: "refused",
        missingPull: false,
        refusing: refusingOf(answer),
        why: whyOf(answer),
      };

const machinesBelow = (tend: Tend, me: TendyId): readonly string[] => [
  ...new Set(
    tend
      .roster()
      .entries.filter(
        (one) => tendyAbove(one) === me && one.machine !== tend.machine,
      )
      .map((one) => one.machine as string),
  ),
];

type Asked = { readonly machine: string; readonly answer: Answer };

const farWords = (ref: PrRef, asked: Asked): string =>
  `${named(ref)} is not left alone, and nothing here changed: from ${asked.machine}, where its tender lives: ${whyOf(asked.answer)}`;

const leaveOn = async (
  tend: Tend,
  machines: readonly string[],
  ref: PrRef,
  said: string,
  me: TendyId,
): Promise<Wrote> => {
  const asked = await Promise.all(
    machines.map(async (machine) => ({
      machine,
      answer: await tend.onMachine(machine, LEAVE_FOR, {
        ...pullOf(ref),
        why: said,
        by: me,
      }),
    })),
  );
  const left = asked.find((one) => one.answer.kind === "done");
  if (left !== undefined) return wroteOf(left.answer);
  const refused = asked.find((one) => refusingOf(one.answer) !== "gone");
  return refused === undefined
    ? wroteOf(asked[0]!.answer)
    : {
        kind: "refused",
        missingPull: false,
        refusing: refusingOf(refused.answer),
        why: farWords(ref, refused),
      };
};

const leftoverLeft = async (
  tend: Tend,
  me: TendyId,
  ref: PrRef,
  said: string,
  there: Wrote,
): Promise<Wrote> => {
  const changed = await changeAt(tend, keyOf(ref), (record) => {
    const tending = record.tending;
    if (
      tending === null ||
      tending.left !== null ||
      tenderOf(tend, tending) !== null
    )
      return { record, value: null };
    return {
      record: {
        ...record,
        tending: leftNow(tending, untendedLeftWords(nameOf(tend, me), said)),
      },
      value: null,
    };
  });
  return changed.kind === "refused"
    ? {
        kind: "refused",
        missingPull: false,
        refusing: changed.refusing,
        why: `${named(ref)} was left where its tender lives, but pr could not mark what it keeps here: ${changed.why}`,
      }
    : there;
};

export const leave = async (
  tend: Tend,
  ref: PrRef,
  why: string,
): Promise<Wrote> => {
  const me = callerOf(tend);
  if (me === null)
    return invalid(
      "only a Tendy calls pr.leave: you leave a pull request alone by ending the Tendy that tends it",
    );
  if (blank(why))
    return invalid(
      `say why ${named(ref)} is left alone: the person reads it where the pull request is listed`,
    );
  const said = why.trim();
  const records = (await known(tend)).filter((one) =>
    sameRef(one.tending.pull, ref),
  );
  const far = records.some((one) => tenderOf(tend, one.tending) !== null)
    ? []
    : machinesBelow(tend, me);
  if (far.length === 0) return leaveAs(tend, me, ref, said);
  const there = await leaveOn(tend, far, ref, said, me);
  if (there.kind === "refused" && there.refusing === "gone")
    return leaveAs(tend, me, ref, said);
  if (there.kind === "refused" || records.length === 0) return there;
  return leftoverLeft(tend, me, ref, said, there);
};

export const leaveFor = async (
  tend: Tend,
  ref: PrRef,
  why: string,
  by: string,
): Promise<Wrote> => {
  const head = getTendy(tend.roster(), by as TendyId);
  if (head === null) return invalid(`no Tendy ${by} is on the roster`);
  if (!(await known(tend)).some((one) => sameRef(one.tending.pull, ref)))
    return {
      kind: "refused",
      missingPull: false,
      refusing: "gone",
      why: `${tend.machine} keeps no tender for ${named(ref)}`,
    };
  return leaveAs(tend, head.id, ref, why);
};

const leaveAs = async (
  tend: Tend,
  me: TendyId,
  ref: PrRef,
  said: string,
): Promise<Wrote> => {
  const unmoved = await backHome(tend, me, ref);
  if (unmoved !== null) return unmoved;
  const garden = await gardenOf(tend, await keptTending(tend, ref));
  const changed = await changeAt<Leaving>(tend, keyOf(ref), (record) => {
    const leaving = leavingOf(tend, me, ref, record.tending, said, garden);
    return leaving.kind === "left"
      ? { record: { ...record, tending: leaving.tending }, value: leaving }
      : { record, value: leaving };
  });
  if (changed.kind === "refused") return changed;
  if (changed.value.kind === "refused") return changed.value;
  const { told } = changed.value;
  for (const left of told === null ? [me] : [me, told]) {
    await tend.settled(left, keyOf(ref));
    await dropWaits(tend, left, ref);
  }
  return told === null
    ? wrote({ left: linkOf(ref) })
    : tellTender(tend, me, told, ref, said);
};

export const OFF_HERE = "pr.offHere";

const isLeaving = (text: string): text is WorktreeLeaving =>
  text === "landed" || text === "open";

export const offHere = async (
  tend: Tend,
  tendy: string,
  branch: string,
  leaving: string,
): Promise<Answer> => {
  const who = getTendy(tend.roster(), tendy as TendyId);
  const off = parseBranch(branch);
  if (who === null)
    return {
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: `no Tendy ${tendy} is on the roster`,
      },
    };
  if (typeof off !== "string")
    return {
      kind: "refused",
      refusal: { kind: { kind: "invalid" }, why: `${branch} names no branch` },
    };
  if (!isLeaving(leaving))
    return {
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: `leaving is landed or open, not ${leaving}`,
      },
    };
  return tend.moveWorktree(who.id, { kind: "off", branch: off }, leaving);
};

export const worktreeOn = async (tend: Tend): Promise<string | null> => {
  const me = callerOf(tend);
  if (me === null) return null;
  const branches = (await known(tend)).filter(
    (one) => one.tending.tendy === me && one.tending.branch !== null,
  );
  if (branches.length === 0) return null;
  const here = await tend.worktree();
  if (here.kind !== "worktree") return null;
  const standing = branches.find((one) => one.tending.branch === here.branch);
  return standing === undefined ? null : linkOf(standing.tending.pull);
};

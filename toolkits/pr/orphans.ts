import {
  actsFor,
  callerOf,
  refusal,
  tellOnce,
  text,
  valueOf,
  type ArchivedEntry,
  type ListenerDeclaration,
  type Outcome,
  type Tend,
  type TendyId,
} from "tend";

import { lookRefusing } from "../github/client";
import type { PrFacts } from "../github/facts";
import {
  tenderOf,
  gardenOf,
  tendIfNobody,
  known,
  letGoIfNobody,
  lookInTurn,
  linkOf,
  nameOf,
  type Known,
} from "./tender";
import {
  atBound,
  atBoundWords,
  byPersonWords,
  nextFixers,
  OWES_NOTHING,
} from "./left";
import { changeEnded } from "./ended";
import { owedFindings } from "./owes";
import { forLook, TELLING, SETTLED, type PrRef } from "./reads";
import {
  changeAt,
  keyOf,
  type Changed,
  type Fixers,
  type Tending,
  type Left,
} from "./record";
import { reviewersWait } from "./reviewing";
import { rulingsOf, type Rulings } from "./rulings";

export const ORPHAN_LOOK_MS = 5 * 60_000;

export const NEVER_TENDED = "never tended";

export const ORPHANS_TOLD = "orphans:told";

const FIXER = "fixer";

export type Orphan = {
  readonly pull: PrRef;
  readonly orphaning: string;
  readonly owes: string;
  readonly owing: string;
  readonly fixers: Fixers | null;
};

export type Unheard = { readonly tendy: TendyId; readonly name: string };

export type Tell = {
  readonly pull: PrRef;
  readonly owes: string;
  readonly unheard: Unheard | null;
};

export type Orphans = {
  readonly orphans: readonly Orphan[];
  readonly tells: readonly Tell[];
  readonly faults: readonly string[];
};

type Looked =
  | { readonly kind: "orphan"; readonly orphan: Orphan }
  | { readonly kind: "tell"; readonly tell: Tell }
  | { readonly kind: "fault"; readonly why: string }
  | { readonly kind: "none" };

const NONE: Looked = { kind: "none" };

export const orphaningOf = (tending: Tending): string =>
  tending.tendy ?? tending.was ?? NEVER_TENDED;

export const startKey = (pull: PrRef, orphaning: string): string =>
  `${FIXER} for ${keyOf(pull)} after ${orphaning}`;

export const fixerBrief = (pull: PrRef): string =>
  `Nobody tends the pull request ${linkOf(pull)} and it owes something, so it is yours now: read what it owes with \`pr.owes\`, and fix it.`;

export const unstartedWords = (
  pull: PrRef,
  owes: string,
  why: string,
): string =>
  `No Fixer was started for ${linkOf(pull)}, which nobody tends, though ${owes}: ${why}.`;

const plural = (count: number, one: string, many: string): string =>
  count === 1 ? one : `${count} ${many}`;

export const owesWords = (whys: readonly string[], unread: number): string => {
  if (whys.length === 0)
    return `${plural(unread, "one finding waits", "findings wait")} to be read`;
  const first = whys[0]!;
  return whys.length === 1
    ? `it owes this: ${first}`
    : `it owes ${whys.length} things, first: ${first}`;
};

type Owes = { readonly words: string; readonly owing: string };

const owesOf = (
  record: Known["record"],
  facts: PrFacts,
  rulings: Rulings,
  now: number,
): Owes | null => {
  const sorted = owedFindings(facts, rulings, record, now);
  const debts = sorted.owed.kind === "owed" ? sorted.owed.debts : [];
  if (debts.length === 0 && sorted.unread.length === 0) return null;
  const owing = [...new Set([...debts, ...sorted.unread].map((one) => one.id))]
    .sort()
    .join(" ");
  return {
    words: owesWords(
      debts.map((debt) => debt.why),
      sorted.unread.length,
    ),
    owing,
  };
};

const leftLook = (pull: PrRef, left: Left, owes: Owes | null): Looked =>
  left.owes === null
    ? {
        kind: "tell",
        tell: { pull, owes: owes?.words ?? OWES_NOTHING, unheard: null },
      }
    : NONE;

const endedByPerson = (tend: Tend, tending: Tending): ArchivedEntry | null => {
  if (tending.tendy === null || tending.left !== null) return null;
  return (
    tend
      .archived()
      .find(
        (one) => one.id === tending.tendy && one.endedBy.kind === "person",
      ) ?? null
  );
};

const lookAt = async (
  tend: Tend,
  one: Known,
  rulings: Rulings,
  since = 0,
): Promise<Looked> => {
  const began = tend.world.clock.now();
  const pull = one.tending.pull;
  const found = await forLook(tend, pull, {
    ...TELLING,
    history: "open",
    since,
  });
  if (found.kind === "delayed") return NONE;
  if (found.kind === "refused" && found.refusing !== "gone")
    return {
      kind: "fault",
      why: `${linkOf(pull)} could not be read: ${found.why}`,
    };
  if (found.kind === "refused" || found.facts.state !== "open") {
    const stayed =
      found.kind === "found"
        ? await changeEnded(tend, pull, one.tending, found.facts)
        : null;
    if (stayed !== null) return { kind: "fault", why: stayed.why };
    const dropped = await letGoIfNobody(tend, one.key);
    return dropped === null ? NONE : { kind: "fault", why: dropped.why };
  }
  await reviewersWait(tend, pull, found.facts.url, true);
  const owes = owesOf(one.record, found.facts, rulings, tend.world.clock.now());
  if (one.tending.left !== null) return leftLook(pull, one.tending.left, owes);
  const unheard = endedByPerson(tend, one.tending);
  if (unheard !== null)
    return {
      kind: "tell",
      tell: {
        pull,
        owes: owes?.words ?? OWES_NOTHING,
        unheard: { tendy: unheard.id, name: unheard.name },
      },
    };
  if (owes === null) return NONE;
  return since === 0
    ? lookAt(tend, one, rulings, began)
    : {
        kind: "orphan",
        orphan: {
          pull,
          orphaning: orphaningOf(one.tending),
          owes: owes.words,
          owing: owes.owing,
          fixers: one.tending.fixers,
        },
      };
};

const orphansIn = async (tend: Tend): Promise<Orphans | null> => {
  const me = callerOf(tend);
  if (me === null) return null;
  const untended = (
    await Promise.all(
      (await known(tend))
        .filter((one) => tenderOf(tend, one.tending) === null)
        .map(async (one) =>
          (await gardenOf(tend, one.tending)) === me ? one : null,
        ),
    )
  ).filter((one) => one !== null);
  if (untended.length === 0) return null;
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused")
    return { orphans: [], tells: [], faults: [ruled.refusal.why] };
  const looked = await lookInTurn<Known, Looked>(
    tend,
    `orphans:next:${me}`,
    untended,
    (one) => one.key,
    (one) => lookAt(tend, one, ruled.rulings),
    {
      kind: "fault",
      why: "pr could not keep which untended pull request to read next",
    },
  );
  const orphans = looked.flatMap((one) =>
    one.kind === "orphan" ? [one.orphan] : [],
  );
  const tells = looked.flatMap((one) =>
    one.kind === "tell" ? [one.tell] : [],
  );
  const faults = looked.flatMap((one) =>
    one.kind === "fault" ? [one.why] : [],
  );
  return orphans.length === 0 && tells.length === 0 && faults.length === 0
    ? null
    : { orphans, tells, faults };
};

export const tellOnceIn = async (
  tend: Tend,
  book: string,
  me: TendyId,
  entry: string,
  words: string,
): Promise<string | null> => {
  const told = await tellOnce(tend, book, me, entry, words);
  if (told.kind === "unsaid")
    return `${words} was not said in the conversation: ${told.why}`;
  return told.kind === "unkept"
    ? `${words} was said, and pr could not keep that it was`
    : null;
};

const unkept = (pull: PrRef, changed: Changed<null>): string | null =>
  changed.kind === "refused" ? `${linkOf(pull)}: ${changed.why}` : null;

const leaveAtBound = async (
  tend: Tend,
  orphan: Orphan,
): Promise<string | null> => {
  const changed = await changeAt(tend, keyOf(orphan.pull), (record) => {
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
        tending: { ...tending, left: { why: atBoundWords, owes: orphan.owes } },
      },
      value: null,
    };
  });
  return unkept(orphan.pull, changed);
};

const toldIn = (tending: Tending | null, told: Tell): Tending | null => {
  if (tending === null) return null;
  if (
    told.unheard !== null &&
    tending.tendy === told.unheard.tendy &&
    tending.left === null
  )
    return {
      ...tending,
      tendy: null,
      was: told.unheard.tendy,
      left: { why: byPersonWords(told.unheard.name), owes: told.owes },
    };
  if (tending.left === null || tending.left.owes !== null) return tending;
  return { ...tending, left: { ...tending.left, owes: told.owes } };
};

const tell = async (tend: Tend, told: Tell): Promise<string | null> => {
  const changed = await changeAt(tend, keyOf(told.pull), (record) => ({
    record: { ...record, tending: toldIn(record.tending, told) },
    value: null,
  }));
  return unkept(told.pull, changed);
};

const adopt = async (
  tend: Tend,
  me: TendyId,
  orphan: Orphan,
): Promise<string | null> => {
  if (atBound(orphan.fixers, orphan.owing)) return leaveAtBound(tend, orphan);
  const told = `${keyOf(orphan.pull)} after ${orphan.orphaning}`;
  const started = await tend.start({
    role: FIXER,
    parent: actsFor(tend.caller),
    name: null,
    brief: fixerBrief(orphan.pull),
    machine: null,
    route: null,
    works: { kind: "garden" },
    once: startKey(orphan.pull, orphan.orphaning),
    reads: { kind: "tip" },
    tells: "nobody",
    reach: "all",
  });
  const fixer = valueOf(started, "started", text);
  if (fixer.kind !== "value")
    return tellOnceIn(
      tend,
      ORPHANS_TOLD,
      me,
      `${told}: unstarted`,
      unstartedWords(
        orphan.pull,
        orphan.owes,
        fixer.kind === "refused"
          ? fixer.refusal.why
          : "the start waits to be let through",
      ),
    );
  const tendy = fixer.value as TendyId;
  const tended = await tendIfNobody(
    tend,
    orphan.pull,
    me,
    tendy,
    (was) => nextFixers(was?.fixers ?? null, orphan.owing),
    null,
  );
  if (tended.kind === "refused") return `${linkOf(orphan.pull)}: ${tended.why}`;
  if (tended.kind === "taken") {
    const ended = await tend.end(
      tendy,
      `${nameOf(tend, tended.by)} took ${linkOf(orphan.pull)} before you started`,
    );
    return ended.kind === "refused"
      ? `${linkOf(orphan.pull)}: ${ended.refusal.why}`
      : null;
  }
  return null;
};

const adoptAll = async (tend: Tend, seen: Orphans): Promise<Outcome> => {
  const me = callerOf(tend);
  if (me === null) return SETTLED;
  const faults = [...seen.faults];
  for (const told of seen.tells) {
    const fault = await tell(tend, told);
    if (fault !== null) faults.push(fault);
  }
  for (const orphan of seen.orphans) {
    const fault = await adopt(tend, me, orphan);
    if (fault !== null) faults.push(fault);
  }
  return faults.length === 0
    ? SETTLED
    : {
        kind: "failed",
        refusal: refusal(lookRefusing(tend, "look"), faults.join("; ")),
      };
};

export const orphans: ListenerDeclaration<Orphans> = {
  id: "orphans",
  every: ORPHAN_LOOK_MS,
  when: orphansIn,
  then: adoptAll,
};

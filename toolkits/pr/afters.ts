import {
  callerOf,
  decodeWith,
  factKey,
  flag,
  list,
  refusal,
  seenOnce,
  text,
  whole,
  type Answer,
  type Fact,
  type ListenerDeclaration,
  type Outcome,
  type Seen,
  type Tend,
  type TendyId,
} from "tend";

import { looker, lookRefusing, mayPass, type Client } from "../github/client";
import { shape, type PrFacts } from "../github/facts";
import { stateOf, type How } from "../github/looks";
import { entryOf, namesOf } from "./acting";
import { watcherOf } from "./open-pulls";
import { commentedSince, verdictSince } from "./blocks";
import {
  endedBy,
  hasTickets,
  mayHoldItself,
  planned,
  tendyHolders,
} from "./landing";
import { tellOnceIn } from "./orphans";
import {
  faultRefusal,
  forLook,
  TELLING,
  isMissing,
  repoPath,
  SETTLED,
  type PrRef,
} from "./reads";
import { NOTHING_DONE, UNKEPT_METHOD } from "./owed";
import {
  decodeRecord,
  keyOf,
  NOT_BLOCKED,
  RECORD_PREFIX,
  refOfKey,
  type Blocked,
  type PrRecord,
  type SetBlock,
} from "./record";
import { agreementHolds } from "./agreement";
import { draftHistory, rememberReady } from "./drafts";
import { judgingNow } from "./yes";
import { rulingsOf } from "./rulings";
import { named } from "./send";
import { AFTERS_LOOK_MS } from "./until";

export const AFTERS_TOLD = "afters:told";

// What it reads keeps what is held from landing, so it may use the calls the other looks leave.
const KEEPING: How = { ...TELLING, asking: "asked" };

type Looked = {
  readonly pull: PrRef;
  readonly record: PrRecord;
  readonly book: Blocked;
};

const aftersOf = (book: Blocked): readonly SetBlock[] =>
  book.blocks.filter((set) => set.block.kind === "pr");

const numberOf = (set: SetBlock): number =>
  set.block.kind === "pr" ? set.block.pr : 0;

// GitHub's own auto-merge waits for nothing Tend holds, and a bot may turn it on again at any time.
const watched = async (
  tend: Tend,
  pull: PrRef,
  record: PrRecord,
): Promise<boolean> => {
  if (record.blocked !== null) return true;
  if (record.tending === null || !record.tending.watching) return false;
  const ruled = rulingsOf(tend);
  return (
    ruled.kind === "rulings" &&
    (await mayHoldItself(tend, pull, record, ruled.rulings))
  );
};

const waitingFor = async (tend: Tend): Promise<readonly Looked[] | null> => {
  const me = callerOf(tend);
  if (me === null) return null;
  const keys = (await tend.store.keys())
    .filter((key) => key.startsWith(RECORD_PREFIX))
    .sort();
  const looked: Looked[] = [];
  for (const key of keys) {
    const pull = refOfKey(key);
    const read = decodeRecord(key, await tend.store.get(key));
    if (
      pull !== null &&
      read.kind === "kept" &&
      (await watcherOf(tend, pull, read.record)) === me &&
      (await watched(tend, pull, read.record))
    )
      looked.push({
        pull,
        record: read.record,
        book: read.record.blocked ?? NOT_BLOCKED,
      });
  }
  return looked.length === 0 ? null : looked;
};

type Left = "closed" | "missing";

const LEFT: { readonly [K in Left]: string } = {
  closed: "closed without merging",
  missing: "cannot be seen: closed, never existed, or out of reach",
};

const leftOf = (seen: Extract<Seen, { readonly kind: "impossible" }>): Left =>
  seen.why === LEFT.closed ? "closed" : "missing";

const pullState = shape<{ readonly merged: boolean; readonly state: string }>({
  merged: flag,
  state: text,
});

const mergedFact = (pull: PrRef, number: number): Fact => ({
  source: "github.pull",
  key: keyOf({ ...pull, number }),
  generation: "merged",
});

// One look at a waited-on pull request is one observation, shared by every wait on it this look.
const seenOf = async (
  tend: Tend,
  github: Client,
  waited: PrRef,
  at: number,
): Promise<Seen> => {
  const number = waited.number;
  const pending: Seen = {
    kind: "pending",
    at,
    resume: { kind: "look", every: AFTERS_LOOK_MS },
  };
  const listed = await stateOf(tend, waited, number, KEEPING.asking);
  const known = listed.kind === "read" ? listed.value : null;
  if (known === "open") return pending;
  if (known === "merged") return { kind: "met", at };
  if (known === "closed") return { kind: "impossible", at, why: LEFT.closed };
  const read = await github.rest(
    "GET",
    `${repoPath(waited)}/pulls/${number}`,
    null,
  );
  if (read.kind === "fault" && isMissing(read.fault))
    return { kind: "impossible", at, why: LEFT.missing };
  if (read.kind === "fault")
    return {
      kind: "unknown",
      at: null,
      why: `#${number} could not be read: ${faultRefusal(read.fault).why}`,
    };
  const decoded = decodeWith(pullState, read.value);
  if (decoded.kind === "refused")
    return {
      kind: "unknown",
      at: null,
      why: `#${number} did not read as a pull request: ${decoded.why}`,
    };
  if (decoded.value.merged) return { kind: "met", at };
  return decoded.value.state === "open"
    ? pending
    : { kind: "impossible", at, why: LEFT.closed };
};

const waitedOn = (looked: readonly Looked[]): ReadonlyMap<string, PrRef> =>
  new Map(
    looked.flatMap((one) =>
      aftersOf(one.book)
        .filter((set) => !one.book.merged.includes(numberOf(set)))
        .map(
          (set) =>
            [
              mergedFact(one.pull, numberOf(set)).key,
              { ...one.pull, number: numberOf(set) },
            ] as const,
        ),
    ),
  );

const removersOf = (set: SetBlock, number: number): string => {
  const theirs = set.reasons.some(
    (one) => one.by === "person" || one.kind === "train",
  );
  return `${theirs ? "the person" : "the person, or whoever tends it,"} removes it with pr.unblock #${number}`;
};

const leftWords = (
  pull: PrRef,
  set: SetBlock,
  number: number,
  left: Left,
): string => {
  const what =
    left === "closed"
      ? `#${number} ${LEFT.closed}, so ${named(pull)} still waits for it`
      : `#${number} ${LEFT.missing}, so ${named(pull)} may wait for it for good`;
  return `${what}, and Tend leaves it as it is: ${removersOf(set, number)}.`;
};

type Read = {
  readonly merged: readonly number[];
  readonly troubles: readonly string[];
};

const readAfters = async (
  tend: Tend,
  me: TendyId,
  seen: ReadonlyMap<string, Seen>,
  one: Looked,
): Promise<Read> => {
  const merged: number[] = [...one.book.merged];
  const troubles: string[] = [];
  for (const set of aftersOf(one.book).filter(
    (each) => !one.book.merged.includes(numberOf(each)),
  )) {
    const number = numberOf(set);
    const stands = seen.get(factKey(mergedFact(one.pull, number)));
    if (stands === undefined) continue;
    if (stands.kind === "met") merged.push(number);
    if (stands.kind === "unknown")
      troubles.push(`${named(one.pull)}: ${stands.why}`);
    if (stands.kind === "impossible") {
      const left = leftOf(stands);
      const told = await tellOnceIn(
        tend,
        AFTERS_TOLD,
        me,
        `${keyOf(one.pull)} after #${number}: ${left}`,
        leftWords(one.pull, set, number, left),
      );
      if (told !== null) troubles.push(told);
    }
  }
  return { merged, troubles };
};

const recordOwed = (book: Blocked, next: Blocked | null): boolean => {
  const now = next ?? NOT_BLOCKED;
  return (
    now.drafted !== book.drafted ||
    now.requeue !== book.requeue ||
    now.requeueMethod !== book.requeueMethod ||
    now.answeredNo.length !== book.answeredNo.length
  );
};

const commentTold = async (
  tend: Tend,
  one: Looked,
  facts: PrFacts,
): Promise<readonly string[]> => {
  const troubles: string[] = [];
  for (const set of one.book.blocks) {
    const { block, at } = set;
    if (
      block.kind !== "review" ||
      verdictSince(facts, block.login, at) ||
      !commentedSince(facts, block.login, at)
    )
      continue;
    for (const hand of tendyHolders(set)) {
      const holder = entryOf(tend, hand);
      const told =
        holder === null
          ? null
          : await tellOnceIn(
              tend,
              AFTERS_TOLD,
              holder.id,
              `${keyOf(one.pull)}: ${block.login} commented since ${at}`,
              `${named(one.pull)} still waits for review: ${block.login}. They commented, and have neither approved it nor asked for changes. Lift the wait with pr.unblock only if a comment was all you were told to wait for.`,
            );
      if (told !== null) troubles.push(told);
    }
  }
  return troubles;
};

type Owing = {
  readonly kind: "owes" | "owesNothing" | "stops";
  readonly troubles: readonly string[];
};

const CLOSED_LOOK_MS = 60 * 60_000;

const closedKey = (pull: PrRef): string => `closed:${keyOf(pull)}`;

// The listing every look shares says when a closed one is open again, so it is read whole only now and then.
const restsClosed = async (tend: Tend, pull: PrRef): Promise<boolean> => {
  const seen = decodeWith(whole, await tend.store.get(closedKey(pull)));
  if (
    seen.kind === "refused" ||
    tend.world.clock.now() - seen.value >= CLOSED_LOOK_MS
  )
    return false;
  const listed = await stateOf(tend, pull, pull.number, KEEPING.asking);
  return listed.kind === "read" && listed.value !== "open";
};

const keepClosed = async (
  tend: Tend,
  pull: PrRef,
  closed: boolean,
): Promise<void> => {
  const key = closedKey(pull);
  if (closed) await tend.store.put(key, tend.world.clock.now());
  else if ((await tend.store.get(key)) !== null) await tend.store.remove(key);
};

const owes = async (
  tend: Tend,
  me: TendyId,
  one: Looked,
  merged: readonly number[],
): Promise<Owing> => {
  if (await restsClosed(tend, one.pull)) return { kind: "stops", troubles: [] };
  const found = await forLook(tend, one.pull, KEEPING);
  if (found.kind === "delayed") return { kind: "stops", troubles: [] };
  if (found.kind === "refused")
    return {
      kind: "stops",
      troubles: [`${named(one.pull)} could not be read: ${found.why}`],
    };
  await keepClosed(tend, one.pull, found.facts.state === "closed");
  if (found.facts.state === "merged") return { kind: "owes", troubles: [] };
  if (found.facts.state === "closed") {
    const told = await tellOnceIn(
      tend,
      AFTERS_TOLD,
      me,
      `${keyOf(one.pull)}: closed`,
      `${named(one.pull)} is closed while something still blocks it: Tend writes nothing to it, and its blocks stay for a reopen.`,
    );
    return { kind: "stops", troubles: told === null ? [] : [told] };
  }
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused")
    return {
      kind: "stops",
      troubles: [
        `${named(one.pull)}: the pr rulings could not be read: ${ruled.refusal.why}`,
      ],
    };
  const judging = await judgingNow(
    tend,
    one.pull,
    one.record,
    found.facts,
    ruled.rulings,
  );
  if ("kind" in judging)
    return {
      kind: "stops",
      troubles: [`${named(one.pull)}: ${judging.why}`],
    };
  const own = agreementHolds(judging);
  if (!found.facts.draft && own.length === 0)
    await rememberReady(tend, one.pull, found.facts);
  const plan = planned(
    one.record,
    found.facts,
    merged,
    ruled.rulings,
    namesOf(tend),
    own,
    await draftHistory(tend, one.pull, found.facts),
  );
  const owesSome =
    plan.owed.writes.length > 0 ||
    endedBy(one.book, found.facts, tend.world.clock.now()).length > 0 ||
    hasTickets(one.book) ||
    recordOwed(one.book, plan.owed.next(one.book, NOTHING_DONE)) ||
    merged.length > one.book.merged.length;
  return {
    kind: owesSome ? "owes" : "owesNothing",
    troubles: await commentTold(tend, one, found.facts),
  };
};

const givenUp = async (
  tend: Tend,
  me: TendyId,
  pull: PrRef,
  kept: Answer,
): Promise<readonly string[]> => {
  const waits =
    kept.kind === "done" && Array.isArray(kept.done.waits)
      ? kept.done.waits
      : [];
  if (!waits.includes(UNKEPT_METHOD)) return [];
  const told = await tellOnceIn(
    tend,
    AFTERS_TOLD,
    me,
    `${keyOf(pull)}: unkept method`,
    `${named(pull)}: ${UNKEPT_METHOD}.`,
  );
  return told === null ? [] : [told];
};

const answeredShape = list(
  shape<{
    readonly write: string;
    readonly head: string;
    readonly says: string;
  }>({ write: text, head: text, says: text }),
);

const answeredNoOf = async (
  tend: Tend,
  me: TendyId,
  pull: PrRef,
  kept: Answer,
): Promise<readonly string[]> => {
  const read =
    kept.kind === "done"
      ? decodeWith(answeredShape, kept.done.answeredNo ?? [])
      : null;
  const told: string[] = [];
  for (const no of read !== null && read.kind === "decoded" ? read.value : []) {
    const at = no.write === "autoMergeOn" ? "" : ` at ${no.head}`;
    const one = await tellOnceIn(
      tend,
      AFTERS_TOLD,
      me,
      `${keyOf(pull)}: ${no.write} answered no${at}`,
      `${named(pull)}: ${no.says}.`,
    );
    told.push(...(one === null ? [] : [one]));
  }
  return told;
};

const keptOf = async (
  tend: Tend,
  me: TendyId,
  pull: PrRef,
  kept: Answer,
): Promise<readonly string[]> => {
  if (kept.kind === "done")
    return [
      ...(await givenUp(tend, me, pull, kept)),
      ...(await answeredNoOf(tend, me, pull, kept)),
    ];
  if (kept.kind === "refused" && mayPass(kept))
    return [`${named(pull)}: ${kept.refusal.why}`];
  const why =
    kept.kind === "refused"
      ? kept.refusal.why
      : "the call to pr.keepBlocks waits to be let through";
  const told = await tellOnceIn(
    tend,
    AFTERS_TOLD,
    me,
    `${keyOf(pull)}: keep refused`,
    `${named(pull)} was not kept by the clock: ${why}. Tend leaves it as it is until pr.keepBlocks goes through.`,
  );
  return told === null ? [] : [told];
};

const lookAt = async (
  tend: Tend,
  me: TendyId,
  seen: ReadonlyMap<string, Seen>,
  one: Looked,
): Promise<readonly string[]> => {
  const read = await readAfters(tend, me, seen, one);
  const owed = await owes(tend, me, one, read.merged);
  const troubles = [...read.troubles, ...owed.troubles];
  if (owed.kind !== "owes") return troubles;
  const kept = await tend.call("pr.keepBlocks", {
    owner: one.pull.owner,
    repo: one.pull.repo,
    number: one.pull.number,
    from: { kind: "github" },
  });
  return [...troubles, ...(await keptOf(tend, me, one.pull, kept))];
};

const keepAll = async (
  tend: Tend,
  looked: readonly Looked[],
): Promise<Outcome> => {
  const me = callerOf(tend);
  if (me === null) return SETTLED;
  const github = looker(tend, KEEPING.asking);
  const now = tend.world.clock.now();
  const waited = waitedOn(looked);
  const seen = await seenOnce(
    [...waited.values()].map((pull) => mergedFact(pull, pull.number)),
    new Map(),
    now,
    AFTERS_LOOK_MS,
    (fact) => seenOf(tend, github, waited.get(fact.key)!, now),
  );
  const troubles: string[] = [];
  for (const one of looked)
    troubles.push(...(await lookAt(tend, me, seen, one)));
  return troubles.length === 0
    ? SETTLED
    : {
        kind: "failed",
        refusal: refusal(
          lookRefusing(tend, KEEPING.asking),
          troubles.join("; "),
        ),
      };
};

export const afters: ListenerDeclaration<readonly Looked[]> = {
  id: "afters",
  every: AFTERS_LOOK_MS,
  when: waitingFor,
  then: keepAll,
};

import {
  at,
  decodedOr,
  filledSince,
  flag,
  hand,
  ITS_RESULT,
  list,
  nullable,
  ResultId,
  struct,
  text,
  TendyId as TendyIdCodec,
  union,
  whole,
  words,
  type At,
  type Json,
  type ResultId as Result,
  type TendyId,
  type WorkState,
} from "../../../../packages/protocol/src/index";
import { CallName, ToolkitId } from "../../../../packages/tend/src/ids";
import type {
  Cause,
  Excused,
  Obligated,
  Promised,
  RosterEntry,
  Stall,
} from "../../../../packages/tend/src/ports";
import type { ResultWait } from "../../../../packages/tend/src/result-waits";
import { partKey } from "../runtime/stores";
import {
  directKeysUnderIfIndexed,
  type Doc,
  type PartKey,
} from "../state/index";

export type Miss = {
  readonly at: At;
  readonly owes: readonly CallName[];
  readonly failure: string;
  readonly told: boolean;
};

export type Round = {
  readonly n: number;
  readonly state: "open" | "reminded" | "closed" | "missed";
  readonly cause: Cause | null;
  readonly miss: Miss | null;
};

export type Told =
  { readonly kind: "none" } | { readonly kind: "result"; readonly id: Result };

export type Sending = {
  readonly to: TendyId;
  readonly words: string;
  readonly key: string;
  readonly kind: "reminder" | "told";
};

export type Obligation = Obligated & {
  readonly generation: string;
  readonly words: string;
  readonly round: Round;
  readonly idle: boolean;
};

export type Finishing = {
  readonly starter: TendyId | null;
  readonly starterRound: number | null;
  readonly round: Round;
  readonly told: Told;
  readonly sending: readonly Sending[];
  readonly obligations: readonly Obligation[];
  readonly settledRounds: readonly SettledRound[];
  readonly promised: readonly Promised[];
  readonly peers: readonly ResultWait[];
};

// The last round of each obligation its toolkit settled: assigned again, it counts on from there, so no reminder or stall reuses a mail key.
export type SettledRound = Obligated & { readonly n: number };

const causeCodec = struct<Cause>({
  kind: words<Cause["kind"]>(["start", "assign", "mailedAgain"]),
  by: hand,
});

const missCodec = filledSince(
  { told: false },
  struct<Miss>({ at, owes: list(CallName), failure: text, told: flag }),
);

const settledRoundCodec = struct<SettledRound>({
  toolkit: ToolkitId,
  key: text,
  n: whole,
});

const sendingCodec = struct<Sending>({
  to: TendyIdCodec,
  words: text,
  key: text,
  kind: words<Sending["kind"]>(["reminder", "told"]),
});

const roundCodec = filledSince(
  { cause: null, miss: null },
  struct<Round>({
    n: whole,
    state: words<Round["state"]>(["open", "reminded", "closed", "missed"]),
    cause: nullable(causeCodec),
    miss: nullable(missCodec),
  }),
);

const promisedCodec = filledSince(
  { excuses: "everything" },
  struct<Promised>({
    toolkit: ToolkitId,
    key: text,
    words: text,
    until: at,
    excuses: words<Excused>(["everything", "result"]),
  }),
);

export type PromiseHeld = "held" | "unheld" | "unloaded";

export type PromiseHolder = (
  entry: RosterEntry,
  toolkit: ToolkitId,
) => PromiseHeld;

export const promiseHolder =
  (
    loaded: (toolkit: ToolkitId) => boolean,
    holds: (entry: RosterEntry) => readonly ToolkitId[],
  ): PromiseHolder =>
  (entry, toolkit) =>
    !loaded(toolkit)
      ? "unloaded"
      : holds(entry).includes(toolkit)
        ? "held"
        : "unheld";

export type Unkept = Promised & {
  readonly why: "ranOut" | Exclude<PromiseHeld, "held">;
};

export type PromisesNow = {
  readonly waits: readonly Promised[];
  readonly unkept: readonly Unkept[];
};

export const promisesNow = (
  promised: readonly Promised[],
  held: (toolkit: ToolkitId) => PromiseHeld,
  now: number,
): PromisesNow => {
  const judged = promised.map((one): Promised | Unkept => {
    const holding = held(one.toolkit);
    if (holding !== "held") return { ...one, why: holding };
    return Date.parse(one.until) > now ? one : { ...one, why: "ranOut" };
  });
  return {
    waits: judged.filter((one) => !("why" in one)),
    unkept: judged.filter((one): one is Unkept => "why" in one),
  };
};

export const unkeptWords = (one: Unkept): string =>
  one.why === "ranOut"
    ? `${one.words}, which ran out`
    : one.why === "unheld"
      ? `${one.words}, as you no longer hold ${one.toolkit}`
      : `${one.words}, as ${one.toolkit} is not loaded`;

const obligationCodec = struct<Obligation>({
  toolkit: ToolkitId,
  key: text,
  generation: text,
  words: text,
  round: roundCodec,
  idle: flag,
});

const finishingCodec = filledSince(
  {
    starterRound: null,
    sending: [],
    obligations: [],
    settledRounds: [],
    promised: [],
    peers: [],
  },
  struct<Finishing>({
    starter: nullable(TendyIdCodec),
    starterRound: nullable(whole),
    round: roundCodec,
    told: union<Told>({ none: {}, result: { id: ResultId } }),
    sending: list(sendingCodec),
    obligations: list(obligationCodec),
    settledRounds: list(settledRoundCodec),
    promised: list(promisedCodec),
    peers: list(
      struct<ResultWait>({
        peer: TendyIdCodec,
        name: text,
        after: nullable(text),
      }),
    ),
  }),
);

const finishingKeys = new Map<TendyId, PartKey>();

export const finishingKey = (tendy: TendyId): PartKey => {
  let key = finishingKeys.get(tendy);
  if (key === undefined) {
    key = partKey(["finishing", tendy]);
    if (finishingKeys.size > 4096) finishingKeys.clear();
    finishingKeys.set(tendy, key);
  }
  return key;
};

const decodedFinishing = new WeakMap<object, Finishing | "none">();

const FINISHING_PREFIX = "finishing/";

export const finishingIn = (doc: Doc, tendy: TendyId): Finishing | "none" => {
  const indexed = directKeysUnderIfIndexed(doc, FINISHING_PREFIX);
  if (indexed !== null && indexed.length === 0) return "none";
  const part = doc.part(finishingKey(tendy));
  if (part === null) return "none";
  if (typeof part === "object") {
    const kept = decodedFinishing.get(part);
    if (kept !== undefined) return kept;
    const read = decodedOr<Finishing | "none">(finishingCodec, part, "none");
    decodedFinishing.set(part, read);
    return read;
  }
  return decodedOr<Finishing | "none">(finishingCodec, part, "none");
};

export const openRound = (n: number, cause: Cause): Round => ({
  n,
  state: "open",
  cause,
  miss: null,
});

export const firstRound = (
  starter: TendyId | null,
  starterRound: number | null,
  cause: Cause,
): Finishing => ({
  starter,
  starterRound,
  round: openRound(1, cause),
  told: { kind: "none" },
  sending: [],
  obligations: [],
  settledRounds: [],
  promised: [],
  peers: [],
});

const NO_RESULT: Round = { n: 0, state: "closed", cause: null, miss: null };

export const owesNoResult = (finishing: Finishing): boolean =>
  finishing.round.n === NO_RESULT.n;

export const obligationsOnly = (): Finishing => ({
  starter: null,
  starterRound: null,
  round: NO_RESULT,
  told: { kind: "none" },
  sending: [],
  obligations: [],
  settledRounds: [],
  promised: [],
  peers: [],
});

export const sameObligation = (one: Obligated, other: Obligated): boolean =>
  one.toolkit === other.toolkit && one.key === other.key;

export const finishingPart = (
  tendy: TendyId,
  { peers = [], ...finishing }: Finishing,
): readonly [PartKey, Json] => [
  finishingKey(tendy),
  {
    ...finishing,
    ...(peers.length > 0 ? { peers } : {}),
    // Written only where it says something, so that an older Tend still reads every other record.
    promised: finishing.promised.map(({ excuses, ...one }) =>
      excuses === "everything" ? one : { ...one, excuses },
    ),
  } as unknown as Json,
];

export const isOver = (round: Round): boolean =>
  round.state === "closed" || round.state === "missed";

export const roundAhead = (finishing: Finishing | "none"): number | null =>
  finishing === "none"
    ? null
    : isOver(finishing.round)
      ? finishing.round.n + 1
      : finishing.round.n;

export const owesFor = (
  child: Finishing | "none",
  starter: TendyId,
  kept: Finishing | "none",
): boolean =>
  child !== "none" &&
  child.starter === starter &&
  !isOver(child.round) &&
  (child.starterRound === null || child.starterRound === roundAhead(kept));

export const unrevived = (state: WorkState): boolean =>
  state.kind === "stoppedByDaemon" && state.revival.kind === "refused";

export const excuses = (
  child: Finishing | "none",
  state: WorkState,
  starter: TendyId,
  kept: Finishing | "none",
): boolean => !unrevived(state) && owesFor(child, starter, kept);

const owingOf = (finishing: Finishing | "none"): RosterEntry["owing"] =>
  finishing === "none" || finishing.round.state === "closed"
    ? "nothing"
    : finishing.round.state;

type Missed = { readonly stall: Stall; readonly told: boolean };

const stalled = (round: Round, of: Obligated | null): Missed | null => {
  if (round.state !== "missed" || round.miss === null) return null;
  const { told, ...miss } = round.miss;
  return { stall: { ...miss, cause: round.cause, of }, told };
};

const missedIn = (finishing: Finishing | "none"): Missed | null => {
  if (finishing === "none") return null;
  const stalls = [
    stalled(finishing.round, null),
    ...finishing.obligations.map((one) =>
      stalled(one.round, { toolkit: one.toolkit, key: one.key }),
    ),
  ];
  return stalls.find((one) => one !== null) ?? null;
};

const stallOf = (finishing: Finishing | "none"): Stall | null =>
  missedIn(finishing)?.stall ?? null;

// Whether the stall that shows was told to the Tendy that started its holder: one never told stays the person's.
export const stallTold = (finishing: Finishing | "none"): boolean =>
  missedIn(finishing)?.told ?? false;

export const settledRoundOf = (finishing: Finishing, of: Obligated): number =>
  finishing.settledRounds.find((one) => sameObligation(one, of))?.n ?? 0;

export const resultReminderKey = (tendy: TendyId, round: number): string =>
  `finishing/${tendy}/${round}/reminder`;

export const reminderRound = (
  tendy: TendyId,
  key: string | null,
): number | null => {
  if (key === null) return null;
  const round = Number(key.split("/")[2]);
  return Number.isSafeInteger(round) && key === resultReminderKey(tendy, round)
    ? round
    : null;
};

export const LEAVE_RESULT = "garden.leaveResult";

const OWED_AT_MOST = 60;

// A toolkit's obligation is named by the words it gave assign, up to their first colon: its key is the toolkit's own and never shown.
export const obligationLead = (words: string): string => {
  const lead = (words.split("\n")[0] ?? "").split(":")[0]!.trim();
  return lead.length <= OWED_AT_MOST
    ? lead
    : `${lead.slice(0, OWED_AT_MOST - 1).trimEnd()}…`;
};

export const owedWords = (finishing: Finishing, { of }: Stall): string =>
  of === null
    ? ITS_RESULT
    : obligationLead(
        finishing.obligations.find((one) => sameObligation(one, of))?.words ??
          `work ${of.toolkit} gave it`,
      );

export const finishedOf = (
  finishing: Finishing | "none",
): Pick<RosterEntry, "owing" | "generation" | "stall"> => ({
  owing: owingOf(finishing),
  generation: finishing === "none" ? 0 : finishing.round.n,
  stall: stallOf(finishing),
});

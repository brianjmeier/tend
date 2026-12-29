import {
  decodeWith,
  flag,
  isRecord,
  json,
  list,
  nullable,
  struct,
  text,
  whole,
  words,
  type Decoder,
  type Json,
  type Tend,
} from "tend";

import { MERGE_METHODS, type MergeMethod } from "../github/facts";
import type { PrRef, Refused } from "./reads";

import { untilOf, untilWords } from "./until";

export type Progress = {
  readonly by: string;
  readonly comment: number;
  readonly seed: number;
  readonly edits: number;
  readonly lines: readonly string[];
};

export type Block =
  | { readonly kind: "pr"; readonly pr: number }
  | { readonly kind: "ticket"; readonly ticket: string }
  | { readonly kind: "check"; readonly check: string }
  | { readonly kind: "approvals"; readonly count: number }
  | { readonly kind: "review"; readonly login: string }
  | { readonly kind: "until"; readonly at: number };

export const REASON_KINDS = ["hand", "earlier"] as const;

export type ReasonKind = (typeof REASON_KINDS)[number];

export type Reason = {
  readonly kind: ReasonKind;
  readonly by: string;
  readonly at: number;
};

export type Reasons = readonly [Reason, ...Reason[]];

export type SetBlock = {
  /** Display only. A rename cannot change what we wait for or how to lift it. */
  readonly title?: string;
  readonly block: Block;
  readonly by: string;
  readonly at: number;
  readonly reasons: Reasons;
};

export const setOf = (block: Block, reasons: Reasons): SetBlock => ({
  block,
  by: reasons[0].by,
  at: Math.min(...reasons.map((one) => one.at)),
  reasons,
});

export const WRITES = [
  "dequeue",
  "draft",
  "ready",
  "autoMergeOff",
  "autoMergeOn",
] as const;

export type Write = (typeof WRITES)[number];

export type AnsweredNo = {
  readonly write: Write;
  readonly head: string;
  readonly why: string;
};

export type Blocked = {
  readonly blocks: readonly SetBlock[];
  readonly unmet: readonly Block[];
  readonly judgedAt: string | null;
  readonly drafted: boolean;
  readonly requeue: boolean;
  readonly requeueMethod: MergeMethod | null;
  readonly merged: readonly number[];
  readonly noted: string | null;
  readonly answeredNo: readonly AnsweredNo[];
};

export const FINDING_VERDICTS = [
  "needs-change",
  "needs-answer",
  "nothing",
] as const;

export type FindingVerdict = (typeof FINDING_VERDICTS)[number];

export type Judged = {
  readonly finding: string;
  readonly read: string;
  readonly verdict: FindingVerdict;
  readonly why: string;
  readonly to: string;
  readonly by: string;
  readonly at: number;
};

export type Wait = {
  readonly finding: string;
  readonly head: string;
  readonly owedAt: number;
  readonly why: string | null;
};

export type Left = { readonly why: string; readonly owes: string | null };

export type Fixers = { readonly owing: string; readonly count: number };

export type Tending = {
  readonly pull: PrRef;
  readonly garden: string;
  readonly tendy: string | null;
  readonly was: string | null;
  readonly watching: boolean;
  readonly left: Left | null;
  readonly fixers: Fixers | null;
  readonly branch: string | null;
  readonly fork: boolean | null;
};

/** A hold a version before agreements kept as a block. It is stored back as it was, so that version still reads the record. */
export type Carried = {
  /** Who was to clear it, the person or one Tendy, or null for a proof, which whoever works on the change shows. */
  readonly doer: string | null;
  readonly what: string;
  readonly reasons: Reasons;
  readonly kept: Json;
  /** What that version kept as shown for it, and the heads it was shown at. */
  readonly proofs: readonly Json[];
  readonly shownAt: readonly string[];
};

export type PrRecord = {
  readonly carried: readonly Carried[];
  readonly progress: readonly Progress[];
  readonly blocked: Blocked | null;
  readonly nudged: string | null;
  readonly nudgeRefused: string | null;
  readonly verdicts: readonly Judged[];
  readonly waits: readonly Wait[];
  readonly tending: Tending | null;
};

export const EMPTY: PrRecord = {
  carried: [],
  progress: [],
  blocked: null,
  nudged: null,
  nudgeRefused: null,
  verdicts: [],
  waits: [],
  tending: null,
};

export const NOT_BLOCKED: Blocked = {
  blocks: [],
  unmet: [],
  judgedAt: null,
  drafted: false,
  requeue: false,
  requeueMethod: null,
  merged: [],
  noted: null,
  answeredNo: [],
};

export const RECORD_PREFIX = "pr:";

const KEY = /^pr:([^/]+)\/([^#]+)#(\d+)$/;

export const refOfKey = (key: string): PrRef | null => {
  const found = KEY.exec(key);
  return found === null
    ? null
    : { owner: found[1]!, repo: found[2]!, number: Number(found[3]) };
};

export const keyOf = (ref: PrRef): string =>
  `${RECORD_PREFIX}${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}#${ref.number}`;

export const prRef: Decoder<PrRef> = struct<PrRef>({
  owner: text,
  repo: text,
  number: whole,
});

export const same = (one: PrRef, other: PrRef): boolean =>
  keyOf(one) === keyOf(other);

export const sameRepository = (one: PrRef, other: PrRef): boolean =>
  one.owner.toLowerCase() === other.owner.toLowerCase() &&
  one.repo.toLowerCase() === other.repo.toLowerCase();

export const prBlock = (from: PrRef): Block => ({
  kind: "pr",
  pr: from.number,
});

const BLOCK: { readonly [K in Block["kind"]]: Decoder<Block> } = {
  pr: struct<Extract<Block, { readonly kind: "pr" }>>({
    kind: words(["pr"]),
    pr: whole,
  }),
  ticket: struct<Extract<Block, { readonly kind: "ticket" }>>({
    kind: words(["ticket"]),
    ticket: text,
  }),
  check: struct<Extract<Block, { readonly kind: "check" }>>({
    kind: words(["check"]),
    check: text,
  }),
  approvals: struct<Extract<Block, { readonly kind: "approvals" }>>({
    kind: words(["approvals"]),
    count: whole,
  }),
  review: struct<Extract<Block, { readonly kind: "review" }>>({
    kind: words(["review"]),
    login: text,
  }),
  until: struct<Extract<Block, { readonly kind: "until" }>>({
    kind: words(["until"]),
    at: whole,
  }),
};

const block: Decoder<Block> = {
  decode: (value, where, refuse) => {
    const tagged = isRecord(value) ? value.kind : undefined;
    if (typeof tagged !== "string" || !Object.hasOwn(BLOCK, tagged))
      return refuse(`${where}.kind is not a block this version knows`);
    return BLOCK[tagged as Block["kind"]].decode(value, where, refuse);
  },
};

const reasonNow = struct<Reason>({
  kind: words<ReasonKind>(REASON_KINDS),
  by: text,
  at: whole,
});

const isArrow = (reason: unknown): boolean =>
  isRecord(reason) && reason.kind === "train";

// Versions before 0.1.0 told a wait an arrow of a merge train set apart, with steps nothing ran. It is a wait as any other.
export const reasonOf: Decoder<Reason> = {
  decode: (value, where, refuse) =>
    reasonNow.decode(
      isRecord(value) && isArrow(value)
        ? { kind: "hand", by: value.by, at: value.at }
        : value,
      where,
      refuse,
    ),
};

const listedReasons = list(reasonOf);

const isPersons = (reason: unknown): boolean =>
  isRecord(reason) && reason.by === "person";

// An arrow beside another reason adds nothing to it, but where the person drew it, only they lift that wait.
const withoutArrows = (value: unknown): unknown => {
  if (!Array.isArray(value)) return value;
  const others = value.filter((one) => !isArrow(one));
  return others.length === 0
    ? value
    : value.filter(
        (one) => !isArrow(one) || (isPersons(one) && !others.some(isPersons)),
      );
};

const reasons: Decoder<Reasons> = {
  decode: (value, where, refuse) => {
    const [first, ...more] = listedReasons.decode(
      withoutArrows(value),
      where,
      refuse,
    );
    return first === undefined
      ? refuse(`${where} names no reason the wait stands for`)
      : [first, ...more];
  },
};

type StoredSet = { readonly block: Block; readonly reasons: Reasons };

const storedSet = struct<StoredSet>({ block, reasons });

const BRANCH_REASONS: readonly unknown[] = ["set", "drawn", "both"];

const kindNow = (reason: unknown): ReasonKind | null => {
  if (reason === undefined) return "earlier";
  return BRANCH_REASONS.includes(reason) ? "hand" : null;
};

const withReasons = (value: unknown): unknown => {
  if (!isRecord(value)) return value;
  if ("reasons" in value) return { block: value.block, reasons: value.reasons };
  const kind = kindNow(value.reason);
  return kind === null
    ? value
    : {
        block: value.block,
        reasons: [{ kind, by: value.by, at: value.at }],
      };
};

const setBlock: Decoder<SetBlock> = {
  decode: (value, where, refuse) => {
    const read = storedSet.decode(withReasons(value), where, refuse);
    const set = setOf(read.block, read.reasons);
    return isRecord(value) && typeof value.title === "string"
      ? { ...set, title: value.title }
      : set;
  },
};

const blockedWhole: Decoder<Blocked> = struct<Blocked>({
  blocks: list(setBlock),
  unmet: list(block),
  judgedAt: nullable(text),
  drafted: flag,
  requeue: flag,
  requeueMethod: nullable(words<MergeMethod>(MERGE_METHODS)),
  merged: list(whole),
  noted: nullable(text),
  answeredNo: list(
    struct<AnsweredNo>({ write: words<Write>(WRITES), head: text, why: text }),
  ),
});

const BLOCKED_ADDED: Pick<Blocked, "requeueMethod" | "answeredNo"> = {
  requeueMethod: null,
  answeredNo: [],
};

const blocked: Decoder<Blocked> = {
  decode: (value, where, refuse) =>
    blockedWhole.decode(
      isRecord(value) ? { ...BLOCKED_ADDED, ...value } : value,
      where,
      refuse,
    ),
};

const record: Decoder<PrRecord> = struct<PrRecord>({
  carried: list(
    struct<Carried>({
      doer: nullable(text),
      what: text,
      reasons,
      kept: json,
      proofs: list(json),
      shownAt: list(text),
    }),
  ),
  progress: list(
    struct<Progress>({
      by: text,
      comment: whole,
      seed: whole,
      edits: whole,
      lines: list(text),
    }),
  ),
  blocked: nullable(blocked),
  nudged: nullable(text),
  nudgeRefused: nullable(text),
  verdicts: list(
    struct<Judged>({
      finding: text,
      read: text,
      verdict: words(FINDING_VERDICTS),
      why: text,
      to: text,
      by: text,
      at: whole,
    }),
  ),
  waits: list(
    struct<Wait>({
      finding: text,
      head: text,
      owedAt: whole,
      why: nullable(text),
    }),
  ),
  tending: nullable(
    struct<Tending>({
      pull: struct<PrRef>({ owner: text, repo: text, number: whole }),
      garden: text,
      tendy: nullable(text),
      was: nullable(text),
      watching: flag,
      left: nullable(struct<Left>({ why: text, owes: nullable(text) })),
      fixers: nullable(struct<Fixers>({ owing: text, count: whole })),
      branch: nullable(text),
      fork: nullable(flag),
    }),
  ),
});

export type Kept =
  { readonly kind: "kept"; readonly record: PrRecord } | Refused;

const unreadable = (key: string, why: string): Refused => ({
  kind: "refused",
  missingPull: false,
  refusing: "invalid",
  why: `what pr keeps under ${key} does not read as this version's record (${why}), so it is left as it is: a newer pr wrote it, or it was changed by hand`,
});

const ADDED_SINCE_FIRST: Pick<PrRecord, "nudgeRefused" | "verdicts" | "waits"> =
  { nudgeRefused: null, verdicts: [], waits: [] };

const TENDING_ADDED: Pick<
  Tending,
  "left" | "fixers" | "branch" | "watching" | "fork"
> = {
  watching: true,
  left: null,
  fixers: null,
  branch: null,
  fork: null,
};

type Fields = { readonly [key: string]: Json };

const isObject = (value: Json | undefined): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const withTendingFields = (value: Fields): Json =>
  isObject(value.tending)
    ? { ...value, tending: { ...TENDING_ADDED, ...value.tending } }
    : value;

const readingWords = (value: Json): boolean =>
  isObject(value) && typeof value.read === "string";

const withWaitWhy = (value: Json): Json =>
  isObject(value) ? { why: null, ...value } : value;

const withReadKeyed = (value: Fields): Fields => ({
  ...value,
  verdicts: Array.isArray(value.verdicts)
    ? value.verdicts.filter(readingWords)
    : (value.verdicts ?? null),
  waits: Array.isArray(value.waits)
    ? value.waits.map(withWaitWhy)
    : (value.waits ?? null),
});

const withoutGone = ({ bar: _bar, claim: _claim, ...value }: Fields): Fields =>
  value;

const withTending = ({ holding, ...value }: Fields): Fields =>
  "tending" in value ? value : { ...value, tending: holding ?? null };

export const RELEASE_THE_HOLD = "release the Draft press hold";

const ruleBlock = (rule: Json): Json => {
  if (!isObject(rule)) return rule;
  if (rule.kind === "after") return { kind: "pr", pr: rule.pr ?? null };
  if (rule.kind === "note")
    return { kind: "action", doer: "person", what: rule.text ?? null };
  return rule;
};

const setRuleBlock = (set: Json): Json =>
  isObject(set)
    ? {
        block: ruleBlock(set.rule ?? null),
        by: set.by ?? null,
        at: set.at ?? null,
      }
    : set;

const gateBlock = (gate: Json): Json =>
  isObject(gate)
    ? {
        block: { kind: "check", check: gate.check ?? null },
        by: gate.by ?? null,
        at: gate.at ?? null,
      }
    : gate;

const heldBlock = (held: Json | undefined): readonly Json[] =>
  typeof held === "number"
    ? [
        {
          block: { kind: "action", doer: "person", what: RELEASE_THE_HOLD },
          by: "person",
          at: held,
        },
      ]
    : [];

const listOf = (value: Json | undefined): readonly Json[] =>
  Array.isArray(value) ? value : [];

const isMergedPr = (set: Json, merged: readonly Json[]): boolean =>
  isObject(set) &&
  isObject(set.block) &&
  set.block.kind === "pr" &&
  merged.includes(set.block.pr ?? null);

const withoutRules = ({ rules: _rules, ...rest }: Fields): Fields => rest;

const blockedFrom = (
  rules: Json | undefined,
  gates: Json | undefined,
  held: Json | undefined,
): Json => {
  const book = isObject(rules) ? rules : null;
  const blocks = [
    ...listOf(book?.rules).map(setRuleBlock),
    ...listOf(gates).map(gateBlock),
    ...heldBlock(held),
  ];
  if (book === null && blocks.length === 0) return null;
  const base: Fields = book === null ? NOT_BLOCKED : withoutRules(book);
  const merged = listOf(base.merged);
  const unmet = blocks
    .filter((set) => !isMergedPr(set, merged))
    .map((set) => (isObject(set) ? (set.block ?? null) : set));
  return { ...base, blocks, unmet, judgedAt: null };
};

const withBlocked = ({ rules, gates, held, ...value }: Fields): Fields =>
  "blocked" in value
    ? value
    : { ...value, blocked: blockedFrom(rules, gates, held) };

const CARRIED_PROOFS: Readonly<Record<string, string>> = {
  preview: "a preview round",
  testRecord: "a test record",
};

type CarriedAs = Pick<Carried, "doer" | "what">;

const carriedAs = (block: Json | undefined): CarriedAs | null => {
  if (!isObject(block) || typeof block.kind !== "string") return null;
  if (Object.hasOwn(CARRIED_PROOFS, block.kind))
    return { doer: null, what: CARRIED_PROOFS[block.kind]! };
  return block.kind === "action" &&
    typeof block.doer === "string" &&
    typeof block.what === "string"
    ? { doer: block.doer, what: block.what }
    : null;
};

// Versions before this one know no wait that ends at a time, so it is stored as something for the person to clear, in words that read back.
const timed = (block: Json): Json => {
  if (!isObject(block) || block.kind !== "action") return block;
  const at = typeof block.what === "string" ? untilOf(block.what) : null;
  return at === null ? block : { kind: "until", at };
};

const timedStored = (one: Block): Json =>
  one.kind === "until"
    ? {
        kind: "action",
        doer: "person",
        what: untilWords(one.at),
        startedBy: null,
      }
    : { ...one };

const withTimed = (set: Json): Json =>
  isObject(set) ? { ...set, block: timed(set.block ?? null) } : set;

const carriedSet = (set: Json): CarriedAs | null =>
  isObject(set) ? carriedAs(set.block) : null;

const blockOf = (kept: Json): Json =>
  isObject(kept) ? (kept.block ?? null) : null;

const kindOf = (set: Json): Json => {
  const block = blockOf(set);
  return isObject(block) ? (block.kind ?? null) : null;
};

const reasonsKept = (set: Json): Json => {
  const read = withReasons(set) as Json;
  return isObject(read) ? (read.reasons ?? null) : null;
};

const withCarried = (value: Fields): Fields => {
  const book = value.blocked;
  if (!isObject(book)) return { ...value, carried: [] };
  const { proofs, ...rest } = book;
  const sets = listOf(book.blocks).map(withTimed);
  const unmet = listOf(book.unmet).map(timed);
  return {
    ...value,
    carried: sets.flatMap((kept) => {
      const as = carriedSet(kept);
      if (as === null) return [];
      const shown = listOf(proofs).filter(
        (one) => isObject(one) && one.kind === kindOf(kept),
      );
      return [
        {
          ...as,
          reasons: reasonsKept(kept),
          kept,
          proofs: shown,
          shownAt: shown.flatMap((one) =>
            isObject(one) && typeof one.head === "string" ? [one.head] : [],
          ),
        },
      ];
    }),
    blocked: {
      ...rest,
      blocks: sets.filter((set) => carriedSet(set) === null),
      unmet: unmet.filter((one) => carriedAs(one) === null),
    },
  };
};

const withAddedFields = (value: Json): Json =>
  isObject(value)
    ? withTendingFields(
        withTending(
          withCarried(
            withBlocked(
              withReadKeyed(withoutGone({ ...ADDED_SINCE_FIRST, ...value })),
            ),
          ),
        ),
      )
    : value;

export const decodeRecord = (key: string, value: Json | null): Kept => {
  if (value === null) return { kind: "kept", record: EMPTY };
  const read = decodeWith(record, withAddedFields(value));
  return read.kind === "decoded"
    ? { kind: "kept", record: read.value }
    : unreadable(key, read.why);
};

export const readRecord = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
): Promise<Kept> => decodeRecord(keyOf(ref), await tend.store.get(keyOf(ref)));

const isEmpty = (kept: PrRecord): boolean =>
  kept.carried.length === 0 &&
  kept.progress.length === 0 &&
  kept.blocked === null &&
  kept.nudged === null &&
  kept.nudgeRefused === null &&
  kept.verdicts.length === 0 &&
  kept.waits.length === 0 &&
  kept.tending === null;

// Written as the versions before agreements wrote it, so one of them that runs again after an update still reads it.
const blockedStored = ({ blocked: book, carried }: PrRecord): Json => {
  if (book === null && carried.length === 0) return null;
  const kept = carried.map((one) => one.kept);
  const { blocks, unmet, ...rest } = book ?? NOT_BLOCKED;
  return {
    ...rest,
    blocks: [
      ...blocks.map((set) => ({ ...set, block: timedStored(set.block) })),
      ...kept,
    ],
    unmet: [...unmet.map(timedStored), ...kept.map(blockOf)],
    proofs: carried.flatMap((one) => one.proofs),
  } as unknown as Json;
};

export const storedRecord = (record: PrRecord): Json | null => {
  if (isEmpty(record)) return null;
  const { carried: _carried, ...rest } = record;
  return {
    ...rest,
    // The versions before 0.1.0 read no record without it.
    claim: null,
    blocked: blockedStored(record),
  } as unknown as Json;
};

export type Changed<T> =
  | { readonly kind: "changed"; readonly record: PrRecord; readonly value: T }
  | Refused;

export const changeAt = async <T>(
  tend: Pick<Tend, "store">,
  key: string,
  move: (kept: PrRecord) => { readonly record: PrRecord; readonly value: T },
): Promise<Changed<T>> => {
  const outcome: { changed: Changed<T> | null } = { changed: null };
  const written = await tend.store.update(key, (now) => {
    const read = decodeRecord(key, now);
    if (read.kind === "refused") {
      outcome.changed = read;
      return now;
    }
    const moved = move(read.record);
    outcome.changed = {
      kind: "changed",
      record: moved.record,
      value: moved.value,
    };
    return storedRecord(moved.record);
  });
  if (written.kind === "closed")
    return {
      kind: "refused",
      missingPull: false,
      refusing: "unreachable",
      why: `the call ended before pr could keep ${key}; nothing was kept`,
    };
  return (
    outcome.changed ?? {
      kind: "refused",
      missingPull: false,
      refusing: "unreachable",
      why: `the store did not change ${key}`,
    }
  );
};

export const change = <T>(
  tend: Pick<Tend, "store">,
  ref: PrRef,
  move: (kept: PrRecord) => { readonly record: PrRecord; readonly value: T },
): Promise<Changed<T>> => changeAt(tend, keyOf(ref), move);

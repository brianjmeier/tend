import { decodeWith, flag, list, nullable, struct, text, whole, words, type Decoder, type Json, type Tend } from "tend"

import { MERGE_METHODS, type MergeMethod } from "../github/facts"
import type { PrRef, Refused } from "./reads"

export type Claim = { readonly tendy: string; readonly until: number }

export type Progress = { readonly by: string; readonly comment: number; readonly seed: number; readonly edits: number; readonly lines: readonly string[] }

export type Rule =
  | { readonly kind: "after"; readonly pr: number }
  | { readonly kind: "preview" }
  | { readonly kind: "testRecord" }
  | { readonly kind: "approvals"; readonly count: number }
  | { readonly kind: "note"; readonly text: string }

export type SetRule = { readonly rule: Rule; readonly by: string; readonly at: number }

export type ProofKind = "preview" | "testRecord"

export type Proof = { readonly kind: ProofKind; readonly head: string; readonly link: string; readonly by: string; readonly at: number }

export const WRITES = ["draft", "ready", "autoMergeOff", "autoMergeOn"] as const

export type Write = (typeof WRITES)[number]

export type AnsweredNo = { readonly write: Write; readonly head: string; readonly why: string }

export type Rules = {
  readonly rules: readonly SetRule[]
  readonly proofs: readonly Proof[]
  readonly unmet: readonly string[]
  readonly judgedAt: string | null
  readonly drafted: boolean
  readonly requeue: boolean
  readonly requeueMethod: MergeMethod | null
  readonly merged: readonly number[]
  readonly noted: string | null
  readonly answeredNo: readonly AnsweredNo[]
}

export type NamedGate = { readonly name: string; readonly check: string; readonly by: string; readonly at: number }

export const FINDING_VERDICTS = ["needs-change", "needs-answer", "nothing"] as const

export type FindingVerdict = (typeof FINDING_VERDICTS)[number]

export type Judged = { readonly finding: string; readonly read: string; readonly verdict: FindingVerdict; readonly why: string; readonly to: string; readonly by: string; readonly at: number }

export type Bar = { readonly head: string; readonly title: string }

export type Wait = { readonly finding: string; readonly head: string; readonly owedAt: number; readonly why: string | null }

export type Left = { readonly why: string; readonly owes: string | null }

export type Fixers = { readonly owing: string; readonly count: number }

export type Holding = { readonly pull: PrRef; readonly garden: string; readonly tendy: string | null; readonly was: string | null; readonly left: Left | null; readonly fixers: Fixers | null; readonly branch: string | null }

export type PrRecord = {
  readonly claim: Claim | null
  readonly progress: readonly Progress[]
  readonly rules: Rules | null
  readonly gates: readonly NamedGate[]
  readonly held: number | null
  readonly nudged: string | null
  readonly nudgeRefused: string | null
  readonly verdicts: readonly Judged[]
  readonly bar: Bar | null
  readonly waits: readonly Wait[]
  readonly holding: Holding | null
}

export const EMPTY: PrRecord = { claim: null, progress: [], rules: null, gates: [], held: null, nudged: null, nudgeRefused: null, verdicts: [], bar: null, waits: [], holding: null }

export const NO_RULES: Rules = { rules: [], proofs: [], unmet: [], judgedAt: null, drafted: false, requeue: false, requeueMethod: null, merged: [], noted: null, answeredNo: [] }

export const RECORD_PREFIX = "pr:"

const KEY = /^pr:([^/]+)\/([^#]+)#(\d+)$/

export const refOfKey = (key: string): PrRef | null => {
  const found = KEY.exec(key)
  return found === null ? null : { owner: found[1]!, repo: found[2]!, number: Number(found[3]) }
}

export const keyOf = (ref: PrRef): string => `${RECORD_PREFIX}${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}#${ref.number}`

const RULE: { readonly [K in Rule["kind"]]: Decoder<Rule> } = {
  after: struct<Extract<Rule, { readonly kind: "after" }>>({ kind: words(["after"]), pr: whole }),
  preview: struct<Extract<Rule, { readonly kind: "preview" }>>({ kind: words(["preview"]) }),
  testRecord: struct<Extract<Rule, { readonly kind: "testRecord" }>>({ kind: words(["testRecord"]) }),
  approvals: struct<Extract<Rule, { readonly kind: "approvals" }>>({ kind: words(["approvals"]), count: whole }),
  note: struct<Extract<Rule, { readonly kind: "note" }>>({ kind: words(["note"]), text }),
}

const rule: Decoder<Rule> = {
  decode: (value, where, refuse) => {
    const tagged = typeof value === "object" && value !== null && !Array.isArray(value) ? (value as { readonly kind: unknown }).kind : undefined
    if (typeof tagged !== "string" || !Object.hasOwn(RULE, tagged)) return refuse(`${where}.kind is not a merge rule this version knows`)
    return RULE[tagged as Rule["kind"]].decode(value, where, refuse)
  },
}

const proofKind = words<ProofKind>(["preview", "testRecord"])

const rulesWhole: Decoder<Rules> = struct<Rules>({
  rules: list(struct<SetRule>({ rule, by: text, at: whole })),
  proofs: list(struct<Proof>({ kind: proofKind, head: text, link: text, by: text, at: whole })),
  unmet: list(text),
  judgedAt: nullable(text),
  drafted: flag,
  requeue: flag,
  requeueMethod: nullable(words<MergeMethod>(MERGE_METHODS)),
  merged: list(whole),
  noted: nullable(text),
  answeredNo: list(struct<AnsweredNo>({ write: words<Write>(WRITES), head: text, why: text })),
})

const RULES_ADDED: Pick<Rules, "requeueMethod" | "answeredNo"> = { requeueMethod: null, answeredNo: [] }

const rules: Decoder<Rules> = {
  decode: (value, where, refuse) => rulesWhole.decode(typeof value === "object" && value !== null && !Array.isArray(value) ? { ...RULES_ADDED, ...value } : value, where, refuse),
}

const record: Decoder<PrRecord> = struct<PrRecord>({
  claim: nullable(struct<Claim>({ tendy: text, until: whole })),
  progress: list(struct<Progress>({ by: text, comment: whole, seed: whole, edits: whole, lines: list(text) })),
  rules: nullable(rules),
  gates: list(struct<NamedGate>({ name: text, check: text, by: text, at: whole })),
  held: nullable(whole),
  nudged: nullable(text),
  nudgeRefused: nullable(text),
  verdicts: list(struct<Judged>({ finding: text, read: text, verdict: words(FINDING_VERDICTS), why: text, to: text, by: text, at: whole })),
  bar: nullable(struct<Bar>({ head: text, title: text })),
  waits: list(struct<Wait>({ finding: text, head: text, owedAt: whole, why: nullable(text) })),
  holding: nullable(
    struct<Holding>({
      pull: struct<PrRef>({ owner: text, repo: text, number: whole }),
      garden: text,
      tendy: nullable(text),
      was: nullable(text),
      left: nullable(struct<Left>({ why: text, owes: nullable(text) })),
      fixers: nullable(struct<Fixers>({ owing: text, count: whole })),
      branch: nullable(text),
    }),
  ),
})

export type Kept = { readonly kind: "kept"; readonly record: PrRecord } | Refused

const unreadable = (key: string, why: string): Refused => ({
  kind: "refused",
  refusing: "invalid",
  why: `what pr keeps under ${key} does not read as this version's record (${why}), so it is left as it is: a newer pr wrote it, or it was changed by hand`,
})

const ADDED_SINCE_FIRST: Pick<PrRecord, "nudgeRefused" | "verdicts" | "bar" | "waits" | "holding"> = { nudgeRefused: null, verdicts: [], bar: null, waits: [], holding: null }

const HOLDING_ADDED: Pick<Holding, "left" | "fixers" | "branch"> = { left: null, fixers: null, branch: null }

const isObject = (value: Json | undefined): value is { readonly [key: string]: Json } => typeof value === "object" && value !== null && !Array.isArray(value)

const withHoldingFields = (value: { readonly [key: string]: Json }): Json => (isObject(value.holding) ? { ...value, holding: { ...HOLDING_ADDED, ...value.holding } } : value)

const readingWords = (value: Json): boolean => isObject(value) && typeof value.read === "string"

const withWaitWhy = (value: Json): Json => (isObject(value) ? { why: null, ...value } : value)

const withReadKeyed = (value: { readonly [key: string]: Json }): { readonly [key: string]: Json } => ({
  ...value,
  verdicts: Array.isArray(value.verdicts) ? value.verdicts.filter(readingWords) : (value.verdicts ?? null),
  waits: Array.isArray(value.waits) ? value.waits.map(withWaitWhy) : (value.waits ?? null),
})

const withAddedFields = (value: Json): Json => (isObject(value) ? withHoldingFields(withReadKeyed({ ...ADDED_SINCE_FIRST, ...value })) : value)

export const decodeRecord = (key: string, value: Json | null): Kept => {
  if (value === null) return { kind: "kept", record: EMPTY }
  const read = decodeWith(record, withAddedFields(value))
  return read.kind === "decoded" ? { kind: "kept", record: read.value } : unreadable(key, read.why)
}

export const readRecord = async (tend: Pick<Tend, "store">, ref: PrRef): Promise<Kept> => decodeRecord(keyOf(ref), await tend.store.get(keyOf(ref)))

const isEmpty = (kept: PrRecord): boolean =>
  kept.claim === null && kept.progress.length === 0 && kept.rules === null && kept.gates.length === 0 && kept.held === null && kept.nudged === null && kept.nudgeRefused === null && kept.verdicts.length === 0 && kept.bar === null && kept.waits.length === 0 && kept.holding === null

export type Changed<T> = { readonly kind: "changed"; readonly record: PrRecord; readonly value: T } | Refused

export const changeAt = async <T>(tend: Pick<Tend, "store">, key: string, move: (kept: PrRecord) => { readonly record: PrRecord; readonly value: T }): Promise<Changed<T>> => {
  const outcome: { changed: Changed<T> | null } = { changed: null }
  const written = await tend.store.update(key, (now) => {
    const read = decodeRecord(key, now)
    if (read.kind === "refused") {
      outcome.changed = read
      return now
    }
    const moved = move(read.record)
    outcome.changed = { kind: "changed", record: moved.record, value: moved.value }
    return isEmpty(moved.record) ? null : moved.record
  })
  if (written.kind === "closed") return { kind: "refused", refusing: "unreachable", why: `the call ended before pr could keep ${key}; nothing was kept` }
  return outcome.changed ?? { kind: "refused", refusing: "unreachable", why: `the store did not change ${key}` }
}

export const change = <T>(tend: Pick<Tend, "store">, ref: PrRef, move: (kept: PrRecord) => { readonly record: PrRecord; readonly value: T }): Promise<Changed<T>> => changeAt(tend, keyOf(ref), move)

// north.ts — the norths: one line per scope saying what the day is for, revisioned, its history kept as a fact — each line with the worker whose proposal it was, when it was one; agreeing a line records who approved it, whom to steer and what goes out. Keyed by scope so a reader in that scope finds its own north and nothing else. Imports lib/caller (type), lib/decode and time. No Tend import; nothing here reaches node.

import type { Caller } from "./lib/caller"
import { boundedLine, isRecord, isString, isStringArray, isTimestamp } from "./lib/decode"
import { writtenOf, type Instant } from "./time"

export const SCOPE_KINDS = ["project", "repo", "station"] as const
export type ScopeKind = (typeof SCOPE_KINDS)[number]
export type Scope = { kind: ScopeKind; id: string; name: string }
/** What names a scope: its kind and id. The name is how it is printed. */
export type ScopeRef = Pick<Scope, "kind" | "id">

/** One line the scope agreed; `proposedBy` names the worker's session whose proposal it was, absent for a line Brian wrote himself. */
export type NorthLine = { line: string; at: Instant; proposedBy?: string }
export type North = { scope: Scope; line: string; agreedAt: Instant; revision: number; history: NorthLine[] }

/** What an approval sends: a notice to one steered session that the scope's north moved to this revision. Delivered by the boundary mail, not here. */
export type NorthIntent = { kind: "north"; to: string; scope: Scope; revision: number }
export type NorthApproval = { scope: Scope; revision: number; steer: string[]; approver: Caller; intents: NorthIntent[]; at: Instant }

export type NorthChange = { scope: Scope; line: string; steer: readonly string[]; approver: Caller; at: Instant; proposedBy?: string }
export type Agreed = { norths: North[]; approval: NorthApproval | null }

const LINE_AT_MOST = 200
const STORE = "day.json"

const isSameScope = (scope: ScopeRef) => (north: North): boolean => north.scope.kind === scope.kind && north.scope.id === scope.id

export const northOf = (norths: readonly North[], scope: ScopeRef): North | null => norths.find(isSameScope(scope)) ?? null

const NO_NORTH: North = { scope: { kind: "station", id: "", name: "" }, line: "", agreedAt: 0, revision: 0, history: [] }

const lineAgreed = (change: NorthChange): NorthLine => (change.proposedBy === undefined ? { line: change.line, at: change.at } : { line: change.line, at: change.at, proposedBy: change.proposedBy })

export const agreeNorth = (norths: readonly North[], change: NorthChange): Agreed => {
  if (!boundedLine(change.line, LINE_AT_MOST)) throw new Error(`A north is one line of at most ${LINE_AT_MOST} characters, with nothing around it.`)
  const standing = northOf(norths, change.scope) ?? NO_NORTH
  if (standing.line === change.line) return { norths: [...norths], approval: null }
  const revision = standing.revision + 1
  const agreed: North = { scope: change.scope, line: change.line, agreedAt: change.at, revision, history: [...standing.history, lineAgreed(change)] }
  const isNew = standing === NO_NORTH
  const next = isNew ? [...norths, agreed] : norths.map((north) => (isSameScope(change.scope)(north) ? agreed : north))
  const steer = [...new Set(change.steer)]
  const intents = steer.map((to): NorthIntent => ({ kind: "north", to, scope: change.scope, revision }))
  return { norths: next, approval: { scope: change.scope, revision, steer, approver: change.approver, intents, at: change.at } }
}

export const encodeNorth = (north: North) => ({
  scope: { ...north.scope },
  line: north.line,
  agreedAt: writtenOf(north.agreedAt),
  revision: north.revision,
  history: north.history.map((entry) => ({ ...entry, at: writtenOf(entry.at) })),
})

export const encodeApproval = (approval: NorthApproval) => ({ ...approval, steer: [...approval.steer], intents: approval.intents.map((intent) => ({ ...intent })), at: writtenOf(approval.at) })

export const isScope = (value: unknown): value is Scope =>
  isRecord(value) && SCOPE_KINDS.includes(value.kind as ScopeKind) && boundedLine(value.id, LINE_AT_MOST) && boundedLine(value.name, LINE_AT_MOST)

const isProposerOrAbsent = (value: unknown): boolean => value === undefined || boundedLine(value, LINE_AT_MOST)

const isWrittenLine = (value: unknown): value is { line: string; at: string; proposedBy?: string } => isRecord(value) && boundedLine(value.line, LINE_AT_MOST) && isTimestamp(value.at) && isProposerOrAbsent(value.proposedBy)

const isRevision = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0

const isWrittenNorth = (value: unknown): value is ReturnType<typeof encodeNorth> =>
  isRecord(value) && isScope(value.scope) && boundedLine(value.line, LINE_AT_MOST) && isTimestamp(value.agreedAt) && isRevision(value.revision) &&
  Array.isArray(value.history) && value.history.every(isWrittenLine) && value.history.length === value.revision

export const decodeNorth = (value: unknown): North => {
  if (!isWrittenNorth(value)) throw new Error(`A north in ${STORE} is not one: a known scope, one line, its revision the length of its history, every time a UTC instant.`)
  return {
    scope: { kind: value.scope.kind, id: value.scope.id, name: value.scope.name },
    line: value.line,
    agreedAt: Date.parse(value.agreedAt),
    revision: value.revision,
    history: value.history.map((entry) => ({ ...(entry.proposedBy === undefined ? {} : { proposedBy: entry.proposedBy }), line: entry.line, at: Date.parse(entry.at) })),
  }
}

const isCaller = (value: unknown): value is Caller => isRecord(value) && (value.kind === "user" || (value.kind === "agent" && isString(value.sessionId)))

const isIntent = (value: unknown): value is NorthIntent => isRecord(value) && value.kind === "north" && isString(value.to) && isScope(value.scope) && isRevision(value.revision)

const isWrittenApproval = (value: unknown): value is ReturnType<typeof encodeApproval> =>
  isRecord(value) && isScope(value.scope) && isRevision(value.revision) && isStringArray(value.steer) && isCaller(value.approver) &&
  Array.isArray(value.intents) && value.intents.every(isIntent) && isTimestamp(value.at)

export const decodeApproval = (value: unknown): NorthApproval => {
  if (!isWrittenApproval(value)) throw new Error(`A north approval in ${STORE} is not one: its scope, revision, steer, approver and intents, stamped with a UTC instant.`)
  return { scope: { ...value.scope }, revision: value.revision, steer: [...value.steer], approver: { ...value.approver }, intents: value.intents.map((intent) => ({ ...intent, scope: { ...intent.scope } })), at: Date.parse(value.at) }
}

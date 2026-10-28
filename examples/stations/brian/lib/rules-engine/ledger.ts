import { evaluateSnapshot, type CheckEvidence, type Rule, type Skip, type SnapshotDecision } from "./rules"
import type { Refusal } from "./table"

export type Mint = { readonly mint: string }
export type ObligationId = string | Mint
export type Obligation = { id: ObligationId; reason: string }
export type Suspended = Refusal<"waits"> & { assignmentIds: readonly string[] }
export type Owed = { owed: readonly Obligation[]; suspended: Suspended | null }
export type ObligationRow<F> = { name: string; when: (facts: F) => boolean; owed: (facts: F) => readonly Obligation[] }
export type Suspension<F> = { name: string; holds: (facts: F) => boolean; reason: (facts: F) => string; skip?: Skip<F> }
export type ObligationPolicy<F, I> = {
  checks: readonly Rule<F, I>[]
  obligations: (facts: F, input: I) => Owed
}

export const minted = (prefix: string): Mint => ({ mint: prefix })
export const mintedIds = (ids: readonly ObligationId[], assignmentId: string): string[] => ids.map((id) => typeof id === "string" ? id : `${id.mint}${assignmentId}`)

export const obligations = <F>(rows: readonly ObligationRow<F>[], unless: readonly Suspension<F>[], assignmentIdsOf: (facts: F) => readonly string[]) => (facts: F): Owed => {
  const suspension = unless.find((entry) => !(entry.skip !== undefined && entry.skip.when(facts)) && !entry.holds(facts))
  if (suspension !== undefined) return { owed: [], suspended: { name: suspension.name, hold: "waits", reason: suspension.reason(facts), assignmentIds: assignmentIdsOf(facts) } }
  return { owed: rows.filter((row) => row.when(facts)).flatMap((row) => [...row.owed(facts)]), suspended: null }
}
export type Location = { route: string; scope: string }
export type Assignment = {
  readonly id: string
  readonly route: string
  readonly generation: number
  readonly scope: string
  readonly ids: readonly string[]
  readonly status: "assigned" | "completed" | "abandoned"
  readonly completionScope: string | null
  readonly abandonedFor: Abandonment | null
}
export type Abandonment = "given-up" | "closed"
export type Receipt = { readonly route: string; readonly generation: number; readonly scope: string; readonly id: string; readonly assignmentId: string }
export type Ledger = {
  readonly version: 1
  readonly nextAssignment: number
  readonly generations: Readonly<Record<string, number>>
  readonly assignments: readonly Assignment[]
  readonly receipts: readonly Receipt[]
}
export type Standing = { id: ObligationId; reason: string; assignmentIds: string[] }
export type ObligationEvaluation = {
  route: string
  scope: string
  generation: number
  decision: SnapshotDecision | { kind: "idle" }
  checks: CheckEvidence[]
  outstanding: Standing[]
  assigned: Standing[]
  satisfied: Standing[]
  suspended: Suspended | null
}

export const emptyLedger = (): Ledger => ({ version: 1, nextAssignment: 1, generations: {}, assignments: [], receipts: [] })

export const generationOf = (state: Ledger, route: string): number => Object.hasOwn(state.generations, route) ? state.generations[route]! : 0

export type OnRoute = { readonly assignments: readonly Assignment[]; readonly receipts: readonly Receipt[] }
const groupings = new WeakMap<readonly { readonly route: string }[], ReadonlyMap<string, readonly { readonly route: string }[]>>()
const groupedByRoute = <T extends { readonly route: string }>(entries: readonly T[]): ReadonlyMap<string, readonly T[]> => {
  const cached = groupings.get(entries)
  if (cached !== undefined) return cached as ReadonlyMap<string, readonly T[]>
  const groups = new Map<string, T[]>()
  for (const entry of entries) {
    const group = groups.get(entry.route)
    if (group === undefined) groups.set(entry.route, [entry])
    else group.push(entry)
  }
  groupings.set(entries, groups)
  return groups
}
export const onRoute = (state: Ledger, route: string): OnRoute => ({
  assignments: groupedByRoute(state.assignments).get(route) ?? [],
  receipts: groupedByRoute(state.receipts).get(route) ?? [],
})
const requireId = (value: string) => { if (value.length === 0) throw new Error("An identity must not be empty") }

type Placed = { bucket: "outstanding" | "assigned" | "satisfied"; standing: Standing }
const keyOf = (id: ObligationId): string => typeof id === "string" ? id : id.mint

const placedOf = (obligation: Obligation, receipts: readonly Receipt[], assignments: readonly Assignment[]): Placed => {
  const { id, reason } = obligation
  if (typeof id !== "string") {
    const running = assignments.flatMap((entry) => entry.ids.filter((owned) => owned.startsWith(id.mint)).map((owned) => ({ owned, assignmentId: entry.id })))
    if (running.length === 0) return { bucket: "outstanding", standing: { id, reason, assignmentIds: [] } }
    return { bucket: "assigned", standing: { id: running[0]!.owned, reason, assignmentIds: running.map((entry) => entry.assignmentId) } }
  }
  const credits = receipts.filter((entry) => entry.id === id).map((entry) => entry.assignmentId)
  if (credits.length > 0) return { bucket: "satisfied", standing: { id, reason, assignmentIds: credits } }
  const running = assignments.filter((entry) => entry.ids.includes(id)).map((entry) => entry.id)
  return { bucket: running.length > 0 ? "assigned" : "outstanding", standing: { id, reason, assignmentIds: running } }
}

export const evaluateObligations = <F, I>(policy: ObligationPolicy<F, I>, facts: F, input: I, state: Ledger, at: Location): ObligationEvaluation => {
  const { checks, decision } = evaluateSnapshot(policy.checks, facts, input)
  const generation = generationOf(state, at.route)
  const here = onRoute(state, at.route)
  const receipts = here.receipts.filter((entry) => entry.generation === generation && entry.scope === at.scope)
  const assignments = here.assignments.filter((entry) => entry.generation === generation && entry.scope === at.scope && entry.status === "assigned")
  const buckets: Record<Placed["bucket"], Standing[]> = { outstanding: [], assigned: [], satisfied: [] }
  const seen = new Set<string>()
  const { owed, suspended } = policy.obligations(facts, input)
  for (const obligation of owed) {
    const key = keyOf(obligation.id)
    requireId(key)
    if (seen.has(key)) throw new Error(`Duplicate obligation: ${key}`)
    seen.add(key)
    const { bucket, standing } = placedOf(obligation, receipts, assignments)
    buckets[bucket].push(standing)
  }
  return {
    route: at.route, scope: at.scope, generation,
    decision: decision.kind === "start" && buckets.outstanding.length === 0 ? { kind: "idle" } : decision,
    checks, ...buckets, suspended,
  }
}

export const begin = (state: Ledger, input: Location & { ids: readonly string[] }): { state: Ledger; assignment: Assignment } => {
  requireId(input.route)
  requireId(input.scope)
  if (input.ids.length === 0 || new Set(input.ids).size !== input.ids.length) throw new Error("Assignment needs distinct captured identities")
  for (const id of input.ids) requireId(id)
  if (!Number.isSafeInteger(state.nextAssignment) || state.nextAssignment >= Number.MAX_SAFE_INTEGER) throw new Error("Assignment IDs exhausted")
  const generation = generationOf(state, input.route)
  const standing = state.assignments.find((entry) => entry.route === input.route && entry.scope === input.scope && entry.generation === generation && entry.status === "assigned")
  if (standing !== undefined) throw new Error(`Assignment ${standing.id} already stands at ${input.route} for ${input.scope}`)
  const assignment: Assignment = {
    id: String(state.nextAssignment), route: input.route, generation, scope: input.scope,
    ids: [...input.ids], status: "assigned", completionScope: null, abandonedFor: null,
  }
  return { assignment, state: { ...state, nextAssignment: state.nextAssignment + 1, assignments: [...state.assignments, assignment] } }
}

export const complete = (state: Ledger, input: { route: string; assignmentId: string; scope: string }): Ledger => {
  requireId(input.scope)
  const assignment = state.assignments.find((entry) => entry.id === input.assignmentId)
  if (assignment === undefined || assignment.route !== input.route || assignment.generation !== generationOf(state, input.route) || assignment.status !== "assigned") return state
  const completed: Assignment = { ...assignment, status: "completed", completionScope: input.scope }
  return {
    ...state,
    assignments: state.assignments.map((entry) => entry.id === assignment.id ? completed : entry),
    receipts: [...state.receipts, ...assignment.ids.map((id) => ({ route: assignment.route, generation: assignment.generation, scope: input.scope, id, assignmentId: assignment.id }))],
  }
}

export const abandon = (state: Ledger, input: { route: string; assignmentId: string; abandonedFor: Abandonment }): Ledger => {
  const assignment = state.assignments.find((entry) => entry.id === input.assignmentId)
  if (assignment === undefined || assignment.route !== input.route || assignment.status !== "assigned") return state
  const abandoned: Assignment = { ...assignment, status: "abandoned", abandonedFor: input.abandonedFor }
  return { ...state, assignments: state.assignments.map((entry) => entry.id === assignment.id ? abandoned : entry) }
}

export const revive = (state: Ledger, input: { route: string; assignmentId: string }): Ledger => {
  const assignment = state.assignments.find((entry) => entry.id === input.assignmentId)
  if (assignment === undefined || assignment.route !== input.route || assignment.abandonedFor !== "given-up" || assignment.generation !== generationOf(state, input.route)) return state
  if (state.assignments.some((entry) => entry.route === assignment.route && entry.scope === assignment.scope && entry.generation === assignment.generation && entry.status === "assigned")) return state
  const revived: Assignment = { ...assignment, status: "assigned", abandonedFor: null }
  return { ...state, assignments: state.assignments.map((entry) => entry.id === assignment.id ? revived : entry) }
}

export const continueCredit = (state: Ledger, input: { route: string; assignmentId: string; scope: string }): Ledger => {
  requireId(input.scope)
  const assignment = state.assignments.find((entry) => entry.id === input.assignmentId)
  if (assignment === undefined || assignment.route !== input.route || assignment.generation !== generationOf(state, input.route) || assignment.status !== "completed") return state
  if (state.receipts.some((entry) => entry.assignmentId === assignment.id && entry.scope === input.scope)) return state
  return {
    ...state,
    receipts: [...state.receipts, ...assignment.ids.map((id) => ({ route: assignment.route, generation: assignment.generation, scope: input.scope, id, assignmentId: assignment.id }))],
  }
}

export const reopen = (state: Ledger, route: string): Ledger => {
  requireId(route)
  const generation = generationOf(state, route)
  if (generation >= Number.MAX_SAFE_INTEGER) throw new Error("Route generations exhausted")
  return { ...state, generations: { ...state.generations, [route]: generation + 1 } }
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const id = (value: unknown): value is string => typeof value === "string" && value.length > 0
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0
const invalid = (): never => { throw new Error("Invalid rules engine ledger") }
const abandonmentOf = (status: Assignment["status"], recorded: unknown): Abandonment | null => {
  if (status !== "abandoned") return recorded === undefined || recorded === null ? null : invalid()
  if (recorded === undefined || recorded === "closed") return "closed"
  if (recorded === "given-up") return "given-up"
  return invalid()
}

export const decodeLedger = (value: unknown): Ledger => {
  if (!record(value)) throw new Error("Invalid rules engine ledger")
  if (value.version !== 1 || !count(value.nextAssignment) || value.nextAssignment < 1) throw new Error("Invalid rules engine ledger")
  if (!record(value.generations) || !Array.isArray(value.assignments) || !Array.isArray(value.receipts)) throw new Error("Invalid rules engine ledger")
  const generations: Record<string, number> = {}
  for (const [route, generation] of Object.entries(value.generations)) {
    if (!id(route) || !count(generation)) invalid()
    Object.defineProperty(generations, route, { value: generation, writable: true, configurable: true, enumerable: true })
  }
  const assignments: Assignment[] = []
  const known = new Map<string, Assignment>()
  for (const item of value.assignments) {
    if (!record(item) || !id(item.id) || !/^[1-9]\d*$/.test(item.id) || !Number.isSafeInteger(Number(item.id)) || Number(item.id) >= value.nextAssignment || known.has(item.id) || !id(item.route) || !count(item.generation) || !id(item.scope) || !Array.isArray(item.ids) || item.ids.length === 0 || !item.ids.every(id) || new Set(item.ids).size !== item.ids.length || (item.status !== "assigned" && item.status !== "completed" && item.status !== "abandoned") || (item.status === "completed" ? !id(item.completionScope) : item.completionScope !== null) || item.generation > (Object.hasOwn(generations, item.route) ? generations[item.route]! : 0)) invalid()
    const abandonedFor = abandonmentOf(item.status, item.abandonedFor)
    const assignment: Assignment = { id: item.id, route: item.route, generation: item.generation, scope: item.scope, ids: [...item.ids], status: item.status, completionScope: item.completionScope, abandonedFor }
    assignments.push(assignment)
    known.set(assignment.id, assignment)
  }
  const receipts: Receipt[] = []
  const seen = new Set<string>()
  for (const item of value.receipts) {
    if (!record(item) || !id(item.route) || !count(item.generation) || !id(item.scope) || !id(item.id) || !id(item.assignmentId)) invalid()
    const assignment = known.get(item.assignmentId)
    if (assignment === undefined || assignment.status !== "completed" || assignment.route !== item.route || assignment.generation !== item.generation || !assignment.ids.includes(item.id)) invalid()
    const key = JSON.stringify([item.assignmentId, item.scope, item.id])
    if (seen.has(key)) invalid()
    seen.add(key)
    receipts.push({ route: item.route, generation: item.generation, scope: item.scope, id: item.id, assignmentId: item.assignmentId })
  }
  for (const assignment of assignments) {
    if (assignment.status === "completed" && assignment.ids.some((obligation) => !seen.has(JSON.stringify([assignment.id, assignment.completionScope, obligation])))) invalid()
  }
  return { version: 1, nextAssignment: value.nextAssignment, generations, assignments, receipts }
}

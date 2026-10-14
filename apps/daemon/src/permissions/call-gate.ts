import type { AgentPermissions, GatedCall, PermissionCheck, PermissionDecider, PermissionVerdict } from "../../../../packages/tend/src/permissions"
import { withDeadline } from "../runtime/deadline"
import type { Clock } from "../runtime/timers"

export const CHECK_DEADLINE_MS = 45_000
const JOURNAL_SIZE = 500
const MAX_SUBJECT_LENGTH = 500
const MAX_REASON_LENGTH = 2_000
const DEADLINE_MISSED = "The checker did not answer within 45 seconds."
const MALFORMED = "The checker answered neither { allow: true, reason } nor { allow: false, reason }."
const REPEATED = "This exact call was already refused this turn."
const ALLOWED_ONCE = "The person allowed this call once."

export type GateAnswer =
  | { readonly verdict: "allowed"; readonly reason: string }
  | { readonly verdict: "refused"; readonly reason: string; readonly text: string; readonly stopsTurn: boolean }
  | { readonly verdict: "unavailable"; readonly reason: string; readonly text: string }

type CheckVerdict = PermissionVerdict
type CheckDecider = PermissionDecider
export type CheckEntry = PermissionCheck

export type CallGate = {
  covers(door: string): boolean
  judge(call: GatedCall): Promise<GateAnswer>
  turnBegan(sessionId: string): void
  allowOnce(checkId: string): CheckEntry
  checks(filter: { readonly sessionId?: string }): readonly CheckEntry[]
}

export type CallGateOptions = {
  readonly permissions: () => AgentPermissions | undefined
  readonly hosts: (stationId: string) => boolean
  readonly check: (checker: string, call: GatedCall) => Promise<unknown>
  readonly stopTurn: (sessionId: string) => Promise<void>
  readonly clock: Clock
  readonly newId: () => string
}

type Turn = { refused: string[]; labels: string[] }

const clamp = (text: string, length: number): string => text.length <= length ? text : `${text.slice(0, length - 1)}…`
const keyOf = (call: Pick<GatedCall, "door" | "tool" | "subject" | "input">): string => `${call.door}\u0000${call.tool}\u0000${call.subject}\u0000${JSON.stringify(call.input) ?? ""}`
const labelOf = (call: Pick<GatedCall, "tool" | "subject">): string => `${call.tool} ${clamp(call.subject, MAX_SUBJECT_LENGTH)}`

const verdictOf = (answer: unknown): { allow: boolean; reason: string } | null => {
  if (answer === null || typeof answer !== "object" || Array.isArray(answer)) return null
  const { allow, reason } = answer as { allow?: unknown; reason?: unknown }
  if (typeof allow !== "boolean" || typeof reason !== "string" || reason.trim() === "") return null
  return { allow, reason: clamp(reason.trim(), MAX_REASON_LENGTH) }
}

const refusalFooter = (count: number, permissions: AgentPermissions): string =>
  count >= permissions.warnAfter
    ? `WARNING: ${String(count)} refusals this turn. Stop attempting refused calls and ask the person how to proceed. ${String(permissions.stopAfter - count)} more will stop this turn.`
    : `Note: refusal ${String(count)} this turn. Do not retry this call or variants to route around the decision; other unrelated calls are still fine.`

const unavailableText = (call: GatedCall, reason: string): string => [
  "PERMISSION_CHECKER_UNAVAILABLE",
  `Call: ${labelOf(call)}`,
  `Diagnostics: ${reason}`,
  "",
  "This is not a decision about the call: the checker could not answer, so the call was refused. It does not count as a refusal. Tell the person the checker is down instead of retrying variants of this call.",
].join("\n")

export const createCallGate = (options: CallGateOptions): CallGate => {
  const turns = new Map<string, Turn>()
  const passes = new Map<string, Set<string>>()
  const journal: CheckEntry[] = []
  const queues = new Map<string, Promise<unknown>>()

  const turnOf = (sessionId: string): Turn => {
    const standing = turns.get(sessionId)
    if (standing !== undefined) return standing
    const fresh: Turn = { refused: [], labels: [] }
    turns.set(sessionId, fresh)
    return fresh
  }

  const keys = new Map<string, string>()
  const allowed = new Set<string>()

  const record = (call: GatedCall, verdict: CheckVerdict, reason: string, by: CheckDecider): void => {
    const id = options.newId()
    keys.set(id, keyOf(call))
    journal.unshift({
      id,
      at: new Date(options.clock.now()).toISOString(),
      sessionId: call.sessionId,
      caller: { stationId: call.caller.stationId, displayName: call.caller.displayName },
      door: call.door,
      kind: call.kind,
      tool: call.tool,
      subject: clamp(call.subject, MAX_SUBJECT_LENGTH),
      verdict,
      reason,
      by,
    })
    for (const dropped of journal.splice(JOURNAL_SIZE)) {
      keys.delete(dropped.id)
      allowed.delete(dropped.id)
    }
  }

  const refuse = async (call: GatedCall, permissions: AgentPermissions, reason: string, by: CheckDecider): Promise<GateAnswer> => {
    record(call, "refused", reason, by)
    const turn = turnOf(call.sessionId)
    turn.refused.push(keyOf(call))
    turn.labels.push(labelOf(call))
    const count = turn.refused.length
    if (count >= permissions.stopAfter) {
      await options.stopTurn(call.sessionId)
      const list = turn.labels.map((label) => `- ${label}`).join("\n")
      return { verdict: "refused", reason, stopsTurn: true, text: `PERMISSION_BLOCK\n${String(count)} refusals this turn (limit ${String(permissions.stopAfter)}). This turn is stopped. Refused calls:\n${list}\n\nReason for the last: ${reason}` }
    }
    return { verdict: "refused", reason, stopsTurn: false, text: `PERMISSION_DENIED\nCall: ${labelOf(call)}\nReason: ${reason}\n\n${refusalFooter(count, permissions)}` }
  }

  const unavailable = (call: GatedCall, reason: string): GateAnswer => {
    record(call, "unavailable", reason, "checker")
    return { verdict: "unavailable", reason, text: unavailableText(call, reason) }
  }

  const ask = async (call: GatedCall, permissions: AgentPermissions, until: number): Promise<GateAnswer> => {
    const key = keyOf(call)
    const held = passes.get(call.sessionId)
    if (held?.delete(key) === true) {
      record(call, "allowed", ALLOWED_ONCE, "once")
      return { verdict: "allowed", reason: ALLOWED_ONCE }
    }
    if (turnOf(call.sessionId).refused.includes(key)) return refuse(call, permissions, REPEATED, "repeat")
    const remaining = until - options.clock.now()
    if (remaining <= 0) return unavailable(call, DEADLINE_MISSED)
    const missed = new Error(DEADLINE_MISSED)
    let answer: unknown
    try {
      answer = await withDeadline(() => options.check(permissions.checker, call), { ms: remaining, timers: options.clock, expired: () => { throw missed } })
    } catch (error) {
      return unavailable(call, clamp(error instanceof Error ? error.message : String(error), MAX_REASON_LENGTH))
    }
    const verdict = verdictOf(answer)
    if (verdict === null) return unavailable(call, MALFORMED)
    if (!verdict.allow) return refuse(call, permissions, verdict.reason, "checker")
    record(call, "allowed", verdict.reason, "checker")
    return { verdict: "allowed", reason: verdict.reason }
  }

  return {
    covers: (door) => {
      const permissions = options.permissions()
      return permissions !== undefined && permissions.gated.includes(door) && options.hosts(permissions.checker)
    },
    judge: (call) => {
      const permissions = options.permissions()
      if (permissions === undefined) return Promise.resolve(unavailable(call, "This daemon names no checker."))
      const until = options.clock.now() + CHECK_DEADLINE_MS
      const previous = queues.get(call.sessionId) ?? Promise.resolve()
      const judged = previous.then(() => ask(call, permissions, until))
      queues.set(call.sessionId, judged.then(() => undefined, () => undefined))
      return judged
    },
    turnBegan: (sessionId) => { turns.delete(sessionId) },
    allowOnce: (checkId) => {
      const entry = journal.find((candidate) => candidate.id === checkId)
      if (entry === undefined) throw new Error(`No check ${checkId} is held on this daemon.`)
      if (entry.verdict !== "refused") throw new Error("Only a refused call can be allowed once.")
      if (allowed.has(entry.id)) throw new Error("This refused call was already allowed once.")
      allowed.add(entry.id)
      const key = keys.get(entry.id)!
      const held = passes.get(entry.sessionId) ?? new Set<string>()
      held.add(key)
      passes.set(entry.sessionId, held)
      const turn = turns.get(entry.sessionId)
      if (turn !== undefined) turn.refused = turn.refused.filter((refusedKey) => refusedKey !== key)
      return entry
    },
    checks: (filter) => journal.filter((entry) => filter.sessionId === undefined || entry.sessionId === filter.sessionId),
  }
}

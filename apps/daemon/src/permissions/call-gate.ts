import { CHECK_PATIENCE_MS, type AgentPermissions, type GatedCall, type PermissionCheck, type PermissionDecider, type PermissionVerdict } from "../../../../packages/tend/src/permissions"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { armDeadline, withDeadline } from "../runtime/deadline"
import type { Clock } from "../runtime/timers"

export const CHECK_DEADLINE_MS = 45_000
export const LATE_PASS_MS = 180_000
export const LATE_MAIL_WINDOW_MS = 60_000
export const LATE_ANSWER_MAX_CHARS = 16_000
export const LATE_READ_MAX_MS = 120_000
export const STANDING_PER_SESSION = 256
const JOURNAL_SIZE = 500
const MAX_SUBJECT_LENGTH = 500
const MAX_REASON_LENGTH = 2_000
const STILL_DECIDING = "The checker has not answered yet."
const MALFORMED = "The checker answered neither { allow: true, reason }, { allow: false, reason } nor { unjudged: true, reason }."
const RETURN_POLL_MS = 1_000
const REPEATED = "This exact call was already refused this turn."
const ALLOWED_ONCE = "The person allowed this call once."

export type GateAnswer =
  | { readonly verdict: "allowed"; readonly reason: string; readonly standing: boolean }
  | { readonly verdict: "refused"; readonly reason: string; readonly text: string; readonly stopsTurn: boolean }
  | { readonly verdict: "unavailable"; readonly reason: string; readonly text: string }
  | { readonly verdict: "pending"; readonly reason: string; readonly text: string }

type Refusal = Extract<GateAnswer, { verdict: "refused" }>
type CheckVerdict = PermissionVerdict
type CheckDecider = PermissionDecider
export type CheckEntry = PermissionCheck

export type CallGate = {
  covers(door: string): boolean
  judge(call: GatedCall, stop: AbortSignal | null): Promise<GateAnswer>
  turnBegan(sessionId: string): void
  sessionLeft(sessionId: string): void
  allowOnce(checkId: string): CheckEntry
  noteUngated(call: GatedCall, reason: string): void
  checks(filter: { readonly sessionId?: string }): readonly CheckEntry[]
}

export type CallGateOptions = {
  readonly permissions: () => AgentPermissions | undefined
  readonly hosts: (stationId: string) => boolean
  readonly checkerGeneration: (checker: string) => object | undefined
  readonly check: (checker: string, call: GatedCall) => Promise<unknown>
  readonly stopTurn: (sessionId: string) => Promise<void>
  readonly tell: (checker: string, sessionId: string, text: string) => Promise<void>
  readonly report: (message: string, error: unknown) => void
  readonly lateRead: (call: GatedCall) => (() => Promise<unknown>) | null
  readonly checksOff: () => string | null
  readonly clock: Clock
  readonly newId: () => string
}

type Turn = { refused: string[]; labels: string[] }
type Pass = { readonly reason: string; readonly by: CheckDecider; readonly until: number }
type Decision = { readonly kind: "verdict"; readonly allow: boolean; readonly reason: string } | { readonly kind: "unavailable"; readonly reason: string; readonly retryable: boolean }
type Deciding = { turn: Turn; waiter: ((decision: Decision) => void) | null; readonly toldToAgent: boolean }
type LateMail = { readonly texts: (() => Promise<string>)[]; readonly checker: string; readonly timer: unknown }
type Grounds = { readonly policy: string; readonly checker: object | undefined; readonly epoch: object }
type Standing = { readonly policy: string; readonly checker: object | undefined; readonly reasons: Map<string, string> }

const clamp = (text: string, length: number): string => text.length <= length ? text : `${text.slice(0, length - 1)}…`
const keyOf = (call: Pick<GatedCall, "door" | "tool" | "subject" | "input" | "cwd" | "policy" | "via">): string =>
  JSON.stringify([call.door, call.tool, call.subject, call.input ?? null, call.cwd, call.policy, call.via])
const labelOf = (call: Pick<GatedCall, "tool" | "subject">): string => `${call.tool} ${clamp(call.subject, MAX_SUBJECT_LENGTH)}`

const verdictOf = (answer: unknown): Decision | null => {
  if (answer === null || typeof answer !== "object" || Array.isArray(answer)) return null
  const { allow, unjudged, reason } = answer as { allow?: unknown; unjudged?: unknown; reason?: unknown }
  if (typeof reason !== "string" || reason.trim() === "") return null
  const clamped = clamp(reason.trim(), MAX_REASON_LENGTH)
  if (unjudged === true && allow === undefined) return { kind: "unavailable", reason: clamped, retryable: true }
  if (typeof allow !== "boolean" || unjudged !== undefined) return null
  return { kind: "verdict", allow, reason: clamped }
}

const refusalFooter = (count: number, permissions: AgentPermissions): string =>
  count >= permissions.warnAfter
    ? `WARNING: ${String(count)} refusals this turn. Stop attempting refused calls and ask the person how to proceed. ${String(permissions.stopAfter - count)} more will stop this turn.`
    : `Note: refusal ${String(count)} this turn. Do not retry this call or variants to route around the decision; other unrelated calls are still fine.`

const pendingText = (call: GatedCall, read: boolean): string => [
  "PERMISSION_PENDING",
  `Call: ${labelOf(call)}`,
  "",
  read
    ? "The checker is still deciding; if it allows this read you'll get the answer by mail. It is not refused and the checker is not down. Do not make this call again; carry on with other work meanwhile."
    : "The checker has not answered yet, so this call did not run. It is not refused and the checker is not down: Tend will message you the verdict. Carry on with other work meanwhile. If it is allowed, make this exact call again and it runs at once.",
].join("\n")

const answerWords = (answer: unknown): string => {
  const whole = answer === undefined ? "nothing" : JSON.stringify(answer, null, 2) ?? String(answer)
  if (whole.length <= LATE_ANSWER_MAX_CHARS) return whole
  return `${whole.slice(0, LATE_ANSWER_MAX_CHARS)}\n… cut: ${String(whole.length - LATE_ANSWER_MAX_CHARS)} more characters of this answer were left out; make the call again to read it whole.`
}

const lateReadText = (call: GatedCall, answer: unknown): string =>
  `The checker allowed \`${labelOf(call)}\` after your call stopped waiting; here is its answer:\n${answerWords(answer)}`

const lateReadFailedText = (call: GatedCall, error: unknown): string =>
  `The checker allowed \`${labelOf(call)}\` after your call stopped waiting, but running it failed: ${clamp(messageOf(error), MAX_REASON_LENGTH)}`

const lateReadSilentText = (call: GatedCall): string =>
  `The checker allowed \`${labelOf(call)}\` after your call stopped waiting, but it gave no answer within ${String(LATE_READ_MAX_MS / 60_000)} minutes. Make the call again if you still need it.`

const lateMailOf = (texts: readonly string[]): string =>
  texts.length === 1 ? texts[0]! : [`The checker answered ${String(texts.length)} of your calls after they stopped waiting:`, ...texts.map((text, index) => `${String(index + 1)}. ${text}`)].join("\n\n")

const lateAllowedText = (call: GatedCall, reason: string): string =>
  `The checker allowed \`${labelOf(call)}\` after your call stopped waiting: ${reason} Make the same call again within ${String(LATE_PASS_MS / 60_000)} minutes if you still need it; it runs once, at once.`

const backedUpText = (call: GatedCall): string =>
  `The checker's review is backed up: \`${labelOf(call)}\` is still being reviewed and you will be told its verdict. It is not refused and the checker is not down. Carry on with other work meanwhile.`

const HEARD_LATE = "The checker answered after your call stopped waiting; the call did not run. "
const EARLIER_TURN = "It was made in an earlier turn, so it does not count toward this turn's refusals. Do not retry this call or variants to route around the decision."

const decisionOf = (answer: unknown): Decision => verdictOf(answer) ?? { kind: "unavailable", reason: MALFORMED, retryable: false }

const unavailableText = (call: GatedCall, reason: string, retryable: boolean): string => [
  "PERMISSION_CHECKER_UNAVAILABLE",
  `Call: ${labelOf(call)}`,
  `Diagnostics: ${reason}`,
  "",
  retryable
    ? "The checker did not judge this call, so it did not run. This is not a refusal and does not count as one. Make the same call again."
    : "This is not a decision about the call: the checker could not answer, so the call was refused. It does not count as a refusal. Tell the person the checker is down instead of retrying variants of this call.",
].join("\n")

export const createCallGate = (options: CallGateOptions): CallGate => {
  const turns = new Map<string, Turn>()
  const passes = new Map<string, Map<string, Pass>>()
  const decidings = new Map<string, Map<string, Deciding>>()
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
  const standings = new Map<string, Standing>()
  const epochs = new Map<string, object>()

  const forgetStandings = (sessionId: string): void => {
    standings.delete(sessionId)
    epochs.delete(sessionId)
  }

  const groundsOf = (sessionId: string, permissions: AgentPermissions): Grounds => {
    const epoch = epochs.get(sessionId) ?? {}
    epochs.set(sessionId, epoch)
    return { policy: JSON.stringify(permissions), checker: options.checkerGeneration(permissions.checker), epoch }
  }

  const standingReasonOf = (call: GatedCall, grounds: Grounds): string | undefined => {
    const held = standings.get(call.sessionId)
    if (held === undefined) return undefined
    if (held.policy === grounds.policy && held.checker === grounds.checker) return held.reasons.get(keyOf(call))
    standings.delete(call.sessionId)
    return undefined
  }

  const keepStanding = (call: GatedCall, grounds: Grounds, reason: string): void => {
    if (epochs.get(call.sessionId) !== grounds.epoch) return
    const held = standings.get(call.sessionId)
    const kept = held?.policy === grounds.policy && held.checker === grounds.checker ? held : { policy: grounds.policy, checker: grounds.checker, reasons: new Map<string, string>() }
    kept.reasons.set(keyOf(call), reason)
    const [oldest] = kept.reasons.keys()
    if (kept.reasons.size > STANDING_PER_SESSION && oldest !== undefined) kept.reasons.delete(oldest)
    standings.set(call.sessionId, kept)
  }

  const record = (call: GatedCall, verdict: CheckVerdict, reason: string, by: CheckDecider): void => {
    const id = options.newId()
    if (verdict === "refused") forgetStandings(call.sessionId)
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
      via: call.via,
    })
    for (const dropped of journal.splice(JOURNAL_SIZE)) {
      keys.delete(dropped.id)
      allowed.delete(dropped.id)
    }
  }

  const refuse = async (call: GatedCall, key: string, permissions: AgentPermissions, reason: string, by: CheckDecider, heard: "waiting" | "late", turn: Turn): Promise<Refusal> => {
    record(call, "refused", reason, by)
    if (call.via !== null) return { verdict: "refused", reason, stopsTurn: false, text: `PERMISSION_DENIED\nCall: ${labelOf(call)}\nReason: ${reason}` }
    if (turns.get(call.sessionId) !== turn) {
      return { verdict: "refused", reason, stopsTurn: false, text: `PERMISSION_DENIED\nCall: ${labelOf(call)}\nReason: ${reason}\n\n${heard === "late" ? HEARD_LATE : ""}${EARLIER_TURN}` }
    }
    turn.refused.push(key)
    turn.labels.push(labelOf(call))
    const count = turn.refused.length
    if (count >= permissions.stopAfter) {
      await options.stopTurn(call.sessionId)
      const list = turn.labels.map((label) => `- ${label}`).join("\n")
      return { verdict: "refused", reason, stopsTurn: true, text: `PERMISSION_BLOCK\n${String(count)} refusals this turn (limit ${String(permissions.stopAfter)}). This turn is stopped. Refused calls:\n${list}\n\nReason for the last: ${reason}` }
    }
    return { verdict: "refused", reason, stopsTurn: false, text: `PERMISSION_DENIED\nCall: ${labelOf(call)}\nReason: ${reason}\n\n${heard === "late" ? HEARD_LATE : ""}${refusalFooter(count, permissions)}` }
  }

  const unavailable = (call: GatedCall, reason: string, retryable: boolean): GateAnswer => {
    record(call, "unavailable", reason, "checker")
    return { verdict: "unavailable", reason, text: unavailableText(call, reason, retryable) }
  }

  const passOf = (sessionId: string): Map<string, Pass> => {
    const standing = passes.get(sessionId)
    if (standing !== undefined) return standing
    const fresh = new Map<string, Pass>()
    passes.set(sessionId, fresh)
    return fresh
  }

  const tellAgent = async (checker: string, call: GatedCall, text: string): Promise<void> => {
    if (call.via === null) await options.tell(checker, call.sessionId, text)
  }

  const lateMails = new Map<string, LateMail>()

  const isStillDeciding = (sessionId: string): boolean =>
    [...decidings.get(sessionId)?.values() ?? []].some((deciding) => deciding.toldToAgent)

  const sendLate = async (sessionId: string): Promise<void> => {
    const held = lateMails.get(sessionId)
    if (held === undefined) return
    lateMails.delete(sessionId)
    options.clock.clearTimeout(held.timer)
    const texts = await Promise.all(held.texts.map((text) => text()))
    await options.tell(held.checker, sessionId, lateMailOf(texts))
  }

  const sendLateReported = (sessionId: string): void => {
    sendLate(sessionId).catch((error: unknown) => { options.report("[tend] a permission verdict that came after its call stopped waiting could not be told:", error) })
  }

  const tellLate = async (checker: string, call: GatedCall, text: () => Promise<string>): Promise<void> => {
    if (call.via !== null) return
    const held = lateMails.get(call.sessionId) ?? { texts: [], checker, timer: options.clock.setTimeout(() => { sendLateReported(call.sessionId) }, LATE_MAIL_WINDOW_MS) }
    held.texts.push(text)
    lateMails.set(call.sessionId, held)
    if (!isStillDeciding(call.sessionId)) await sendLate(call.sessionId)
  }

  const runLateRead = (call: GatedCall, key: string, reason: string, read: () => Promise<unknown>): Promise<string> => {
    const pass: Pass = { reason, by: "checker", until: options.clock.now() + LATE_PASS_MS }
    passOf(call.sessionId).set(key, pass)
    return withDeadline(
      () => Promise.resolve().then(read).then((answer) => lateReadText(call, answer), (error: unknown) => lateReadFailedText(call, error)),
      { ms: LATE_READ_MAX_MS, timers: options.clock, expired: () => lateReadSilentText(call) },
    )
      .finally(() => { if (passes.get(call.sessionId)?.get(key) === pass) passes.get(call.sessionId)!.delete(key) })
  }

  const settleLate = async (call: GatedCall, key: string, permissions: AgentPermissions, decision: Decision, turn: Turn): Promise<void> => {
    const checker = permissions.checker
    if (decision.kind === "unavailable") {
      record(call, "unavailable", decision.reason, "checker")
      await tellLate(checker, call, async () => unavailableText(call, decision.reason, decision.retryable))
      return
    }
    if (!decision.allow) {
      const refused = await refuse(call, key, permissions, decision.reason, "checker", "late", turn)
      await tellLate(checker, call, async () => refused.text)
      return
    }
    const read = call.via === null ? options.lateRead(call) : null
    if (read !== null) {
      const answered = runLateRead(call, key, decision.reason, read)
      await tellLate(checker, call, () => answered)
      return
    }
    await tellLate(checker, call, async () => {
      passOf(call.sessionId).set(key, { reason: decision.reason, by: "checker", until: options.clock.now() + LATE_PASS_MS })
      return lateAllowedText(call, decision.reason)
    })
  }

  const decidingOf = (call: GatedCall, key: string, permissions: AgentPermissions, turn: Turn): Deciding => {
    const session = decidings.get(call.sessionId) ?? new Map<string, Deciding>()
    decidings.set(call.sessionId, session)
    const standing = session.get(key)
    if (standing !== undefined) {
      standing.turn = turn
      return standing
    }
    const deciding: Deciding = { turn, waiter: null, toldToAgent: call.via === null }
    session.set(key, deciding)
    const isHeld = (): boolean => decidings.get(call.sessionId)?.get(key) === deciding
    const backedUp = armDeadline({ ms: CHECK_PATIENCE_MS, timers: options.clock }, () => {
      if (deciding.waiter !== null || !isHeld()) return
      tellAgent(permissions.checker, call, backedUpText(call))
        .catch((error: unknown) => { options.report("[tend] a permission check whose review is backed up could not be told:", error) })
    })
    const asked = (): Promise<Decision> => Promise.resolve()
      .then(() => options.check(permissions.checker, call))
      .then(decisionOf)
      .catch((error: unknown): Decision => ({ kind: "unavailable", reason: clamp(messageOf(error), MAX_REASON_LENGTH), retryable: false }))
    const checkerBack = async (gone: object | undefined): Promise<boolean> => {
      while (deciding.waiter !== null) {
        const now = options.checkerGeneration(permissions.checker)
        if (now !== undefined && now !== gone) return true
        if (now !== undefined) return false
        await new Promise<void>((resume) => { options.clock.setTimeout(resume, RETURN_POLL_MS) })
      }
      return false
    }
    const decided = async (): Promise<Decision> => {
      const generation = options.checkerGeneration(permissions.checker)
      const first = await asked()
      if (first.kind !== "unavailable" || !first.retryable) return first
      return await checkerBack(generation) ? asked() : first
    }
    decided()
      .then(async (decision) => {
        backedUp.release()
        const held = decidings.get(call.sessionId)
        const stillHeld = held !== undefined && held.get(key) === deciding
        if (stillHeld) {
          held.delete(key)
          if (held.size === 0) decidings.delete(call.sessionId)
        }
        const waiter = deciding.waiter
        if (waiter !== null) waiter(decision)
        else if (stillHeld) await settleLate(call, key, permissions, decision, deciding.turn)
        if (!isStillDeciding(call.sessionId)) await sendLate(call.sessionId)
      })
      .catch((error: unknown) => { options.report("[tend] a permission verdict that came after its call stopped waiting could not be told:", error) })
    return deciding
  }

  const heardWithin = (deciding: Deciding, ms: number, stop: AbortSignal | null): Promise<Decision | null> => new Promise((resolve) => {
    if (ms <= 0 || stop?.aborted === true) {
      resolve(null)
      return
    }
    const done = (decision: Decision | null) => {
      options.clock.clearTimeout(timer)
      stop?.removeEventListener("abort", stopped)
      deciding.waiter = null
      resolve(decision)
    }
    const stopped = () => { done(null) }
    const timer = options.clock.setTimeout(stopped, ms)
    stop?.addEventListener("abort", stopped, { once: true })
    deciding.waiter = done
  })

  const untilStopped = (ahead: Promise<unknown>, stop: AbortSignal | null): Promise<void> => {
    if (stop === null) return ahead.then(() => undefined)
    if (stop.aborted) return Promise.resolve()
    const stopped = Promise.withResolvers<void>()
    const done = () => { stopped.resolve() }
    stop.addEventListener("abort", done, { once: true })
    return Promise.race([ahead, stopped.promise]).then(() => { stop.removeEventListener("abort", done) })
  }

  const ask = async (call: GatedCall, permissions: AgentPermissions, until: number, grounds: Grounds | null, stop: AbortSignal | null): Promise<GateAnswer> => {
    const key = keyOf(call)
    const held = passes.get(call.sessionId) ?? new Map<string, Pass>()
    const now = options.clock.now()
    for (const [heldKey, candidate] of held) if (candidate.until <= now) held.delete(heldKey)
    const pass = held.get(key)
    if (pass !== undefined) {
      held.delete(key)
      record(call, "allowed", pass.reason, pass.by)
      return { verdict: "allowed", reason: pass.reason, standing: false }
    }
    const turn = turnOf(call.sessionId)
    if (turn.refused.includes(key)) return refuse(call, key, permissions, REPEATED, "repeat", "waiting", turn)
    const decision = await heardWithin(decidingOf(call, key, permissions, turn), until - options.clock.now(), stop)
    if (decision === null) return { verdict: "pending", reason: STILL_DECIDING, text: pendingText(call, call.via === null && options.lateRead(call) !== null) }
    if (decision.kind === "unavailable") return unavailable(call, decision.reason, decision.retryable)
    if (!decision.allow) return refuse(call, key, permissions, decision.reason, "checker", "waiting", turn)
    record(call, "allowed", decision.reason, "checker")
    if (grounds !== null) keepStanding(call, grounds, decision.reason)
    return { verdict: "allowed", reason: decision.reason, standing: true }
  }

  return {
    covers: (door) => {
      const permissions = options.permissions()
      return permissions !== undefined && permissions.gated.includes(door) && options.hosts(permissions.checker)
    },
    judge: (call, stop) => {
      const permissions = options.permissions()
      if (permissions === undefined) return Promise.resolve(unavailable(call, "This daemon names no checker.", false))
      const off = options.checksOff()
      if (off !== null) {
        record(call, "allowed", off, "off")
        return Promise.resolve({ verdict: "allowed", reason: off, standing: false })
      }
      const until = options.clock.now() + CHECK_DEADLINE_MS
      if (call.via !== null) {
        const grounds = groundsOf(call.sessionId, permissions)
        const reason = standingReasonOf(call, grounds)
        return reason === undefined ? ask(call, permissions, until, grounds, stop) : Promise.resolve({ verdict: "allowed", reason, standing: true })
      }
      const previous = queues.get(call.sessionId) ?? Promise.resolve()
      const judged = untilStopped(previous, stop).then(() => ask(call, permissions, until, null, stop))
      queues.set(call.sessionId, judged.then(() => undefined, () => undefined))
      return judged
    },
    turnBegan: (sessionId) => { turns.delete(sessionId) },
    sessionLeft: (sessionId) => {
      turns.delete(sessionId)
      passes.delete(sessionId)
      forgetStandings(sessionId)
      queues.delete(sessionId)
      decidings.delete(sessionId)
      const held = lateMails.get(sessionId)
      if (held !== undefined) options.clock.clearTimeout(held.timer)
      lateMails.delete(sessionId)
    },
    allowOnce: (checkId) => {
      const entry = journal.find((candidate) => candidate.id === checkId)
      if (entry === undefined) throw new Error(`No check ${checkId} is held on this daemon.`)
      if (entry.verdict !== "refused") throw new Error("Only a refused call can be allowed once.")
      if (allowed.has(entry.id)) throw new Error("This refused call was already allowed once.")
      allowed.add(entry.id)
      const key = keys.get(entry.id)!
      passOf(entry.sessionId).set(key, { reason: ALLOWED_ONCE, by: "once", until: Number.POSITIVE_INFINITY })
      const turn = turns.get(entry.sessionId)
      if (turn !== undefined) turn.refused = turn.refused.filter((refusedKey) => refusedKey !== key)
      return entry
    },
    noteUngated: (call, reason) => { record(call, "allowed", reason, "ungated") },
    checks: (filter) => journal.filter((entry) => filter.sessionId === undefined || entry.sessionId === filter.sessionId),
  }
}

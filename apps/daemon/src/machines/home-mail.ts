import { Effect } from "effect"

import { messageOf, speakably } from "../../../../packages/protocol/src/errors"
import type { Timers } from "../../../../packages/protocol/src/timers"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { foreignPromise } from "../runtime/foreign-work"
import { reportOnChange, type Report } from "../runtime/report"
import { OWNER_STOP_BOUND_MS } from "../runtime/shutdown-budget"
import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import type { Procedure, ProcedureExecutionContext } from "../transport/daemon-server"
import type { ForwardedAgent } from "../transport/daemon-forwarded-agent"
import type { AdmitRemoteAgentMail } from "../transport/procedures"

export const HOME_MAIL_NEXT = "machines.homeMail.next"
export const HOME_MAIL_ANSWER = "machines.homeMail.answer"
export const HOME_MAIL_WAIT_MS = 25_000
export const HOME_MAIL_PICKUP_MS = 10_000
export const HOME_MAIL_ANSWER_MS = 60_000
const HOME_LINK_GRACE_MS = 5_000
const HOME_MAIL_RETRY_MS = 5_000
const HOME_MAIL_MARGIN_MS = 10_000
const NAMED_PEERS = 8

type Sender = Omit<ForwardedAgent, "credentialEpoch">

export type HomeLetter = {
  readonly ticket: string
  readonly sender: Sender
  readonly input: Record<string, unknown>
}

type Outcome = { readonly delivered: unknown } | { readonly refused: string }

const referenceOf = (input: unknown): string | undefined =>
  isRecord(input) && typeof input.id === "string" ? input.id : undefined

const homeUnreachable = (machine: string, reference: string): string =>
  `No session called "${reference}" on ${machine}, and the Mac is out of reach, so its sessions cannot be checked. Tend cannot deliver this until the Mac reconnects; sending it again before then will not help.`

const requireHomeLink = (execution?: ProcedureExecutionContext): void => {
  const caller = execution?.caller
  if (caller !== undefined && caller.kind !== "user") speakably("Only the Mac's link collects mail handed up from this machine.")
}

const waitOf = (input: unknown): number =>
  isRecord(input) && Number.isSafeInteger(input.waitMs) && (input.waitMs as number) >= 0
    ? Math.min(input.waitMs as number, HOME_MAIL_WAIT_MS)
    : speakably("The mail collection needs a whole waitMs.")

const outcomeOf = (input: unknown): { readonly ticket: string; readonly outcome: Outcome } => {
  if (!isRecord(input) || !hasExactKeys(input, ["ticket", "outcome"]) || typeof input.ticket !== "string" || !isRecord(input.outcome)) {
    return speakably("The mail answer is malformed.")
  }
  const { outcome } = input
  if (hasExactKeys(outcome, ["delivered"])) return { ticket: input.ticket, outcome: { delivered: outcome.delivered } }
  if (hasExactKeys(outcome, ["refused"]) && typeof outcome.refused === "string") return { ticket: input.ticket, outcome: { refused: outcome.refused } }
  return speakably("The mail answer is malformed.")
}

/** The remote daemon's side: agent mail no session here answers is held for
 *  the Mac, which collects it over the link it already keeps to this machine. */
export const createHomeMailOutbox = (options: { readonly machine: string; readonly timers: Timers; readonly randomId: () => string }) => {
  const { timers } = options
  type Pending = { readonly letter: HomeLetter; resolve(value: unknown): void; reject(error: Error): void; timer: unknown }
  const queued: Pending[] = []
  const pending = new Map<string, Pending>()
  const collectors = new Set<(entry: Pending) => void>()
  let grace: unknown = null

  const refuse = (entry: Pending, message: string): void => {
    pending.delete(entry.letter.ticket)
    const at = queued.indexOf(entry)
    if (at >= 0) queued.splice(at, 1)
    entry.reject(new Error(message))
  }
  const collected = (entry: Pending): HomeLetter => {
    timers.clearTimeout(entry.timer)
    entry.timer = timers.setTimeout(() => refuse(entry,
      `The Mac took the mail for "${entry.letter.input.id}" but did not answer within a minute; it may have arrived.`), HOME_MAIL_ANSWER_MS)
    return entry.letter
  }
  const heardFromHome = (): void => {
    timers.clearTimeout(grace)
    grace = timers.setTimeout(() => { grace = null }, HOME_LINK_GRACE_MS)
  }

  const hand = (sender: Sender, input: Record<string, unknown>): Promise<unknown> => {
    const reference = referenceOf(input) ?? ""
    if (collectors.size === 0 && grace === null) speakably(homeUnreachable(options.machine, reference))
    return new Promise((resolve, reject) => {
      const entry: Pending = { letter: { ticket: options.randomId(), sender, input }, resolve, reject, timer: null }
      pending.set(entry.letter.ticket, entry)
      entry.timer = timers.setTimeout(() => refuse(entry, homeUnreachable(options.machine, reference)), HOME_MAIL_PICKUP_MS)
      const [collector] = collectors
      if (collector === undefined) { queued.push(entry); return }
      collectors.delete(collector)
      collector(entry)
    })
  }

  const procedures: Record<string, Procedure> = {
    [HOME_MAIL_NEXT]: async (input, execution) => {
      requireHomeLink(execution)
      const waitMs = waitOf(input)
      const waiting = queued.shift()
      if (waiting !== undefined) {
        heardFromHome()
        return { letter: collected(waiting) }
      }
      const letter = await new Promise<HomeLetter | null>((resolve) => {
        const collector = (entry: Pending) => { finish(); resolve(collected(entry)) }
        const finish = () => {
          collectors.delete(collector)
          timers.clearTimeout(timer)
          execution?.signal?.removeEventListener("abort", stop)
        }
        const stop = () => { finish(); resolve(null) }
        const timer = timers.setTimeout(stop, waitMs)
        execution?.signal?.addEventListener("abort", stop, { once: true })
        collectors.add(collector)
      })
      heardFromHome()
      return { letter }
    },
    [HOME_MAIL_ANSWER]: async (input, execution) => {
      requireHomeLink(execution)
      const { ticket, outcome } = outcomeOf(input)
      const entry = pending.get(ticket)
      if (entry === undefined) return {}
      pending.delete(ticket)
      timers.clearTimeout(entry.timer)
      if ("delivered" in outcome) entry.resolve(outcome.delivered)
      else entry.reject(new Error(outcome.refused))
      return {}
    },
  }

  return { hand, procedures }
}

/** The remote daemon's agent mail: a session this machine holds gets it here;
 *  any other name is admitted under this machine's mail rules and handed up. */
export const routeMailHome = (options: {
  readonly local: Procedure
  readonly holds: (reference: string) => boolean
  readonly admitAgentMail: AdmitRemoteAgentMail
  readonly outbox: { hand(sender: Sender, input: Record<string, unknown>): Promise<unknown> }
}): Procedure => async (input, execution) => {
  const caller = execution?.caller
  const reference = referenceOf(input)
  if (caller?.kind !== "agent" || "forwarded" in caller || reference === undefined || options.holds(reference)) {
    return options.local(input, execution)
  }
  const sender = { sessionId: caller.sessionId, stationId: caller.stationId, callsign: caller.callsign }
  const letter = input as Record<string, unknown>
  return options.admitAgentMail(
    { sessionId: sender.sessionId, stationId: sender.stationId, id: reference, input: letter, signal: execution?.signal },
    () => options.outbox.hand(sender, letter),
  )
}

type Roster = { readonly stations: readonly { readonly sessions: readonly { readonly id: string; readonly callsign: string }[] }[] }

export const rosterHolds = (roster: Roster, reference: string): boolean =>
  roster.stations.some((station) => station.sessions.some((session) => session.id === reference || session.callsign === reference))

type OwnedRoster = {
  current(): Roster & { readonly stations: readonly { readonly id: string }[] }
  sessionOwner(sessionId: string): { readonly kind: "machine"; readonly machineId: string } | { readonly kind: "ambiguous" | "unknown" }
}

export const rosterSender = (view: OwnedRoster, sessionId: string, machineId: string): Sender | undefined => {
  const owner = view.sessionOwner(sessionId)
  if (owner.kind !== "machine" || owner.machineId !== machineId) return undefined
  for (const station of view.current().stations) {
    const session = station.sessions.find((candidate) => candidate.id === sessionId)
    if (session !== undefined) return { sessionId, stationId: station.id, callsign: session.callsign }
  }
  return undefined
}

export const rosterCallsigns = (roster: Roster): string[] =>
  roster.stations.flatMap((station) => station.sessions.map((session) => session.callsign))

const wordsOf = (callsign: string): Set<string> => new Set(callsign.split("-"))

const nearest = (reference: string, callsigns: readonly string[]): string[] => {
  const asked = wordsOf(reference)
  const shared = (callsign: string) => [...wordsOf(callsign)].filter((word) => asked.has(word)).length
  return [...new Set(callsigns)]
    .map((callsign) => ({ callsign, shared: shared(callsign) }))
    .sort((left, right) => right.shared - left.shared || left.callsign.localeCompare(right.callsign))
    .slice(0, NAMED_PEERS)
    .map(({ callsign }) => callsign)
}

/** The Mac's side: a letter from a remote machine is delivered as its sender,
 *  when that machine holds the sender, or refused naming the live sessions the
 *  sender may have meant. */
export const homeMailDelivery = (options: {
  readonly holds: (reference: string) => boolean
  readonly livePeers: () => readonly string[]
  readonly senderOf: (sessionId: string, machineId: string) => Sender | undefined
  readonly send: Procedure
}) => async (machineId: string, letter: HomeLetter): Promise<unknown> => {
  const sender = options.senderOf(letter.sender.sessionId, machineId)
  if (sender === undefined) {
    return speakably(`${machineId} handed up mail from "${letter.sender.callsign}", which is not one of its sessions.`)
  }
  const reference = referenceOf(letter.input) ?? ""
  if (!options.holds(reference)) {
    const peers = nearest(reference, options.livePeers().filter((callsign) => callsign !== sender.callsign))
    const named = peers.length === 0 ? "No other session is live." : `Live peers: ${peers.join(", ")}.`
    speakably(`No session called "${reference}" on this Mac or ${machineId}. ${named}`)
  }
  return options.send(letter.input, { caller: { kind: "agent", forwarded: true, ...sender } })
}

const decodeLetter = (value: unknown): HomeLetter | null => {
  if (!isRecord(value) || !hasExactKeys(value, ["letter"])) throw new Error("The remote daemon answered mail collection with a malformed listing.")
  const { letter } = value
  if (letter === null) return null
  if (!isRecord(letter) || !hasExactKeys(letter, ["ticket", "sender", "input"]) || typeof letter.ticket !== "string" || !isRecord(letter.input)) {
    throw new Error("The remote daemon handed up a malformed letter.")
  }
  const { sender } = letter
  if (!isRecord(sender) || !hasExactKeys(sender, ["sessionId", "stationId", "callsign"]) ||
    typeof sender.sessionId !== "string" || typeof sender.stationId !== "string" || typeof sender.callsign !== "string") {
    throw new Error("The remote daemon handed up a letter without its sender.")
  }
  return { ticket: letter.ticket, sender: { sessionId: sender.sessionId, stationId: sender.stationId, callsign: sender.callsign }, input: letter.input }
}

/** The Mac collects mail each remote machine hands up, over the link it keeps
 *  to that machine, and answers each letter with its delivery or refusal. */
export const startHomeMailCourier = (options: {
  readonly scope: DaemonScope
  readonly timers: Timers
  readonly machines: { machineIds(): string[]; clientForMachine(machineId: string): DaemonChannelClient | undefined }
  readonly deliver: (machineId: string, letter: HomeLetter) => Promise<unknown>
  readonly report: Report
}): void => {
  const { scope, timers } = options
  const carrying = new Set<string>()
  const wait = (milliseconds: number, signal: AbortSignal) => new Promise<void>((resolve) => {
    const done = () => { timers.clearTimeout(timer); signal.removeEventListener("abort", done); resolve() }
    const timer = timers.setTimeout(done, milliseconds)
    signal.addEventListener("abort", done, { once: true })
  })
  const carry = (machineId: string) => {
    const failures = reportOnChange(options.report)
    return foreignPromise(async (signal) => {
      while (!signal.aborted && options.machines.machineIds().includes(machineId)) {
        const client = options.machines.clientForMachine(machineId)
        if (client === undefined) { await wait(HOME_MAIL_RETRY_MS, signal); continue }
        try {
          const letter = decodeLetter(await client.rpc(HOME_MAIL_NEXT, { waitMs: HOME_MAIL_WAIT_MS },
            { signal, deadlineMs: HOME_MAIL_WAIT_MS + HOME_MAIL_MARGIN_MS }))
          failures.settled()
          if (letter === null) continue
          const outcome = await options.deliver(machineId, letter).then(
            (delivered): Outcome => ({ delivered }),
            (error: unknown): Outcome => ({ refused: messageOf(error) }))
          await client.rpc(HOME_MAIL_ANSWER, { ticket: letter.ticket, outcome }, { signal })
        } catch (error) {
          if (signal.aborted) return
          failures.note(`[tend] mail handed up from ${machineId} could not be collected; retrying.`, error)
          await wait(HOME_MAIL_RETRY_MS, signal)
        }
      }
    }, { boundMs: OWNER_STOP_BOUND_MS, timers, overrun: "released", work: `Mail collection from ${machineId}`,
      report: (unjoined) => scope.letGo({ what: `mail collection from ${machineId}`, boundMs: OWNER_STOP_BOUND_MS },
        () => options.report(`[tend] mail collection from ${machineId} ignored its stop signal and was let go:`, unjoined)) })
  }
  let tick: unknown = null
  const reconcile = (): void => {
    if (!scope.accepting) return
    for (const machineId of options.machines.machineIds()) {
      if (carrying.has(machineId)) continue
      carrying.add(machineId)
      scope.runFork(carry(machineId).pipe(Effect.ensuring(Effect.sync(() => { carrying.delete(machineId) }))))
    }
    tick = timers.setTimeout(reconcile, HOME_MAIL_RETRY_MS)
  }
  scope.own(() => { timers.clearTimeout(tick) })
  reconcile()
}

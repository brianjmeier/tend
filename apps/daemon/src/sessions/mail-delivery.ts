
import type { DaemonScope } from "../runtime/daemon-runtime"
import type {
  MessageAuthor,
  MessageDelivery,
  MessageParty,
  MessageVia,
  SendWhen,
  SessionMessage,
} from "../../../../packages/tend/src/index"
import { isTurnRunning, withMailTo } from "./session-mail"
import { everySession, type MailboxRecord, type SessionRecord, type StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import type { Timers } from "../runtime/timers"
import { sessionMailKept } from "../state/mail-tail"
import { admitOperation } from "../runtime/owned-operation"
import { findLive } from "./session-boards"
import { reporterOf, type Report } from "../runtime/report"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { ladderDelay } from "../../../../packages/protocol/src/backoff"
import { TEND_STATION_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { preRenameDigest } from "../state/pre-rename-spelling"
import { RIDE_OUT_LADDER_MS } from "../../../../packages/protocol/src/ride-out"
import { isProgramBusy, isSessionResting, isTurnNotRunning, type ProgramBusyReason } from "../../../../packages/tend/src/turn-running"
import { mailDeliveryText, type MailHeader, type HeaderSender, type MailVia, type Presser } from "../../../../packages/protocol/src/conversation-pages"
import { archivedEntryOf } from "../state/archive-index"

export type HandedMail = { readonly spoken: Promise<void> }

export type MailReadiness =
  | { readonly kind: "ready" }
  | { readonly kind: "booting" }
  | { readonly kind: "archiving" }
  | { readonly kind: "waits"; readonly reason: string }
  | { readonly kind: "gone"; readonly reason: string }

export const MAIL_READY: MailReadiness = { kind: "ready" }

export type MailDeliveryPort = {
  readinessOf(stationId: string, session: SessionRecord): MailReadiness
  revive(id: string): Promise<void>
  deliverMail(id: string, message: string, delivery: MessageDelivery, when: SendWhen): Promise<HandedMail>
  markBusyStuck(id: string, reason: ProgramBusyReason): void
}

export type MailDelivery = {
  start(): void
  recheck(): void
  settled(): Promise<void>
  heard(id: string, through: number): void
}

export const MAIL_WAKE_SLOW_MS = 5 * 60_000

export const MAIL_BUSY_STUCK_MS = 10 * 60_000

type WaitReason = ProgramBusyReason | "resting"

const BUSY_WORDS: Readonly<Record<WaitReason, string>> = {
  compacting: "compacting",
  "switching-program": "switching its program",
  resting: "resting",
}

const wakeDelayAfter = (tries: number): number =>
  tries <= RIDE_OUT_LADDER_MS.length ? ladderDelay(RIDE_OUT_LADDER_MS, tries - 1) : MAIL_WAKE_SLOW_MS

export class MailPutToRest extends Error {
  constructor() {
    super("The mail was not spoken because it was put to rest.")
    this.name = "MailPutToRest"
  }
}

export const MAIL_DELIVERY_CLOSED_MESSAGE =
  "The Tend daemon is stopping; this message stays in its mailbox."

const ARCHIVING = "archiving"

const ARCHIVED_REASON = "it was archived before it read it."

type CallsignOf = (sessionId: string) => string

const presserOf = (party: MessageParty, callsignOf: CallsignOf): Presser =>
  party.kind === "agent" ? { kind: "session", name: callsignOf(party.sessionId) } : party

const senderOf = (from: MessageAuthor, callsignOf: CallsignOf): HeaderSender => {
  if (from.kind === "station") return from
  if (from.kind === "agent" && "callsign" in from) return { kind: "session", name: from.callsign }
  return presserOf(from, callsignOf)
}

const viaOf = (via: MessageVia, callsignOf: CallsignOf): MailVia =>
  via.action === undefined
    ? { kind: "station", stationId: via.stationId }
    : { kind: "press", stationId: via.stationId, action: via.action, pressedBy: presserOf(via.pressedBy, callsignOf) }

const headerOf = (message: SessionMessage, callsignOf: CallsignOf): MailHeader => {
  const via = message.meta.via
  return {
    from: senderOf(message.from, callsignOf),
    via: via === undefined ? null : viaOf(via, callsignOf),
    tags: via === undefined ? [] : (message.meta.tags ?? []).map((tag) => `${via.stationId}/${tag}`),
    revision: message.revision,
  }
}

export const mailDeliveryMessage = (
  messages: readonly SessionMessage[],
  callsignOf: (sessionId: string) => string,
): string => mailDeliveryText(messages.map((message) => ({ header: headerOf(message, callsignOf), body: message.body })))

const deliveryOf = (messages: readonly SessionMessage[]): MessageDelivery =>
  messages.some((message) => message.meta.delivery === "steer") ? "steer" : "queue"

const landsAlone = (message: SessionMessage): boolean => message.meta.delivery === "one-by-one"

const whenOf = (messages: readonly SessionMessage[]): SendWhen =>
  messages.every((message) => message.when === "running") ? "running" : "now"

/** A sender is spoken of by its callsign while its record lasts; a deleted
 *  sender has only the id the message was stamped with. */
const callsignsIn = (document: StateDocument) => (sessionId: string): string =>
  everySession(document)
    .find((session) => session.id === sessionId)?.callsign ?? sessionId

const undelivered = (
  session: SessionRecord,
  watermark: number,
): readonly SessionMessage[] =>
  (session.mail?.messages ?? []).filter(
    (message) =>
      message.revision > watermark &&
      !(message.from.kind === "agent" && message.from.sessionId === session.id && message.meta.via?.action === undefined),
  )

type Batch = { readonly through: number; isSpoken: boolean }

type FailedWakes = { readonly tries: number; readonly epoch: number | null }

const standEpochOf = (session: SessionRecord | undefined): number | null =>
  session?.run?.kind === "conversation" ? session.run.summary.epoch : null

const heldIn = (document: StateDocument, id: string): { readonly stationId: string; readonly session: SessionRecord } | undefined => {
  for (const station of document.stations) {
    const session = station.sessions.find((candidate) => candidate.id === id)
    if (session !== undefined) return { stationId: station.id, session }
  }
  return undefined
}

const UNDELIVERED_QUOTE_CHARS = 200

const quoted = (body: string): string =>
  body.length > UNDELIVERED_QUOTE_CHARS ? `${body.slice(0, UNDELIVERED_QUOTE_CHARS - 1)}…` : body

export const undeliverableNoticeId = (recipientId: string, messageId: string): string =>
  `msg-undeliverable-${preRenameDigest([recipientId, messageId])}`

const withUndeliverableNotices = (
  document: StateDocument,
  recipient: SessionRecord,
  messages: readonly SessionMessage[],
  reason: string,
  createdAt: string,
): StateDocument | undefined => {
  let next = document
  for (const message of messages) {
    if (message.from.kind !== "agent" || message.from.sessionId === recipient.id) continue
    const senderId = message.from.sessionId
    const sender = findLive(next, senderId)
    const id = undeliverableNoticeId(recipient.id, message.id)
    if (sender === undefined || sender.mail?.messages.some((kept) => kept.id === id) === true) continue
    next = withMailTo(next, senderId, {
      id,
      from: { kind: "station", stationId: TEND_STATION_ID },
      body: `Your message ${String(message.revision)} to session ${recipient.callsign} was not delivered and will not be: ${reason}\n\nIt said:\n${quoted(message.body)}`,
      createdAt,
      when: "now",
      meta: { delivery: "queue" },
    })
  }
  return next === document ? undefined : next
}

const withSpoken = (document: StateDocument, id: string, spoken: number): StateDocument => ({
  ...document,
  stations: document.stations.map((station) => ({
    ...station,
    sessions: station.sessions.map((session) =>
      session.id === id && session.mail !== undefined ? sessionMailKept({ ...session, mail: { ...session.mail, spoken } }) : session),
  })),
})

export const createMailDelivery = (options: {
  scope: DaemonScope
  writer: StateWriter
  port: MailDeliveryPort
  machineId: string
  timers: Timers
  now: () => number
  report?: Report
  warn: Report
  note: Report
}): MailDelivery => {
  const { writer, port, machineId, timers, now } = options
  const report = reporterOf(options.report)
  const note = options.note
  const warn = options.warn
  const scope = options.scope.child()
  const handed = new Map<string, number>()
  const spokenThrough = new Map<string, number>()
  const unspoken = new Map<string, readonly Batch[]>()
  const refused = new Map<string, SessionRecord>()
  const running = new Map<string, Promise<void>>()
  const recording = new Set<Promise<unknown>>()
  const failedWakes = new Map<string, FailedWakes>()
  const wakeTimers = new Map<string, unknown>()
  const wakeDue = new Set<string>()
  const waitsSaid = new Map<string, string>()
  const archiving = new Map<string, SessionRecord>()
  const busySince = new Map<string, { readonly at: number; readonly timer: unknown }>()
  const revivedResting = new Set<string>()
  const turnTaking = new Map<string, boolean>()
  scope.own(() => {
    for (const timer of wakeTimers.values()) timers.clearTimeout(timer)
    wakeTimers.clear()
    for (const { timer } of busySince.values()) timers.clearTimeout(timer)
    busySince.clear()
  })

  const mine = (session: SessionRecord): boolean =>
    session.machine === machineId

  const mayWake = (session: SessionRecord): boolean => {
    const failures = failedWakes.get(session.id)
    if (failures === undefined || wakeDue.has(session.id)) return true
    return failures.tries <= RIDE_OUT_LADDER_MS.length && session.run?.kind !== "conversation"
  }

  const stoodSinceFailing = (session: SessionRecord): boolean => {
    const failures = failedWakes.get(session.id)
    if (failures === undefined || !session.alive || running.has(session.id) || (unspoken.get(session.id) ?? []).length > 0) return false
    const epoch = standEpochOf(session)
    return epoch === null || failures.epoch === null || epoch > failures.epoch
  }

  const isReadyFor = (stationId: string, session: SessionRecord): boolean => {
    const readiness = port.readinessOf(stationId, session)
    if (readiness.kind === "ready") {
      waitsSaid.delete(session.id)
      archiving.delete(session.id)
      return mayWake(session)
    }
    if (readiness.kind === "booting") return false
    if (readiness.kind === "gone") {
      markUndeliverable(session, readiness.reason, report)
      return false
    }
    if (readiness.kind === "archiving") {
      archiving.set(session.id, session)
      if (waitsSaid.get(session.id) !== ARCHIVING) {
        waitsSaid.set(session.id, ARCHIVING)
        note(`[tend] mail for "${session.id}" waits while it is archived.`)
      }
      return false
    }
    if (waitsSaid.get(session.id) !== readiness.reason) {
      waitsSaid.set(session.id, readiness.reason)
      report(`[tend] mail could not be delivered to "${session.id}": ${readiness.reason}`)
    }
    return false
  }

  const markUndeliverable = (session: SessionRecord, reason: string, say: Report): void => {
    const mailbox = session.mail
    if (mailbox === undefined) return
    const watermark = handed.get(session.id) ?? mailbox.spoken
    if (mailbox.revision <= watermark) return
    forgetWakes(session.id)
    refused.delete(session.id)
    handed.set(session.id, mailbox.revision)
    if (waitsSaid.get(session.id) !== reason) {
      waitsSaid.set(session.id, reason)
      say(`[tend] mail to "${session.id}" will not be delivered; its queued mail is undeliverable and its senders are told: ${reason}`)
    }
    const owed = undelivered(session, watermark)
    if (owed.length === 0) return
    const createdAt = new Date(now()).toISOString()
    const told = writer.writeIfChanged((document) => withUndeliverableNotices(document, session, owed, reason, createdAt))
      .catch((error: unknown) => {
        report(`[tend] the senders of mail undeliverable to "${session.id}" could not be told:`, messageOf(error))
      }).finally(() => recording.delete(told))
    recording.add(told)
  }

  const forgetWakes = (id: string): void => {
    const timer = wakeTimers.get(id)
    if (timer !== undefined) timers.clearTimeout(timer)
    wakeTimers.delete(id)
    wakeDue.delete(id)
    failedWakes.delete(id)
  }

  const waitOutBusy = (id: string, reason: WaitReason): void => {
    const current = findLive(writer.current(), id)
    if (current !== undefined) refused.set(id, current)
    if (busySince.has(id) || !scope.accepting) return
    const at = now()
    busySince.set(id, {
      at,
      timer: timers.setTimeout(() => {
        if (busySince.get(id)?.at !== at) return
        warn(`[tend] "${id}" has been ${BUSY_WORDS[reason]} for ${String(Math.round((now() - at) / 60_000))} minutes; its mail waits until that ends.`)
        if (reason !== "resting") port.markBusyStuck(id, reason)
      }, MAIL_BUSY_STUCK_MS),
    })
  }

  const forgetBusy = (id: string): void => {
    const waiting = busySince.get(id)
    if (waiting !== undefined) timers.clearTimeout(waiting.timer)
    busySince.delete(id)
    revivedResting.delete(id)
  }

  const wakeFailed = (id: string, error: unknown): void => {
    const failures = (failedWakes.get(id)?.tries ?? 0) + 1
    failedWakes.set(id, { tries: failures, epoch: standEpochOf(findLive(writer.current(), id)) })
    if (failures === RIDE_OUT_LADDER_MS.length + 1) {
      report(`[tend] mail could not wake "${id}" after ${String(failures)} tries; it tries again every ${String(MAIL_WAKE_SLOW_MS / 60_000)} minutes while mail is owed:`, messageOf(error))
    }
    if (!scope.accepting) return
    const pending = wakeTimers.get(id)
    if (pending !== undefined) timers.clearTimeout(pending)
    wakeTimers.set(id, timers.setTimeout(() => {
      wakeTimers.delete(id)
      wakeDue.add(id)
      schedule(id)
    }, wakeDelayAfter(failures)))
  }

  const spokenOf = (id: string, mailbox: MailboxRecord): number =>
    Math.max(spokenThrough.get(id) ?? 0, mailbox.spoken)

  const persistSpoken = (id: string, through: number): void => {
    if (through <= (spokenThrough.get(id) ?? 0)) return
    spokenThrough.set(id, through)
    const recorded = writer.writeIfChanged((document) => {
      const session = findLive(document, id)
      if (session?.mail === undefined || session.mail.spoken >= through) return undefined
      return withSpoken(document, id, through)
    }).catch((error: unknown) => {
      report(`[tend] how far mail was spoken into "${id}" could not be recorded:`, messageOf(error))
    }).finally(() => recording.delete(recorded))
    recording.add(recorded)
  }

  const settleSpoken = (id: string): void => {
    const batches = unspoken.get(id) ?? []
    const firstOpen = batches.findIndex((batch) => !batch.isSpoken)
    const spoken = firstOpen === -1 ? batches : batches.slice(0, firstOpen)
    if (spoken.length === 0) return
    unspoken.set(id, batches.slice(spoken.length))
    persistSpoken(id, spoken[spoken.length - 1]!.through)
  }

  const handOver = (id: string, through: number, spoken: Promise<void>): void => {
    const batch: Batch = { through, isSpoken: false }
    unspoken.set(id, [...(unspoken.get(id) ?? []), batch])
    spoken.then(
      () => {
        batch.isSpoken = true
        forgetWakes(id)
        forgetBusy(id)
        settleSpoken(id)
        schedule(id)
      },
      (error: unknown) => {
        if (!(unspoken.get(id) ?? []).includes(batch)) return
        if (!(error instanceof MailPutToRest)) report(`[tend] mail held for "${id}" was not spoken; it goes again:`, messageOf(error))
        unspoken.delete(id)
        turnTaking.delete(id)
        refused.delete(id)
        const document = writer.current()
        const mailbox = findLive(document, id)?.mail
        const kept = everySession(document).find((session) => session.id === id)?.mail
        const watermark = kept === undefined ? spokenThrough.get(id) ?? 0 : spokenOf(id, kept)
        handed.set(id, watermark)
        if (error instanceof MailPutToRest) {
          forgetWakes(id)
          schedule(id)
        } else if (mailbox !== undefined && mailbox.revision > watermark) wakeFailed(id, error)
      },
    )
  }

  const atBoot = writer.current()
  for (const session of everySession(atBoot)) {
    if (mine(session)) handed.set(session.id, session.mail?.spoken ?? 0)
  }

  const noteTurn = (session: SessionRecord): void => {
    if (turnTaking.has(session.id) && isTurnRunning(session)) turnTaking.set(session.id, true)
  }

  const waitsForTurnEnd = (session: SessionRecord): boolean => {
    noteTurn(session)
    if (isTurnRunning(session) || (unspoken.get(session.id) ?? []).length > 0 || turnTaking.get(session.id) === false) return true
    turnTaking.delete(session.id)
    return false
  }

  const deliver = async (id: string): Promise<boolean> => {
    const held = heldIn(writer.current(), id)
    if (held === undefined || !mine(held.session) || !isReadyFor(held.stationId, held.session)) return false
    const { session } = held
    const mailbox = session.mail
    if (mailbox === undefined) return false
    const watermark = handed.get(id) ?? mailbox.spoken
    if (mailbox.revision <= watermark) return false
    const pending = undelivered(session, watermark)
    if (pending.length === 0) {
      handed.set(id, mailbox.revision)
      handOver(id, mailbox.revision, Promise.resolve())
      return true
    }
    const isAlone = pending.every(landsAlone)
    const waiting = isAlone ? pending.slice(0, 1) : pending
    const through = waiting[waiting.length - 1]!.revision
    if (isAlone && waitsForTurnEnd(session)) {
      refused.set(id, session)
      return false
    }
    const when = whenOf(waiting)
    if (when === "running" && !isTurnRunning(session)) {
      refused.set(id, session)
      return false
    }
    if (!session.alive && (unspoken.get(id) ?? []).length > 0) return false
    wakeDue.delete(id)
    if (!session.alive) {
      try {
        await port.revive(id)
      } catch (error) {
        refused.set(id, session)
        wakeFailed(id, error)
        throw error
      }
    }
    try {
      const { spoken } = session.run?.kind === "conversation"
        ? await port.deliverMail(id, mailDeliveryMessage(waiting, callsignsIn(writer.current())), deliveryOf(waiting), when)
        : { spoken: Promise.resolve() }
      refused.delete(id)
      handed.set(id, through)
      handOver(id, through, spoken)
      if (isAlone && session.run?.kind === "conversation") turnTaking.set(id, false)
    } catch (error) {
      refused.set(id, session)
      if (when === "running" && isTurnNotRunning(error)) return false
      if (isProgramBusy(error)) {
        waitOutBusy(id, error.reason)
        return false
      }
      if (isSessionResting(error)) return wakeResting(id, session, when)
      forgetBusy(id)
      wakeFailed(id, error)
      throw error
    }
    return true
  }

  const wakeResting = async (id: string, session: SessionRecord, when: SendWhen): Promise<boolean> => {
    if (when === "running" || revivedResting.has(id)) {
      waitOutBusy(id, "resting")
      return false
    }
    revivedResting.add(id)
    try {
      await port.revive(id)
    } catch (error) {
      refused.set(id, session)
      wakeFailed(id, error)
      throw error
    }
    return true
  }

  const schedule = (id: string): void => {
    if (running.has(id) || !scope.accepting) return
    const started = admitOperation(
      scope,
      async () => { while (await deliver(id)) continue },
      MAIL_DELIVERY_CLOSED_MESSAGE,
    )
      .catch((error: unknown) => {
        report(`[tend] mail could not be delivered to "${id}":`, messageOf(error))
      })
      .finally(() => {
        if (running.get(id) === started) running.delete(id)
      })
    running.set(id, started)
  }

  let unsubscribe = () => {}
  scope.own(() => unsubscribe())
  const isOwed = (stationId: string, session: SessionRecord): boolean =>
    (session.mail?.revision ?? 0) > (handed.get(session.id) ?? 0) &&
    refused.get(session.id) !== session &&
    isReadyFor(stationId, session)
  const look = (document: StateDocument): void => {
    const onTheBoard = new Set<string>()
    for (const station of document.stations) {
      for (const session of station.sessions.filter(mine)) {
        onTheBoard.add(session.id)
        if (stoodSinceFailing(session)) forgetWakes(session.id)
        noteTurn(session)
        if (isOwed(station.id, session)) schedule(session.id)
      }
    }
    for (const [id, session] of archiving) {
      if (onTheBoard.has(id)) continue
      archiving.delete(id)
      markUndeliverable(session, ARCHIVED_REASON, note)
    }
    const known = new Set([
      ...handed.keys(), ...refused.keys(), ...spokenThrough.keys(), ...unspoken.keys(),
      ...waitsSaid.keys(), ...turnTaking.keys(), ...failedWakes.keys(), ...wakeTimers.keys(), ...wakeDue, ...busySince.keys(),
    ])
    const departed = [...known].filter((id) => !onTheBoard.has(id) && !running.has(id))
    if (departed.length === 0) return
    for (const id of departed) {
      if (archivedEntryOf(document, id) !== undefined) continue
      handed.delete(id)
      refused.delete(id)
      spokenThrough.delete(id)
      unspoken.delete(id)
      waitsSaid.delete(id)
      turnTaking.delete(id)
      forgetWakes(id)
      forgetBusy(id)
    }
  }
  let isStarted = false

  return {
    start: () => {
      if (isStarted) return
      isStarted = true
      unsubscribe = writer.subscribe(look)
      look(writer.current())
    },
    recheck: () => {
      if (isStarted) look(writer.current())
    },
    settled: async () => {
      while (running.size + recording.size > 0) await Promise.allSettled([...running.values(), ...recording])
    },
    heard: persistSpoken,
  }
}

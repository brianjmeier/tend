
import type { DaemonScope } from "../runtime/daemon-runtime"
import type {
  MessageAuthor,
  MessageDelivery,
  MessageParty,
  MessageVia,
  SendWhen,
  SessionMessage,
} from "../../../../packages/tend/src/index"
import { isTurnRunning } from "./session-mail"
import { everySession, type MailboxRecord, type SessionRecord, type StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { sessionMailKept } from "../state/mail-tail"
import { admitOperation } from "../runtime/owned-operation"
import { findLive } from "./session-boards"
import { reporterOf, type Report } from "../runtime/report"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { isTurnNotRunning } from "../../../../packages/tend/src/turn-running"
import { mailDeliveryText, type MailHeader, type HeaderSender, type MailVia, type Presser } from "../../../../packages/protocol/src/conversation-pages"

export type HandedMail = { readonly spoken: Promise<void> }

export type MailDeliveryPort = {
  isReadyFor(session: SessionRecord): boolean
  revive(id: string): Promise<void>
  deliverMail(id: string, message: string, delivery: MessageDelivery, when: SendWhen): Promise<HandedMail>
}

export type MailDelivery = {
  start(): void
  recheck(): void
  settled(): Promise<void>
  heard(id: string, through: number): void
}

export const MAIL_DELIVERY_CLOSED_MESSAGE =
  "The Tend daemon is stopping; this message stays in its mailbox."

type CallsignOf = (sessionId: string) => string

const presserOf = (party: MessageParty, callsignOf: CallsignOf): Presser =>
  party.kind === "agent" ? { kind: "session", name: callsignOf(party.sessionId) } : party

const senderOf = (from: MessageAuthor, callsignOf: CallsignOf): HeaderSender =>
  from.kind === "station" ? from : presserOf(from, callsignOf)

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

/** A conversation whose last start failed rests until someone revives it;
 *  mail waits for it rather than retrying a start that already failed. */
const restsOnFailedStart = (session: SessionRecord): boolean =>
  !session.alive && session.run?.kind === "conversation" && session.run.startFailure !== undefined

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
  report?: Report
}): MailDelivery => {
  const { writer, port, machineId } = options
  const report = reporterOf(options.report)
  const scope = options.scope.child()
  const handed = new Map<string, number>()
  const spokenThrough = new Map<string, number>()
  const unspoken = new Map<string, readonly Batch[]>()
  const refused = new Map<string, SessionRecord>()
  const running = new Map<string, Promise<void>>()
  const recording = new Set<Promise<unknown>>()

  const mine = (session: SessionRecord): boolean =>
    session.machine === machineId

  const isReadyFor = (session: SessionRecord): boolean =>
    port.isReadyFor(session) && !restsOnFailedStart(session)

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
        settleSpoken(id)
      },
      (error: unknown) => {
        if (!(unspoken.get(id) ?? []).includes(batch)) return
        report(`[tend] mail held for "${id}" was not spoken; it goes again:`, messageOf(error))
        unspoken.delete(id)
        refused.delete(id)
        const mailbox = findLive(writer.current(), id)?.mail
        handed.set(id, mailbox === undefined ? 0 : spokenOf(id, mailbox))
        schedule(id)
      },
    )
  }

  const atBoot = writer.current()
  for (const session of everySession(atBoot)) {
    if (mine(session)) handed.set(session.id, session.mail?.spoken ?? 0)
  }

  const deliver = async (id: string): Promise<boolean> => {
    const session = findLive(writer.current(), id)
    if (session === undefined || !mine(session) || !isReadyFor(session)) return false
    const mailbox = session.mail
    if (mailbox === undefined) return false
    const watermark = handed.get(id) ?? mailbox.spoken
    if (mailbox.revision <= watermark) return false
    const waiting = undelivered(session, watermark)
    const through = waiting[waiting.length - 1]?.revision ?? mailbox.revision
    if (waiting.length === 0) {
      handed.set(id, through)
      handOver(id, through, Promise.resolve())
      return true
    }
    const when = whenOf(waiting)
    if (when === "running" && !isTurnRunning(session)) {
      refused.set(id, session)
      return false
    }
    try {
      if (!session.alive) await port.revive(id)
      const { spoken } = session.run?.kind === "conversation"
        ? await port.deliverMail(id, mailDeliveryMessage(waiting, callsignsIn(writer.current())), deliveryOf(waiting), when)
        : { spoken: Promise.resolve() }
      refused.delete(id)
      handed.set(id, through)
      handOver(id, through, spoken)
    } catch (error) {
      refused.set(id, session)
      if (when === "running" && isTurnNotRunning(error)) return false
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
  const isOwed = (session: SessionRecord): boolean =>
    (session.mail?.revision ?? 0) > (handed.get(session.id) ?? 0) &&
    refused.get(session.id) !== session &&
    isReadyFor(session)
  const look = (document: StateDocument): void => {
    const onTheBoard = new Set<string>()
    for (const session of document.stations.flatMap((station) => station.sessions).filter(mine)) {
      onTheBoard.add(session.id)
      if (isOwed(session)) schedule(session.id)
    }
    let departed: string[] | undefined
    for (const id of handed.keys()) {
      if (onTheBoard.has(id) || running.has(id)) continue
      ;(departed ??= []).push(id)
    }
    if (departed === undefined) return
    const shelved = new Set(document.archived.map((entry) => entry.session.id))
    for (const id of departed) {
      if (shelved.has(id)) continue
      handed.delete(id)
      refused.delete(id)
      spokenThrough.delete(id)
      unspoken.delete(id)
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

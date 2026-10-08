
import type { DaemonScope } from "../runtime/daemon-runtime"
import type {
  MessageAuthor,
  MessageDelivery,
  SessionMessage,
} from "../../../../packages/tend/src/index"
import type { SessionRecord, StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { admitOperation } from "../runtime/owned-operation"
import { findLive } from "./session-boards"
import { reporterOf, type Report } from "../runtime/report"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { MAIL_DELIVERY_HEADER, mailHeaderLine } from "../../../../packages/protocol/src/conversation-pages"

export type MailDeliveryPort = {
  revive(id: string): Promise<void>
  deliverMail(id: string, message: string, delivery: MessageDelivery): Promise<void>
}

export type MailDelivery = {
  settled(): Promise<void>
}

export const MAIL_DELIVERY_CLOSED_MESSAGE =
  "The Tend daemon is stopping; this message stays in its mailbox."

const spokenAuthor = (from: MessageAuthor, callsignOf: (sessionId: string) => string): string =>
  from.kind === "agent"
    ? `session ${callsignOf(from.sessionId)}`
    : from.kind === "station"
      ? `station ${from.stationId}`
      : "the user"

const headerOf = (message: SessionMessage, callsignOf: (sessionId: string) => string): string => {
  const via = message.meta.via
  return mailHeaderLine({
    from: spokenAuthor(message.from, callsignOf),
    via: via === undefined ? null : via.action === undefined ? via.stationId : `${via.stationId}/${via.action}`,
    tags: via === undefined ? [] : (message.meta.tags ?? []).map((tag) => `${via.stationId}/${tag}`),
    revision: message.revision,
  })
}

export const mailDeliveryMessage = (
  messages: readonly SessionMessage[],
  callsignOf: (sessionId: string) => string,
): string =>
  [
    `${MAIL_DELIVERY_HEADER} Coordination messages delivered to this session — not ordinary human chat in this conversation.`,
    ...messages.map((message) => `${headerOf(message, callsignOf)}\n${message.body}`),
  ].join("\n\n")

const deliveryOf = (messages: readonly SessionMessage[]): MessageDelivery =>
  messages.some((message) => message.meta.delivery === "steer") ? "steer" : "queue"

/** A sender is spoken of by its callsign while its record lasts; a deleted
 *  sender has only the id the message was stamped with. */
const callsignsIn = (document: StateDocument) => (sessionId: string): string =>
  [...document.stations.flatMap((station) => station.sessions), ...document.archived.map((entry) => entry.session)]
    .find((session) => session.id === sessionId)?.callsign ?? sessionId

const undelivered = (
  session: SessionRecord,
  watermark: number,
): readonly SessionMessage[] =>
  (session.mail?.messages ?? []).filter(
    (message) =>
      message.revision > watermark &&
      !(message.from.kind === "agent" && message.from.sessionId === session.id),
  )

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
  const refused = new Map<string, SessionRecord>()
  const running = new Map<string, Promise<void>>()

  const mine = (session: SessionRecord): boolean =>
    session.machine === machineId

  const atBoot = writer.current()
  for (const session of [
    ...atBoot.stations.flatMap((station) => station.sessions),
    ...atBoot.archived.map((entry) => entry.session),
  ]) {
    if (mine(session)) handed.set(session.id, session.mail?.revision ?? 0)
  }

  const deliver = async (id: string): Promise<boolean> => {
    const session = findLive(writer.current(), id)
    if (session === undefined || !mine(session)) return false
    const watermark = handed.get(id) ?? 0
    const mailbox = session.mail
    if (mailbox === undefined || mailbox.revision <= watermark) return false
    const waiting = undelivered(session, watermark)
    if (waiting.length > 0) {
      try {
        if (!session.alive) await port.revive(id)
        if (session.run?.kind === "conversation") {
          await port.deliverMail(id, mailDeliveryMessage(waiting, callsignsIn(writer.current())), deliveryOf(waiting))
        }
      } catch (error) {
        refused.set(id, session)
        throw error
      }
      refused.delete(id)
    }
    handed.set(id, waiting[waiting.length - 1]?.revision ?? mailbox.revision)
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
  unsubscribe = writer.subscribe((document) => {
    const onTheBoard = new Set<string>()
    for (const station of document.stations) {
      for (const session of station.sessions) {
        if (!mine(session)) continue
        onTheBoard.add(session.id)
        if ((session.mail?.revision ?? 0) <= (handed.get(session.id) ?? 0)) continue
        if (refused.get(session.id) === session) continue
        schedule(session.id)
      }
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
    }
  })

  return {
    settled: async () => {
      await Promise.allSettled([...running.values()])
    },
  }
}

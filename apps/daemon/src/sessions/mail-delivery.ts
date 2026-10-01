/**
 * Mail delivery (§5): the daemon's own work of getting a committed message
 * to the session it was addressed to.
 *
 * `sessions.send` ends at a durable commit — a sender is not responsible
 * for its recipient's attention, and it holds no handle on the recipient's
 * process to be responsible with. This watcher is. It hears every committed
 * document and, for each mailbox that gained a message, speaks that message
 * into the lane:
 *
 *   - a conversation mid-turn takes it as a follow-up — it arrives the
 *     moment that turn ends, the way words sent to a busy agent always do —
 *     unless a message in the batch asked to steer, when the batch is
 *     spoken into the running turn through the program's steering mode;
 *   - a conversation that settled takes it as its next turn;
 *   - a stopped session is revived first, and a conversation then hears the
 *     message it stood up for — a revived pi resumes its session file with
 *     no prompt, so revive alone would leave it idle beside unread mail;
 *   - a terminal session has no channel to speak into: revive is its whole
 *     delivery, and its agent reads the mailbox as it stands up.
 *
 * Nothing here is a tool the agent must remember to call. Mail arrives.
 *
 * A watermark per session — the highest revision handed over — is what keeps
 * one message to one delivery: it moves only after the speaking succeeds, so
 * a lane that was compacting, or a revive that failed, is spoken to again.
 * A refusal is retried when that session's own record next moves, not on
 * every commit the board makes: an adapter is not worth a round trip for a
 * lane that has not changed since it refused.
 *
 * The watermark is in memory, seeded from the document this daemon boots on.
 * That is a deliberate bound and the one thing this file does not promise:
 * a message committed by a daemon that died before speaking it is not
 * re-spoken by its successor — it stays in the mailbox, read only by a
 * `sessions.messages` that asks for it. A durable `deliveredRevision` beside
 * the mailbox's own revision would close that window; nothing here pretends
 * it is closed.
 *
 * A session's own words are not delivered to it. A `to: user` message an
 * agent writes into its own mailbox is authored and received by the same
 * session; speaking it back would be a lane talking to itself.
 */

import type { DaemonScope } from "../runtime/daemon-runtime"
import type {
  MessageAuthor,
  MessageDelivery,
  SessionMessage,
} from "../../../../packages/tend/src/index"
import type { SessionRecord } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { admitOperation } from "../runtime/owned-operation"
import { findLive } from "./session-boards"
import { reporterOf, type Report } from "../runtime/report"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { MAIL_DELIVERY_HEADER, mailHeaderLine } from "../../../../packages/protocol/src/conversation-pages"

/** What one delivery needs of the host: stand the session up, and speak. */
export type MailDeliveryPort = {
  /** Stand a stopped session back up. A live one is a successful no-op. */
  revive(id: string): Promise<void>
  /** Speak words into a standing conversation, steering a running turn
   *  when asked and the program can. Refuses when it cannot. */
  deliverMail(id: string, message: string, delivery: MessageDelivery): Promise<void>
}

export type MailDelivery = {
  /** Deliveries running right now — what a test and every exit path await. */
  settled(): Promise<void>
}

export const MAIL_DELIVERY_CLOSED_MESSAGE =
  "The Tend daemon is stopping; this message stays in its mailbox."

/** Who said it, in the words the recipient reads. Ids, never inferred
 *  names: the author is wire truth and prints as such. */
const spokenAuthor = (from: MessageAuthor): string =>
  from.kind === "agent"
    ? `session ${from.sessionId}`
    : from.kind === "station"
      ? `station ${from.stationId}`
      : "the user"

/** A message's header line, from its stamped author and meta alone. A tag
 *  prints prefixed by the station that declared it, so two stations' `brief`
 *  never read as one; storage keeps the tag bare. */
const headerOf = (message: SessionMessage): string => {
  const via = message.meta.via
  return mailHeaderLine({
    from: spokenAuthor(message.from),
    via: via === undefined ? null : via.action === undefined ? via.stationId : `${via.stationId}/${via.action}`,
    tags: via === undefined ? [] : (message.meta.tags ?? []).map((tag) => `${via.stationId}/${tag}`),
    revision: message.revision,
  })
}

/** One turn's worth of coordination messages, as the lane reads them. They arrive
 *  together because they were committed together — one turn, not six.
 *
 *  The sentinel first line is what keeps this from passing for the person
 *  speaking: the agent reads them plainly labelled as coordination messages,
 *  each opened by one header line Tend writes from the message's metadata,
 *  and the transcript presents them separately from ordinary human chat. */
export const mailDeliveryMessage = (
  messages: readonly SessionMessage[],
): string =>
  [
    `${MAIL_DELIVERY_HEADER} Coordination messages delivered to this session — not ordinary human chat in this conversation.`,
    ...messages.map((message) => `${headerOf(message)}\n${message.body}`),
  ].join("\n\n")

/** One batch is one turn: it steers when any message in it asked to. */
const deliveryOf = (messages: readonly SessionMessage[]): MessageDelivery =>
  messages.some((message) => message.meta.delivery === "steer") ? "steer" : "queue"

/** The messages this session has not been handed yet, its own excluded. */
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
  /** Only this daemon's own sessions are delivered to; a mirrored record
   *  from another machine is its owner's to speak into. */
  machineId: string
  report?: Report
}): MailDelivery => {
  const { writer, port, machineId } = options
  const report = reporterOf(options.report)
  const scope = options.scope.child()
  /** The highest revision handed to each session. */
  const handed = new Map<string, number>()
  /** The record a session wore when it last refused. Until it wears another
   *  one, nothing about that lane has changed and a retry is a wasted
   *  adapter round trip. */
  const refused = new Map<string, SessionRecord>()
  const running = new Map<string, Promise<void>>()

  const mine = (session: SessionRecord): boolean =>
    session.machine === machineId

  /* Seeded from the board AND the archive, so a record that comes back from
     the archive is not delivered mail it already had. */
  const atBoot = writer.current()
  for (const session of [
    ...atBoot.stations.flatMap((station) => station.sessions),
    ...atBoot.archived.map((entry) => entry.session),
  ]) {
    if (mine(session)) handed.set(session.id, session.mail?.revision ?? 0)
  }

  /** One pass. True when it moved the watermark — that is, when there is
   *  reason to look again for mail that landed while it ran. */
  const deliver = async (id: string): Promise<boolean> => {
    const session = findLive(writer.current(), id)
    if (session === undefined || !mine(session)) return false
    const watermark = handed.get(id) ?? 0
    const mailbox = session.mail
    if (mailbox === undefined || mailbox.revision <= watermark) return false
    const waiting = undelivered(session, watermark)
    /* Nothing addressed to this lane — only its own words moved the
       revision — so the watermark goes past them with nothing spoken. */
    if (waiting.length > 0) {
      try {
        if (!session.alive) await port.revive(id)
        if (session.run?.kind === "conversation") {
          await port.deliverMail(id, mailDeliveryMessage(waiting), deliveryOf(waiting))
        }
      } catch (error) {
        refused.set(id, session)
        throw error
      }
      refused.delete(id)
    }
    /* Only now: a refusal above left the watermark where it was, and the
       message is spoken again when this lane next moves. */
    handed.set(id, waiting[waiting.length - 1]?.revision ?? mailbox.revision)
    return true
  }

  /** One delivery per session at a time, and another after it when the
   *  watermark moved: mail committed mid-delivery is never stranded waiting
   *  for a commit that may not come. */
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
        /* The same record that refused refuses again; the commit that moves
           this lane is the one that carries the retry. */
        if (refused.get(session.id) === session) continue
        schedule(session.id)
      }
    }
    /* A killed session's mailbox went with its record. Archive keeps one
       whole, so the archive is read only when an id has actually left the
       board — which is rare, and every other commit pays nothing for it. */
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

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
 *     moment that turn ends, the way words sent to a busy agent always do;
 *   - a conversation that settled takes it as its next turn;
 *   - a stopped session is revived first, and a conversation then hears the
 *     message it stood up for — a revived pi resumes its session file with
 *     no prompt, so revive alone would leave it idle beside unread mail;
 *   - a terminal session has no channel to speak into: revive is its whole
 *     delivery, and its agent reads the mailbox as it stands up.
 *
 * Nothing here is a tool the agent must remember to call. Mail arrives.
 *
 * A watermark per session — the highest revision handed over — is what
 * makes that exactly-once-ish: it moves only after delivery succeeds, so a
 * lane that was compacting, or a revive that failed, is spoken to again on
 * a later commit rather than losing the message. It is in memory and seeded
 * from the document this daemon boots on: mail said to a stopped session
 * while no daemon was running is read by that session out of its own
 * mailbox when it stands up, not re-spoken as if it were new.
 *
 * A session's own words are not delivered to it. The `to: user` note an
 * agent writes into its own mailbox for the person's Inbox is authored and
 * received by the same session; speaking it back would be a lane talking
 * to itself.
 */

import type { DaemonScope } from "../runtime/daemon-runtime"
import type {
  MessageAuthor,
  SessionMessage,
} from "../../../../packages/tend/src/index"
import type { SessionRecord, StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { report as defaultReport, type Report } from "../runtime/report"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { MAIL_DELIVERY_HEADER } from "../../../../packages/protocol/src/conversation-pages"

/** What one delivery needs of the host: stand the session up, and speak. */
export type MailDeliveryPort = {
  /** Stand a stopped session back up. A live one is a successful no-op. */
  revive(id: string): Promise<void>
  /** Speak words into a standing conversation. Refuses when it cannot. */
  deliverMail(id: string, message: string): Promise<void>
}

export type MailDelivery = {
  /** Deliveries running right now — what a test and every exit path await. */
  settled(): Promise<void>
}

/** Who said it, in the words the recipient reads. Ids, never inferred
 *  names: the author is wire truth and prints as such. */
const spokenAuthor = (from: MessageAuthor): string =>
  from.kind === "agent"
    ? `session ${from.sessionId}`
    : from.kind === "context"
      ? `context ${from.contextId}`
      : "the user"

/** One turn's worth of mail, as the lane reads it. The messages arrive
 *  together because they were committed together — one turn, not six.
 *
 *  The sentinel first line is what keeps this from passing for the person
 *  speaking: the agent reads mail plainly labelled as mail, with each
 *  message's own author and revision, and the transcript prints it in the
 *  mail voice rather than in the user's turn. */
export const mailDeliveryMessage = (
  messages: readonly SessionMessage[],
): string =>
  [
    `${MAIL_DELIVERY_HEADER} Coordination mail delivered to this session's mailbox — not words from the person in this conversation.`,
    ...messages.map(
      (message) =>
        `from ${spokenAuthor(message.from)} · message ${message.revision}\n${message.body}`,
    ),
  ].join("\n\n")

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

const findLive = (
  document: StateDocument,
  id: string,
): SessionRecord | undefined => {
  for (const context of document.contexts) {
    const session = context.sessions.find((candidate) => candidate.id === id)
    if (session !== undefined) return session
  }
  return undefined
}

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
  const report = options.report ?? defaultReport
  const scope = options.scope.child()
  /** The highest revision handed to each session, seeded from boot. */
  const handed = new Map<string, number>()
  const running = new Map<string, Promise<void>>()

  const mine = (session: SessionRecord): boolean =>
    session.machine === machineId

  /** Every session on the board and every archived one, so a record that
   *  comes back from the archive is not re-delivered mail it already had. */
  const everySession = (document: StateDocument): readonly SessionRecord[] => [
    ...document.contexts.flatMap((context) => context.sessions),
    ...document.archived.map((entry) => entry.session),
  ]

  for (const session of everySession(writer.current())) {
    if (mine(session)) handed.set(session.id, session.mail?.revision ?? 0)
  }

  const deliver = async (id: string): Promise<void> => {
    const session = findLive(writer.current(), id)
    if (session === undefined || !mine(session)) return
    const watermark = handed.get(id) ?? 0
    const mailbox = session.mail
    if (mailbox === undefined || mailbox.revision <= watermark) return
    const waiting = undelivered(session, watermark)
    /* Nothing addressed to this lane — only its own words moved the
       revision. Take the watermark past them so they are never re-read. */
    if (waiting.length === 0) {
      handed.set(id, mailbox.revision)
      return
    }
    const reached = waiting[waiting.length - 1]!.revision
    if (!session.alive) await port.revive(id)
    if (session.run?.kind === "conversation") {
      await port.deliverMail(id, mailDeliveryMessage(waiting))
    }
    /* Only now: a refusal above leaves the watermark where it was, and the
       next committed document — a summary write, a settle, a revive — is
       this delivery's retry. */
    handed.set(id, Math.max(handed.get(id) ?? 0, reached))
  }

  /** One delivery per session at a time, and one more after it when the
   *  document moved while it ran: mail committed mid-delivery is never
   *  stranded waiting for a commit that may not come. */
  const schedule = (id: string): void => {
    if (!scope.accepting) return
    const standing = running.get(id)
    if (standing !== undefined) return
    const started = (async () => {
      let watermark = -1
      while (scope.accepting && watermark !== (handed.get(id) ?? 0)) {
        watermark = handed.get(id) ?? 0
        await deliver(id)
      }
    })()
      .catch((error: unknown) => {
        report(`[tend] mail could not be delivered to "${id}":`, messageOf(error))
      })
      .finally(() => {
        if (running.get(id) === started) running.delete(id)
      })
    running.set(id, started)
  }

  let unsubscribe = () => {}
  scope.own(async () => {
    unsubscribe()
    await Promise.allSettled([...running.values()])
  })
  unsubscribe = writer.subscribe((document) => {
    /* Only the board is delivered into. Archive keeps the mailbox whole but
       takes the session off the board — there is nothing standing to speak
       to, and its watermark is kept precisely so a restore does not replay
       what was said before it was shelved. */
    for (const context of document.contexts) {
      for (const session of context.sessions) {
        if (!mine(session)) continue
        if ((session.mail?.revision ?? 0) > (handed.get(session.id) ?? 0)) {
          schedule(session.id)
        }
      }
    }
    /* A killed session's mailbox went with its record. Nothing is owed to
       an id that is on neither the board nor the archive. */
    const known = new Set(everySession(document).map((session) => session.id))
    for (const id of [...handed.keys()]) {
      if (!known.has(id) && !running.has(id)) handed.delete(id)
    }
  })

  return {
    settled: async () => {
      await Promise.allSettled([...running.values()])
    },
  }
}

import type { SessionMessage } from "../../../../packages/tend/src/index"
import { preRenameDigest } from "./pre-rename-spelling"
import type { ForgottenSend, MailboxRecord, SessionRecord, StateDocument } from "./state-document"

export type MailTail = { readonly messages: number; readonly bytes: number }

export const MAIL_TAIL: MailTail = { messages: 8, bytes: 32 * 1024 }
export const MAIL_TAIL_WITH_REFS: MailTail = { messages: 64, bytes: 128 * 1024 }
export const MAIL_FORGOTTEN_KEPT = 256

const mailTailOf = (session: SessionRecord): MailTail =>
  session.refs !== undefined && session.refs.length > 0 ? MAIL_TAIL_WITH_REFS : MAIL_TAIL

const bodyBytes = (body: string): number => Buffer.byteLength(body, "utf8")

/** What a send said, apart from who sent it (its id names the sender) and
 *  when: two sends under one key are the same send when these agree. A
 *  station's mail is the same whichever run sent it, so the run's stamp —
 *  its action and that action's tags — is not part of what it said. */
export const sendFingerprintOf = (message: Omit<SessionMessage, "revision">): string => {
  const runStamped = message.from.kind !== "station"
  return preRenameDigest([
    message.body,
    message.to?.kind ?? null,
    message.expectedInputRevision ?? null,
    message.advanceInputRevision ?? null,
    message.meta.delivery,
    message.meta.via?.stationId ?? null,
    runStamped ? message.meta.via?.action ?? null : null,
    runStamped ? message.meta.tags ?? [] : [],
  ])
}

const forgottenOf = (message: SessionMessage): ForgottenSend => ({ id: message.id, send: sendFingerprintOf(message) })

export const settledMailKept = (mailbox: MailboxRecord, tail: MailTail): MailboxRecord => {
  const settled = mailbox.messages.filter((message) => message.revision <= mailbox.spoken)
  let keptFrom = settled.length
  let keptBytes = 0
  while (keptFrom > 0 && settled.length - keptFrom < tail.messages) {
    const next = keptBytes + bodyBytes(settled[keptFrom - 1]!.body)
    if (keptFrom < settled.length && next > tail.bytes) break
    keptBytes = next
    keptFrom -= 1
  }
  if (keptFrom === 0) return mailbox
  const dropped = new Set(settled.slice(0, keptFrom))
  const messages = mailbox.messages.filter((message) => !dropped.has(message))
  return {
    revision: mailbox.revision,
    bytes: messages.reduce((sum, message) => sum + bodyBytes(message.body), 0),
    spoken: mailbox.spoken,
    messages,
    forgotten: [...(mailbox.forgotten ?? []), ...[...dropped].map(forgottenOf)].slice(-MAIL_FORGOTTEN_KEPT),
  }
}

export const sessionMailKept = (session: SessionRecord): SessionRecord => {
  if (session.mail === undefined || session.run?.kind !== "conversation") return session
  const mail = settledMailKept(session.mail, mailTailOf(session))
  return mail === session.mail ? session : { ...session, mail }
}

export const withSettledMailKept = (document: StateDocument): StateDocument | undefined => {
  let changed = false
  const kept = (session: SessionRecord): SessionRecord => {
    const next = sessionMailKept(session)
    if (next !== session) changed = true
    return next
  }
  const stations = document.stations.map((station) => {
    const sessions = station.sessions.map(kept)
    return sessions.every((session, index) => session === station.sessions[index]) ? station : { ...station, sessions }
  })
  const archived = document.archived.map((entry) => {
    const session = kept(entry.session)
    return session === entry.session ? entry : { ...entry, session }
  })
  return changed ? { ...document, stations, archived } : undefined
}

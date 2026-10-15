import type { SessionMessage } from "../../../../packages/tend/src/index"
import { preRenameDigest } from "./pre-rename-spelling"
import type { ForgottenSend, MailboxRecord, SessionRecord, StateDocument } from "./state-document"

export const MAIL_SETTLED_KEPT = 8
export const MAIL_SETTLED_KEPT_BYTES = 32 * 1024
export const MAIL_FORGOTTEN_KEPT = 256

const bodyBytes = (body: string): number => Buffer.byteLength(body, "utf8")

/** What a send said, apart from who sent it (its id names the sender) and
 *  when: two sends under one key are the same send when these agree. */
export const sendFingerprintOf = (message: Omit<SessionMessage, "revision">): string =>
  preRenameDigest([
    message.body,
    message.to?.kind ?? null,
    message.expectedInputRevision ?? null,
    message.advanceInputRevision ?? null,
    message.meta.delivery,
    message.meta.via?.stationId ?? null,
    message.meta.via?.action ?? null,
    message.meta.tags ?? [],
  ])

const forgottenOf = (message: SessionMessage): ForgottenSend => ({ id: message.id, send: sendFingerprintOf(message) })

export const settledMailKept = (mailbox: MailboxRecord): MailboxRecord => {
  const settled = mailbox.messages.filter((message) => message.revision <= mailbox.spoken)
  let keptFrom = settled.length
  let keptBytes = 0
  while (keptFrom > 0 && settled.length - keptFrom < MAIL_SETTLED_KEPT) {
    const next = keptBytes + bodyBytes(settled[keptFrom - 1]!.body)
    if (keptFrom < settled.length && next > MAIL_SETTLED_KEPT_BYTES) break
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
  const mail = settledMailKept(session.mail)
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

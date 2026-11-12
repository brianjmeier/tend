import { speakably } from "../../../../packages/protocol/src/errors"
import type { SessionMailAmongAnswer, SessionMailAmongInput, SessionMailAmongMessage, SessionMailEnd, SessionMessage, SessionPeerRef, SessionPeersAnswer } from "../../../../packages/tend/src/index"
import { RefOutOfReach } from "../../../../packages/tend/src/ref-reach"
import { SessionNotFound } from "../../../../packages/tend/src/turn-running"
import { stationTitlesOf } from "../conversations/conversation-state"
import { askCountsOf } from "../../../../packages/protocol/src/session-ask"
import { cloneRefs, glanceSummaryOf, type SessionRecord, type StateDocument } from "../state/state-document"
import { tendiesIn } from "../state/tendies"
import { findLive } from "./session-boards"

type PeerAsker =
  | { readonly kind: "agent"; readonly sessionId: string }
  | { readonly kind: "station"; readonly stationId: string; readonly own: readonly SessionRecord[] }

type PlacedSession = { readonly session: SessionRecord; readonly stationId: string; readonly archived: boolean }

const carries = (session: Pick<SessionRecord, "refs">, ref: SessionPeerRef): boolean =>
  (session.refs ?? []).some((carried) => carried.kind === ref.kind && carried.id === ref.id)

const pointsAt = (session: Pick<SessionRecord, "refs" | "unlisted">, ref: SessionPeerRef, stationId: string): boolean =>
  session.unlisted !== true && (session.refs ?? []).some((carried) => carried.kind === ref.kind && carried.id === ref.id && carried.target?.station === stationId)

const spoken = (ref: SessionPeerRef): string => `${ref.kind} "${ref.id}"`

const standingSession = (document: StateDocument, id: string): SessionRecord => {
  const session = findLive(document, id)
  if (session === undefined) throw new SessionNotFound(id)
  return session
}

const placedSessions = (document: StateDocument): PlacedSession[] => [
  ...tendiesIn(document).map(({ session, stationId }) => ({ session, stationId, archived: false })),
  ...document.archived.map(({ session, stationId }) => ({ session, stationId, archived: true })),
]

const isPeer = ({ session }: PlacedSession, ref: SessionPeerRef, askerId: string | null): boolean =>
  session.unlisted !== true && session.id !== askerId && carries(session, ref)

const requireReach = (document: StateDocument, placed: readonly PlacedSession[], ref: SessionPeerRef, asker: PeerAsker): void => {
  if (asker.kind === "agent") {
    if (!carries(standingSession(document, asker.sessionId), ref)) {
      throw new RefOutOfReach(ref, `You do not carry the ref ${spoken(ref)}: ask with a ref you carry.`)
    }
    return
  }
  if (!asker.own.some((session) => carries(session, ref)) && !placed.some(({ session }) => pointsAt(session, ref, asker.stationId))) {
    throw new RefOutOfReach(ref, `A station asks only for a ref its sessions carry or one that points at it: no session of "${asker.stationId}" carries the ref ${spoken(ref)}, and none points it at "${asker.stationId}".`)
  }
}

export const peersOf = (document: StateDocument, ref: SessionPeerRef, asker: PeerAsker): SessionPeersAnswer => {
  const placed = placedSessions(document)
  requireReach(document, placed, ref, asker)
  const askerId = asker.kind === "agent" ? asker.sessionId : null
  const titles = stationTitlesOf(() => document)
  return {
    sessions: placed
      .filter((placed) => isPeer(placed, ref, askerId))
      .map(({ session, stationId, archived }) => ({
        id: session.id,
        callsign: session.callsign,
        displayName: session.displayName,
        subtitle: session.subtitle ?? null,
        refs: cloneRefs(session.refs ?? []),
        station: { id: stationId, name: titles.station(stationId) },
        archived,
        glance: session.run?.kind === "conversation" ? { program: session.run.program, ...glanceSummaryOf(session.run), asks: askCountsOf(session.asks) } : null,
      })),
  }
}

export const requirePeer = (document: StateDocument, readerId: string, targetId: string): PlacedSession => {
  const refs = standingSession(document, readerId).refs ?? []
  return placedSessions(document).find((placed) =>
    placed.session.id === targetId && refs.some((ref) => isPeer(placed, ref, readerId)))
    ?? speakably(`The session "${targetId}" is not your peer: a session reads only the transcripts sessions.peers lists for a ref it carries.`)
}

type MailKey = { readonly at: string; readonly to: string; readonly revision: number }

const keyOf = (message: SessionMailAmongMessage): MailKey => ({ at: message.at, to: message.to.id, revision: message.revision })

const order = (left: string, right: string): number => Number(left > right) - Number(left < right)

const compareKeys = (left: MailKey, right: MailKey): number =>
  order(left.at, right.at) || order(left.to, right.to) || left.revision - right.revision

const cursorOf = (key: MailKey): string => JSON.stringify([key.at, key.to, key.revision])

const parsedCursor = (cursor: string): unknown => {
  try {
    return JSON.parse(cursor)
  } catch {
    return null
  }
}

const keyOfCursor = (cursor: string): MailKey => {
  const parsed = parsedCursor(cursor)
  if (!Array.isArray(parsed) || parsed.length !== 3 || typeof parsed[0] !== "string" || typeof parsed[1] !== "string" || !Number.isSafeInteger(parsed[2])) {
    speakably("The mail cursor is not one a page of sessions.mailAmong answered: pass its older cursor unchanged.")
  }
  return { at: parsed[0], to: parsed[1], revision: parsed[2] }
}

const endOf = (session: SessionRecord): SessionMailEnd => ({ id: session.id, callsign: session.callsign })

/** Who said a message among peers: the agent that sent it, or the agent
 *  that pressed the station action whose code sent it. */
const speakerOf = (message: SessionMessage): string | undefined => {
  if (message.from.kind === "agent") return message.from.sessionId
  const pressedBy = message.from.kind === "station" ? message.meta.via?.pressedBy : undefined
  return pressedBy?.kind === "agent" ? pressedBy.sessionId : undefined
}

const mailTo = (recipient: SessionRecord, members: ReadonlyMap<string, SessionRecord>): SessionMailAmongMessage[] =>
  (recipient.mail?.messages ?? []).flatMap((message) => {
    const speaker = speakerOf(message)
    const sender = speaker === undefined ? undefined : members.get(speaker)
    if (sender === undefined || sender.id === recipient.id || message.to !== undefined) return []
    return [{
      id: message.id,
      revision: message.revision,
      at: message.createdAt,
      from: endOf(sender),
      to: endOf(recipient),
      delivery: message.meta.delivery,
      body: message.body,
      tags: [...(message.meta.tags ?? [])],
      via: message.meta.via === undefined ? null : { ...message.meta.via },
      spoken: message.revision <= (recipient.mail?.spoken ?? 0),
    }]
  })

export const mailAmongOf = (document: StateDocument, input: SessionMailAmongInput, asker: PeerAsker): SessionMailAmongAnswer => {
  const placed = placedSessions(document)
  requireReach(document, placed, input.ref, asker)
  const members = new Map(placed
    .filter((placed) => isPeer(placed, input.ref, null))
    .map(({ session }) => [session.id, session]))
  const before = input.before === null ? null : keyOfCursor(input.before)
  const earlier = [...members.values()]
    .flatMap((recipient) => mailTo(recipient, members))
    .filter((message) => before === null || compareKeys(keyOf(message), before) < 0)
    .sort((left, right) => compareKeys(keyOf(left), keyOf(right)))
  const messages = earlier.slice(Math.max(0, earlier.length - input.limit))
  const oldest = messages[0]
  return { messages, older: oldest === undefined || earlier.length === messages.length ? null : cursorOf(keyOf(oldest)) }
}

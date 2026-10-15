import { speakably } from "../../../../packages/protocol/src/errors"
import type { SessionPeerRef, SessionPeersAnswer } from "../../../../packages/tend/src/index"
import { cloneRefs, type SessionRecord, type StateDocument } from "../state/state-document"

export type PeerAsker =
  | { readonly kind: "agent"; readonly sessionId: string }
  | { readonly kind: "station"; readonly stationId: string; readonly own: readonly SessionRecord[] }

export type PlacedSession = { readonly session: SessionRecord; readonly stationId: string; readonly archived: boolean }

const carries = (session: Pick<SessionRecord, "refs">, ref: SessionPeerRef): boolean =>
  (session.refs ?? []).some((carried) => carried.kind === ref.kind && carried.id === ref.id)

const spoken = (ref: SessionPeerRef): string => `${ref.kind} "${ref.id}"`

const standingSession = (document: StateDocument, id: string): SessionRecord =>
  document.stations.flatMap((station) => station.sessions).find((session) => session.id === id)
    ?? speakably(`The session "${id}" does not exist.`)

const placedSessions = (document: StateDocument): PlacedSession[] => [
  ...document.stations.flatMap((station) => station.sessions.map((session) => ({ session, stationId: station.id, archived: false }))),
  ...document.archived.map(({ session, stationId }) => ({ session, stationId, archived: true })),
]

const isPeer = ({ session }: PlacedSession, ref: SessionPeerRef, askerId: string | null): boolean =>
  session.unlisted !== true && session.id !== askerId && carries(session, ref)

const askerIdOf = (document: StateDocument, ref: SessionPeerRef, asker: PeerAsker): string | null => {
  if (asker.kind === "agent") {
    if (!carries(standingSession(document, asker.sessionId), ref)) {
      speakably(`You do not carry the ref ${spoken(ref)}: ask with a ref you carry.`)
    }
    return asker.sessionId
  }
  if (!asker.own.some((session) => carries(session, ref))) {
    speakably(`A station asks only for a ref its sessions carry: no session of "${asker.stationId}" carries the ref ${spoken(ref)}.`)
  }
  return null
}

export const peersOf = (document: StateDocument, ref: SessionPeerRef, asker: PeerAsker): SessionPeersAnswer => {
  const askerId = askerIdOf(document, ref, asker)
  const titles = new Map(document.stations.map((station) => [station.id, station.title]))
  return {
    sessions: placedSessions(document)
      .filter((placed) => isPeer(placed, ref, askerId))
      .map(({ session, stationId, archived }) => ({
        id: session.id,
        callsign: session.callsign,
        displayName: session.displayName,
        subtitle: session.subtitle ?? null,
        refs: cloneRefs(session.refs ?? []),
        station: { id: stationId, name: titles.get(stationId) ?? stationId },
        archived,
        glance: session.run?.kind === "conversation" ? { program: session.run.program, ...session.run.summary } : null,
      })),
  }
}

export const requirePeer = (document: StateDocument, readerId: string, targetId: string): PlacedSession => {
  const refs = standingSession(document, readerId).refs ?? []
  return placedSessions(document).find((placed) =>
    placed.session.id === targetId && refs.some((ref) => isPeer(placed, ref, readerId)))
    ?? speakably(`The session "${targetId}" is not your peer: a session reads only the transcripts sessions.peers lists for a ref it carries.`)
}

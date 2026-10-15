import { speakably } from "../../../../packages/protocol/src/errors"
import type { SessionPeer, SessionPeerRef, SessionPeersAnswer } from "../../../../packages/tend/src/index"
import { cloneRefs, type SessionRecord, type StateDocument } from "../state/state-document"

export type PeerAsker =
  | { readonly kind: "agent"; readonly sessionId: string }
  | { readonly kind: "station"; readonly stationId: string; readonly own: readonly SessionRecord[] }

const carries = (session: Pick<SessionRecord, "refs">, ref: SessionPeerRef): boolean =>
  (session.refs ?? []).some((carried) => carried.kind === ref.kind && carried.id === ref.id)

const spoken = (ref: SessionPeerRef): string => `${ref.kind} "${ref.id}"`

const standingSession = (document: StateDocument, id: string): SessionRecord =>
  document.stations.flatMap((station) => station.sessions).find((session) => session.id === id)
    ?? speakably(`The session "${id}" does not exist.`)

const peerOf = (session: SessionRecord, station: SessionPeer["station"], archived: boolean): SessionPeer => ({
  id: session.id,
  callsign: session.callsign,
  displayName: session.displayName,
  subtitle: session.subtitle ?? null,
  refs: cloneRefs(session.refs ?? []),
  station,
  archived,
  glance: session.run?.kind === "conversation" ? { program: session.run.program, ...session.run.summary } : null,
})

const requireReach = (document: StateDocument, ref: SessionPeerRef, asker: PeerAsker): string | null => {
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
  const excluded = requireReach(document, ref, asker)
  const titles = new Map(document.stations.map((station) => [station.id, station.title]))
  const candidates = [
    ...document.stations.flatMap((station) => station.sessions.map((session) =>
      ({ session, station: { id: station.id, name: station.title }, archived: false }))),
    ...document.archived.map((entry) =>
      ({ session: entry.session, station: { id: entry.stationId, name: titles.get(entry.stationId) ?? entry.stationId }, archived: true })),
  ]
  return {
    sessions: candidates
      .filter(({ session }) => session.unlisted !== true && session.id !== excluded && carries(session, ref))
      .map(({ session, station, archived }) => peerOf(session, station, archived)),
  }
}

export const requireSharedRef = (document: StateDocument, readerId: string, targetId: string): void => {
  const target = standingSession(document, targetId)
  if (!(standingSession(document, readerId).refs ?? []).some((ref) => carries(target, ref))) {
    speakably(`The session "${targetId}" shares no ref with you: a session reads only the transcripts of its peers.`)
  }
}

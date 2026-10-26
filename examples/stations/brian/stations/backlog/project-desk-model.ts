import type { ConversationGlance, SessionMailAmongMessage, SessionPeer, SessionPeerRef } from "tend"

import { messageOf } from "./lib/errors"
import { sessionStanding, type Standing } from "./lib/session-life"
import { PROJECT_REF_KIND, type Project } from "./lib/projects"
import type { PrsRead } from "./lib/published-prs"
import type { TicketRead } from "./desk-tickets"
import type { TicketGlance, TicketStanding } from "./sources/contract"

export type DeskTicket = TicketGlance
export type DeskGlance = Pick<ConversationGlance, "status" | "pendingRequests" | "asks" | "waitingForMemory">
export type DeskPeer = Pick<SessionPeer, "id" | "callsign" | "displayName" | "refs" | "station" | "archived"> & { readonly glance: DeskGlance | null }

export const glanceOnDesk = ({ status, pendingRequests, asks, waitingForMemory }: ConversationGlance): DeskGlance =>
  waitingForMemory === undefined ? { status, pendingRequests, asks } : { status, pendingRequests, asks, waitingForMemory }
export type DeskMessage = Pick<SessionMailAmongMessage, "id" | "revision" | "at" | "from" | "to" | "delivery" | "body">
export type ThreadPage = { readonly messages: readonly DeskMessage[]; readonly older: string | null }

export type TicketsRead = { readonly kind: "read"; readonly tickets: readonly DeskTicket[] } | { readonly kind: "unread"; readonly why: string }

export type DeskRead =
  | { readonly kind: "unknown"; readonly project: string }
  | { readonly kind: "known"; readonly project: Project; readonly tickets: TicketsRead; readonly peers: readonly DeskPeer[]; readonly prs: PrsRead; readonly thread: ThreadPage }

export type DeskIo = {
  readonly projectWithId: (id: string) => Promise<Project | null>
  readonly tickets: (project: Project, standing: TicketStanding, how: TicketRead) => Promise<readonly DeskTicket[]>
  readonly peers: (ref: SessionPeerRef) => Promise<readonly DeskPeer[]>
  readonly prs: (project: Project) => Promise<PrsRead>
  readonly thread: (ref: SessionPeerRef, before: string | null) => Promise<ThreadPage>
}

export const PROJECT_DESK_ACTION = "projectDesk"
export const PROJECT_THREAD_ACTION = "projectThread"
export const PROJECT_CLOSED_ACTION = "projectClosed"

/** Who reads a desk: the person, or an agent admitted only while it is on
 *  the project, as the project's lead is. */
export type DeskReader = { readonly kind: "user" } | { readonly kind: "agent"; readonly sessionId: string }

const refOf = (id: string): SessionPeerRef => ({ kind: PROJECT_REF_KIND, id })

const ticketsOf = (io: DeskIo, project: Project, standing: TicketStanding, how: TicketRead): Promise<TicketsRead> =>
  io.tickets(project, standing, how).then((tickets): TicketsRead => ({ kind: "read", tickets: [...tickets] }), (error: unknown): TicketsRead => ({ kind: "unread", why: messageOf(error) }))

const peersReached = async (io: DeskIo, id: string, reader: DeskReader): Promise<readonly DeskPeer[]> => {
  const peers = await io.peers(refOf(id))
  if (reader.kind === "agent" && !peers.some((peer) => peer.id === reader.sessionId)) throw new Error(`Project ${id}'s desk is read by the person, by the project's lead, or by a session on the project; this session is not on it.`)
  return peers
}

/** An agent reads a desk only for a project it is on. */
export const readProjectDesk = async (io: DeskIo, id: string, reader: DeskReader, how: TicketRead): Promise<DeskRead> => {
  const project = await io.projectWithId(id)
  if (project === null) return { kind: "unknown", project: id }
  const peers = await peersReached(io, id, reader)
  const [tickets, prs, thread] = await Promise.all([ticketsOf(io, project, "open", how), io.prs(project), io.thread(refOf(id), null)])
  return { kind: "known", project, tickets, peers: [...peers], prs, thread }
}

export const readClosedTickets = async (io: DeskIo, id: string, reader: DeskReader, how: TicketRead): Promise<TicketsRead> => {
  const project = await io.projectWithId(id)
  if (project === null) return { kind: "unread", why: `Backlog knows no open project ${id}` }
  await peersReached(io, id, reader)
  return ticketsOf(io, project, "closed", how)
}

export const readProjectThread = async (io: DeskIo, id: string, before: string, reader: DeskReader): Promise<ThreadPage> => {
  await peersReached(io, id, reader)
  return io.thread(refOf(id), before)
}

const TERMINAL: Standing = { dot: "idle", word: "terminal" }

export const peerStanding = (peer: Pick<DeskPeer, "glance">): Standing => (peer.glance === null ? TERMINAL : sessionStanding({ conversation: peer.glance }))

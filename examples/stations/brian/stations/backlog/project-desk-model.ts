import type { ConversationGlance, SessionMailAmongMessage, SessionMailEnd, SessionPeer, SessionPeerRef } from "tend"

import { messageOf } from "./lib/errors"
import { sessionStanding, type Standing } from "./lib/session-life"
import { filedOnTickets, onTickets, PROJECT_REF_KIND, projectLedBy, prsWorn, ticketOfRefs, type Project, type TicketKey } from "./lib/projects"
import type { PrsRead, PublishedPr } from "./lib/published-prs"
import { PRIORITY_WORD, STATUS_WORD } from "./presentation"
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

export type DeskWork = { readonly id: string; readonly name: string | null; readonly callsign: string; readonly station: string; readonly ticket: TicketKey | null; readonly standing: Standing }

export type TicketOpening = { readonly kind: "desk" } | { readonly kind: "linear"; readonly url: string } | { readonly kind: "none" }

export type TicketFacts = { readonly status: string; readonly priority: string; readonly cycle: string | null }

export type DeskPrRow = { readonly number: number; readonly title: string; readonly url: string; readonly ticket: TicketKey | null; readonly standing: Standing; readonly desk: { readonly station: string; readonly desk: string } }

export type DeskOnTicket = { readonly work: readonly DeskWork[]; readonly prs: readonly DeskPrRow[] }

export type DeskTicketRow = { readonly key: TicketKey; readonly title: string; readonly facts: TicketFacts; readonly opens: TicketOpening } & DeskOnTicket

export type ClosedRead = { readonly kind: "unasked" } | { readonly kind: "asking" } | TicketsRead

export type ClosedRows = { readonly kind: "unasked" } | { readonly kind: "asking" } | { readonly kind: "read"; readonly rows: readonly DeskTicketRow[] } | { readonly kind: "unread"; readonly why: string }

export type DeskWorkRead =
  | { readonly kind: "byTicket"; readonly tickets: readonly DeskTicketRow[]; readonly closed: ClosedRows; readonly elsewhere: DeskOnTicket }
  | { readonly kind: "unread"; readonly why: string; readonly sessions: readonly DeskWork[]; readonly prs: readonly DeskPrRow[] }

export type ProjectDesk =
  | { readonly kind: "unknown"; readonly project: string }
  | { readonly kind: "known"; readonly project: Project; readonly work: DeskWorkRead; readonly live: number; readonly prsReadAt: string | null }

const NAME_PARTS = " · "

const nameOf = (peer: DeskPeer, ticketTitle: string | null): string | null => {
  const own = peer.displayName.split(NAME_PARTS).filter((part) => part.trim() !== ticketTitle?.trim())
  return own.length === 0 ? null : own.join(NAME_PARTS)
}

const workOf = (peer: DeskPeer, ticketTitle: string | null): DeskWork => ({ id: peer.id, name: nameOf(peer, ticketTitle), callsign: peer.callsign, station: peer.station.name, ticket: ticketOfRefs(peer.refs), standing: peerStanding(peer) })

const opensOf = (ticket: DeskTicket, onPage: ReadonlySet<string>): TicketOpening => {
  if (onPage.has(ticket.id)) return { kind: "desk" }
  return ticket.url === null ? { kind: "none" } : { kind: "linear", url: ticket.url }
}

const isClosed = (ticket: DeskTicket): boolean => ticket.status === "done"

const statusWordOf = (ticket: DeskTicket): string => (isClosed(ticket) ? ticket.state : STATUS_WORD[ticket.status])

const factsOf = (ticket: DeskTicket): TicketFacts => ({ status: statusWordOf(ticket), priority: PRIORITY_WORD[ticket.priority], cycle: ticket.cycle === null ? null : `Cycle ${ticket.cycle}` })

const byManualOrder = (a: DeskTicket, b: DeskTicket): number => a.sortOrder - b.sortOrder

const closedTicketsOf = (closed: ClosedRead): readonly DeskTicket[] => (closed.kind === "read" ? closed.tickets : [])

const closedRowsOf = (closed: ClosedRead, rows: readonly DeskTicketRow[]): ClosedRows => (closed.kind === "read" ? { kind: "read", rows } : closed)

const prRowOf = (station: string) => (pr: PublishedPr): DeskPrRow => ({ number: pr.number, title: pr.title, url: pr.url, ticket: pr.ticket, standing: { dot: pr.state, word: pr.word }, desk: { station, desk: String(pr.number) } })

const workRead = (tickets: TicketsRead, closed: ClosedRead, working: readonly DeskPeer[], bare: readonly DeskPrRow[], onPage: ReadonlySet<string>): DeskWorkRead => {
  if (tickets.kind === "unread") return { kind: "unread", why: tickets.why, sessions: working.map((peer) => workOf(peer, null)), prs: [...bare] }
  const open = [...tickets.tickets].sort(byManualOrder)
  const shut = [...closedTicketsOf(closed)].sort(byManualOrder)
  const keys = [...open, ...shut].map((ticket) => ticket.id)
  const filed = onTickets(working, keys)
  const prsFiled = filedOnTickets(bare, keys, (pr) => pr.ticket)
  const rowOf = (ticket: DeskTicket): DeskTicketRow => ({
    key: ticket.id, title: ticket.title, facts: factsOf(ticket), opens: opensOf(ticket, onPage),
    work: (filed.byTicket.get(ticket.id) ?? []).map((peer) => workOf(peer, ticket.title)),
    prs: prsFiled.byTicket.get(ticket.id) ?? [],
  })
  return {
    kind: "byTicket",
    tickets: open.map(rowOf),
    closed: closedRowsOf(closed, shut.map(rowOf)),
    elsewhere: { work: filed.elsewhere.map((peer) => workOf(peer, null)), prs: prsFiled.elsewhere },
  }
}

/** A PR its lane works shows once, as that session. */
const barePrs = (read: PrsRead, working: readonly DeskPeer[]): DeskPrRow[] => {
  if (read.kind === "unpublished") return []
  const worked = new Set(working.flatMap((peer) => prsWorn(peer.refs)))
  return read.published.prs.filter((pr) => !worked.has(pr.number)).map(prRowOf(read.published.station))
}

const readAtOf = (read: PrsRead, bare: readonly DeskPrRow[]): string | null => (read.kind === "published" && bare.length > 0 ? read.published.readAt : null)

/** Tickets stand in the order Brian drags them into in Linear; a ticket
 *  opens its own desk when the page (`onPage`) lists it. */
export const deskModelOf = (read: DeskRead, closed: ClosedRead, onPage: ReadonlySet<string>): ProjectDesk => {
  if (read.kind === "unknown") return read
  const working = read.peers.filter((peer) => !peer.archived && projectLedBy(peer.refs) === null)
  const bare = barePrs(read.prs, working)
  return { kind: "known", project: read.project, work: workRead(read.tickets, closed, working, bare, onPage), live: working.length, prsReadAt: readAtOf(read.prs, bare) }
}

export type ThreadRow = {
  readonly id: string
  readonly from: SessionMailEnd
  readonly to: SessionMailEnd
  readonly delivery: DeskMessage["delivery"]
  readonly at: string
  readonly gist: string
  readonly body: string
  readonly place: { readonly session: string; readonly revision: number }
}

const gistOf = (body: string): string => body.split("\n").find((line) => line.trim() !== "")?.trim() ?? ""

const byMailOrder = (a: DeskMessage, b: DeskMessage): number => a.at.localeCompare(b.at) || a.to.id.localeCompare(b.to.id) || a.revision - b.revision

const unionOf = (a: readonly DeskMessage[], b: readonly DeskMessage[]): DeskMessage[] => [...new Map([...a, ...b].map((message) => [message.id, message] as const)).values()]

const meets = (held: ThreadPage, newest: ThreadPage): boolean => newest.messages.some((message) => held.messages.some((had) => had.id === message.id))

export const withOlder = (held: ThreadPage, page: ThreadPage): ThreadPage => ({ messages: unionOf(page.messages, held.messages), older: page.older })

const readBack = async (held: ThreadPage, read: ThreadPage, readBefore: (cursor: string) => Promise<ThreadPage>, pagesLeft: number): Promise<ThreadPage> => {
  if (meets(held, read)) return { messages: unionOf(held.messages, read.messages), older: held.older }
  if (read.older === null || pagesLeft === 0) return read
  return readBack(held, withOlder(read, await readBefore(read.older)), readBefore, pagesLeft - 1)
}

/** The thread held once a fresh newest page is read: when the page does not
 *  meet what was held, the pages before it are read until one does, so no
 *  message drops out; past `pagesAtMost` pages the thread begins again from
 *  what was read. */
export const caughtUp = (held: ThreadPage | null, newest: ThreadPage, readBefore: (cursor: string) => Promise<ThreadPage>, pagesAtMost: number): Promise<ThreadPage> =>
  held === null || newest.older === null ? Promise.resolve(newest) : readBack(held, newest, readBefore, pagesAtMost)

const partyOf = (end: SessionMailEnd): SessionMailEnd => ({ id: end.id, callsign: end.callsign })

/** Oldest first, the order the daemon took them in; a row's place is the
 *  recipient's transcript letter that heard it. */
export const threadOf = (messages: readonly DeskMessage[]): ThreadRow[] =>
  [...messages].sort(byMailOrder).map((message) => ({
    id: message.id,
    from: partyOf(message.from),
    to: partyOf(message.to),
    delivery: message.delivery,
    at: message.at,
    gist: gistOf(message.body),
    body: message.body,
    place: { session: message.to.id, revision: message.revision },
  }))

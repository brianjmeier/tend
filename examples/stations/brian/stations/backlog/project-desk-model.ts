import type { SessionMailAmongMessage, SessionPeer, SessionPeerRef } from "tend"
import type { DotState } from "tend/kit"

import { messageOf } from "./lib/errors"
import { filedOnTickets, onTickets, PROJECT_REF_KIND, projectLedBy, prsWorn, ticketOfRefs, type Project, type TicketKey } from "./lib/projects"
import type { PrsRead, PublishedPr } from "./lib/published-prs"
import { PRIORITY_WORD, STATUS_WORD } from "./presentation"
import type { TicketRead } from "./desk-tickets"
import type { TicketGlance, TicketStanding } from "./sources/contract"

type ConversationStatus = NonNullable<SessionPeer["glance"]>["status"]

export type DeskTicket = TicketGlance
export type DeskPr = PublishedPr
export type DeskPeer = Pick<SessionPeer, "id" | "callsign" | "displayName" | "refs" | "station" | "archived"> & { readonly status: ConversationStatus | null }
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
  /** The project's open pull requests as the PRs station last published them. */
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

/** What the project's desk shows, read through `io`: the project's open
 *  tickets from the source, `how` the reader asks, the sessions carrying its
 *  ref, its open pull requests, and the newest page of the mail among them.
 *  An agent reads it only for a project it is on. */
export const readProjectDesk = async (io: DeskIo, id: string, reader: DeskReader, how: TicketRead): Promise<DeskRead> => {
  const project = await io.projectWithId(id)
  if (project === null) return { kind: "unknown", project: id }
  const peers = await peersReached(io, id, reader)
  const [tickets, prs, thread] = await Promise.all([ticketsOf(io, project, "open", how), io.prs(project), io.thread(refOf(id), null)])
  return { kind: "known", project, tickets, peers: [...peers], prs, thread }
}

/** The project's closed tickets, read once someone unfolds them, for a
 *  reader the desk admits. */
export const readClosedTickets = async (io: DeskIo, id: string, reader: DeskReader, how: TicketRead): Promise<TicketsRead> => {
  const project = await io.projectWithId(id)
  if (project === null) return { kind: "unread", why: `Backlog knows no open project ${id}` }
  await peersReached(io, id, reader)
  return ticketsOf(io, project, "closed", how)
}

/** The page of the project's thread before `before`, for a reader the desk admits. */
export const readProjectThread = async (io: DeskIo, id: string, before: string, reader: DeskReader): Promise<ThreadPage> => {
  await peersReached(io, id, reader)
  return io.thread(refOf(id), before)
}

export type Standing = { readonly dot: DotState; readonly word: string }

const STANDING_OF_STATUS: Readonly<Record<ConversationStatus, Standing>> = {
  running: { dot: "working", word: "working" },
  compacting: { dot: "working", word: "compacting" },
  waiting: { dot: "needs", word: "needs you" },
  idle: { dot: "settled", word: "idle" },
  failed: { dot: "broken", word: "failed" },
  stopping: { dot: "stopping", word: "stopping" },
  exited: { dot: "resting", word: "resting" },
}

const TERMINAL: Standing = { dot: "idle", word: "terminal" }

/** A peer's standing on the desk: its conversation's status, a terminal's own. */
export const peerStanding = (peer: Pick<DeskPeer, "status">): Standing => (peer.status === null ? TERMINAL : STANDING_OF_STATUS[peer.status])

const RESTING: Standing = { dot: "resting", word: "resting" }

/** A session's standing on the desk: its conversation's status, resting
 *  once its program stops. */
export const conversationStanding = (session: { readonly alive: boolean; readonly conversation?: { readonly status: ConversationStatus } }): Standing => {
  if (!session.alive || session.conversation === undefined) return RESTING
  return STANDING_OF_STATUS[session.conversation.status]
}

export type DeskWork = { readonly id: string; readonly name: string | null; readonly callsign: string; readonly station: string; readonly ticket: TicketKey | null; readonly standing: Standing }

export type TicketOpening = { readonly kind: "desk" } | { readonly kind: "linear"; readonly url: string } | { readonly kind: "none" }

export type TicketFacts = { readonly status: string; readonly priority: string; readonly cycle: string | null }

/** A pull request no session works on: its state as PRs draws it, opening
 *  its desk on the PRs station that published it. */
export type DeskPrRow = { readonly number: number; readonly title: string; readonly url: string; readonly ticket: TicketKey | null; readonly standing: Standing; readonly desk: { readonly station: string; readonly desk: string } }

/** What stands on a ticket: the sessions working it, and its pull requests no session works. */
export type DeskOnTicket = { readonly work: readonly DeskWork[]; readonly prs: readonly DeskPrRow[] }

export type DeskTicketRow = { readonly key: TicketKey; readonly title: string; readonly facts: TicketFacts; readonly opens: TicketOpening } & DeskOnTicket

/** The closed tickets as the desk holds them: not asked for until someone
 *  unfolds them, then being read, then read or not. */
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

const prRowOf = (station: string) => (pr: DeskPr): DeskPrRow => ({ number: pr.number, title: pr.title, url: pr.url, ticket: pr.ticket, standing: { dot: pr.state, word: pr.word }, desk: { station, desk: String(pr.number) } })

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

/** The pull requests no working session wears: a PR its lane works shows
 *  once, as that session. */
const barePrs = (read: PrsRead, working: readonly DeskPeer[]): DeskPrRow[] => {
  if (read.kind === "unpublished") return []
  const worked = new Set(working.flatMap((peer) => prsWorn(peer.refs)))
  return read.published.prs.filter((pr) => !worked.has(pr.number)).map(prRowOf(read.published.station))
}

/** When PRs read the pull requests the desk shows; null when it shows none. */
const readAtOf = (read: PrsRead, bare: readonly DeskPrRow[]): string | null => (read.kind === "published" && bare.length > 0 ? read.published.readAt : null)

/** The desk a read draws: open tickets, then closed ones once read, each in
 *  the order Brian drags them into in Linear, with the live work and the
 *  pull requests no session works on each; and a ticket opening its own
 *  desk when the page (`onPage`) lists it. */
export const projectDeskOf = (read: DeskRead, closed: ClosedRead, onPage: ReadonlySet<string>): ProjectDesk => {
  if (read.kind === "unknown") return read
  const working = read.peers.filter((peer) => !peer.archived && projectLedBy(peer.refs) === null)
  const bare = barePrs(read.prs, working)
  return { kind: "known", project: read.project, work: workRead(read.tickets, closed, working, bare, onPage), live: working.length, prsReadAt: readAtOf(read.prs, bare) }
}

export type ThreadParty = { readonly id: string; readonly callsign: string }

export type ThreadRow = {
  readonly id: string
  readonly from: ThreadParty
  readonly to: ThreadParty
  readonly delivery: DeskMessage["delivery"]
  readonly at: string
  readonly gist: string
  readonly body: string
  readonly place: { readonly session: string; readonly revision: number }
}

const gistOf = (body: string): string => body.split("\n").find((line) => line.trim() !== "")?.trim() ?? ""

const byMailOrder = (a: DeskMessage, b: DeskMessage): number => a.at.localeCompare(b.at) || a.to.id.localeCompare(b.to.id) || a.revision - b.revision

export type HeldThread = { readonly messages: readonly DeskMessage[]; readonly older: string | null }

const unionOf = (a: readonly DeskMessage[], b: readonly DeskMessage[]): DeskMessage[] => [...new Map([...a, ...b].map((message) => [message.id, message] as const)).values()]

const meets = (held: HeldThread, newest: ThreadPage): boolean => newest.messages.some((message) => held.messages.some((had) => had.id === message.id))

/** The thread held once the page before its cursor is read. */
export const withOlder = (held: HeldThread, page: ThreadPage): HeldThread => ({ messages: unionOf(page.messages, held.messages), older: page.older })

const readBack = async (held: HeldThread, read: HeldThread, readBefore: (cursor: string) => Promise<ThreadPage>, pagesLeft: number): Promise<HeldThread> => {
  if (meets(held, read)) return { messages: unionOf(held.messages, read.messages), older: held.older }
  if (read.older === null || pagesLeft === 0) return read
  return readBack(held, withOlder(read, await readBefore(read.older)), readBefore, pagesLeft - 1)
}

/** The thread held once a fresh newest page is read: when the page does not
 *  meet what was held, the pages before it are read until one does, so no
 *  message drops out; past `pagesAtMost` pages the thread begins again from
 *  what was read. */
export const caughtUp = (held: HeldThread | null, newest: ThreadPage, readBefore: (cursor: string) => Promise<ThreadPage>, pagesAtMost: number): Promise<HeldThread> =>
  held === null || newest.older === null ? Promise.resolve(newest) : readBack(held, newest, readBefore, pagesAtMost)

const partyOf = (end: DeskMessage["from"]): ThreadParty => ({ id: end.id, callsign: end.callsign })

/** The thread oldest first: the order the daemon took them in. Each end is
 *  its session's callsign; a row's place is the recipient's transcript
 *  letter that heard it. */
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

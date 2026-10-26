import type { BoardOp, Tend } from "tend"
import { readWholeBoard } from "tend/kit"

import { onTickets, prsWorn, projectLedBy, type Project, type TicketKey } from "./lib/projects"
import { holderName, type FeedEntry, type Lease } from "./lib/pr-leases"
import type { PrsRead } from "./lib/published-prs"
import { peerStanding, type DeskPeer, type TicketsRead } from "./project-desk-model"
import { STATUS_WORD } from "./presentation"

export const STATUS_BOARD = "project"
export const STATUS_PAGE = "status"
const PAGE_WIDTH = 1100
const PAGE_HEIGHT = 640

export type StatusInput = {
  readonly project: Project
  readonly tickets: TicketsRead
  readonly peers: readonly DeskPeer[]
  readonly prs: PrsRead
  readonly questionsOn: (ticket: TicketKey) => readonly StatusQuestion[]
  readonly leases: readonly Lease[]
  readonly feed: readonly FeedEntry[]
}

const MOVED_AT_MOST = 8

/** A question for Brian on a ticket, and the session that asked it. */
export type StatusQuestion = { readonly question: string; readonly session: string | null }

export type StatusWorker = { readonly id: string; readonly callsign: string; readonly name: string; readonly station: string; readonly word: string; readonly questions: number }
export type StatusPr = { readonly number: number; readonly word: string; readonly holder: string | null; readonly gates: readonly string[] }
export type StatusRow = { readonly ticket: TicketKey; readonly title: string; readonly state: string; readonly prs: readonly StatusPr[]; readonly workers: readonly StatusWorker[]; readonly questions: readonly string[] }
export type NeedsBrian = { readonly text: string; readonly session: { readonly id: string; readonly callsign: string } | null }
export type ProjectStatus = { readonly project: string; readonly needs: readonly NeedsBrian[]; readonly moved: readonly NeedsBrian[]; readonly rows: readonly StatusRow[]; readonly unread: string | null }

const workerOf = (peer: DeskPeer): StatusWorker => ({
  id: peer.id, callsign: peer.callsign, name: peer.displayName, station: peer.station.name, word: peerStanding(peer).word, questions: peer.glance?.asks.open ?? 0,
})

const askerOf = (peers: readonly DeskPeer[], asked: StatusQuestion): NeedsBrian["session"] => {
  const asker = peers.find((peer) => peer.id === asked.session)
  return asker === undefined ? null : { id: asker.id, callsign: asker.callsign }
}

const needsOfWorker = (peer: DeskPeer, ticket: TicketKey): NeedsBrian[] =>
  peerStanding(peer).dot === "needs" ? [{ text: `${peer.callsign} on ${ticket} needs you`, session: { id: peer.id, callsign: peer.callsign } }] : []

const prOf = (leases: readonly Lease[]) => (pr: { readonly number: number; readonly word: string }): StatusPr => {
  const lease = leases.find((held) => held.pr === pr.number)
  const holder = lease?.holder ?? null
  return { number: pr.number, word: pr.word, holder: holder === null ? null : holderName(holder), gates: lease?.gates.map((gate) => gate.name) ?? [] }
}

const WRITERS: Readonly<Record<string, string>> = { prs: "Pull Requests", brian: "Brian", unattributed: "someone outside Tend" }

/** The newest writes the project's feed holds, newest first. */
const movedOf = (feed: readonly FeedEntry[], peers: readonly DeskPeer[]): NeedsBrian[] =>
  [...feed].sort((a, b) => b.at.localeCompare(a.at)).slice(0, MOVED_AT_MOST).map((entry) => {
    const by = peers.find((peer) => peer.id === entry.by)
    const who = by?.callsign ?? WRITERS[entry.by] ?? entry.by
    return { text: `${entry.at.slice(0, 16).replace("T", " ")} · #${entry.pr} ${entry.what} by ${who}`, session: by === undefined ? null : { id: by.id, callsign: by.callsign } }
  })

const needsOfPr = (pr: StatusPr & { readonly state: string }, workers: readonly DeskPeer[]): NeedsBrian[] => {
  if (pr.state !== "needs") return []
  const lane = workers.find((peer) => prsWorn(peer.refs).includes(pr.number))
  return [{ text: `#${pr.number} waits on you: ${pr.word}`, session: lane === undefined ? null : { id: lane.id, callsign: lane.callsign } }]
}

/** One row per open ticket of the project, in Linear's order: its state,
 *  its PRs as PRs last published them, the Workers on it, and the question
 *  Backlog holds for Brian on it; above them, what waits on Brian now. */
export const projectStatusOf = (input: StatusInput): ProjectStatus => {
  const moved = movedOf(input.feed, input.peers)
  if (input.tickets.kind === "unread") return { project: input.project.name, needs: [], moved, rows: [], unread: input.tickets.why }
  const tickets = [...input.tickets.tickets].sort((a, b) => a.sortOrder - b.sortOrder)
  const working = input.peers.filter((peer) => !peer.archived && projectLedBy(peer.refs) === null)
  const filed = onTickets(working, tickets.map((ticket) => ticket.id))
  const prs = input.prs.kind === "published" ? input.prs.published.prs : []
  const rows = tickets.map((ticket) => {
    const workers = filed.byTicket.get(ticket.id) ?? []
    const own = prs.filter((pr) => pr.ticket?.toUpperCase() === ticket.id.toUpperCase())
    const questions = input.questionsOn(ticket.id)
    return {
      row: { ticket: ticket.id, title: ticket.title, state: STATUS_WORD[ticket.status], prs: own.map(prOf(input.leases)), workers: workers.map(workerOf), questions: questions.map((asked) => asked.question) },
      needs: [
        ...questions.map((asked) => ({ text: `${ticket.id}: ${asked.question}`, session: askerOf(input.peers, asked) })),
        ...workers.flatMap((peer) => needsOfWorker(peer, ticket.id)),
        ...own.flatMap((pr) => needsOfPr({ ...prOf(input.leases)(pr), state: pr.state }, workers)),
      ],
    }
  })
  return { project: input.project.name, needs: rows.flatMap((row) => row.needs), moved, rows: rows.map((row) => row.row), unread: null }
}

const escaped = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

const sessionLink = (session: { readonly id: string; readonly callsign: string }): string =>
  `<a data-board-session="${escaped(session.id)}" class="tend-chip">${escaped(session.callsign)}</a>`

const needsLine = (need: NeedsBrian): string =>
  `<li>${escaped(need.text)}${need.session === null ? "" : ` · switch into ${sessionLink(need.session)}`}</li>`

const workerLine = (worker: StatusWorker): string =>
  `<div>${sessionLink(worker)} ${escaped(worker.word)} <span class="tend-meta">${escaped(worker.station)}${worker.questions === 0 ? "" : ` · ${worker.questions} open ${worker.questions === 1 ? "question" : "questions"}`}</span></div>`

const prLine = (pr: StatusPr): string => {
  const facts = [...(pr.holder === null ? [] : [`held by ${pr.holder}`]), ...(pr.gates.length === 0 ? [] : [`gates: ${pr.gates.join(", ")}`])]
  return `<div>#${pr.number} ${escaped(pr.word)}${facts.length === 0 ? "" : ` <span class="tend-meta">${escaped(facts.join(" · "))}</span>`}</div>`
}

const movedBlock = (moved: readonly NeedsBrian[]): string =>
  moved.length === 0 ? "" : `<h2>What moved lately</h2><ul>${moved.map((line) => `<li>${escaped(line.text)}${line.session === null ? "" : ` · ${sessionLink(line.session)}`}</li>`).join("")}</ul>`

const rowLine = (row: StatusRow): string => [
  "<tr>",
  `<td><span class="tend-meta">${escaped(row.ticket)}</span> ${escaped(row.title)}</td>`,
  `<td>${escaped(row.state)}</td>`,
  `<td>${row.prs.map(prLine).join("")}</td>`,
  `<td>${row.workers.map(workerLine).join("")}</td>`,
  `<td>${row.questions.map((question) => `<div>${escaped(question)}</div>`).join("")}</td>`,
  "</tr>",
].join("")

const needsBlock = (needs: readonly NeedsBrian[]): string =>
  needs.length === 0
    ? `<div class="tend-callout is-good">Nothing waits on you.</div>`
    : `<div class="tend-callout is-warn"><strong>Needs you now</strong><ul>${needs.map(needsLine).join("")}</ul></div>`

const bodyOf = (status: ProjectStatus): string => {
  if (status.unread !== null) return `<div class="tend-callout is-bad">Linear could not be read: ${escaped(status.unread)}</div>${movedBlock(status.moved)}`
  const rows = status.rows.length === 0 ? `<p class="tend-meta">No open tickets.</p>` : `<table class="tend-table"><thead><tr><th>Ticket</th><th>State</th><th>PR</th><th>Workers</th><th>Open questions</th></tr></thead><tbody>${status.rows.map(rowLine).join("")}</tbody></table>`
  return `${needsBlock(status.needs)}${movedBlock(status.moved)}${rows}`
}

/** The status page as Backlog draws it: a page of its own, never a timer's. */
export const statusPageOf = (status: ProjectStatus): string =>
  `<style>body{max-width:none}</style><h1>${escaped(status.project)}</h1>${bodyOf(status)}`

type HtmlShape = { readonly id: string; readonly kind: "html"; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly html: string }

const isHtml = (shape: { readonly id: string; readonly kind: string }): shape is HtmlShape & { readonly drawnBy?: string } => shape.kind === "html"

/** Keeps each lead's status page: a pass whose page reads as the board's
 *  already does writes nothing; a changed one replaces it where the person
 *  left it. */
export const createStatusPages = (station: string) => {
  const drawn = new Map<string, string>()
  return {
    keep: async (tend: Pick<Tend, "board">, lead: string, project: Project, html: string): Promise<void> => {
      if (drawn.get(lead) === html) return
      const board = await readWholeBoard(tend, { session: lead, board: STATUS_BOARD })
      const standing = board.shapes.find((shape) => shape.id === STATUS_PAGE)
      const placed = standing !== undefined && isHtml(standing) ? standing : null
      if (placed?.html === html) {
        drawn.set(lead, html)
        return
      }
      const page = { id: STATUS_PAGE, kind: "html" as const, x: placed?.x ?? 0, y: placed?.y ?? 0, w: placed?.w ?? PAGE_WIDTH, h: placed?.h ?? PAGE_HEIGHT, html, drawnBy: station }
      const ops: BoardOp[] = board.revision === 0 ? [{ op: "rename", name: project.name }, { op: "add", shape: page }] : [standing === undefined ? { op: "add", shape: page } : { op: "replace", shape: page }]
      await tend.board.patch({ session: lead, board: STATUS_BOARD, ops, ...(board.revision === 0 ? { create: true } : {}) })
      drawn.set(lead, html)
    },
  }
}

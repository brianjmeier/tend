/**
 * A world into what Brian sees, through the code behind the page. This is
 * the one file the tests lean on that knows the implementation: the
 * ticket's shape, the memory's, how a row is drawn. Swap the code, rewrite
 * this file, keep the tests.
 */

import { MAX_ATTEMPTS } from "../lib/lanes/memory"
import { EMPTY_MEMORY, type Memory, type Session, type Subject } from "../memory"
import { countOf, flatten, pageOf, PLATES } from "../page"
import { leadWordOf, NOT_DONE, type BacklogDrawLike, type DrawnRow, type FilterClause } from "../presentation"
import { stampOf, stampThrough } from "../rules"
import type { Ticket as SourceTicket, TicketComment } from "../sources/contract"
import { drawnRowOf } from "../view"
import { ME, NOW, type Clause, type Plate, type Remembered, type Seen, type World, type WorldTicket } from "./world"

const HOUR_MS = 3_600_000

export const STATE_NAME = { triage: "Triage", backlog: "Backlog", prioritized: "Prioritized", inProgress: "In Progress", inReview: "In Review", done: "Done" } as const

const nowOf = (world: World) => Date.parse(world.now ?? NOW)

/** The posted spec is a comment on the ticket, as the source shows it; the memory names it by its stamp. */
const specCommentId = (id: string) => `c-${id}-spec`
const commentsOf = (given: WorldTicket, now: number): TicketComment[] => {
  const at = (hoursAgo: number) => new Date(now - hoursAgo * HOUR_MS).toISOString()
  const spoken = (given.comments ?? []).map((comment, index) => ({ id: `c-${given.id}-${index + 1}`, body: `${comment.by}: ${comment.body}`, at: at(comment.hoursAgo ?? 1) }))
  const spec = given.remembered?.spec
  const posted = spec === undefined ? [] : [{ id: specCommentId(given.id), body: spec.body, at: at(spec.hoursAgo ?? 2) }]
  return [...spoken, ...posted].sort((one, other) => Date.parse(one.at) - Date.parse(other.at))
}
/** A ticket changed since a posted spec carries a change after it; without a spec on it, the memory's stale stamp says so alone. */
const changeOf = (given: WorldTicket): string[] => (given.remembered?.changedSinceSpec === true && given.remembered.spec !== undefined ? ["Edited since the spec."] : [])

export const ticketOf = (given: WorldTicket, world: World): SourceTicket => {
  const now = nowOf(world)
  const title = given.title ?? `Ticket ${given.id}`
  const body = given.body ?? ""
  const comments = commentsOf(given, now)
  const status = given.status ?? "backlog"
  return {
    id: given.id, title, body,
    text: [title, body, ...comments.map((comment) => comment.body), ...changeOf(given)].join("\n\n"),
    url: given.url ?? `https://linear.app/the/issue/${given.id}`,
    project: given.project ?? null,
    parent: given.parent ?? null,
    priority: given.priority ?? "none",
    status, state: STATE_NAME[status],
    cycle: given.cycle ?? null,
    blockedBy: given.blockedBy ?? [],
    assignee: given.assignee === undefined ? ME : given.assignee,
    updatedAt: new Date(now - (given.updatedHoursAgo ?? 1) * HOUR_MS).toISOString(),
    comments,
    isGone: false,
  }
}

const sessionOf = (id: string, state: "running" | "resting" | undefined, now: number): Session => ({ id, running: state !== "resting", checkout: "", startedAt: now, lastActiveAt: now })

const questionsText = (questions: string[]) => ["The builder sent the ticket back to Spec with questions:", ...questions.map((question) => `- ${question}`)].join("\n")

const HELD_FOR_YOUR_EYES = "held for your eyes"

/** The worker's word as the world remembers it: given outright at this stamp, else the draft's own hold, else none. */
const landingOf = (remembered: Remembered, stamp: string): Memory["landing"] => {
  if (remembered.landing !== undefined) return { ...remembered.landing, stamp }
  if (remembered.draft === undefined) return null
  return { by: "spec", stamp, land: false, why: remembered.draft.why ?? HELD_FOR_YOUR_EYES }
}

/** The stamp the spec lane handled the ticket at: through the posted spec's comment where one is on the ticket, else today's text — or a stale one, for a ticket changed since a spec it does not show. */
const specStampOf = (given: WorldTicket, ticket: SourceTicket, stamp: string): string => {
  const posted = (ticket.comments ?? []).findIndex((comment) => comment.id === specCommentId(given.id))
  if (posted !== -1) return stampThrough(ticket, posted + 1)
  return given.remembered?.changedSinceSpec === true ? "older" : stamp
}

export const memoryOf = (given: WorldTicket, ticket: SourceTicket, world: World): Memory => {
  const remembered: Remembered = given.remembered ?? {}
  const now = nowOf(world)
  const stamp = stampOf({ ticket, memory: EMPTY_MEMORY })
  const sessions = remembered.sessions ?? {}
  const specced = remembered.specced === true || remembered.changedSinceSpec === true
  return {
    ...EMPTY_MEMORY,
    actedAt: now,
    sessions: {
      ...(sessions.spec === undefined ? {} : { spec: sessionOf(sessions.spec.id, sessions.spec.state, now) }),
      ...(sessions.start === undefined ? {} : { start: sessionOf(sessions.start.id, sessions.start.state, now) }),
    },
    handled: { ...(specced ? { spec: specStampOf(given, ticket, stamp) } : {}), ...(remembered.landing === undefined ? {} : { [remembered.landing.by]: stamp }) },
    refs: remembered.pr === undefined ? [] : [{ kind: "pr", id: remembered.pr.id, ...(remembered.pr.url === undefined ? {} : { url: remembered.pr.url }) }],
    draft: remembered.draft === undefined ? null : { kind: "spec", body: remembered.draft.body, land: false, why: remembered.draft.why ?? HELD_FOR_YOUR_EYES },
    landing: landingOf(remembered, stamp),
    question: remembered.ask?.question ?? null,
    instruction: remembered.backToSpec === undefined ? null : questionsText(remembered.backToSpec),
    failedAt: remembered.gaveUp === true ? stamp : null,
    failedCount: remembered.gaveUp === true ? MAX_ATTEMPTS : 0,
    pending: remembered.pending ?? null,
    actionError: remembered.refusal ?? null,
    mutedAt: remembered.muted === true ? "*" : null,
  }
}

const drawnOf = (given: WorldTicket, subject: Subject, world: World): DrawnRow => {
  const remembered = given.remembered ?? {}
  const switches = { speccing: world.switches?.speccing ?? "off", starting: world.switches?.starting ?? "off" } as const
  const row = drawnRowOf(subject, world.me ?? ME, switches, nowOf(world))
  const ask = remembered.ask
  return {
    ...row,
    ask: ask === undefined ? null : { id: ask.id ?? `ask-${given.id}`, from: ask.from ?? remembered.sessions?.start?.id ?? remembered.sessions?.spec?.id ?? "sess-asker", question: ask.question, kind: ask.kind ?? "text", options: ask.options ?? [] },
    wait: remembered.wait ?? null,
  }
}

export const rowsOf = (world: World): DrawnRow[] =>
  world.tickets.map((given) => {
    const ticket = ticketOf(given, world)
    return drawnOf(given, { ticket, memory: memoryOf(given, ticket, world) }, world)
  })

const DEFAULT_CLAUSES: readonly FilterClause[] = [{ assignee: "me", status: NOT_DONE }, { cycle: "current", status: NOT_DONE }]

const clauseOf = (clause: Clause): FilterClause => clause

/** The draw the page renders, for tests that mount the view. */
export const drawOf = (world: World): BacklogDrawLike => {
  const rows = rowsOf(world)
  const filter = world.filter ?? {}
  return {
    rows,
    switches: { speccing: world.switches?.speccing ?? "off", starting: world.switches?.starting ?? "off" },
    sources: world.sources ?? ["Linear · THE"],
    filter: {
      current: filter.clauses === undefined ? DEFAULT_CLAUSES : filter.clauses.map(clauseOf),
      saved: DEFAULT_CLAUSES,
      isDefault: filter.isDefault ?? filter.clauses === undefined,
      choices: {
        cycles: filter.cycles ?? [{ number: 41, relative: "previous" }, { number: 42, relative: "current", starts: "2026-09-08", ends: "2026-09-21" }, { number: 43, relative: "next" }],
        assignees: (filter.assignees ?? ["alan", "mariana"]).map((member) => (typeof member === "string" ? { id: member, name: member } : member)),
        projects: filter.projects ?? [...new Set(rows.map((row) => row.project).filter((project): project is string => project !== null))],
      },
      listed: filter.listed ?? rows.length,
      cost: filter.cost ?? "fast",
    },
    readAge: (world.readAgeMinutes ?? 12) * 60_000,
    restingUntil: null,
    inbox: [],
  }
}

const seenOf = (row: DrawnRow): Seen => ({
  id: row.id, plate: row.plate, headline: row.headline, tone: row.headlineTone,
  lead: leadWordOf(row),
  priority: row.priority, status: row.status, parent: row.parent,
  isMuted: row.isMuted, refusal: row.actionError,
  dot: row.state,
})

/** Every row on the page, in the order the page draws them. */
export const seenRows = (rows: DrawnRow[]): Seen[] => {
  const page = pageOf(rows)
  return PLATES.flatMap((plate) => flatten(page[plate]).map((row) => seenOf(row as DrawnRow)))
}

export const seen = (world: World): Seen[] => seenRows(rowsOf(world))

/** The one row of a ticket. */
export const seenTicket = (world: World, id: string): Seen => {
  const row = seen(world).find((candidate) => candidate.id === id)
  if (row === undefined) throw new Error(`${id} is not on the page.`)
  return row
}

/** Which tickets each plate shows, in order — a sub-issue after its parent. */
export const page = (world: World): Record<Plate, string[]> => {
  const drawn = pageOf(rowsOf(world))
  return Object.fromEntries(PLATES.map((plate) => [plate, flatten(drawn[plate]).map((row) => row.id)])) as Record<Plate, string[]>
}

/** How many rows each plate holds. */
export const counts = (world: World): Record<Plate, number> => {
  const drawn = pageOf(rowsOf(world))
  return Object.fromEntries(PLATES.map((plate) => [plate, countOf(drawn[plate])])) as Record<Plate, number>
}

export { ME, NOW }

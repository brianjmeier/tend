
import { MAX_ATTEMPTS } from "../lib/lanes/memory"
import { begin, complete, emptyLedger, type Ledger } from "../lib/rules-engine"
import { EMPTY_MEMORY, type Memory, type Session, type Subject } from "../memory"
import { projectsNamed, type Project } from "../lib/projects"
import { countOf, flatten, nodesOf, pageOf } from "../page"
import { leadWordOf, NOT_DONE, type BacklogDrawLike, type DrawnRow, type FilterClause } from "../presentation"
import { routeOf } from "../policy"
import { stampOf, stampThrough } from "../rules"
import type { Ticket as SourceTicket, TicketComment } from "../sources/contract"
import { drawnRowOf } from "../view"
import { PLATES, perPlate } from "../view-presentation"
import { ME, NOW, type Clause, type Plate, type Remembered, type Seen, type World, type WorldTicket } from "./world"

const HOUR_MS = 3_600_000

export const STATE_NAME = { triage: "Triage", backlog: "Backlog", prioritized: "Prioritized", inProgress: "In Progress", inReview: "In Review", done: "Done" } as const

const nowOf = (world: World) => Date.parse(world.now ?? NOW)

/** The team's projects as facets read them: the world's, else every name a ticket carries. */
export const projectsKnown = (world: World): Project[] =>
  (world.projects ?? [...new Set(world.tickets.flatMap((ticket) => (ticket.project === undefined ? [] : [ticket.project])))]).map((name) => ({ id: `project-${name}`, name }))

const specCommentId = (id: string) => `c-${id}-spec`
const commentsOf = (given: WorldTicket, now: number): TicketComment[] => {
  const at = (hoursAgo: number) => new Date(now - hoursAgo * HOUR_MS).toISOString()
  const spoken = (given.comments ?? []).map((comment, index) => ({ id: `c-${given.id}-${index + 1}`, body: `${comment.by}: ${comment.body}`, at: at(comment.hoursAgo ?? 1) }))
  const spec = given.remembered?.spec
  const posted = spec === undefined ? [] : [{ id: specCommentId(given.id), body: spec.body, at: at(spec.hoursAgo ?? 2) }]
  return [...spoken, ...posted].sort((one, other) => Date.parse(one.at) - Date.parse(other.at))
}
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
    project: given.project === undefined ? null : { id: `project-${given.project}`, name: given.project },
    parent: given.parent ?? null,
    priority: given.priority ?? "none",
    status, state: STATE_NAME[status],
    cycle: given.cycle ?? null,
    sortOrder: 0,
    blockedBy: given.blockedBy ?? [],
    assignee: given.assignee === undefined ? ME : given.assignee,
    estimate: given.estimate ?? null,
    updatedAt: new Date(now - (given.updatedHoursAgo ?? 1) * HOUR_MS).toISOString(),
    comments,
    isGone: false,
  }
}

const sessionOf = (id: string, state: "running" | "resting" | undefined, now: number): Session => ({ id, running: state !== "resting", heldBy: null, checkout: "", startedAt: now, lastActiveAt: now })

const questionsText = (questions: string[]) => ["The builder sent the ticket back to Spec with questions:", ...questions.map((question) => `- ${question}`)].join("\n")

const HELD_FOR_YOUR_EYES = "held for your eyes"

const landingOf = (remembered: Remembered, stamp: string): Memory["landing"] => {
  if (remembered.landing !== undefined) return { heldFor: [], ...remembered.landing, stamp }
  if (remembered.draft === undefined) return null
  return { by: "spec", stamp, land: false, why: remembered.draft.why ?? HELD_FOR_YOUR_EYES, heldFor: [] }
}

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
    question: remembered.ask === undefined ? null : { text: remembered.ask.question, options: [] },
    instruction: remembered.backToSpec === undefined ? null : { text: questionsText(remembered.backToSpec), by: "station" },
    troubles: remembered.trouble === undefined ? [] : [{ kind: "station", lane: null, at: stamp, since: 0, attempts: 1, retryable: false, why: remembered.trouble, wait: 0, routed: true }],
    failures: remembered.gaveUp === true ? { spec: { at: stamp, count: MAX_ATTEMPTS, why: "", retryable: true, by: "worker" as const, limitsKnown: true } } : {},
    pending: remembered.pending ?? null,
    actionError: remembered.refusal ?? null,
    mutedAt: remembered.muted === true ? "*" : null,
  }
}

const ledgerOf = (subject: Subject): Ledger => {
  if (subject.memory.handled.spec === undefined) return emptyLedger()
  const route = routeOf(subject, "spec")
  const begun = begin(emptyLedger(), { route, scope: subject.ticket.id, ids: [`spec:${subject.ticket.id}`] })
  return complete(begun.state, { route, assignmentId: begun.assignment.id, scope: subject.ticket.id })
}

const drawnOf = (given: WorldTicket, subject: Subject, world: World): DrawnRow => {
  const remembered = given.remembered ?? {}
  const row = drawnRowOf(subject, world.me ?? ME, nowOf(world), ledgerOf(subject))
  return { ...row, wait: remembered.wait ?? null }
}

const askedOf = (given: WorldTicket): Pick<Subject, "asked"> | Record<string, never> => {
  const remembered = given.remembered ?? {}
  const ask = remembered.ask
  if (ask === undefined) return {}
  return { asked: { session: remembered.sessions?.spec?.id ?? remembered.sessions?.start?.id ?? "sess-asker", questions: [{ text: ask.question, options: (ask.options ?? []).map((label) => ({ label, consequence: "" })) }] } }
}

export const rowsOf = (world: World): DrawnRow[] =>
  world.tickets.map((given) => {
    const ticket = ticketOf(given, world)
    return drawnOf(given, { ticket, memory: memoryOf(given, ticket, world), ...askedOf(given), ...(given.remembered?.buildsOnceSpecced === true ? { buildsOnceSpecced: true as const } : {}), ...(given.remembered?.specStalled === undefined ? {} : { specStalled: given.remembered.specStalled }) }, world)
  })

const DEFAULT_CLAUSES: readonly FilterClause[] = [{ assignee: "me", status: NOT_DONE }, { cycle: "current", status: NOT_DONE }]

const clauseOf = (clause: Clause): FilterClause => clause

export const drawOf = (world: World): BacklogDrawLike => {
  const rows = rowsOf(world)
  const filter = world.filter ?? {}
  return {
    rows,
    projects: projectsNamed(projectsKnown(world), rows),
    switches: { speccing: world.switches?.speccing ?? "off", starting: world.switches?.starting ?? "off" },
    sources: world.sources ?? ["Linear · THE"],
    filter: {
      current: filter.clauses === undefined ? DEFAULT_CLAUSES : filter.clauses.map(clauseOf),
      saved: DEFAULT_CLAUSES,
      isDefault: filter.isDefault ?? filter.clauses === undefined,
      choices: {
        cycles: filter.cycles ?? [{ number: 41, relative: "previous" }, { number: 42, relative: "current", starts: "2026-09-08", ends: "2026-09-21" }, { number: 43, relative: "next" }],
        assignees: (filter.assignees ?? ["alan", "mariana"]).map((member) => (typeof member === "string" ? { id: member, name: member } : member)),
        projects: filter.projects?.map((name) => ({ id: `project-${name}`, name })) ?? [...new Map(rows.flatMap((row) => (row.project === null ? [] : [[row.project.id, row.project] as const]))).values()],
      },
      listed: filter.listed ?? rows.length,
      cost: filter.cost ?? "fast",
    },
    readAge: (world.readAgeMinutes ?? 12) * 60_000,
    restingUntil: null,
    unreadable: null,
  }
}

const seenOf = (row: DrawnRow): Seen => ({
  id: row.id, plate: row.plate, headline: row.headline, tone: row.headlineTone,
  lead: leadWordOf(row),
  priority: row.priority, status: row.status, parent: row.parent,
  isMuted: row.isMuted, refusal: row.actionError,
  dot: row.state,
})

export const seenRows = (rows: DrawnRow[], projects: readonly Project[]): Seen[] => {
  const page = pageOf(rows, projects)
  return PLATES.flatMap((plate) => flatten(nodesOf(page[plate])).map((row) => seenOf(row as DrawnRow)))
}

export const seen = (world: World): Seen[] => seenRows(rowsOf(world), projectsKnown(world))

export const seenTicket = (world: World, id: string): Seen => {
  const row = seen(world).find((candidate) => candidate.id === id)
  if (row === undefined) throw new Error(`${id} is not on the page.`)
  return row
}

export const page = (world: World) => {
  const drawn = pageOf(rowsOf(world), projectsKnown(world))
  return perPlate((plate) => flatten(nodesOf(drawn[plate])).map((row) => row.id))
}

export const counts = (world: World) => {
  const drawn = pageOf(rowsOf(world), projectsKnown(world))
  return perPlate((plate) => countOf(nodesOf(drawn[plate])))
}

export { ME, NOW }

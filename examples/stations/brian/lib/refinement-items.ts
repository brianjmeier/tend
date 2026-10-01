// refinement-items.ts — what Backlog publishes of a refinement prep for Day to read (DAY-03), and the two requests the prep travels on. Backlog owns the prep: the meeting it is for, the projects Brian put in it, the agent on each project and the presenting agent, and per ticket its spec state, blockers, its assignee, the open questions its agent noted and the proposals waiting on Brian's Post; Day reads it, reminds, links and shows progress, and interprets nothing else. `prepare-refinement` is Day asking Backlog, on Brian's press, to set the prep up for a meeting with the projects he chose; `propose-action-points` is Backlog asking Day, on the presenting agent's word after the meeting, to propose Brian's own action points as Later rows he takes. One durable file under the publisher's state root, written on its tick and bounded. Imports decode, durable-file, private-state, published-items (types), text.

import { join } from "node:path"

import { boundedLine, isRecord } from "./decode"
import { loadDurableFile, saveDurableFile } from "./durable-file"
import { stateRoot } from "./private-state"
import { SPEC_STATES, type SpecState } from "./published-items"
import { clip } from "./text"

export const REFINEMENT_FILE = "refinement.json"

/** The meeting a prep is for, as Day's calendar read it: its title and when it starts and ends, milliseconds since the epoch. */
export type Meeting = { title: string; start: number; end: number }

/** The request Day opens with Backlog (tend.requests) once Brian pressed for it: prepare this meeting's refinement over these projects — added to the prep that stands for the same meeting — and, where he named them, only these tickets. */
export const PREPARE_REFINEMENT = "prepare-refinement"
export type PrepareRefinement = { meeting: Meeting; projects: string[]; tickets?: string[] }
/** Backlog's answer: the projects the prep holds now. */
export type Prepared = { projects: string[] }

/** The request Backlog opens with Day once the presenting agent read the meeting: propose each of Brian's own action points to him, as a Later row he takes or drops. */
export const PROPOSE_ACTION_POINTS = "propose-action-points"
export type ActionPoint = { title: string; reason: string }
export type ProposeActionPoints = { meeting: Meeting; points: ActionPoint[] }
export type ActionPointsProposed = { proposed: number }

/** An agent of the prep, by its session, and whether that session stands. */
export type Agent = { sessionId: string; isAlive: boolean }
/** A proposal waiting on a ticket for Brian's Post, in one word; several stack on one ticket. `assign` gives the ticket to a member. */
export type ProposalWord = "spec" | "split" | "move" | "assign" | "update" | "comment" | "create"
export const PROPOSAL_WORDS: readonly ProposalWord[] = ["spec", "split", "move", "assign", "update", "comment", "create"]
export type RefinementTicket = { key: string; title: string; assignee: string; spec: SpecState; blockedBy: string[]; questions: string[]; proposals: ProposalWord[] }
/** One project's standing: specced, being specced, not specced; with open questions; with a proposal waiting; split into sub-issues. */
export type Summary = { specced: number; speccing: number; none: number; open: number; proposed: number; split: number }
export type RefinementProject = { name: string; agent: Agent | null; summary: Summary; tickets: RefinementTicket[] }
/** The prep as Backlog last wrote it: `meeting` null while no prep stands; `isFollowedUp` once the presenting agent was asked to read the meeting. */
export type Refinement = { publishedAt: number; meeting: Meeting | null; presenter: Agent | null; isFollowedUp: boolean; projects: RefinementProject[] }

export const NO_REFINEMENT: Refinement = { publishedAt: 0, meeting: null, presenter: null, isFollowedUp: false, projects: [] }

export const PROJECTS_AT_MOST = 20
export const TICKETS_AT_MOST = 100
export const QUESTIONS_AT_MOST = 10
export const POINTS_AT_MOST = 20
const TITLE_AT_MOST = 200
const KEY_AT_MOST = 64
const SESSION_AT_MOST = 200
const QUESTION_AT_MOST = 500
const BLOCKERS_AT_MOST = 50
/** A request's input is at most 16 KiB of JSON (tend.requests). */
const REQUEST_AT_MOST_BYTES = 16 * 1024

export const refinementPath = (environment: Readonly<Record<string, string | undefined>>, publisher: string): string => join(stateRoot(environment, publisher), REFINEMENT_FILE)

const lineOf = (text: string, limit: number): string => clip(text.replace(/\s+/g, " ").trim(), limit)

const isInstant = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0
const isMeeting = (value: unknown): value is Meeting => isRecord(value) && boundedLine(value.title, TITLE_AT_MOST) && isInstant(value.start) && isInstant(value.end) && value.end >= value.start
const isLines = (value: unknown, most: number, limit: number): value is string[] => Array.isArray(value) && value.length <= most && value.every((line) => boundedLine(line, limit))
const isAgent = (value: unknown): value is Agent => isRecord(value) && boundedLine(value.sessionId, SESSION_AT_MOST) && typeof value.isAlive === "boolean"
const isAgentOrNone = (value: unknown): value is Agent | null => value === null || isAgent(value)
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0
const SUMMARY_KEYS: readonly (keyof Summary)[] = ["specced", "speccing", "none", "open", "proposed", "split"]
const isSummary = (value: unknown): value is Summary => isRecord(value) && SUMMARY_KEYS.every((key) => isCount(value[key]))
const NOBODY = ""
const PROPOSALS_AT_MOST = 20
const isAssignee = (value: unknown): value is string => value === NOBODY || boundedLine(value, TITLE_AT_MOST)
const isProposals = (value: unknown): value is ProposalWord[] => Array.isArray(value) && value.length <= PROPOSALS_AT_MOST && value.every((word) => PROPOSAL_WORDS.includes(word as ProposalWord))
const isTicket = (value: unknown): value is RefinementTicket =>
  isRecord(value) && boundedLine(value.key, KEY_AT_MOST) && boundedLine(value.title, TITLE_AT_MOST) && SPEC_STATES.includes(value.spec as SpecState) &&
  isLines(value.blockedBy, BLOCKERS_AT_MOST, KEY_AT_MOST) && isLines(value.questions, QUESTIONS_AT_MOST, QUESTION_AT_MOST) && isAssignee(value.assignee) && isProposals(value.proposals)
const isProject = (value: unknown): value is RefinementProject =>
  isRecord(value) && boundedLine(value.name, TITLE_AT_MOST) && isAgentOrNone(value.agent) && isSummary(value.summary) && Array.isArray(value.tickets) && value.tickets.length <= TICKETS_AT_MOST && value.tickets.every(isTicket)

const decodeRefinement = (value: unknown): Refinement => {
  const isShape = isRecord(value) && isInstant(value.publishedAt) && (value.meeting === null || isMeeting(value.meeting)) && isAgentOrNone(value.presenter) &&
    typeof value.isFollowedUp === "boolean" && Array.isArray(value.projects) && value.projects.length <= PROJECTS_AT_MOST && value.projects.every(isProject)
  if (!isShape) throw new Error("Not a published refinement.")
  return value as Refinement
}

const boundedTicket = (ticket: RefinementTicket): RefinementTicket => ({
  key: ticket.key,
  title: lineOf(ticket.title, TITLE_AT_MOST),
  spec: ticket.spec,
  blockedBy: ticket.blockedBy.slice(0, BLOCKERS_AT_MOST),
  questions: ticket.questions.slice(0, QUESTIONS_AT_MOST).map((question) => lineOf(question, QUESTION_AT_MOST)).filter((question) => question !== ""),
  assignee: lineOf(ticket.assignee, TITLE_AT_MOST),
  proposals: ticket.proposals.slice(0, PROPOSALS_AT_MOST),
})

const boundedRefinement = (refinement: Refinement): Refinement => ({
  ...refinement,
  ...(refinement.meeting === null ? {} : { meeting: { ...refinement.meeting, title: lineOf(refinement.meeting.title, TITLE_AT_MOST) } }),
  projects: refinement.projects.slice(0, PROJECTS_AT_MOST).map((project) => ({ ...project, name: lineOf(project.name, TITLE_AT_MOST), tickets: project.tickets.slice(0, TICKETS_AT_MOST).map(boundedTicket) })),
})

export const publishRefinement = (path: string, refinement: Refinement): Promise<void> => saveDurableFile(path, boundedRefinement(refinement))

/** What the publisher last wrote; nothing written, or a file that does not read as one, is no prep. */
export const readRefinement = async (path: string): Promise<Refinement> => {
  const loaded = await loadDurableFile(path, { decode: decodeRefinement, missing: () => NO_REFINEMENT })
  return loaded.ok ? loaded.value : NO_REFINEMENT
}

const bytesOf = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length
const isNames = (value: unknown, most: number, limit: number): value is string[] => isLines(value, most, limit) && value.length > 0

/** A `prepare-refinement` input as Backlog reads it: a meeting, at least one project, and the tickets only when Brian named some; anything else is none. */
export const decodePrepareRefinement = (value: unknown): PrepareRefinement | null => {
  if (!isRecord(value) || !isMeeting(value.meeting) || !isNames(value.projects, PROJECTS_AT_MOST, TITLE_AT_MOST) || bytesOf(value) > REQUEST_AT_MOST_BYTES) return null
  if (value.tickets !== undefined && !isLines(value.tickets, TICKETS_AT_MOST, KEY_AT_MOST)) return null
  return { meeting: { title: value.meeting.title, start: value.meeting.start, end: value.meeting.end }, projects: [...value.projects], ...(value.tickets === undefined ? {} : { tickets: [...value.tickets] }) }
}

/** Backlog's answer to `prepare-refinement`; one that is not one is none. */
export const decodePrepared = (value: unknown): Prepared | null =>
  isRecord(value) && isLines(value.projects, PROJECTS_AT_MOST, TITLE_AT_MOST) ? { projects: [...value.projects] } : null

const isPoint = (value: unknown): value is ActionPoint => isRecord(value) && boundedLine(value.title, TITLE_AT_MOST) && boundedLine(value.reason, TITLE_AT_MOST)

/** A `propose-action-points` input as a reader sends it: each point one clipped line with its reason, empty ones dropped; none at all, or more than fit, is refused saying so. */
export const actionPointsOf = (meeting: Meeting, points: readonly ActionPoint[]): ProposeActionPoints => {
  const kept = points.map((point) => ({ title: lineOf(point.title, TITLE_AT_MOST), reason: lineOf(point.reason, TITLE_AT_MOST) })).filter((point) => point.title !== "" && point.reason !== "")
  if (kept.length === 0) throw new Error("Propose at least one action point, each with a title and a reason.")
  if (kept.length > POINTS_AT_MOST) throw new Error(`Propose at most ${POINTS_AT_MOST} action points at once.`)
  return { meeting: { ...meeting, title: lineOf(meeting.title, TITLE_AT_MOST) }, points: kept }
}

/** A `propose-action-points` input as Day reads it; anything else is none. */
export const decodeProposeActionPoints = (value: unknown): ProposeActionPoints | null => {
  if (!isRecord(value) || !isMeeting(value.meeting) || !Array.isArray(value.points) || value.points.length === 0 || value.points.length > POINTS_AT_MOST || !value.points.every(isPoint)) return null
  return { meeting: { title: value.meeting.title, start: value.meeting.start, end: value.meeting.end }, points: value.points.map((point) => ({ title: point.title, reason: point.reason })) }
}

/** Day's answer to `propose-action-points`; one that is not one is none. */
export const decodeActionPointsProposed = (value: unknown): ActionPointsProposed | null =>
  isRecord(value) && isCount(value.proposed) ? { proposed: value.proposed } : null

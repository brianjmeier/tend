// refinement.ts — a refinement prep (DAY-03, Brian's answers of 2026-10-01): the meeting it is for, the projects Brian put in it (each with only the tickets he named, or all of them), one agent per project that he specs with, and one presenting agent whose board is the meeting's material and who, once the meeting ended, reads its Fireflies transcript into proposals. Every agent of the prep only proposes: the tracker changes on Brian's Post (actions.ts `proposesOnly`). What each agent is told, what it wears, what it may call, which listing the prep adds to the read, and the prep as Day reads it. Imports briefs, conversation, published, memory and sources/contract; no Tend import — the record's file is refinement-record.ts.

import { lines } from "./briefs"
import type { Reading } from "./conversation"
import type { Clause, Patch } from "./sources/contract"
import { OPEN_STATUSES } from "./sources/contract"
import type { Meeting, PrepareRefinement, ProposalWord, Refinement, RefinementProject, RefinementTicket, Summary } from "./lib/refinement-items"
import { specStateOf } from "./published"
import type { Proposal, Subject } from "./memory"
import type { WorkerLaunchRef as WornRef } from "./lib/worker-roster"

export type PrepProject = { name: string; agent: string | null; tickets: string[] }
/** `questions`: the open questions each ticket's agent noted, by the ticket's id; `isFollowedUp` once the presenting agent was asked to read the meeting. */
export type Prep = { meeting: Meeting; projects: PrepProject[]; presenter: string | null; startedAt: number; isFollowedUp: boolean; questions: Record<string, string[]> }

/** The ref every agent of the prep wears: `project:<name>` for a project's agent, `presenter` for the presenting one. */
export const REFINEMENT_AGENT = "refinement-agent"
const PROJECT = "project:"
const PRESENTER = "presenter"
/** How long after the meeting ends the presenting agent is asked to read it: the transcript takes a while to land. */
export const FOLLOW_UP_AFTER_MS = 30 * 60_000

type Glance = { id: string; alive?: boolean; refs?: readonly WornRef[] }

const refOf = (session: Glance) => session.refs?.find((ref) => ref.kind === REFINEMENT_AGENT)
export const isRefinementAgent = (session: Glance): boolean => refOf(session) !== undefined
export const isPresenter = (session: Glance): boolean => refOf(session)?.id === PRESENTER
export const projectAgentRefs = (project: string): WornRef[] => [{ kind: REFINEMENT_AGENT, id: `${PROJECT}${project}` }]
export const presenterRefs = (): WornRef[] => [{ kind: REFINEMENT_AGENT, id: PRESENTER }]

const isSameMeeting = (left: Meeting, right: Meeting): boolean => left.start === right.start && left.title === right.title

const ticketsJoined = (standing: readonly string[], asked: readonly string[] | undefined): string[] => {
  if (standing.length === 0 || asked === undefined || asked.length === 0) return []
  return [...new Set([...standing, ...asked])]
}

/** A project Brian added again keeps its agent; the tickets he named join the ones named before, and naming none takes the whole project. */
const projectsJoined = (standing: readonly PrepProject[], asked: PrepareRefinement): PrepProject[] => {
  const added = asked.projects.filter((name) => !standing.some((project) => project.name === name)).map((name): PrepProject => ({ name, agent: null, tickets: asked.tickets ?? [] }))
  const kept = standing.map((project) => (asked.projects.includes(project.name) ? { ...project, tickets: ticketsJoined(project.tickets, asked.tickets) } : project))
  return [...kept, ...added]
}

/** The prep after Brian's start: the projects join the one standing for the same meeting; another meeting starts a prep of its own. */
export const preparedWith = (standing: Prep | null, asked: PrepareRefinement, at: number): Prep => {
  if (standing === null || !isSameMeeting(standing.meeting, asked.meeting)) {
    return { meeting: asked.meeting, projects: projectsJoined([], asked), presenter: null, startedAt: at, isFollowedUp: false, questions: {} }
  }
  return { ...standing, projects: projectsJoined(standing.projects, asked) }
}

export const withAgent = (prep: Prep, project: string, sessionId: string): Prep =>
  ({ ...prep, projects: prep.projects.map((each) => (each.name === project ? { ...each, agent: sessionId } : each)) })
export const withPresenter = (prep: Prep, sessionId: string): Prep => ({ ...prep, presenter: sessionId })
export const followedUp = (prep: Prep): Prep => ({ ...prep, isFollowedUp: true })

/** The open questions an agent noted on a ticket; none clears them. */
export const withQuestions = (prep: Prep, ticket: string, questions: readonly string[]): Prep => {
  const { [ticket]: _, ...rest } = prep.questions
  const kept = questions.map((question) => question.trim()).filter((question) => question !== "")
  return { ...prep, questions: kept.length === 0 ? rest : { ...rest, [ticket]: kept } }
}

/** The prep whose presenting agent is due to read the meeting, with that agent; none before, after it was told, or without one. */
export const followUpDue = (prep: Prep | null, now: number): { prep: Prep; presenter: string } | null => {
  if (prep === null || prep.presenter === null || prep.isFollowedUp || now < prep.meeting.end + FOLLOW_UP_AFTER_MS) return null
  return { prep, presenter: prep.presenter }
}

/** What the prep adds to the source's read: every open ticket of its projects, whoever holds it and whatever its cycle. */
export const prepClauses = (prep: Prep | null): Clause[] =>
  prep === null || prep.projects.length === 0 ? [] : [{ assignee: "anyone", cycle: "any", status: OPEN_STATUSES, project: prep.projects.map((project) => project.name) }]

const isInProject = (project: PrepProject) => (subject: Subject): boolean =>
  !subject.ticket.isGone && subject.ticket.project === project.name && (project.tickets.length === 0 || project.tickets.includes(subject.ticket.id))

/** The project an agent of the prep works, by its session; the presenting agent works every one. */
export const projectOfAgent = (prep: Prep | null, sessionId: string): PrepProject | undefined => prep?.projects.find((project) => project.agent === sessionId)

/** The subjects a project of the prep holds, in the source's order. */
export const subjectsOf = (project: PrepProject, subjects: readonly Subject[]): Subject[] => subjects.filter(isInProject(project))

const PROPOSAL_WORD_OF: { readonly [K in Proposal["kind"]]: (draft: Extract<Proposal, { kind: K }>) => ProposalWord } = {
  spec: () => "spec",
  comment: () => "comment",
  create: (draft) => (draft.tickets.some((ticket) => ticket.parent !== undefined) ? "split" : "create"),
  update: (draft) => updateWordOf(draft.patch),
}
/** An update names what it changes first: the project it moves to, the member it gives the ticket to, else any planning field. */
const updateWordOf = (patch: Patch): ProposalWord => {
  if (patch.project !== undefined) return "move"
  return patch.assignee === undefined ? "update" : "assign"
}
export const proposalWordOf = (draft: Proposal): ProposalWord => (PROPOSAL_WORD_OF[draft.kind] as (draft: Proposal) => ProposalWord)(draft)

/** Every proposal waiting on the ticket, the lane's held spec first, each in one word. */
const proposalsOf = (subject: Subject): ProposalWord[] =>
  [...(subject.memory.draft === null ? [] : [subject.memory.draft]), ...(subject.stacked ?? [])].map(proposalWordOf)

/** The team's members by id, Brian under `me` too, as an assignee is named on a ticket. */
export type Members = readonly { id: string; name: string; isMe: boolean }[]
const NOBODY = ""
const assigneeNameOf = (assignee: string | null, members: Members): string => {
  if (assignee === null) return NOBODY
  const member = members.find((each) => each.id === assignee || (assignee === "me" && each.isMe))
  return member === undefined ? assignee : member.name
}

const ticketOf = (prep: Prep, members: Members) => (subject: Subject): RefinementTicket => ({
  key: subject.ticket.id,
  title: subject.ticket.title,
  assignee: assigneeNameOf(subject.ticket.assignee, members),
  spec: specStateOf(subject),
  blockedBy: [...subject.ticket.blockedBy],
  questions: prep.questions[subject.ticket.id] ?? [],
  proposals: proposalsOf(subject),
})

const countOf = (tickets: readonly RefinementTicket[], holds: (ticket: RefinementTicket) => boolean): number => tickets.filter(holds).length

const summaryOf = (tickets: readonly RefinementTicket[], subjects: readonly Subject[]): Summary => ({
  specced: countOf(tickets, (ticket) => ticket.spec === "specced"),
  speccing: countOf(tickets, (ticket) => ticket.spec === "speccing"),
  none: countOf(tickets, (ticket) => ticket.spec === "none"),
  open: countOf(tickets, (ticket) => ticket.questions.length > 0),
  proposed: countOf(tickets, (ticket) => ticket.proposals.length > 0),
  split: countOf(tickets, (ticket) => subjects.some((subject) => !subject.ticket.isGone && subject.ticket.parent === ticket.key)),
})

const agentOf = (sessionId: string | null, alive: ReadonlySet<string>) => (sessionId === null ? null : { sessionId, isAlive: alive.has(sessionId) })

/** The prep as Backlog publishes it for Day: per project its agent, its tickets with their spec state, blockers, assignee, open questions and the proposals waiting, and the summary the meeting reads; no prep publishes none. */
export const refinementOf = (prep: Prep | null, subjects: readonly Subject[], alive: ReadonlySet<string>, at: number, members: Members = []): Refinement => {
  if (prep === null) return { publishedAt: at, meeting: null, presenter: null, isFollowedUp: false, projects: [] }
  const projects = prep.projects.map((project): RefinementProject => {
    const tickets = subjectsOf(project, subjects).map(ticketOf(prep, members))
    return { name: project.name, agent: agentOf(project.agent, alive), summary: summaryOf(tickets, subjects), tickets }
  })
  return { publishedAt: at, meeting: prep.meeting, presenter: agentOf(prep.presenter, alive), isFollowedUp: prep.isFollowedUp, projects }
}

/* ——— what each agent is told ——— */

const ONLY_PROPOSES = "A spec you write once the person agreed it in this conversation goes straight onto the ticket. Every other write — a split, a move, a reassignment, a cycle, an estimate, a comment — waits for the person as a proposal on its ticket, posted or discarded on Backlog's desk; several can wait on one ticket at once."

const readingLines = (reading: Reading) =>
  reading.checkout === null
    ? `No checkout of ${reading.repository} is ready yet: work from the tickets and what the person tells you.`
    : `${reading.repository} is checked out at ${reading.checkout}, your working directory, shared READ-ONLY: read it, never write, commit, switch branches or change a file there.`

const meetingLine = (meeting: Meeting) => `The refinement meeting is "${meeting.title}", ${new Date(meeting.start).toISOString()}.`

const scopeLine = (project: PrepProject) =>
  project.tickets.length === 0 ? `Your project is "${project.name}": every open ticket in it.` : `Your project is "${project.name}", and only these tickets: ${project.tickets.join(", ")}.`

const VERBS = (context: string) => [
  `- \`actions.${context}.refinement\` lists your project's tickets with their assignee, spec state, blockers, open questions and what waits on each, and the team's members by name and id; \`actions.${context}.read\` reads one ticket whole, \`actions.${context}.search\` finds duplicates.`,
  `- \`actions.${context}.writeSpec\` with \`{id, spec}\` once the person agrees a spec: it is posted on the ticket as a comment, specced.`,
  `- \`actions.${context}.split\` with \`{id, children}\` to split a ticket into sub-issues, one per pull request; \`actions.${context}.update\` with \`{id, patch: {project}}\` to move it to another project, \`{assignee: <member id>}\` to give it to someone, \`{cycle}\` or \`{estimate}\` to plan it.`,
  `- \`actions.${context}.noteQuestions\` with \`{id, questions}\` for the questions still open on a ticket, so the person sees them before the meeting; an empty list once they are answered.`,
]

/** A project's agent: Brian specs the project with it, ticket by ticket, and its board draws the project. */
export const projectBrief = (prep: Prep, project: PrepProject, reading: Reading, context: string) => lines([
  "You are preparing one project for a backlog refinement meeting, together with the person reading this conversation. They spec with you here, ticket by ticket; this is a conversation, not a job to finish alone.",
  meetingLine(prep.meeting),
  scopeLine(project),
  readingLines(reading),
  "How it goes:",
  "1. Read the project's tickets and the code they touch. Draw the project on your board (`board.patch`, creating it the first time): one box per ticket with its spec state, its blockers as arrows, the open questions beside it — the person organises the work there, so keep it current as you go.",
  "2. Take the tickets one by one with the person: ask what changes the spec, a few questions at a time, and end your turn after asking. Propose a split when a ticket is more than one pull request, a move when it belongs to another project.",
  "3. When they agree a spec, write it; note what stays open as the ticket's open questions.",
  ...VERBS(context),
  ONLY_PROPOSES,
  "Never write code or start a ticket.",
])

/** The presenting agent: its board is the meeting's material; after the meeting it reads the transcript into proposals. */
export const presenterBrief = (prep: Prep, context: string) => lines([
  "You help the person present at a backlog refinement meeting. Your board is the meeting's material: one frame per project, its tickets with their spec state, open questions and proposed splits or moves, laid out to walk through in the meeting.",
  meetingLine(prep.meeting),
  `The projects in it: ${prep.projects.map((project) => project.name).join(", ")}. Each has its own agent the person specs with; you read what they did through \`actions.${context}.refinement\` (every project) and \`actions.${context}.read\`, and keep your board current as they go.`,
  "Draw with `board.patch`, creating your board the first time. Answer the person's questions about the prep here.",
  ...VERBS(context),
  `- \`actions.${context}.proposeActionPoints\` with \`{points: [{title, reason}]}\` for the person's own action points: each becomes a row Day proposes for them to take.`,
  ONLY_PROPOSES,
  "Never write code or start a ticket.",
])

/** What the presenting agent is told once the meeting ended: read it in Fireflies and turn what was decided into proposals. */
export const followUpBrief = (meeting: Meeting, context: string) => lines([
  `"${meeting.title}" ended at ${new Date(meeting.end).toISOString()}. Read its transcript with your Fireflies tools — the meeting of that title starting ${new Date(meeting.start).toISOString()}; if it is not there yet, say so and end your turn.`,
  "Turn what was decided into proposals, each through Backlog's verbs, so the person takes them one by one:",
  `- a spec, or a change to one: draft it here and write it with \`actions.${context}.writeSpec\` once the person agrees; cycle and project assignments, estimates and who takes a ticket ("Tiago will take THE-21" is \`{assignee: <Tiago's member id>}\`): \`actions.${context}.update\`; splits: \`actions.${context}.split\`; a new ticket: a split of the ticket it came from, or an action point for the person to file.`,
  `- the person's own action points: \`actions.${context}.proposeActionPoints\`.`,
  `- action points other people took: list each on your board; where one is about a ticket, also \`actions.${context}.comment\` on that ticket naming who and what ("Tiago: check the Linear API limits before Thursday") — it waits for the person's Post like every other write.`,
  "Draw the outcome on your board beside what you presented: decided, proposed, still open. Then tell the person here, in a few lines, what waits for them.",
])

/** What an agent of the prep may reach: Backlog's reads, its proposing verbs, and its own session and board. Everything else is refused by the daemon. */
export const refinementGrants = (sessionId: string, context: string, isPresenting: boolean) => [
  { operations: ["read", "search", "refinement", "writeSpec", "split", "update", "comment", "noteQuestions", ...(isPresenting ? ["proposeActionPoints"] : [])].map((action) => `actions.${context}.${action}`), resources: ["@action"] },
  { operations: ["sessions.draw", "sessions.messages", "sessions.await"], resources: [sessionId] },
  { operations: ["sessions.await"], resources: ["@tool"] },
]

/** A refinement as an agent reads it: every project of the prep, or the agent's own. */
export const readFor = (refinement: Refinement, project: PrepProject | undefined, members: Members) => ({
  meeting: refinement.meeting,
  projects: project === undefined ? refinement.projects : refinement.projects.filter((each) => each.name === project.name),
  members: members.map((member) => ({ id: member.id, name: member.name })),
})

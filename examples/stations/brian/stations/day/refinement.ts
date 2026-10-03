
import { eligibleMeetings, type CalendarOccurrence } from "./calendar/occurrence"
import type { Item, Items } from "./lib/item-shapes"
import { PREPARE_REFINEMENT, type Meeting, type PrepareRefinement, type ProposalWord, type Refinement, type RefinementProject, type RefinementTicket, type Summary } from "./lib/refinement-items"
import { clip, countWord } from "./lib/text"
import { sessionHop } from "./need-hops"
import type { NeedRow } from "./needs-you"
import type { DrawnBlock, DrawnMenuItem, DrawnNeedStation, Hop } from "./presentation"
import { stableIdOf } from "./stable-id"
import type { Instant, PlanningClock } from "./time"

const MINUTE = 60_000
const HOUR = 60 * MINUTE

export const DEFAULT_REFINEMENT_TITLE = "sprint grooming"

const SPECIALS = /[.*+?^${}()|[\]\\]/g

export const refinementPatternOf = (text: string): RegExp => {
  const words = text.trim() === "" ? DEFAULT_REFINEMENT_TITLE : text.trim()
  try {
    return new RegExp(words, "i")
  } catch {
    return new RegExp(words.replace(SPECIALS, "\\$&"), "i")
  }
}

export const nextRefinementOf = (occurrences: readonly CalendarOccurrence[], calendars: readonly string[], pattern: RegExp, now: Instant): Meeting | null => {
  const next = eligibleMeetings(occurrences, calendars, []).filter((occurrence) => pattern.test(occurrence.title) && occurrence.end > now).sort((left, right) => left.start - right.start)[0]
  return next === undefined ? null : { title: next.title, start: next.start, end: next.end }
}

type TicketItem = Extract<Item, { kind: "ticket" }>
type ProjectItem = Extract<Item, { kind: "project" }>
const isTicket = (item: Item): item is TicketItem => item.kind === "ticket"
const isProject = (item: Item): item is ProjectItem => item.kind === "project"
const isUnspecced = (item: TicketItem): boolean => !item.isDone && item.spec !== "specced"

export type Weight = { tickets: number; projects: string[] }
export const weightOf = (items: Items): Weight => {
  const unspecced = new Set(items.items.filter(isTicket).filter(isUnspecced).map((item) => item.id))
  const projects = items.items.filter(isProject).filter((project) => project.tickets.some((ticket) => unspecced.has(ticket.id))).map((project) => project.title)
  return { tickets: unspecced.size, projects }
}

const AT_LEAST = 2 * HOUR
const AT_MOST = 72 * HOUR
export const leadOf = (weight: Weight): number => Math.min(AT_MOST, Math.max(AT_LEAST, weight.tickets * 30 * MINUTE + weight.projects.length * HOUR))
const REMINDER_SHARES: readonly number[] = [1, 1 / 2, 1 / 4]
export const remindersDue = (meeting: Meeting, weight: Weight, now: Instant): number => {
  if (now >= meeting.start) return 0
  const lead = leadOf(weight)
  return REMINDER_SHARES.filter((share) => now >= meeting.start - lead * share).length
}


export type RefinementAsk = { id: string; meeting: Meeting; projects: string[]; state: "asked" | "prepared" | "refused"; reason: string; at: Instant }
export type Opening = { id: string; kind: string; input: PrepareRefinement }

const askIdOf = (meeting: Meeting, projects: readonly string[]): string => `refinement-${stableIdOf(`${meeting.start}:${[...projects].sort().join("\n")}`)}`
const openingOf = (ask: RefinementAsk): Opening => ({ id: ask.id, kind: PREPARE_REFINEMENT, input: { meeting: ask.meeting, projects: ask.projects } })

const askedFor = (asks: readonly RefinementAsk[], meeting: Meeting): Set<string> =>
  new Set(asks.filter((ask) => ask.meeting.start === meeting.start && ask.state !== "refused").flatMap((ask) => ask.projects))

export const askPrep = (asks: readonly RefinementAsk[], meeting: Meeting, picked: readonly string[], at: Instant): { asks: RefinementAsk[]; opening: Opening } => {
  const asked = askedFor(asks, meeting)
  const projects = [...new Set(picked)].filter((project) => !asked.has(project))
  if (projects.length === 0) throw new Error(`Backlog was already asked to prepare ${picked.join(", ")} for ${meeting.title}.`)
  const id = askIdOf(meeting, projects)
  const ask: RefinementAsk = { id, meeting, projects, state: "asked", reason: "", at }
  return { asks: [...asks.filter((each) => each.id !== id), ask], opening: openingOf(ask) }
}

type Outcome = { state: string; refusal?: string }
const PENDING: Outcome = { state: "pending" }
export const heardPreps = (asks: readonly RefinementAsk[], outcomes: ReadonlyMap<string, Outcome>, at: Instant): { asks: RefinementAsk[]; heard: string[] } => {
  const outcomeOf = (ask: RefinementAsk): Outcome => (ask.state === "asked" ? outcomes.get(ask.id) ?? PENDING : PENDING)
  const answered = (ask: RefinementAsk): RefinementAsk => {
    const outcome = outcomeOf(ask)
    if (outcome.state === "pending") return ask
    return outcome.state === "refused" ? { ...ask, state: "refused", reason: outcome.refusal ?? "", at } : { ...ask, state: "prepared", at }
  }
  return { asks: asks.map(answered), heard: asks.filter((ask) => outcomeOf(ask).state !== "pending").map((ask) => ask.id) }
}

export const reopeningsOf = (asks: readonly RefinementAsk[], held: ReadonlySet<string>): Opening[] => asks.filter((ask) => ask.state === "asked" && !held.has(ask.id)).map(openingOf)

export const keptAsks = (asks: readonly RefinementAsk[], now: Instant): RefinementAsk[] => asks.filter((ask) => ask.meeting.end + 24 * HOUR > now)


export type RefinementInputs = {
  meeting: Meeting | null
  refinement: Refinement
  items: Items
  asks: readonly RefinementAsk[]
  stations: { day: DrawnNeedStation; backlog: DrawnNeedStation }
  clock: PlanningClock
  now: Instant
  talkToDay: (compose: string) => Hop
}

export const REFINEMENT_DESK = "refinement"
export const PREPARE_PRESS = "prepareRefinement"
export const prepareRefinementInput = {
  id: { type: "string", description: "The meeting, by its start as the reminder names it." },
  projects: { type: "array", items: "string", description: "The projects to put in the prep, as Backlog publishes them." },
} as const

const deskHop = (stations: RefinementInputs["stations"], label: string, desk: string): Hop => ({ label, to: { kind: "desk", station: stations.backlog.id, desk }, compose: "" })
const ARCHIVED = "The agent is archived."
const agentHop = (label: string, agent: RefinementProject["agent"], compose: string): Hop =>
  agent === null ? sessionHop(label, null, compose, "") : sessionHop(label, agent.sessionId, compose, agent.isAlive ? "" : ARCHIVED)
const isPrepFor = (refinement: Refinement, meeting: Meeting): boolean => refinement.meeting !== null && refinement.meeting.start === meeting.start
const whenOf = (inputs: RefinementInputs, at: Instant): string => `${inputs.clock.dateOf(at)} ${inputs.clock.timeOf(at)}`

const startPrepOf = (meeting: Meeting, projects: readonly string[]): DrawnMenuItem[] => {
  if (projects.length === 0) return [{ label: "Start prep", action: PREPARE_PRESS, subject: String(meeting.start), reason: "Backlog publishes no project to prepare." }]
  return [{ label: "Start prep", action: PREPARE_PRESS, subject: String(meeting.start), picks: { field: "projects", verb: "Start with these", options: projects.map((project) => ({ value: project, label: project })) } }]
}

const startableOf = (inputs: RefinementInputs, meeting: Meeting): string[] => {
  const asked = askedFor(inputs.asks, meeting)
  return inputs.items.items.filter(isProject).map((project) => project.title).filter((project) => !asked.has(project))
}

const reminderRowsOf = (inputs: RefinementInputs): NeedRow[] => {
  const { meeting } = inputs
  if (meeting === null || isPrepFor(inputs.refinement, meeting)) return []
  const weight = weightOf(inputs.items)
  const due = remindersDue(meeting, weight, inputs.now)
  if (due === 0) return []
  const asked = inputs.asks.filter((ask) => ask.meeting.start === meeting.start && ask.state === "asked").flatMap((ask) => ask.projects)
  const title = `${meeting.title} · ${whenOf(inputs, meeting.start)}`
  const word = asked.length === 0 ? "Prep not started" : "Asked Backlog"
  const headline = asked.length === 0 ? `${countWord(weight.tickets, "ticket")} not specced in ${countWord(weight.projects.length, "project")}` : `Preparing ${asked.join(", ")}`
  return [{
    id: `refinement-remind:${meeting.start}:${due}`, station: inputs.stations.day, title, word, headline, at: inputs.now,
    isBlocked: false, target: "", lead: null, menu: startPrepOf(meeting, startableOf(inputs, meeting)),
    hop: { lead: deskHop(inputs.stations, "Open Backlog by project", REFINEMENT_DESK), others: [inputs.talkToDay(`Help me plan the prep for ${title}: which projects to put in it, and prep blocks named "${meeting.title} prep" before it. `)] },
    canDismiss: true, canSnooze: true, severity: "needs",
  }]
}

const ticketTitleOf = (ticket: RefinementTicket): string => `${ticket.key} · ${ticket.title}`
const PROPOSED_WORDS: Readonly<Record<ProposalWord, string>> = { spec: "Spec ready", split: "Split proposed", move: "Move proposed", assign: "Reassign proposed", update: "Update proposed", comment: "Comment proposed", create: "Tickets proposed" }

const questionRowOf = (inputs: RefinementInputs, project: RefinementProject, ticket: RefinementTicket): NeedRow => {
  const [first = "", ...rest] = ticket.questions
  const headline = rest.length === 0 ? first : `${first} · ${countWord(rest.length, "more")}`
  return {
    id: `refinement-question:${ticket.key}:${stableIdOf(ticket.questions.join("\n"))}`, station: inputs.stations.backlog, title: ticketTitleOf(ticket), word: "Open question", headline: clip(headline, 200), at: inputs.refinement.publishedAt,
    isBlocked: false, target: "", lead: null, menu: [],
    hop: { lead: agentHop(`Talk to the ${project.name} agent`, project.agent, `About ${ticket.key}: `), others: [deskHop(inputs.stations, "Open in Backlog", ticket.key), inputs.talkToDay(`About ${ticket.key} in the refinement prep (${first}): `)] },
    canDismiss: true, canSnooze: true, severity: "needs",
  }
}

const proposalRowOf = (inputs: RefinementInputs, project: RefinementProject, ticket: RefinementTicket, proposal: ProposalWord, nth: number): NeedRow => ({
  id: `refinement-proposal:${ticket.key}:${proposal}:${nth}`, station: inputs.stations.backlog, title: ticketTitleOf(ticket), word: PROPOSED_WORDS[proposal], headline: "Post or discard it on Backlog", at: inputs.refinement.publishedAt,
  isBlocked: false, target: "", lead: null, menu: [],
  hop: { lead: deskHop(inputs.stations, "Open in Backlog", ticket.key), others: [agentHop(`Talk to the ${project.name} agent`, project.agent, `About your proposal on ${ticket.key}: `), inputs.talkToDay(`About the ${proposal} proposed on ${ticket.key} in the refinement prep: `)] },
  canDismiss: true, canSnooze: true, severity: "needs",
})

const ticketRowsOf = (inputs: RefinementInputs): NeedRow[] => inputs.refinement.projects.flatMap((project) => project.tickets.flatMap((ticket) => [
  ...(ticket.questions.length === 0 ? [] : [questionRowOf(inputs, project, ticket)]),
  ...ticket.proposals.map((proposal, index) => proposalRowOf(inputs, project, ticket, proposal, ticket.proposals.slice(0, index).filter((each) => each === proposal).length)),
]))

export const summaryWordsOf = (summary: Summary): string =>
  [`${summary.specced} specced`, `${summary.open} open`, `${summary.split} split`, ...(summary.proposed === 0 ? [] : [`${summary.proposed} proposed`])].join(" · ")

const SUMMARY_FROM = 30 * MINUTE
const SUMMARY_UNTIL = 2 * HOUR
const isAtTheMeeting = (meeting: Meeting, now: Instant): boolean => now >= meeting.start - SUMMARY_FROM && now <= meeting.end + SUMMARY_UNTIL

const summaryRowsOf = (inputs: RefinementInputs): NeedRow[] => {
  const meeting = inputs.refinement.meeting
  if (meeting === null || !isAtTheMeeting(meeting, inputs.now)) return []
  const presenter = inputs.refinement.presenter
  return inputs.refinement.projects.map((project) => ({
    id: `refinement-summary:${meeting.start}:${project.name}`, station: inputs.stations.backlog, title: `Refinement · ${project.name}`, word: summaryWordsOf(project.summary), headline: meeting.title, at: meeting.start - SUMMARY_FROM,
    isBlocked: false, target: "", lead: null, menu: [],
    hop: { lead: deskHop(inputs.stations, "Open Backlog by project", REFINEMENT_DESK), others: [agentHop("Talk to the presenter", presenter, ""), agentHop(`Talk to the ${project.name} agent`, project.agent, ""), inputs.talkToDay(`About ${project.name} at ${meeting.title} (${summaryWordsOf(project.summary)}): `)] },
    canDismiss: true, canSnooze: true, severity: "needs",
  }))
}

const refusedRowsOf = (inputs: RefinementInputs): NeedRow[] => inputs.asks.filter((ask) => ask.state === "refused").map((ask) => ({
  id: `refinement-refused:${ask.id}:${stableIdOf(ask.reason)}`, station: inputs.stations.backlog, title: `${ask.projects.join(", ")} for ${ask.meeting.title}`, word: "Not prepared", headline: ask.reason, at: ask.at,
  isBlocked: false, target: "", lead: null, menu: startPrepOf(ask.meeting, ask.projects),
  hop: { lead: inputs.talkToDay(`Backlog did not prepare ${ask.projects.join(", ")} for ${ask.meeting.title}: ${ask.reason} `), others: [] },
  canDismiss: true, canSnooze: true, severity: "needs",
}))

export const refinementRowsOf = (inputs: RefinementInputs): NeedRow[] => [...reminderRowsOf(inputs), ...refusedRowsOf(inputs), ...ticketRowsOf(inputs), ...summaryRowsOf(inputs)]


const progressOf = (refinement: Refinement): string => {
  const totals = refinement.projects.reduce((sum, project) => ({ tickets: sum.tickets + project.tickets.length, specced: sum.specced + project.summary.specced, open: sum.open + project.summary.open }), { tickets: 0, specced: 0, open: 0 })
  return [`${totals.specced} of ${totals.tickets} specced`, ...(totals.open === 0 ? [] : [`${totals.open} open`])].join(" · ")
}

export const refinementDrawnOf = (pattern: RegExp, refinement: Refinement) => (drawn: DrawnBlock): DrawnBlock => {
  if (refinement.meeting === null || !pattern.test(drawn.title)) return drawn
  return { ...drawn, headline: [drawn.headline, `Prep · ${progressOf(refinement)}`].filter((words) => words !== "").join(" · ") }
}


export const laterProposalsOf = (meeting: Meeting, points: readonly { title: string; reason: string }[]): { title: string; reason: string }[] =>
  points.map((point) => ({ title: point.title, reason: clip(`From ${meeting.title}: ${point.reason}`, 200) }))

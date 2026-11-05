
import { boundedLine, CONTROLS, isRecord, isTimestamp, opt, stringOrNull } from "../lib/decode"
import type { IndexProject, TicketIndex } from "../lib/item-shapes"
import { runJson, type ManagedCommandRunner } from "../lib/managed-command"
import { TicketNotFound, type Duplicate, type DueDate, type Draft, type Facets, type Filter, type Patch, type Priority, type Status, type Ticket, type TicketComment, type TicketGlance, type TicketSource, type TicketStanding } from "./contract"
import { filterOf } from "./linear-filter"

export type LinearOptions = {
  runner: ManagedCommandRunner
  team: string
  now: () => number
  log: (line: string) => void
}

export const TEAM_FACTS_TTL_MS = 60 * 60 * 1_000
export const DUE_DATES_TTL_MS = 60 * 60 * 1_000
export const INDEX_TTL_MS = 5 * 60 * 1_000
export const RECENTLY_CLOSED_MS = 30 * 24 * 60 * 60 * 1_000
export const INDEX_AT_MOST = 5_000
export const COMMENTS_PER_TICKET = 50
export const SEARCH_LIMIT = 20

const ISSUE_FIELDS = `id identifier title description url updatedAt priority sortOrder trashed
      project { id name }
      parent { identifier }
      assignee { id isMe displayName }
      state { id name type }
      cycle { number }
      estimate
      labels { nodes { name } }
      comments(first: ${COMMENTS_PER_TICKET}) { nodes { id body createdAt } }
      inverseRelations(first: 20) { nodes { type issue { identifier state { type } } } }
      relations(first: 20) { nodes { type relatedIssue { identifier } } }`

export const ISSUES_QUERY = `query BacklogIssues($filter: IssueFilter!, $after: String) {
  issues(filter: $filter, first: 100, after: $after) {
    nodes { ${ISSUE_FIELDS} }
    pageInfo { hasNextPage endCursor }
  }
}`

export const ISSUE_QUERY = `query BacklogRead($id: String!) {
  issue(id: $id) { ${ISSUE_FIELDS} }
}`

export const SEARCH_QUERY = `query BacklogSearch($term: String!, $filter: IssueFilter) {
  searchIssues(term: $term, first: ${SEARCH_LIMIT}, filter: $filter) { nodes { ${ISSUE_FIELDS} } }
}`

export const INDEX_QUERY = `query BacklogIndex($filter: IssueFilter!, $after: String) {
  issues(filter: $filter, first: 250, after: $after) {
    nodes { identifier project { id name } }
    pageInfo { hasNextPage endCursor }
  }
}`

export const PROJECT_TICKETS_QUERY = `query BacklogProjectTickets($filter: IssueFilter!, $after: String) {
  issues(filter: $filter, first: 100, after: $after) {
    nodes { identifier title url priority sortOrder state { name type } cycle { number } }
    pageInfo { hasNextPage endCursor }
  }
}`

export const DUE_TICKETS_QUERY = `query BacklogDueTickets($filter: IssueFilter!, $after: String) {
  issues(filter: $filter, first: 100, after: $after) {
    nodes { identifier title dueDate project { id name } }
    pageInfo { hasNextPage endCursor }
  }
}`

export const TEAM_QUERY = `query BacklogTeam($team: String!) {
  viewer { id }
  team(id: $team) {
    id
    key
    states(first: 20) { nodes { id name type position } }
    cycles(first: 3, filter: { or: [{ isActive: { eq: true } }, { isNext: { eq: true } }, { isPrevious: { eq: true } }] }) { nodes { id number name startsAt endsAt isActive isNext isPrevious } }
    members(first: 50) { nodes { id displayName isMe active } }
    projects(first: 100, filter: { state: { nin: ["completed", "canceled"] } }) { nodes { id name targetDate lead { id } } }
  }
}`

export const COMMENT_MUTATION = `mutation BacklogComment($issueId: String!, $body: String!) {
  commentCreate(input: { issueId: $issueId, body: $body }) { success comment { id } }
}`

export const CREATE_MUTATION = `mutation BacklogCreate($input: IssueCreateInput!) {
  issueCreate(input: $input) { success issue { id identifier } }
}`

export const UPDATE_MUTATION = `mutation BacklogUpdate($id: String!, $input: IssueUpdateInput!) {
  issueUpdate(id: $id, input: $input) { success }
}`

export const RELATE_MUTATION = `mutation BacklogRelate($input: IssueRelationCreateInput!) {
  issueRelationCreate(input: $input) { success }
}`

export const LABELS_QUERY = `query BacklogLabels($filter: IssueLabelFilter!) {
  issueLabels(filter: $filter, first: 1) { nodes { id } }
}`

export const LABEL_MUTATION = `mutation BacklogLabel($input: IssueLabelCreateInput!) {
  issueLabelCreate(input: $input) { success issueLabel { id } }
}`

export const FOLLOWUP_ASK = "and asked for this beyond the PR:"

export const FOLLOWUPS_QUERY = `query BacklogFollowups($filter: IssueFilter!, $after: String) {
  issues(filter: $filter, first: 100, after: $after) {
    nodes { id identifier title description
      relations(first: 50) { nodes { type relatedIssue { identifier } } }
      inverseRelations(first: 50) { nodes { type issue { identifier } } } }
    pageInfo { hasNextPage endCursor }
  }
}`

/** A ticket the PRs station filed for what an approver asked beyond the PR, and the tickets it is related to. */
export type FollowupFiling = { issue: string; title: string; description: string; related: readonly string[] }

export type LinearSource = TicketSource & {
  relate: (id: string, related: string) => Promise<void>
  followupFilings: () => Promise<FollowupFiling[]>
}

const invalid = (): never => { throw new Error("Linear returned an invalid response.") }

type Node = Record<string, unknown>

const STATUS_OF_TYPE: Readonly<Record<string, Status>> = { triage: "triage", backlog: "backlog", unstarted: "prioritized", started: "inProgress", completed: "done", canceled: "done", duplicate: "done" }
const REVIEW = /review/i
export const statusOf = (type: string, name: string): Status | undefined =>
  type === "started" && REVIEW.test(name) ? "inReview" : STATUS_OF_TYPE[type]

const WRITTEN_TYPE: Readonly<Record<Status, string>> = { triage: "triage", backlog: "backlog", prioritized: "unstarted", inProgress: "started", inReview: "started", done: "completed" }
const CLOSED_TYPES: readonly string[] = ["completed", "canceled", "duplicate"]

const PRIORITY_OF_NUMBER: readonly Priority[] = ["none", "urgent", "high", "medium", "low"]
export const priorityOf = (value: unknown): Priority | undefined => (typeof value === "number" ? PRIORITY_OF_NUMBER[value] : undefined)
export const numberOfPriority = (priority: Priority): number => PRIORITY_OF_NUMBER.indexOf(priority)

const isCursor = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 1_024 && value === value.trim() && !CONTROLS.test(value)

const isOpenBlocker = (relation: unknown): relation is Node & { issue: Node } =>
  isRecord(relation) && relation.type === "blocks" && isRecord(relation.issue) && isRecord(relation.issue.state) && typeof relation.issue.state.type === "string" && !CLOSED_TYPES.includes(relation.issue.state.type)

const blockersOf = (node: Node): string[] => {
  const relations = isRecord(node.inverseRelations) && Array.isArray(node.inverseRelations.nodes) ? node.inverseRelations.nodes : []
  return relations.filter(isOpenBlocker).map((relation) => relation.issue.identifier).filter((identifier): identifier is string => typeof identifier === "string")
}

const SQUASHED = /\b(?:squashed into|duplicate of)\s+([a-z][a-z0-9]*-\d+)/i
const squashedInto = (comment: TicketComment): string | null => SQUASHED.exec(comment.body)?.[1]?.toUpperCase() ?? null

const duplicateRelationOf = (node: Node): string | null => {
  const relations = isRecord(node.relations) && Array.isArray(node.relations.nodes) ? node.relations.nodes : []
  const found = relations.find((relation: unknown) => isRecord(relation) && relation.type === "duplicate" && isRecord(relation.relatedIssue) && boundedLine(relation.relatedIssue.identifier, 32))
  return isRecord(found) && isRecord(found.relatedIssue) && typeof found.relatedIssue.identifier === "string" ? found.relatedIssue.identifier : null
}

/** A ticket closed as a duplicate: the ticket Linear's relation names, else the one the latest squash comment names. */
const duplicateOf = (node: Node, type: string, comments: readonly TicketComment[]): Duplicate | null => {
  if (type !== "duplicate") return null
  const latest = [...comments].reverse()
  const of = duplicateRelationOf(node) ?? latest.map(squashedInto).find((id) => id !== null) ?? null
  if (of === null) return null
  return { of, said: latest.find((comment) => squashedInto(comment) === of)?.body ?? null }
}

const decodeComment = (node: unknown): TicketComment => {
  if (!isRecord(node) || !boundedLine(node.id, 64) || typeof node.body !== "string" || !isTimestamp(node.createdAt)) return invalid()
  return { id: node.id, body: node.body, at: node.createdAt }
}

const byTime = (a: TicketComment, b: TicketComment): number => a.at.localeCompare(b.at)

const commentsOf = (node: Node): TicketComment[] => {
  if (!isRecord(node.comments) || !Array.isArray(node.comments.nodes)) return invalid()
  return node.comments.nodes.map(decodeComment).sort(byTime)
}

const assigneeOf = (node: Node): string | null | undefined => {
  if (node.assignee === null || node.assignee === undefined) return null
  if (!isRecord(node.assignee)) return undefined
  if (node.assignee.isMe === true) return "me"
  return stringOrNull(node.assignee.displayName)
}

const cycleOf = (node: Node): number | null | undefined => {
  if (node.cycle === null || node.cycle === undefined) return null
  if (!isRecord(node.cycle) || typeof node.cycle.number !== "number") return undefined
  return node.cycle.number
}

const estimateOf = (node: Node): number | null | undefined => {
  if (node.estimate === null || node.estimate === undefined) return null
  return typeof node.estimate === "number" ? node.estimate : undefined
}

const labelsOf = (node: Node): string[] =>
  isRecord(node.labels) && Array.isArray(node.labels.nodes)
    ? node.labels.nodes.flatMap((label: unknown) => (isRecord(label) && typeof label.name === "string" ? [label.name] : []))
    : []

export type DecodedIssue = { ticket: Ticket; uuid: string }

export const decodeIssue = (node: unknown): DecodedIssue => {
  if (!isRecord(node) || !boundedLine(node.id, 64) || !boundedLine(node.identifier, 32) || !boundedLine(node.title, 500) || !isTimestamp(node.updatedAt) || !isRecord(node.state)) return invalid()
  const { state } = node
  if (typeof state.type !== "string" || typeof state.name !== "string") return invalid()
  if (typeof node.sortOrder !== "number") return invalid()
  const status = statusOf(state.type, state.name)
  const priority = priorityOf(node.priority)
  const project = isRecord(node.project) ? decodeProject(node.project) : null
  const parent = isRecord(node.parent) ? stringOrNull(node.parent.identifier) : null
  const assignee = assigneeOf(node)
  const cycle = cycleOf(node)
  const estimate = estimateOf(node)
  if (status === undefined || priority === undefined || project === undefined || parent === undefined || assignee === undefined || cycle === undefined || estimate === undefined) return invalid()
  const body = typeof node.description === "string" ? node.description : ""
  const comments = commentsOf(node)
  return {
    uuid: node.id,
    ticket: {
      id: node.identifier,
      title: node.title,
      body,
      text: [node.title, body, ...comments.map((comment) => comment.body)].join("\n\n"),
      url: typeof node.url === "string" ? node.url : null,
      project,
      parent,
      priority,
      status,
      state: state.name,
      cycle,
      estimate,
      labels: labelsOf(node),
      sortOrder: node.sortOrder,
      blockedBy: blockersOf(node),
      assignee,
      updatedAt: node.updatedAt,
      comments,
      isGone: node.trashed === true,
      duplicateOf: duplicateOf(node, state.type, comments),
    },
  }
}

export const decodeTicket = (node: unknown): Ticket => decodeIssue(node).ticket

export const decodeGlance = (node: unknown): TicketGlance => {
  if (!isRecord(node) || !boundedLine(node.identifier, 32) || !boundedLine(node.title, 500) || !isRecord(node.state) || typeof node.sortOrder !== "number") return invalid()
  const { state } = node
  if (typeof state.type !== "string" || typeof state.name !== "string") return invalid()
  const status = statusOf(state.type, state.name)
  const priority = priorityOf(node.priority)
  const cycle = cycleOf(node)
  if (status === undefined || priority === undefined || cycle === undefined) return invalid()
  return { id: node.identifier, title: node.title, url: typeof node.url === "string" ? node.url : null, priority, status, state: state.name, cycle, sortOrder: node.sortOrder }
}

const STANDING_FILTER: Readonly<Record<TicketStanding, Record<string, unknown>>> = {
  open: { state: { type: { nin: CLOSED_TYPES } } },
  closed: { state: { type: { in: CLOSED_TYPES } } },
}

export type TeamState = { id: string; name: string; type: string; status: Status; position: number }
/** `cycleIds` names each cycle by its number, as an update writes it; a project is found among the facets' projects. */
export type TeamFacts = { id: string; key: string; viewer: string; states: readonly TeamState[]; facets: Facets; cycleIds: ReadonlyMap<number, string>; targetDates: ReadonlyMap<string, string>; leads: ReadonlyMap<string, string | null> }

const nodesOf = (connection: unknown): unknown[] => (isRecord(connection) && Array.isArray(connection.nodes) ? connection.nodes : invalid())

const decodeState = (node: unknown): TeamState => {
  if (!isRecord(node) || !boundedLine(node.id, 64) || !boundedLine(node.name, 100) || typeof node.type !== "string" || typeof node.position !== "number") return invalid()
  const status = statusOf(node.type, node.name)
  if (status === undefined) return invalid()
  return { id: node.id, name: node.name, type: node.type, status, position: node.position }
}

const byPosition = (a: TeamState, b: TeamState): number => a.position - b.position

const decodeCycle = (node: unknown): Facets["cycles"][number] => {
  if (!isRecord(node) || typeof node.number !== "number" || !isTimestamp(node.startsAt) || !isTimestamp(node.endsAt) || typeof node.isActive !== "boolean" || typeof node.isNext !== "boolean" || typeof node.isPrevious !== "boolean") return invalid()
  return { number: node.number, name: typeof node.name === "string" ? node.name : `Cycle ${node.number}`, startsAt: node.startsAt, endsAt: node.endsAt, isCurrent: node.isActive, isNext: node.isNext, isPrevious: node.isPrevious }
}

const byNumber = (a: { number: number }, b: { number: number }): number => a.number - b.number

const decodeMember = (node: unknown): Facets["members"][number] => {
  if (!isRecord(node) || !boundedLine(node.id, 64) || !boundedLine(node.displayName, 100)) return invalid()
  return { id: node.id, name: node.displayName, isMe: node.isMe === true }
}

const isActiveMember = (node: unknown): boolean => isRecord(node) && node.active !== false

const decodeProject = (node: unknown): Facets["projects"][number] => {
  if (!isRecord(node) || !boundedLine(node.id, 64) || !boundedLine(node.name, 200)) return invalid()
  return { id: node.id, name: node.name }
}

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/

/** A Linear date field such as a project's targetDate or a ticket's dueDate: a calendar date, or null when unset. */
export const decodeCalendarDate = (value: unknown): string | null => {
  if (value === null || value === undefined) return null
  return typeof value === "string" && CALENDAR_DATE.test(value) ? value : invalid()
}

const targetDateOf = (node: unknown): [string, string][] => {
  if (!isRecord(node) || !boundedLine(node.id, 64)) return invalid()
  const date = decodeCalendarDate(node.targetDate)
  return date === null ? [] : [[node.id, date]]
}

const leadOf = (node: unknown): [string, string | null] => {
  if (!isRecord(node) || !boundedLine(node.id, 64)) return invalid()
  if (node.lead === null || node.lead === undefined) return [node.id, null]
  return isRecord(node.lead) && boundedLine(node.lead.id, 64) ? [node.id, node.lead.id] : invalid()
}

type DueTicket = { id: string; title: string; dueDate: string | null; project: { id: string; name: string } | null }

export const decodeDueTicket = (node: unknown): DueTicket => {
  if (!isRecord(node) || !boundedLine(node.identifier, 32) || !boundedLine(node.title, 500)) return invalid()
  const project = node.project === null || node.project === undefined ? null : decodeProject(node.project)
  return { id: node.identifier, title: node.title, dueDate: decodeCalendarDate(node.dueDate), project }
}

/** Each project's target date with all its open tickets, then each ticket due date with the project's open tickets due by it. */
export const dueDatesOf = (projects: readonly { id: string; name: string; lead: string | null; targetDate: string | null }[], tickets: readonly DueTicket[]): DueDate[] =>
  projects.flatMap(({ targetDate, ...project }) => {
    const open = tickets.filter((ticket) => ticket.project?.id === project.id)
    const ticketDates = [...new Set(open.flatMap((ticket) => (ticket.dueDate === null ? [] : [ticket.dueDate])))].sort()
    const byTicket = ticketDates.filter((date) => date !== targetDate).map((date) => ({ project, due: date, open: open.filter((ticket) => ticket.dueDate !== null && ticket.dueDate <= date).map(({ id, title }) => ({ id, title })) }))
    const byTarget = targetDate === null ? [] : [{ project, due: targetDate, open: open.map(({ id, title }) => ({ id, title })) }]
    return [...byTarget, ...byTicket]
  })

const cycleIdOf = (node: unknown): [number, string][] => (isRecord(node) && typeof node.number === "number" && boundedLine(node.id, 64) ? [[node.number, node.id]] : [])

export const decodeTeam = (data: unknown): TeamFacts => {
  if (!isRecord(data) || !isRecord(data.viewer) || !boundedLine(data.viewer.id, 64) || !isRecord(data.team) || !boundedLine(data.team.id, 64) || !boundedLine(data.team.key, 32)) return invalid()
  const projectNodes = nodesOf(data.team.projects)
  const projects = projectNodes.map(decodeProject)
  return {
    targetDates: new Map(projectNodes.flatMap(targetDateOf)),
    leads: new Map(projectNodes.map(leadOf)),
    id: data.team.id,
    key: data.team.key,
    viewer: data.viewer.id,
    states: nodesOf(data.team.states).map(decodeState).sort(byPosition),
    facets: {
      members: nodesOf(data.team.members).filter(isActiveMember).map(decodeMember),
      projects,
      cycles: nodesOf(data.team.cycles).map(decodeCycle).sort(byNumber),
    },
    cycleIds: new Map(nodesOf(data.team.cycles).flatMap(cycleIdOf)),
  }
}

type Indexed = { key: string; project: IndexProject | null }

const decodeIndexed = (node: unknown): Indexed[] => {
  if (!isRecord(node) || !boundedLine(node.identifier, 32)) return invalid()
  return [{ key: node.identifier, project: node.project === null || node.project === undefined ? null : decodeProject(node.project) }]
}

/** The team's open projects in Linear's order lead; a closed project a recent ticket names follows, as first seen. */
export const indexOf = (key: string, open: Facets["projects"], indexed: readonly Indexed[]): TicketIndex => {
  const projects = new Map(open.map((project) => [project.id, project]))
  for (const { project } of indexed) if (project !== null && !projects.has(project.id)) projects.set(project.id, project)
  const tickets = new Map(indexed.map((ticket) => [ticket.key, ticket.project?.id ?? null]))
  return { prefixes: [key], projects: [...projects.values()], tickets: [...tickets].map(([ticket, project]) => ({ key: ticket, project })) }
}

const folded = (text: string) => text.toLocaleLowerCase().replace(/\s+/g, " ").trim()
const wordsOf = (text: string) => new Set(folded(text).split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2))

/** The project a name means: its id, its exact name, its name in any case, or the one open project whose name holds it; undefined when none or several do. */
export const matchProject = (asked: string, projects: Facets["projects"]): string | undefined => {
  const exact = projects.find((project) => project.id === asked || project.name === asked)
  if (exact !== undefined) return exact.id
  const wanted = folded(asked)
  const sameName = projects.filter((project) => folded(project.name) === wanted)
  if (sameName.length === 1) return sameName[0]!.id
  const holding = projects.filter((project) => folded(project.name).includes(wanted))
  return holding.length === 1 ? holding[0]!.id : undefined
}

/** Why a project was not found, with what to try next: the several it could mean, or the closest few by shared words. */
export const projectRefusal = (team: string, asked: string, projects: Facets["projects"]): never => {
  const quoted = (names: readonly string[]) => names.map((name) => `"${name}"`).join(", ")
  const several = projects.filter((project) => folded(project.name).includes(folded(asked))).map((project) => project.name)
  if (several.length > 1) throw new Error(`"${asked}" matches several of ${team}'s open projects: ${quoted(several)}. Nothing was changed; send the patch again with the full name.`)
  const words = wordsOf(asked)
  const closest = projects
    .map((project) => ({ name: project.name, shared: [...wordsOf(project.name)].filter((word) => words.has(word)).length }))
    .filter((candidate) => candidate.shared > 0)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, 3)
    .map((candidate) => candidate.name)
  throw new Error(`${team} has no open project (not completed or canceled) named "${asked}". Nothing was changed.${closest.length > 0 ? ` Closest: ${quoted(closest)}; send the patch again with the full name.` : ""}`)
}

export const stateFor = (states: readonly TeamState[], status: Status, team: string): TeamState => {
  const state = states.find((candidate) => candidate.status === status && candidate.type === WRITTEN_TYPE[status])
  if (state === undefined) throw new Error(`${team} has no state to write ${status} as.`)
  return state
}

const refusedErrorsOf = (stdout: string): unknown[] | null => {
  try {
    const parsed: unknown = JSON.parse(stdout)
    return isRecord(parsed) && Array.isArray(parsed.errors) ? parsed.errors : null
  } catch {
    return null
  }
}

const messageOf = (errors: unknown[]): string =>
  errors.map((error) => (isRecord(error) && typeof error.message === "string" ? error.message : "an unnamed error")).join("; ")
const isNotFound = (error: unknown) => isRecord(error) && typeof error.message === "string" && error.message.startsWith("Entity not found")
const refusalOf = (errors: unknown[]): Error =>
  errors.length > 0 && errors.every(isNotFound) ? new TicketNotFound(`Linear refused: ${messageOf(errors)}`) : new Error(`Linear refused: ${messageOf(errors)}`)

const RELATED = "related"
const DUPLICATE = "duplicate"

const relatedOf = (node: Node): string[] => [
  ...nodesOf(node.relations).flatMap((relation) => (isRecord(relation) && relation.type === RELATED && isRecord(relation.relatedIssue) && typeof relation.relatedIssue.identifier === "string" ? [relation.relatedIssue.identifier] : [])),
  ...nodesOf(node.inverseRelations).flatMap((relation) => (isRecord(relation) && relation.type === RELATED && isRecord(relation.issue) && typeof relation.issue.identifier === "string" ? [relation.issue.identifier] : [])),
]

export const linearSource = ({ runner, team, now, log }: LinearOptions): LinearSource => {
  const uuids = new Map<string, string>()
  let facts: { readAt: number; team: TeamFacts } | null = null
  let indexed: { readAt: number; index: TicketIndex } | null = null
  let wasCapped = false

  const api = async (query: string, variables: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const argv = ["linear", "api", query, "--variables-json", JSON.stringify(variables)]
    const run = await runner.run(argv)
    const refused = run.exitCode === 0 ? null : refusedErrorsOf(run.stdout)
    if (refused !== null) throw refusalOf(refused)
    const parsed = await runJson({ run: async () => run }, argv)
    if (!isRecord(parsed)) return invalid()
    if (Array.isArray(parsed.errors)) throw refusalOf(parsed.errors)
    return isRecord(parsed.data) ? parsed.data : invalid()
  }

  /** `fresh` reads again now, past the hour: a project renamed since the last read is found under its new name. */
  const teamFacts = async (fresh = false): Promise<TeamFacts> => {
    if (fresh || facts === null || now() - facts.readAt >= TEAM_FACTS_TTL_MS) facts = { readAt: now(), team: decodeTeam(await api(TEAM_QUERY, { team })) }
    return facts.team
  }

  const remember = ({ ticket, uuid }: DecodedIssue): Ticket => {
    uuids.set(ticket.id, uuid)
    return ticket
  }

  const read = async (id: string): Promise<Ticket> => {
    const data = await api(ISSUE_QUERY, { id })
    return remember(decodeIssue(data.issue))
  }

  const uuidOf = async (id: string): Promise<string> => {
    const known = uuids.get(id)
    if (known !== undefined) return known
    await read(id)
    return uuids.get(id) ?? invalid()
  }

  /** Each page's issues through `take`, until the last page or `enough` says to stop. */
  const pages = async (query: string, filter: unknown, take: (node: unknown) => void, enough: () => boolean = () => false): Promise<void> => {
    const cursors = new Set<string>()
    let after: string | null = null
    for (let page = 0; page < 1_000; page += 1) {
      const data = await api(query, { filter, after })
      const issues = isRecord(data.issues) ? data.issues : invalid()
      const pageInfo = isRecord(issues.pageInfo) ? issues.pageInfo : invalid()
      if (typeof pageInfo.hasNextPage !== "boolean") return invalid()
      nodesOf(issues).forEach(take)
      if (!pageInfo.hasNextPage || enough()) return
      if (!isCursor(pageInfo.endCursor) || cursors.has(pageInfo.endCursor)) return invalid()
      cursors.add(pageInfo.endCursor)
      after = pageInfo.endCursor
    }
    return invalid()
  }

  const list = async (filter: Filter): Promise<Ticket[]> => {
    const { states } = await teamFacts()
    const tickets: Ticket[] = []
    const listed = new Set<string>()
    await pages(ISSUES_QUERY, filterOf(filter, team, states), (node) => {
      const ticket = remember(decodeIssue(node))
      if (listed.has(ticket.id)) return invalid()
      listed.add(ticket.id)
      tickets.push(ticket)
    })
    return tickets
  }

  /** Read again past five minutes: open tickets and those closed in the last thirty days, each with its project or none. */
  const index = async (): Promise<TicketIndex> => {
    if (indexed !== null && now() - indexed.readAt < INDEX_TTL_MS) return indexed.index
    const { key, facets } = await teamFacts()
    const since = new Date(now() - RECENTLY_CLOSED_MS).toISOString()
    const filter = { team: { key: { eq: team } }, or: [{ state: { type: { nin: CLOSED_TYPES } } }, { completedAt: { gte: since } }, { canceledAt: { gte: since } }] }
    const found: Indexed[] = []
    await pages(INDEX_QUERY, filter, (node) => { found.push(...decodeIndexed(node)) }, () => found.length >= INDEX_AT_MOST)
    const capped = found.length >= INDEX_AT_MOST
    if (capped && !wasCapped) log(`Linear's index of team ${team} reached its cap of ${INDEX_AT_MOST} open or lately closed tickets; a ticket past it is filed by no project until fewer stand.`)
    wasCapped = capped
    indexed = { readAt: now(), index: indexOf(key, facets.projects, found.slice(0, INDEX_AT_MOST)) }
    return indexed.index
  }

  const projectTickets = async (project: string, standing: TicketStanding): Promise<TicketGlance[]> => {
    const found: TicketGlance[] = []
    await pages(PROJECT_TICKETS_QUERY, { team: { key: { eq: team } }, project: { id: { eq: project } }, ...STANDING_FILTER[standing] }, (node) => { found.push(decodeGlance(node)) })
    return found
  }

  let dated: { readAt: number; dues: DueDate[] } | null = null
  /** Read again past the hour: the open tickets of each project with a target date, and every open ticket with its own due date. */
  const dueDates = async (): Promise<DueDate[]> => {
    if (dated !== null && now() - dated.readAt < DUE_DATES_TTL_MS) return dated.dues
    const { facets, targetDates, leads, viewer } = await teamFacts()
    const led = facets.projects.map((project) => ({ ...project, lead: leads.get(project.id) ?? null })).filter((project) => project.lead === viewer)
    const open = STANDING_FILTER.open
    const tickets = new Map<string, DueTicket>()
    const take = (node: unknown) => { const ticket = decodeDueTicket(node); tickets.set(ticket.id, ticket) }
    for (const project of led.filter((each) => targetDates.has(each.id))) {
      await pages(DUE_TICKETS_QUERY, { team: { key: { eq: team } }, project: { id: { eq: project.id } }, ...open }, take)
    }
    await pages(DUE_TICKETS_QUERY, { team: { key: { eq: team } }, project: { null: false }, dueDate: { null: false }, ...open }, take)
    const dues = dueDatesOf(led.map((project) => ({ ...project, targetDate: targetDates.get(project.id) ?? null })), [...tickets.values()])
    dated = { readAt: now(), dues }
    return dues
  }

  const search = async (words: string): Promise<Ticket[]> => {
    const data = await api(SEARCH_QUERY, { term: words, filter: { team: { key: { eq: team } } } })
    return nodesOf(data.searchIssues).map(decodeIssue).map(remember)
  }

  const comment = async (id: string, text: string): Promise<string> => {
    const data = await api(COMMENT_MUTATION, { issueId: await uuidOf(id), body: text })
    const created = isRecord(data.commentCreate) && isRecord(data.commentCreate.comment) ? data.commentCreate.comment : invalid()
    return boundedLine(created.id, 64) ? created.id : invalid()
  }

  const parentIdOf = async (parent: string | null | undefined): Promise<string | null | undefined> => {
    if (parent === undefined || parent === null) return parent
    return uuidOf(parent)
  }

  const assigneeIdOf = (assignee: string | null | undefined, viewer: string): string | null | undefined => (assignee === "me" ? viewer : assignee)

  const labelIds = new Map<string, string>()
  const labelIdOf = async (name: string, teamId: string): Promise<string> => {
    const known = labelIds.get(name.toLowerCase())
    if (known !== undefined) return known
    const found = nodesOf((await api(LABELS_QUERY, { filter: { name: { eqIgnoreCase: name }, or: [{ team: { id: { eq: teamId } } }, { team: { null: true } }] } })).issueLabels)[0]
    const id = isRecord(found) && boundedLine(found.id, 64) ? found.id : await createdLabel(name, teamId)
    labelIds.set(name.toLowerCase(), id)
    return id
  }
  const createdLabel = async (name: string, teamId: string): Promise<string> => {
    const data = await api(LABEL_MUTATION, { input: { name, teamId } })
    const created = isRecord(data.issueLabelCreate) && data.issueLabelCreate.success === true && isRecord(data.issueLabelCreate.issueLabel) ? data.issueLabelCreate.issueLabel : invalid()
    return boundedLine(created.id, 64) ? created.id : invalid()
  }

  const create = async (draft: Draft): Promise<string> => {
    const { id: teamId, viewer } = await teamFacts()
    const labels = draft.labels ?? []
    const input = {
      teamId,
      title: draft.title,
      description: draft.body,
      assigneeId: viewer,
      ...opt("parentId", await parentIdOf(draft.parent)),
      ...opt("priority", draft.priority === undefined ? undefined : numberOfPriority(draft.priority)),
      ...(labels.length === 0 ? {} : { labelIds: await Promise.all(labels.map((label) => labelIdOf(label, teamId))) }),
    }
    const data = await api(CREATE_MUTATION, { input })
    const issue = isRecord(data.issueCreate) && isRecord(data.issueCreate.issue) ? data.issueCreate.issue : invalid()
    if (!boundedLine(issue.id, 64) || !boundedLine(issue.identifier, 32)) return invalid()
    uuids.set(issue.identifier, issue.id)
    if (draft.relatedTo !== undefined) {
      try { await relate(issue.identifier, draft.relatedTo) }
      catch (error) { log(`Filed ${issue.identifier}, but Linear did not relate it to ${draft.relatedTo}: ${error instanceof Error ? error.message : String(error)}`) }
    }
    return issue.identifier
  }

  const relateAs = async (type: string, id: string, related: string): Promise<void> => {
    const data = await api(RELATE_MUTATION, { input: { issueId: await uuidOf(id), relatedIssueId: await uuidOf(related), type } })
    if (!isRecord(data.issueRelationCreate) || data.issueRelationCreate.success !== true) return invalid()
  }
  const relate = (id: string, related: string): Promise<void> => relateAs(RELATED, id, related)

  const followupFilings = async (): Promise<FollowupFiling[]> => {
    const found: FollowupFiling[] = []
    await pages(FOLLOWUPS_QUERY, { team: { key: { eq: team } }, description: { contains: FOLLOWUP_ASK } }, (node) => {
      if (!isRecord(node) || !boundedLine(node.id, 64) || !boundedLine(node.identifier, 32) || typeof node.title !== "string" || typeof node.description !== "string") return invalid()
      uuids.set(node.identifier, node.id)
      found.push({ issue: node.identifier, title: node.title, description: node.description, related: relatedOf(node) })
    })
    return found
  }

  /** A project by its id or its name — exact, any case, or a unique part of it — read again once when none matches; refused naming the candidates. */
  const projectIdOf = async (project: string | null | undefined, projects: Facets["projects"]): Promise<string | null | undefined> => {
    if (project === undefined || project === null) return project
    const found = matchProject(project, projects) ?? matchProject(project, (await teamFacts(true)).facets.projects)
    if (found === undefined) return projectRefusal(team, project, (await teamFacts()).facets.projects)
    return found
  }
  const cycleIdOfNumber = (cycle: number | null | undefined, ids: ReadonlyMap<number, string>): string | null | undefined => {
    if (cycle === undefined || cycle === null) return cycle
    const id = ids.get(cycle)
    if (id === undefined) throw new Error(`${team} has no cycle ${cycle} among the previous, current and next.`)
    return id
  }

  const inputOf = async (patch: Patch): Promise<Record<string, unknown>> => {
    const { states, viewer, cycleIds, facets } = await teamFacts()
    return {
      ...opt("stateId", patch.status === undefined ? undefined : stateFor(states, patch.status, team).id),
      ...opt("priority", patch.priority === undefined ? undefined : numberOfPriority(patch.priority)),
      ...opt("assigneeId", assigneeIdOf(patch.assignee, viewer)),
      ...opt("parentId", await parentIdOf(patch.parent)),
      ...opt("title", patch.title),
      ...opt("description", patch.body),
      ...opt("projectId", await projectIdOf(patch.project, facets.projects)),
      ...opt("cycleId", cycleIdOfNumber(patch.cycle, cycleIds)),
      ...opt("estimate", patch.estimate),
    }
  }

  const duplicateStateOf = async (): Promise<TeamState> => {
    const { states } = await teamFacts()
    const found = states.find((state) => state.type === DUPLICATE) ?? states.find((state) => state.name.toLowerCase() === DUPLICATE)
    if (found === undefined) throw new Error(`${team} has no Duplicate state to close a ticket as a duplicate in.`)
    return found
  }

  const update = async (id: string, given: Patch): Promise<void> => {
    const { duplicate, ...patch } = given
    if (duplicate !== undefined) await relateAs(DUPLICATE, id, duplicate)
    const input = { ...(await inputOf(patch)), ...(duplicate === undefined ? {} : { stateId: (await duplicateStateOf()).id }) }
    const data = await api(UPDATE_MUTATION, { id: await uuidOf(id), input })
    if (!isRecord(data.issueUpdate) || data.issueUpdate.success !== true) return invalid()
  }

  return {
    name: `Linear · ${team}`,
    list,
    read,
    search,
    projectTickets,
    dueDates,
    facets: async () => (await teamFacts()).facets,
    index,
    comment,
    create,
    update,
    relate,
    followupFilings,
  }
}

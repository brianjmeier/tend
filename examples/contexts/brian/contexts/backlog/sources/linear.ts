// linear.ts — Linear as a TicketSource: one team's open issues, status read off the state's type, priority off Linear's 0–4. The saved-filter query, comments in `text`, and the full `update` mapping are the linear-source lane's. Imports contract, lib/decode, lib/managed-command.

import { boundedLine, isRecord, isTimestamp, stringOrNull } from "../lib/decode"
import { runJson, type ManagedCommandRunner } from "../lib/managed-command"
import type { Patch, Priority, Status, Ticket, TicketSource } from "./contract"

export type LinearOptions = {
  runner: ManagedCommandRunner
  team: string
  /** The state types the backlog lists; Linear's own words. */
  states?: readonly string[]
}

const OPEN_STATES = ["triage", "backlog", "unstarted", "started"] as const

const ISSUES_QUERY = `query BacklogIssues($team: String!, $states: [String!]!, $after: String) {
  issues(
    filter: { team: { key: { eq: $team } }, state: { type: { in: $states } } }
    first: 100
    after: $after
  ) {
    nodes {
      identifier title description url updatedAt priority
      project { name }
      parent { identifier }
      assignee { isMe displayName }
      state { name type }
      inverseRelations { nodes { type issue { identifier } } }
    }
    pageInfo { hasNextPage endCursor }
  }
}`

const UPDATE_MUTATION = `mutation BacklogUpdate($id: String!, $input: IssueUpdateInput!) {
  issueUpdate(id: $id, input: $input) { success }
}`

const COMMENT_MUTATION = `mutation BacklogComment($id: String!, $body: String!) {
  commentCreate(input: { issueId: $id, body: $body }) { success }
}`

const invalid = (): never => { throw new Error("Linear returned an invalid response.") }

type Node = Record<string, unknown>

/** Linear's state types, one status each; a `started` state named for review is In review — the linear-source lane maps each team's names. */
const STATUS_OF_TYPE: Readonly<Record<string, Status>> = { triage: "triage", backlog: "backlog", unstarted: "prioritized", started: "inProgress", completed: "done", canceled: "done" }
const statusOf = (state: Node): Status => {
  const type = typeof state.type === "string" ? state.type : ""
  const name = typeof state.name === "string" ? state.name : ""
  if (type === "started" && /review/i.test(name)) return "inReview"
  return STATUS_OF_TYPE[type] ?? "backlog"
}

const PRIORITY_OF_NUMBER: readonly Priority[] = ["none", "urgent", "high", "medium", "low"]
const priorityOf = (value: unknown): Priority => (typeof value === "number" ? PRIORITY_OF_NUMBER[value] ?? "none" : "none")
const numberOfPriority = (priority: Priority) => PRIORITY_OF_NUMBER.indexOf(priority)

const blockersOf = (node: Node): string[] => {
  const relations = isRecord(node.inverseRelations) && Array.isArray(node.inverseRelations.nodes) ? node.inverseRelations.nodes : []
  return relations
    .filter((relation): relation is Node => isRecord(relation) && relation.type === "blocks" && isRecord(relation.issue))
    .map((relation) => (relation.issue as Node).identifier)
    .filter((identifier): identifier is string => typeof identifier === "string")
}

/** Brian is `me` whoever he is on Linear; anyone else by their display name; nobody null; a shape that is neither is refused. */
const assigneeOf = (node: Node): string | null | undefined => {
  if (!isRecord(node.assignee)) return null
  if (node.assignee.isMe === true) return "me"
  return stringOrNull(node.assignee.displayName)
}

export const decodeTicket = (node: unknown): Ticket => {
  if (!isRecord(node) || !boundedLine(node.identifier, 32) || !boundedLine(node.title, 500) || !isTimestamp(node.updatedAt) || !isRecord(node.state)) return invalid()
  const project = isRecord(node.project) ? stringOrNull(node.project.name) : null
  const parent = isRecord(node.parent) ? stringOrNull(node.parent.identifier) : null
  const assignee = assigneeOf(node)
  if (project === undefined || parent === undefined || assignee === undefined) return invalid()
  const body = typeof node.description === "string" ? node.description : ""
  return {
    id: node.identifier,
    title: node.title,
    body,
    text: `${node.title}\n\n${body}`,
    url: typeof node.url === "string" ? node.url : null,
    project,
    parent,
    priority: priorityOf(node.priority),
    status: statusOf(node.state),
    state: typeof node.state.name === "string" ? node.state.name : "",
    blockedBy: blockersOf(node),
    assignee,
    updatedAt: node.updatedAt,
    isGone: false,
  }
}

/** What Linear's issueUpdate takes as it stands; status, assignee and parent need the team's ids, which the linear-source lane reads. */
const inputOf = (patch: Patch): Record<string, unknown> => {
  const unmapped = (["status", "assignee", "parent"] as const).filter((field) => patch[field] !== undefined)
  if (unmapped.length > 0) throw new Error(`Linear cannot yet write ${unmapped.join(", ")} from here.`)
  return {
    ...(patch.priority === undefined ? {} : { priority: numberOfPriority(patch.priority) }),
    ...(patch.title === undefined ? {} : { title: patch.title }),
    ...(patch.body === undefined ? {} : { description: patch.body }),
  }
}

export const linearSource = ({ runner, team, states = OPEN_STATES }: LinearOptions): TicketSource => {
  const api = async (query: string, variables: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const parsed = await runJson(runner, ["linear", "api", query, "--variables-json", JSON.stringify(variables)])
    if (!isRecord(parsed) || parsed.errors !== undefined || !isRecord(parsed.data)) return invalid()
    return parsed.data
  }

  const list = async (): Promise<Ticket[]> => {
    const tickets: Ticket[] = []
    let after: string | null = null
    for (let page = 0; page < 1_000; page += 1) {
      const data = await api(ISSUES_QUERY, { team, states, after })
      const issues = isRecord(data.issues) ? data.issues : invalid()
      const pageInfo = isRecord(issues.pageInfo) ? issues.pageInfo : invalid()
      if (!Array.isArray(issues.nodes)) return invalid()
      tickets.push(...issues.nodes.map(decodeTicket))
      if (pageInfo.hasNextPage !== true) return tickets
      after = typeof pageInfo.endCursor === "string" ? pageInfo.endCursor : invalid()
    }
    return invalid()
  }

  return {
    name: `Linear · ${team}`,
    list,
    comment: async (id, body) => { await api(COMMENT_MUTATION, { id, body }) },
    update: async (id, patch) => { await api(UPDATE_MUTATION, { id, input: inputOf(patch) }) },
  }
}

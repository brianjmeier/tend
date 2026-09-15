// linear.ts — Linear as a TicketSource: one team's open issues, the rank read off the cycle, written back the same way. Imports contract, lib/decode, lib/managed-command.

import { boundedLine, isRecord, isTimestamp, stringOrNull } from "../lib/decode"
import { runJson, type ManagedCommandRunner } from "../lib/managed-command"
import type { Rank, Ticket, TicketSource } from "./contract"

export type LinearOptions = {
  runner: ManagedCommandRunner
  team: string
  /** The state types the backlog lists; Linear's own words. */
  states?: readonly string[]
  /** A ticket in one of these state types and no cycle is new — not yet groomed or filed. */
  newStates?: readonly string[]
}

const OPEN_STATES = ["triage", "backlog", "unstarted"] as const
const NEW_STATES = ["triage", "backlog"] as const

const ISSUES_QUERY = `query BacklogIssues($team: String!, $states: [String!]!, $after: String) {
  issues(
    filter: { team: { key: { eq: $team } }, state: { type: { in: $states } } }
    first: 100
    after: $after
  ) {
    nodes {
      identifier title description url updatedAt estimate
      project { name }
      assignee { isMe displayName }
      state { type }
      cycle { isActive isNext }
      inverseRelations { nodes { type issue { identifier } } }
    }
    pageInfo { hasNextPage endCursor }
  }
}`

const CYCLES_QUERY = `query BacklogCycles($team: String!) {
  cycles(filter: { team: { key: { eq: $team } } }, first: 50) { nodes { id isActive isNext } }
}`

const FILE_MUTATION = `mutation BacklogFile($id: String!, $cycleId: String) {
  issueUpdate(id: $id, input: { cycleId: $cycleId }) { success }
}`

const COMMENT_MUTATION = `mutation BacklogComment($id: String!, $body: String!) {
  commentCreate(input: { issueId: $id, body: $body }) { success }
}`

const invalid = (): never => { throw new Error("Linear returned an invalid response.") }

type Node = Record<string, unknown>

const rankOf = (node: Node, newStates: readonly string[]): Rank | null => {
  const cycle = isRecord(node.cycle) ? node.cycle : null
  if (cycle?.isActive === true) return "now"
  if (cycle?.isNext === true) return "next"
  const state = isRecord(node.state) && typeof node.state.type === "string" ? node.state.type : ""
  return newStates.includes(state) ? null : "later"
}

const blockersOf = (node: Node): string[] => {
  const relations = isRecord(node.inverseRelations) && Array.isArray(node.inverseRelations.nodes) ? node.inverseRelations.nodes : []
  return relations
    .filter((relation): relation is Node => isRecord(relation) && relation.type === "blocks" && isRecord(relation.issue))
    .map((relation) => (relation.issue as Node).identifier)
    .filter((identifier): identifier is string => typeof identifier === "string")
}

export const decodeTicket = (node: unknown, newStates: readonly string[] = NEW_STATES): Ticket => {
  if (!isRecord(node) || !boundedLine(node.identifier, 32) || !boundedLine(node.title, 500) || !isTimestamp(node.updatedAt)) return invalid()
  const project = isRecord(node.project) ? stringOrNull(node.project.name) : null
  const assignee = isRecord(node.assignee) ? (node.assignee.isMe === true ? "me" : stringOrNull(node.assignee.displayName)) : null
  if (project === undefined || assignee === undefined) return invalid()
  return {
    id: node.identifier,
    title: node.title,
    body: typeof node.description === "string" ? node.description : "",
    url: typeof node.url === "string" ? node.url : null,
    project,
    size: typeof node.estimate === "number" ? `${node.estimate} pts` : null,
    blockedBy: blockersOf(node),
    assignee,
    rank: rankOf(node, newStates),
    updatedAt: node.updatedAt,
    isGone: false,
  }
}

export const linearSource = ({ runner, team, states = OPEN_STATES, newStates = NEW_STATES }: LinearOptions): TicketSource => {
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
      tickets.push(...issues.nodes.map((node) => decodeTicket(node, newStates)))
      if (pageInfo.hasNextPage !== true) return tickets
      after = typeof pageInfo.endCursor === "string" ? pageInfo.endCursor : invalid()
    }
    return invalid()
  }

  const cycleIdFor = async (rank: Rank): Promise<string | null> => {
    if (rank === "later") return null
    const data = await api(CYCLES_QUERY, { team })
    const cycles = isRecord(data.cycles) && Array.isArray(data.cycles.nodes) ? data.cycles.nodes : invalid()
    const wanted = rank === "now" ? "isActive" : "isNext"
    const cycle = cycles.find((candidate): candidate is Node => isRecord(candidate) && candidate[wanted] === true)
    if (cycle === undefined || typeof cycle.id !== "string") throw new Error(`Linear has no ${rank === "now" ? "active" : "next"} cycle for ${team}.`)
    return cycle.id
  }

  return {
    name: `Linear · ${team}`,
    list,
    file: async (id, rank) => { await api(FILE_MUTATION, { id, cycleId: await cycleIdFor(rank) }) },
    comment: async (id, body) => { await api(COMMENT_MUTATION, { id, body }) },
  }
}

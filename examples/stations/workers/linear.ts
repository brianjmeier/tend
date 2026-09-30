import type { LinearTicket } from "./types"
import type { CommandRunner } from "./command"
import {
  assertUniqueLinearTickets,
  decodeLinearTicket,
  isLinearIdentifier,
  isRecord,
} from "./linear-data"

export type { CommandRunner }

const cursorControls = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/

const isLinearCursor = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 1_024 &&
  value === value.trim() &&
  !cursorControls.test(value)

const ASSIGNED_TICKETS_QUERY = `query AssignedTickets($after: String) {
  issues(
    filter: {
      assignee: { isMe: { eq: true } }
      state: { type: { in: ["unstarted", "started"] } }
    }
    first: 100
    after: $after
  ) {
    nodes {
      identifier
      title
      url
      project { name }
    }
    pageInfo { hasNextPage endCursor }
  }
}`

const TICKET_DISPOSITION_QUERY = `query WorkerTicketDisposition($identifier: String!) {
  viewer { id }
  issue(id: $identifier) {
    identifier
    assignee { id }
    state { type }
  }
}`

export const assignedLinearTickets = async (
  runner: CommandRunner,
): Promise<LinearTicket[]> => {
  const tickets: LinearTicket[] = []
  const cursors = new Set<string>()
  let after: string | null = null
  for (let page = 0; page < 1_000; page += 1) {
    const result = await runner.run([
      "linear",
      "api",
      ASSIGNED_TICKETS_QUERY,
      "--variables-json",
      JSON.stringify({ after }),
    ])
    if (result.exitCode !== 0) {
      const detail = result.stderr.trim()
      throw new Error(
        `linear exited with status ${result.exitCode}.${
          detail.length === 0 ? "" : ` ${detail}`
        }`,
      )
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(result.stdout)
    } catch {
      throw new Error("Linear returned an invalid response.")
    }
    const issues = isRecord(parsed) && parsed.errors === undefined
      ? isRecord(parsed.data)
        ? isRecord(parsed.data.issues)
          ? parsed.data.issues
          : undefined
        : undefined
      : undefined
    const nodes = issues?.nodes
    const pageInfo = isRecord(issues?.pageInfo) ? issues.pageInfo : undefined
    if (
      !Array.isArray(nodes) ||
      pageInfo === undefined ||
      typeof pageInfo.hasNextPage !== "boolean" ||
      !(
        pageInfo.endCursor === null ||
        isLinearCursor(pageInfo.endCursor)
      )
    ) {
      throw new Error("Linear returned an invalid response.")
    }
    const decoded = nodes.map(decodeLinearTicket)
    if (decoded.some((ticket) => ticket === undefined)) {
      throw new Error("Linear returned an invalid response.")
    }
    tickets.push(...(decoded as LinearTicket[]))
    assertUniqueLinearTickets(tickets)
    if (!pageInfo.hasNextPage) return tickets
    if (
      typeof pageInfo.endCursor !== "string" ||
      cursors.has(pageInfo.endCursor)
    ) {
      throw new Error("Linear returned an invalid response.")
    }
    cursors.add(pageInfo.endCursor)
    after = pageInfo.endCursor
  }
  throw new Error("Linear returned an invalid response.")
}

export type TicketDisposition = "active" | "unassigned" | "done"

export const linearTicketDisposition = async (
  identifier: string,
  runner: CommandRunner,
): Promise<TicketDisposition> => {
  if (!isLinearIdentifier(identifier)) {
    throw new Error("Linear returned an invalid response.")
  }
  const result = await runner.run([
    "linear",
    "api",
    TICKET_DISPOSITION_QUERY,
    "--variables-json",
    JSON.stringify({ identifier }),
  ])
  if (result.exitCode !== 0) {
    const detail = result.stderr.trim()
    throw new Error(
      `linear exited with status ${result.exitCode}.${
        detail.length === 0 ? "" : ` ${detail}`
      }`,
    )
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(result.stdout)
  } catch {
    throw new Error("Linear returned an invalid response.")
  }
  const data =
    isRecord(parsed) && parsed.errors === undefined && isRecord(parsed.data)
      ? parsed.data
      : undefined
  const viewer = isRecord(data?.viewer) ? data.viewer : undefined
  const issue = isRecord(data?.issue) ? data.issue : undefined
  const assignee = isRecord(issue?.assignee) ? issue.assignee : issue?.assignee
  const state = isRecord(issue?.state) ? issue.state : undefined
  const stateTypes = new Set([
    "triage",
    "backlog",
    "unstarted",
    "started",
    "completed",
    "canceled",
  ])
  if (
    viewer === undefined ||
    typeof viewer.id !== "string" ||
    viewer.id.length === 0 ||
    issue === undefined ||
    issue.identifier !== identifier ||
    !(
      assignee === null ||
      (isRecord(assignee) &&
        typeof assignee.id === "string" &&
        assignee.id.length > 0)
    ) ||
    state === undefined ||
    typeof state.type !== "string" ||
    !stateTypes.has(state.type)
  ) {
    throw new Error("Linear returned an invalid response.")
  }
  if (state.type === "completed" || state.type === "canceled") return "done"
  if (assignee === null || assignee.id !== viewer.id) return "unassigned"
  return "active"
}

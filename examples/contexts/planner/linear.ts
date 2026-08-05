import type { LinearTicket } from "./types"
import type { CommandRunner } from "./command"
import {
  assertUniqueLinearTickets,
  decodeLinearTicket,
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

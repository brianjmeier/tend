import type { LinearTicket } from "./types"

export const linearWorkspace = "tend"
export const linearTeamKey = "TEN"

const controls = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const boundedLine = (
  value: unknown,
  maximum: number,
): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= maximum &&
  value === value.trim() &&
  !controls.test(value)

export const isLinearIdentifier = (value: unknown): value is string =>
  boundedLine(value, 32) &&
  new RegExp(`^${linearTeamKey}-[1-9][0-9]{0,8}$`).test(value)

const isTicketUrl = (value: unknown, identifier: string): value is string => {
  if (typeof value !== "string" || value.length > 256 || value !== value.trim()) {
    return false
  }
  try {
    const url = new URL(value)
    const canonical = `https://linear.app/${linearWorkspace}/issue/${identifier}`
    return (
      value === canonical &&
      url.protocol === "https:" &&
      url.hostname === "linear.app" &&
      url.port === "" &&
      url.username === "" &&
      url.password === "" &&
      url.search === "" &&
      url.hash === "" &&
      url.pathname === `/${linearWorkspace}/issue/${identifier}`
    )
  } catch {
    return false
  }
}

export const decodeLinearTicket = (
  value: unknown,
): LinearTicket | undefined => {
  if (!isRecord(value) || !isLinearIdentifier(value.identifier)) {
    return undefined
  }
  const project = value.project
  if (
    !boundedLine(value.title, 500) ||
    !isTicketUrl(value.url, value.identifier) ||
    !(
      project === null ||
      (isRecord(project) && boundedLine(project.name, 100))
    )
  ) {
    return undefined
  }
  return {
    identifier: value.identifier,
    title: value.title,
    url: value.url,
    project: project === null ? null : project.name as string,
  }
}

export const assertUniqueLinearTickets = (
  tickets: readonly LinearTicket[],
): void => {
  const identifiers = new Set<string>()
  for (const ticket of tickets) {
    if (identifiers.has(ticket.identifier)) {
      throw new Error("Linear returned an invalid response.")
    }
    identifiers.add(ticket.identifier)
  }
}

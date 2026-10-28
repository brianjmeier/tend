import { progressOf } from "../../../tend/src/catalogue"

import { ageOf, type RequestListRow } from "../../../kit/src/index"
import type { TendStationRequest, TendMessageAuthor } from "../../../protocol/src/client"

export type RequestNames = {
  readonly station: (id: string) => string | undefined
  readonly session: (id: string) => string | undefined
}

export const authorName = (author: TendMessageAuthor, names: RequestNames): string => {
  if (author.kind === "user") return "you"
  if (author.kind === "agent") return names.session(author.sessionId) ?? author.sessionId
  return names.station(author.stationId) ?? author.stationId
}

const progressFieldOf = (outcome: TendStationRequest["outcome"]): { progress?: string } => {
  const progress = progressOf(outcome)
  return progress === null ? {} : { progress }
}

export const requestRowsFor = (
  requests: readonly TendStationRequest[],
  stationId: string,
  names: RequestNames,
  now: number,
): RequestListRow[] =>
  requests.map((request) => ({
    id: request.id,
    party: request.to === stationId
      ? `from ${authorName(request.from, names)}`
      : `to ${names.station(request.to) ?? request.to}`,
    kind: request.kind,
    age: ageOf(request.openedAt, now),
    state: request.outcome.state,
    ...progressFieldOf(request.outcome),
    ...(request.outcome.state !== "pending" && request.outcome.by !== undefined
      ? { answeredBy: authorName(request.outcome.by, names) }
      : {}),
    input: request.input,
    ...(request.outcome.state === "settled"
      ? { answer: { result: request.outcome.result } }
      : request.outcome.state === "refused"
        ? { answer: { refusal: request.outcome.refusal } }
        : {}),
  }))

export const STUCK_AFTER = 5 * 60_000

export const stuckRequests = <T extends TendStationRequest>(requests: readonly T[], now: number): T[] =>
  requests.filter((request) => request.outcome.state === "pending" && now - Date.parse(request.openedAt) >= STUCK_AFTER)

const isOwn = (author: TendMessageAuthor, stationId: string): boolean =>
  author.kind === "station" && author.stationId === stationId

const stuckGroupWords = (request: TendStationRequest, count: number, stationId: string, names: RequestNames): string => {
  if (request.to !== stationId) return `${count} waiting on ${names.station(request.to) ?? request.to} for a ${request.kind}`
  if (request.from.kind === "user") return `${count} you sent, still waiting`
  if (isOwn(request.from, stationId)) return `${count} waiting for an answer`
  return `${count} from ${authorName(request.from, names)} waiting for an answer`
}

const stuckGroupKey = (request: TendStationRequest, stationId: string): string =>
  request.to === stationId ? JSON.stringify(request.from) : JSON.stringify([`to:${request.to}`, request.kind])

export const stuckRequestWords = (stuck: readonly TendStationRequest[], stationId: string, names: RequestNames): string => {
  const groups = new Map<string, { first: TendStationRequest; count: number }>()
  for (const request of stuck) {
    const key = stuckGroupKey(request, stationId)
    const group = groups.get(key)
    if (group === undefined) groups.set(key, { first: request, count: 1 })
    else group.count += 1
  }
  return [...groups.values()].map(({ first, count }) => stuckGroupWords(first, count, stationId, names)).join(" · ")
}

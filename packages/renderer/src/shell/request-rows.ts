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

export const requestCountWords = (
  counts: { readonly waiting: number; readonly asked: number } | undefined,
  length: "long" | "short" = "long",
): string => {
  if (counts === undefined) return ""
  const noun = length === "short" ? "" : counts.waiting === 1 ? "request " : "requests "
  return [
    counts.waiting === 0 ? undefined : `${counts.waiting} ${noun}waiting`,
    counts.asked === 0 ? undefined : `${counts.asked} outgoing${length === "short" ? "" : counts.asked === 1 ? " request" : " requests"}`,
  ]
    .filter((part): part is string => part !== undefined)
    .join(" · ")
}

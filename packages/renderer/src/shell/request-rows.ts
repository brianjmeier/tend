/**
 * A station's requests as its page lists them (SDK-08): the renderer names
 * the party on the other end and dates the row; the kind, the input and the
 * answer pass through untouched. Nothing here reads a kind — there is no
 * per-kind path. The one verb on a row, the person's Refuse on a pending
 * one, is the kit's `RequestList` and the page's hand, never this module's.
 */

import { ageOf, type RequestListRow } from "../../../kit/src/index"
import type { TendStationRequest, TendMessageAuthor } from "../../../protocol/src/client"

/** How the page names a station or a session it may not hold itself. */
export type RequestNames = {
  readonly station: (id: string) => string | undefined
  readonly session: (id: string) => string | undefined
}

export const authorName = (author: TendMessageAuthor, names: RequestNames): string => {
  if (author.kind === "user") return "you"
  if (author.kind === "agent") return names.session(author.sessionId) ?? author.sessionId
  return names.station(author.stationId) ?? author.stationId
}

/** One row per request, in the daemon's order (oldest first). A request
 *  waiting for this station names who sent it; one it asked names where it
 *  went. */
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

/** The header's neutral count: what waits for the station, and what it
 *  asked. Empty when both are zero. */
export const requestCountWords = (
  counts: { readonly waiting: number; readonly asked: number } | undefined,
  /** The phone's bar: the counts without the noun. */
  length: "long" | "short" = "long",
): string => {
  if (counts === undefined) return ""
  const noun = length === "short" ? "" : counts.waiting === 1 ? "request " : "requests "
  return [
    counts.waiting === 0 ? undefined : `${counts.waiting} ${noun}waiting`,
    counts.asked === 0 ? undefined : `${counts.asked} asked`,
  ]
    .filter((part): part is string => part !== undefined)
    .join(" · ")
}

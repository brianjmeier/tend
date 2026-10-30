
import { decodeFileAndSpec, fileAndSpecOf, type FileAndSpec } from "./lib/item-shapes"
import { isRecord } from "./lib/decode"

/** Why a PR asked Backlog for a ticket: the flaky test that ejected it, or
 *  work one of its approvals asks for. */
export type Purpose = "flake" | "followup"
type Filed = { purpose: Purpose; event: string; attempt: number; request: FileAndSpec }
export type Filing =
  | Filed & { state: "pending" }
  | Filed & { state: "accepted" }
  | Filed & { state: "refused"; refusal: string }

export type TicketRequestOutcome = { state: "pending" } | { state: "settled" } | { state: "refused"; refusal: string }
export type TicketRequest = { id: string; outcome: TicketRequestOutcome }

/** Each purpose's request prefix, its words on the row, and whether its filing is kept once Backlog accepts it (the requeue waits on a flake's). */
export const PURPOSE: Readonly<Record<Purpose, { readonly prefix: string; readonly ticket: string; readonly isKeptOnceAccepted: boolean }>> = {
  flake: { prefix: "prs-flake-", ticket: "flake ticket", isKeptOnceAccepted: true },
  followup: { prefix: "prs-followup-", ticket: "follow-up ticket", isKeptOnceAccepted: false },
}
export const isFilingRequest = (id: string): boolean => Object.values(PURPOSE).some(({ prefix }) => id.startsWith(prefix))
export const filingRequestIdOf = (pr: number, filing: Pick<Filed, "purpose" | "event" | "attempt">): string => `${PURPOSE[filing.purpose].prefix}${pr}-${filing.event}-${filing.attempt}`

export const filingsPath = (statePath: string): string => `${statePath}.flake-filings.json`
export const filingsText = (filings: ReadonlyMap<number, readonly Filing[]>): string => JSON.stringify({ version: 2, filings: Object.fromEntries(filings) })

const isWord = (value: unknown): value is string => typeof value === "string" && value !== ""
const isState = (value: Record<string, unknown>): boolean =>
  value.state === "pending" || value.state === "accepted" || (value.state === "refused" && isWord(value.refusal))
const isPurpose = (value: unknown): value is Purpose => value === "flake" || value === "followup"
const isFiled = (value: unknown): value is Omit<Filing, "purpose"> =>
  isRecord(value) && isWord(value.event) && typeof value.attempt === "number" && Number.isSafeInteger(value.attempt) && value.attempt >= 1 &&
  decodeFileAndSpec(value.request) !== null && isState(value)

const healedRequestOf = (value: unknown): unknown => {
  if (decodeFileAndSpec(value) !== null || !isRecord(value) || typeof value.title !== "string") return value
  try { return fileAndSpecOf(value as FileAndSpec) } catch { return value }
}
const filingOf = (value: unknown, purpose: unknown): Filing | null => {
  if (!isRecord(value)) return null
  const filing = { ...value, purpose, request: healedRequestOf(value.request) }
  return isFiled(filing) && isPurpose(purpose) ? (filing as Filing) : null
}
const purposeOf = (value: unknown): unknown => (isRecord(value) ? value.purpose : undefined)

const INVALID = "Invalid PR filings file."
const filingsOfVersion = (version: 1 | 2, pr: number, value: unknown, warn: (line: string) => void): Filing[] => {
  const standing = version === 1 ? [{ value, purpose: "flake" }] : (Array.isArray(value) ? value : [value]).map((filing) => ({ value: filing, purpose: purposeOf(filing) }))
  return standing.flatMap(({ value: filing, purpose }) => {
    const read = filingOf(filing, purpose)
    if (read === null) warn(`[prs] dropped #${pr}'s unreadable ${String(purpose ?? "unnamed")} filing from the filings file.`)
    return read === null ? [] : [read]
  })
}

/** Reads the filings file: version 2 holds every filing of each PR; version 1,
 *  the only one an older build wrote, held one flake filing per PR. A title
 *  stored before it was clipped is clipped; any other unreadable filing is dropped. */
export const readFilings = (text: string | null, warn: (line: string) => void): Map<number, Filing[]> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; filings?: Record<string, unknown> }
  if ((value.version !== 1 && value.version !== 2) || value.filings === undefined || typeof value.filings !== "object" || Array.isArray(value.filings)) throw new Error(INVALID)
  const filings = new Map<number, Filing[]>()
  for (const [key, standing] of Object.entries(value.filings)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0) throw new Error(INVALID)
    const read = filingsOfVersion(value.version, pr, standing, warn)
    if (read.length > 0) filings.set(pr, read)
  }
  return filings
}

export const flakeFilingOf = (filings: readonly Filing[]): Filing | null => filings.find((filing) => filing.purpose === "flake") ?? null

export const answeredFiling = (filing: Filing, answer: TicketRequestOutcome | undefined): Filing => {
  if (filing.state !== "pending" || answer === undefined) return filing
  if (answer.state === "settled") return { ...filing, state: "accepted" }
  if (answer.state === "refused") return { ...filing, state: "refused", refusal: answer.refusal }
  return filing
}

/** A follow-up of a PR itself built from one: Backlog files it for Brian's spec, and the PR keeps it to say so. */
export const isFollowupOfFollowup = (filing: Filing): boolean => filing.purpose === "followup" && (filing.request.filedAs?.generation ?? 1) >= 2

export const isStanding = (filing: Filing): boolean => filing.state !== "accepted" || PURPOSE[filing.purpose].isKeptOnceAccepted || isFollowupOfFollowup(filing)

/** A PR's filings once a flaky verdict on `event` is filed: one flake filing
 *  stands per PR, and one that already covers the event is kept as it is. */
export const withFlakeFiled = (standing: readonly Filing[], event: string, request: FileAndSpec): Filing[] | null =>
  flakeFilingOf(standing)?.event === event
    ? null
    : [...standing.filter((filing) => filing.purpose !== "flake"), { purpose: "flake", event, attempt: 1, request: fileAndSpecOf(request), state: "pending" }]

/** A PR's filings once follow-ups are filed, each under its own event; an
 *  event already filed is not filed twice. */
export const withFollowupsFiled = (standing: readonly Filing[], asked: readonly { event: string; request: FileAndSpec }[]): Filing[] => [
  ...standing,
  ...asked.filter(({ event }) => !standing.some((filing) => filing.purpose === "followup" && filing.event === event))
    .map(({ event, request }): Filing => ({ purpose: "followup", event, attempt: 1, request: fileAndSpecOf(request), state: "pending" })),
]

export type Refused = Extract<Filing, { state: "refused" }>
const isStillAsked = (filing: Filing, dequeued: { id: string } | null): boolean => filing.purpose === "followup" || filing.event === dequeued?.id
/** The refusals a PR still waits on: every follow-up's, and a flake's for the ejection it is still out at. */
export const refusedFilingsOf = (filings: readonly Filing[], dequeued: { id: string } | null): Refused[] =>
  filings.filter((filing): filing is Refused => filing.state === "refused" && isStillAsked(filing, dequeued))

export const refiled = (filing: Filing): Filing => ({ purpose: filing.purpose, event: filing.event, attempt: filing.attempt + 1, request: filing.request, state: "pending" })

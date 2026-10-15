
import { decodeFileAndSpec, type FileAndSpec } from "./lib/item-shapes"
import { isRecord } from "./lib/decode"

type Filing = { event: string; attempt: number; request: FileAndSpec }
export type FlakeFiling =
  | Filing & { state: "pending" }
  | Filing & { state: "accepted" }
  | Filing & { state: "refused"; refusal: string }

export type TicketRequestOutcome = { state: "pending" } | { state: "settled" } | { state: "refused"; refusal: string }
export type TicketRequest = { id: string; outcome: TicketRequestOutcome }

export const FILING_PREFIX = "prs-flake-"
export const filingRequestIdOf = (pr: number, filing: Pick<Filing, "event" | "attempt">): string => `${FILING_PREFIX}${pr}-${filing.event}-${filing.attempt}`

export const flakeFilingsPath = (statePath: string): string => `${statePath}.flake-filings.json`
export const flakeFilingsText = (filings: ReadonlyMap<number, FlakeFiling>): string => JSON.stringify({ version: 1, filings: Object.fromEntries(filings) })

const isWord = (value: unknown): value is string => typeof value === "string" && value !== ""
const isState = (value: Record<string, unknown>): boolean =>
  value.state === "pending" || value.state === "accepted" || (value.state === "refused" && isWord(value.refusal))
const isFiling = (value: unknown): value is FlakeFiling =>
  isRecord(value) && isWord(value.event) && typeof value.attempt === "number" && Number.isSafeInteger(value.attempt) && value.attempt >= 1 &&
  decodeFileAndSpec(value.request) !== null && isState(value)

export const readFlakeFilings = (text: string | null): Map<number, FlakeFiling> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; filings?: Record<string, unknown> }
  if (value.version !== 1 || value.filings === undefined || typeof value.filings !== "object" || Array.isArray(value.filings)) throw new Error("Invalid PR flake filings file.")
  const filings = new Map<number, FlakeFiling>()
  for (const [key, filing] of Object.entries(value.filings)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || !isFiling(filing)) throw new Error("Invalid PR flake filings file.")
    filings.set(pr, filing)
  }
  return filings
}

export const answeredFiling = (filing: FlakeFiling, answer: TicketRequestOutcome | undefined): FlakeFiling => {
  if (filing.state !== "pending" || answer === undefined) return filing
  if (answer.state === "settled") return { ...filing, state: "accepted" }
  if (answer.state === "refused") return { ...filing, state: "refused", refusal: answer.refusal }
  return filing
}

export const newFilingFor = (standing: FlakeFiling | undefined, event: string, request: FileAndSpec): FlakeFiling | null =>
  standing !== undefined && standing.event === event ? null : { event, attempt: 1, request, state: "pending" }

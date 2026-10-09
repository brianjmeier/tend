import type { Report, ReportCall, ReportFiling, ReportListing, ReportReceipt, ReportSession } from "../../tend/src/index"
import { isRecord } from "./wire-vocabulary"

const refused = (): never => { throw new Error("The reports listing was refused.") }
const text = (value: unknown): string => typeof value === "string" ? value : refused()
const textOrNull = (value: unknown): string | null => value === null ? null : text(value)
const count = (value: unknown): number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : refused()
const record = (value: unknown): Record<string, unknown> => isRecord(value) ? value : refused()
const list = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : refused()
const exactly = (value: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key)) ? value : refused()

const OUTCOMES = new Set(["admitted", "succeeded", "refused", "unknown"])

const decodeCall = (value: unknown): ReportCall => {
  const call = exactly(record(value), ["operation", "input", "outcome", "answer", "at"])
  const outcome = text(call.outcome)
  if (!OUTCOMES.has(outcome)) refused()
  return { operation: text(call.operation), input: call.input, outcome: outcome as ReportCall["outcome"], answer: textOrNull(call.answer), at: text(call.at) }
}

const decodeSession = (value: unknown): ReportSession => {
  const session = exactly(record(value), ["id", "callsign", "displayName", "stationId", "stationVersion", "program", "model"])
  return { id: text(session.id), callsign: text(session.callsign), displayName: text(session.displayName), stationId: text(session.stationId),
    stationVersion: textOrNull(session.stationVersion), program: textOrNull(session.program), model: textOrNull(session.model) }
}

const SAID = ["title", "tried", "happened", "expected", "evidence"] as const

const decodeSaid = (filing: Record<string, unknown>) => ({
  title: text(filing.title), tried: text(filing.tried), happened: text(filing.happened), expected: text(filing.expected),
  evidence: list(filing.evidence).map(text),
})

const decodeFiling = (value: unknown): ReportFiling => {
  const filing = record(value)
  if (filing.by === "agent") {
    exactly(filing, ["by", "at", "session", "calls", ...SAID])
    return { by: "agent", at: text(filing.at), session: decodeSession(filing.session), calls: list(filing.calls).map(decodeCall), ...decodeSaid(filing) }
  }
  if (filing.by === "station") {
    exactly(filing, ["by", "at", "stationId", "stationVersion", ...SAID])
    return { by: "station", at: text(filing.at), stationId: text(filing.stationId), stationVersion: textOrNull(filing.stationVersion), ...decodeSaid(filing) }
  }
  if (filing.by === "person") {
    exactly(filing, ["by", "at", "title", "words", "page", "presses"])
    return { by: "person", at: text(filing.at), title: text(filing.title), words: text(filing.words), page: text(filing.page), presses: list(filing.presses).map(decodeCall) }
  }
  return refused()
}

export const decodeReport = (value: unknown): Report => {
  const report = exactly(record(value), ["machine", "number", "revision", "title", "build", "fold", "count", "filings"])
  const filings = list(report.filings).map(decodeFiling)
  if (filings.length === 0) refused()
  return { machine: text(report.machine), number: count(report.number), revision: count(report.revision), title: text(report.title),
    build: text(report.build), fold: textOrNull(report.fold), count: count(report.count), filings }
}

export const decodeReportReceipt = (value: unknown): ReportReceipt => {
  const receipt = exactly(record(value), ["machine", "number", "title", "joined"])
  return { machine: text(receipt.machine), number: count(receipt.number), title: text(receipt.title), joined: count(receipt.joined) }
}

export const decodeReportListing = (value: unknown): ReportListing => {
  const listing = exactly(record(value), ["hosts", "unreachable"])
  return {
    hosts: list(listing.hosts).map((entry) => {
      const host = exactly(record(entry), ["machine", "local", "reports"])
      if (typeof host.local !== "boolean") refused()
      return { machine: text(host.machine), local: host.local as boolean, reports: list(host.reports).map(decodeReport) }
    }),
    unreachable: list(listing.unreachable).map((entry) => {
      const unreachable = exactly(record(entry), ["machineId", "detail"])
      return { machineId: text(unreachable.machineId), detail: text(unreachable.detail) }
    }),
  }
}

import { lstat, mkdir, readdir } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { Clock } from "../../../../packages/protocol/src/clock"
import { decodeReport } from "../../../../packages/protocol/src/reports-wire"
import type { Report, ReportCall, ReportFiling, ReportInput, ReportReceipt, ReportSession } from "../../../../packages/tend/src/index"
import type { GrantCall, GrantJournal } from "../sessions/grant-journal"
import { syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import { readStableRegularFile } from "../state/stable-regular-file"
import type { StateDocument } from "../state/state-document"
import { speakably } from "../../../../packages/protocol/src/errors"

const CALLS_ATTACHED = 5
const FILINGS_KEPT = 25
const MAX_CALL_INPUT_BYTES = 2 * 1024
const MAX_REPORT_BYTES = 2 * 1024 * 1024
const REPORT_FILE = /^([0-9]{8})\.json$/u

type Options = {
  directory: string
  machine: string
  build: string
  clock: Pick<Clock, "now">
  journal: Pick<GrantJournal, "sessionTail">
  sessionOf: (sessionId: string) => ReportSession
  stationVersionOf: (stationId: string) => string | null
  write?: typeof writeOwnerFile
}

const unsafe = (): Error => new Error("The reports directory is invalid or unsafe.")
const fileName = (number: number): string => `${String(number).padStart(8, "0")}.json`
const ownedByMe = (uid: number): boolean => typeof process.getuid !== "function" || uid === process.getuid()

const boundedInput = (input: unknown): unknown => {
  const text = JSON.stringify(input) ?? "null"
  return Buffer.byteLength(text, "utf8") <= MAX_CALL_INPUT_BYTES ? input : `${text.slice(0, MAX_CALL_INPUT_BYTES / 4)}…`
}

const callOf = (entry: GrantCall): ReportCall => ({
  operation: entry.operation,
  input: boundedInput(entry.input),
  outcome: entry.outcome,
  answer: entry.answer,
  at: entry.at,
})

const failed = (call: ReportCall): boolean => (call.outcome === "refused" || call.outcome === "unknown") && call.answer !== null

const quotes = (input: ReportInput, call: ReportCall): boolean => {
  const line = (call.answer ?? "").split("\n")[0]!.trim()
  return line !== "" && [input.title, input.tried, input.happened, ...input.evidence].some((text) => text.includes(line))
}

const foldOf = (calls: readonly ReportCall[], input: ReportInput): string | null => {
  const final = calls.at(-1)
  const about = final !== undefined && failed(final) ? final : calls.filter((call) => failed(call) && quotes(input, call)).at(-1)
  if (about !== undefined) return `call:${about.operation}\n${about.answer}`
  if (input.evidence.length > 0) return `evidence:${input.evidence.join("\n")}`
  return null
}

const privateDirectory = async (path: string): Promise<boolean> => {
  try {
    const stat = await lstat(path)
    if (!stat.isDirectory() || (stat.mode & 0o777) !== 0o700 || !ownedByMe(stat.uid)) throw unsafe()
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
    throw error
  }
}

const loadReports = async (directory: string): Promise<Report[]> => {
  if (!await privateDirectory(directory)) return []
  const names = (await readdir(directory)).filter((name) => REPORT_FILE.test(name)).sort()
  const reports: Report[] = []
  for (const name of names) {
    const bytes = await readStableRegularFile({ path: join(directory, name), maximumSize: MAX_REPORT_BYTES,
      accepts: (stat) => stat.nlink === 1 && (stat.mode & 0o777) === 0o600 && ownedByMe(stat.uid), refused: unsafe })
    const report = decodeReport(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown)
    if (fileName(report.number) !== name) throw unsafe()
    reports.push(report)
  }
  return reports
}

export const reportSessionOf = (document: Pick<StateDocument, "stations">, sessionId: string, versionOf: (stationId: string) => string | null): ReportSession => {
  for (const station of document.stations) {
    const session = station.sessions.find((candidate) => candidate.id === sessionId)
    if (session === undefined) continue
    const run = session.run?.kind === "conversation" ? session.run : null
    return { id: session.id, callsign: session.callsign, displayName: session.displayName, stationId: station.id, stationVersion: versionOf(station.id),
      program: run === null ? null : run.program, model: run?.summary.model ?? null }
  }
  return speakably(`No session ${sessionId} is on this daemon.`)
}

export const openReports = async (options: Options) => {
  const write = options.write ?? writeOwnerFile
  const reports = await loadReports(options.directory)
  let revision = Math.max(0, ...reports.map((report) => report.revision))
  let tail: Promise<unknown> = Promise.resolve()
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const result = tail.then(work)
    tail = result.then(() => undefined, () => undefined)
    return result
  }
  const stamp = (): string => new Date(options.clock.now()).toISOString()

  const save = async (report: Report): Promise<void> => {
    if (!await privateDirectory(options.directory)) {
      await mkdir(options.directory, { mode: 0o700 })
      await syncOwnerDirectory(dirname(options.directory))
    }
    await write(join(options.directory, fileName(report.number)), JSON.stringify(report), 0o600)
  }

  const file = (title: string, fold: string | null, filing: ReportFiling): Promise<ReportReceipt> => serialize(async () => {
    const index = fold === null ? -1 : reports.findIndex((report) => report.fold === fold)
    const held = reports[index]
    const number = Math.max(0, ...reports.map((report) => report.number)) + 1
    const opened: Report = held === undefined
      ? { machine: options.machine, number, revision: revision + 1, title, build: options.build, fold, count: 1, filings: [filing] }
      : { ...held, revision: revision + 1, count: held.count + 1, filings: held.filings.length < FILINGS_KEPT ? [...held.filings, filing] : held.filings }
    const fits = Buffer.byteLength(JSON.stringify(opened), "utf8") <= MAX_REPORT_BYTES
    if (!fits && held === undefined) speakably("The report is larger than Tend keeps; say it in fewer words and fewer lines.")
    const report = fits ? opened : { ...opened, filings: held!.filings }
    await save(report)
    revision = report.revision
    if (held === undefined) reports.push(report)
    else reports[index] = report
    return { machine: report.machine, number: report.number, title: report.title, joined: report.count - 1 }
  })

  return {
    machine: options.machine,
    fileByAgent: async (sessionId: string, input: ReportInput): Promise<ReportReceipt> => {
      const session = options.sessionOf(sessionId)
      const calls = (await options.journal.sessionTail(sessionId, CALLS_ATTACHED)).map(callOf)
      return file(input.title, foldOf(calls, input), { by: "agent", at: stamp(), session, calls, ...input, evidence: [...input.evidence] })
    },
    fileByStation: (stationId: string, input: ReportInput): Promise<ReportReceipt> =>
      file(input.title, foldOf([], input), { by: "station", at: stamp(), stationId, stationVersion: options.stationVersionOf(stationId), ...input, evidence: [...input.evidence] }),
    list: (): Promise<readonly Report[]> => serialize(async () => reports.map((report) => structuredClone(report))),
  }
}

export type Reports = Awaited<ReturnType<typeof openReports>>

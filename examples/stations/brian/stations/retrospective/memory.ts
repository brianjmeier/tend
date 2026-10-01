// memory.ts — what only Tend knows about the retrospective: every run pressed for, the worker it spawned, the report the worker filed, which of its proposed edits a person discarded, the session discussing each finding and the url the ledger gave each subject; and, for a run a station asked on its friction (DAY-06), what it was asked — the station by its id and its title, the records, why —, the improvements its worker staged behind the person's Allow, and whether the station's undo archived it. Imports lib/decode, lib/friction. No Tend import; nothing here reaches node.

import { isRecord, isString, isStringArray } from "./lib/decode"
import { decodeFrictionRecord, type FrictionRecord } from "./lib/friction"

/** The seven questions a run on the landing ledgers answers. */
export const LANDING_QUESTIONS = [1, 2, 3, 4, 5, 6, 7] as const
/** DAY-06: what a run on a station's friction answers — a flow that was awkward or went wrong. */
export const FRICTION_QUESTION = 8
export const QUESTIONS = [...LANDING_QUESTIONS, FRICTION_QUESTION] as const
export type Question = (typeof QUESTIONS)[number]

export const SEVERITIES = ["low", "medium", "high"] as const
export type Severity = (typeof SEVERITIES)[number]

/** One answer to one of the seven questions, naming the PR or ticket: what went wrong, and what has happened since that says so. */
export type Finding = { question: Question; subject: string; what: string; since: string; severity: Severity }

/** One proposed edit to the landing judgment: the criterion by name, its line as it stands, the new line, the cases that argue it. A person posts it; the worker never edits the criteria. */
export type Edit = { criterion: string; current: string; proposed: string; cases: string[] }

/** A fact the worker wrote to shared memory: one self-contained sentence, tagged with the repo and the subject. */
export type Fact = { tags: string[]; sentence: string }

/** The worker's last word: the findings against the questions, the edits it proposes, the facts it kept. An empty list says plainly there were none. */
export type Report = { findings: Finding[]; edits: Edit[]; facts: Fact[] }
export const EMPTY_REPORT: Report = { findings: [], edits: [], facts: [] }

/** DAY-06: what a station asked a run on: the request it came by, the station by its id and by the title it is labelled with, its friction records and why. */
export type Scope = { requestId: string; station: string; title: string; why: string; records: FrictionRecord[] }

/** A change a friction run's worker staged through Workers' context replacement: the person's ask that guards it, the context it replaces, its subject and why. It lands only on the person's Allow. */
export type Improvement = { askId: string; contextId: string; subject: string; why: string }

/** One press of Run, or one station's request (`scope`): when, which session was spawned, what it filed, the edits a person discarded (by their index in the report), the session discussing each finding (by its index), the url the ledger gave each subject in the window (a subject without one is absent), the improvements a friction run staged, and whether the asking station's undo archived it — off the page and out of what is published. */
export type Run = { id: string; at: number; session: string; report: Report | null; discarded: number[]; discussions: Record<string, string>; subjects: Record<string, string>; scope: Scope | null; improvements: Improvement[]; isArchived: boolean }

export type State = { runs: Run[] }
export const EMPTY_STATE: State = { runs: [] }

export const STATE = { name: "retrospective.json", version: 1 }

const DAY = 24 * 60 * 60 * 1000
export const WINDOW = { days: 7, youngest: DAY }

/** The run Brian's next press speaks to: the latest one on the landing ledgers still without a report. */
export const unreportedRun = (state: State): Run | null => state.runs.find((run) => run.report === null && run.scope === null) ?? null

/** The run a station's request started, by the request's id. */
export const runOfRequest = (state: State, requestId: string): Run | null => state.runs.find((run) => run.scope?.requestId === requestId) ?? null

export const runOfSession = (state: State, session: string): Run | null => state.runs.find((run) => run.session === session) ?? null

/** What the run's worker filed — a run still without its report reads as one that found nothing. */
export const reportedOf = (run: Run): Report => run.report ?? EMPTY_REPORT

/** The state with one run changed, the others as they were. */
export const withRun = (state: State, run: Run, change: Partial<Run>): State => ({ runs: state.runs.map((candidate) => (candidate === run ? { ...candidate, ...change } : candidate)) })

/** The session discussing the run's finding at this index, or null when none has. */
export const discussionOf = (run: Run, index: number): string | null => run.discussions[String(index)] ?? null

/** The run remembering the session that discusses its finding at this index. */
export const discussing = (run: Run, index: number, session: string): Partial<Run> => ({ discussions: { ...run.discussions, [String(index)]: session } })

/** A finding's id as the page draws it: the run's id, then `:f<index>`. Read back with `findingKeyOf`. */
export const findingIdOf = (run: string, index: number): string => `${run}:f${index}`
export const editIdOf = (run: string, index: number): string => `${run}:e${index}`

const FINDING_ID = /^(.+):f(\d+)$/
/** The run and the index a finding id names, or null when the id is not one. */
export const findingKeyOf = (id: string): { run: string; index: number } | null => {
  const match = FINDING_ID.exec(id)
  if (match === null) return null
  return { run: match[1]!, index: Number(match[2]) }
}

/** The run and the finding a finding id names, with the finding's index — or null when no run in the state drew it. */
export const findingNamed = (state: State, id: string): { run: Run; finding: Finding; index: number } | null => {
  const key = findingKeyOf(id)
  if (key === null) return null
  const run = state.runs.find((candidate) => candidate.id === key.run)
  if (run === undefined) return null
  const finding = reportedOf(run).findings[key.index]
  if (finding === undefined) return null
  return { run, finding, index: key.index }
}

export const isQuestion = (value: unknown): value is Question => typeof value === "number" && (QUESTIONS as readonly number[]).includes(value)
export const isSeverity = (value: unknown): value is Severity => typeof value === "string" && (SEVERITIES as readonly string[]).includes(value)

const findingOf = (value: unknown): Finding => {
  if (!isRecord(value) || !isQuestion(value.question) || !isString(value.subject) || !isString(value.what) || !isString(value.since) || !isSeverity(value.severity)) throw new Error("A finding in the file is not one.")
  return { question: value.question, subject: value.subject, what: value.what, since: value.since, severity: value.severity }
}

const editOf = (value: unknown): Edit => {
  if (!isRecord(value) || !isString(value.criterion) || !isString(value.current) || !isString(value.proposed) || !isStringArray(value.cases)) throw new Error("An edit in the file is not one.")
  return { criterion: value.criterion, current: value.current, proposed: value.proposed, cases: value.cases }
}

const factOf = (value: unknown): Fact => {
  if (!isRecord(value) || !isStringArray(value.tags) || !isString(value.sentence)) throw new Error("A fact in the file is not one.")
  return { tags: value.tags, sentence: value.sentence }
}

const reportOf = (value: unknown): Report | null => {
  if (value === null) return null
  if (!isRecord(value) || !Array.isArray(value.findings) || !Array.isArray(value.edits) || !Array.isArray(value.facts)) throw new Error("A report in the file is not one.")
  return { findings: value.findings.map(findingOf), edits: value.edits.map(editOf), facts: value.facts.map(factOf) }
}

const improvementOf = (value: unknown): Improvement => {
  if (!isRecord(value) || !isString(value.askId) || !isString(value.contextId) || !isString(value.subject) || !isString(value.why)) throw new Error("An improvement in the file is not one.")
  return { askId: value.askId, contextId: value.contextId, subject: value.subject, why: value.why }
}

const frictionOf = (value: unknown): FrictionRecord => {
  const record = decodeFrictionRecord(value)
  if (record === null) throw new Error("A friction record in the file is not one.")
  return record
}

/** A run's scope as an older file lacks it: absent reads as a run on the landing ledgers; a scope written before titles were carried is labelled with its station's id. */
const scopeOf = (value: unknown): Scope | null => {
  if (value === undefined || value === null) return null
  if (!isRecord(value) || !isString(value.requestId) || !isString(value.station) || !isString(value.why) || !Array.isArray(value.records)) throw new Error("A run's scope in the file is not one.")
  return { requestId: value.requestId, station: value.station, title: isString(value.title) ? value.title : value.station, why: value.why, records: value.records.map(frictionOf) }
}

/** A map of strings as an older file may lack it: absent or malformed reads as none. */
const stringsOf = (value: unknown): Record<string, string> => (isRecord(value) ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => isString(entry[1]))) : {})

const runOf = (value: unknown): Run => {
  if (!isRecord(value) || !isString(value.id) || typeof value.at !== "number" || !isString(value.session)) throw new Error("A run in the file is not one.")
  const discarded = Array.isArray(value.discarded) ? value.discarded.filter((index): index is number => typeof index === "number") : []
  const improvements = Array.isArray(value.improvements) ? value.improvements.map(improvementOf) : []
  return { id: value.id, at: value.at, session: value.session, report: reportOf(value.report ?? null), discarded, discussions: stringsOf(value.discussions), subjects: stringsOf(value.subjects), scope: scopeOf(value.scope), improvements, isArchived: value.isArchived === true }
}

/** The file read back: its runs newest first. A file of another version is refused by its number. */
export const decodeState = (value: unknown): State => {
  if (!isRecord(value) || value.version !== STATE.version || !Array.isArray(value.runs)) throw new Error(`${STATE.name} is not version ${STATE.version}.`)
  return { runs: value.runs.map(runOf).sort((a, b) => b.at - a.at) }
}

export const encodeState = (state: State): unknown => ({ version: STATE.version, runs: state.runs })

import type { ConversationTranscriptAnswer, SessionSummary, Tend } from "tend"

import type { DayDraw } from "./station"
import type { Item, ItemTicket } from "./lib/published-items"
import { oneLine } from "./lib/text"
import type { ReportInputs, ReportRun, ProposedBacklogChange } from "./report"

const REF_KIND = "report-run"
const MAX_AGENTS = 200
const MAX_PROMPT_BYTES = 96 * 1_024
const WORKER_EVIDENCE_BYTES = 38 * 1_024
const BACKLOG_EVIDENCE_BYTES = 42 * 1_024

type SweepResult = { sessionId: string; recap: string; changes: readonly ProposedBacklogChange[] }
type WorkerFact = ReportInputs["workers"][number]
type WorkerProjection = {
  slot: string
  title: string
  lifecycle: WorkerFact["lifecycle"]
  work: WorkerFact["work"]
  word: string
  hand: string
  goal?: string
  failure?: string
  outcome?: string
  done?: string
  minutesSincePublished?: number
}

const flatten = (facts: ReportInputs["workers"]): WorkerFact[] => facts.flatMap((fact) => [fact, ...flatten(fact.children)])
const reportableWorkers = (inputs: ReportInputs): WorkerFact[] => flatten(inputs.workers).filter((fact) =>
  fact.lifecycle === "failed" || fact.sessionId !== null && ["running", "resting", "dialog-waiting", "returned"].includes(fact.lifecycle))

const clipped = (value: string | undefined, max: number): string | undefined => {
  if (value === undefined) return undefined
  const singleLine = oneLine(value)
  return singleLine.length <= max ? singleLine : `${singleLine.slice(0, max - 1)}…`
}

const projectionOf = (worker: WorkerFact, at: number | null): WorkerProjection => ({
  slot: clipped(worker.slot, 80) ?? "unknown",
  title: clipped(worker.title, 160) ?? "Untitled Worker",
  lifecycle: worker.lifecycle,
  work: worker.work,
  word: clipped(worker.word, 100) ?? "",
  hand: clipped(worker.hand, 180) ?? "",
  ...(worker.goal === undefined ? {} : { goal: clipped(worker.goal, 140) }),
  ...(worker.failure === undefined ? {} : { failure: clipped(worker.failure.message, 180) }),
  ...(worker.outcome === undefined ? {} : { outcome: clipped(worker.outcome.summary, 180) }),
  ...(worker.done === undefined ? {} : { done: clipped(worker.done.summary, 180) }),
  ...(at === null || worker.at === null ? {} : { minutesSincePublished: Math.max(0, Math.floor((at - Date.parse(worker.at)) / 60_000)) }),
})

const ticketOf = (ticket: ItemTicket) => ({ id: clipped(ticket.id, 100), key: clipped(ticket.key, 40), title: clipped(ticket.title, 120), isDone: ticket.isDone })
const backlogRowOf = (item: Item) => item.kind === "project"
  ? { ...ticketOf(item), kind: item.kind, tickets: item.tickets.slice(0, 8).map(ticketOf), ticketsOmitted: Math.max(0, item.tickets.length - 8) }
  : { ...ticketOf(item), kind: item.kind }

const fitRows = <T>(rows: readonly T[], maxBytes: number): { rows: T[]; omitted: number } => {
  const included: T[] = []
  for (const row of rows) {
    const candidate = [...included, row]
    if (Buffer.byteLength(JSON.stringify(candidate), "utf8") > maxBytes) break
    included.push(row)
  }
  return { rows: included, omitted: rows.length - included.length }
}

const evidenceOf = (inputs: ReportInputs) => {
  const workers = reportableWorkers(inputs)
  if (workers.length > MAX_AGENTS) throw new Error("Day's report sweep exceeds the 200 Worker bound.")
  const workerRows = fitRows(workers.map((worker) => projectionOf(worker, inputs.workerFeed.at)), WORKER_EVIDENCE_BYTES)
  const backlogRows = fitRows(inputs.items.items.map(backlogRowOf), BACKLOG_EVIDENCE_BYTES)
  return {
    workerFeed: { status: inputs.workerFeed.status, publishedAt: inputs.workerFeed.at },
    workers: { included: workerRows.rows.length, total: workers.length, omittedForPromptBound: workerRows.omitted, rows: workerRows.rows },
    backlog: { source: clipped(inputs.backlog.source, 120), publishedAt: inputs.backlog.publishedAt },
    publishedItems: { included: backlogRows.rows.length, total: inputs.items.items.length, omittedForPromptBound: backlogRows.omitted, rows: backlogRows.rows },
  }
}

const promptOf = (run: ReportRun, inputs: ReportInputs): string => {
  const evidence = evidenceOf(inputs)
  const prompt = [
    "Prepare Brian's Day report from the published evidence below. Do not claim facts absent from it.",
    "Return one JSON object only: {\"recap\": string, \"changes\": ProposedBacklogChange[] }.",
    "The recap must say what moved, what remains open and why, and what needs Brian. Worker detail comes from Workers' published projection; Day cannot read Workers' private transcripts.",
    "Proposed change shapes: status/estimate {id,kind,itemId,value,reason}; close {id,kind,itemId,reason}; comment {id,kind,itemId,body,reason}.",
    "Use only included published ticket ids. These are proposals only; nothing is applied.",
    `Run: ${run.key}`,
    `Evidence: ${JSON.stringify(evidence)}`,
  ].join("\n\n")
  if (Buffer.byteLength(prompt, "utf8") > MAX_PROMPT_BYTES) throw new Error("Day's report evidence exceeds the 96 KiB prompt bound.")
  return prompt
}

const sessionFor = (run: ReportRun, sessions: readonly SessionSummary[]): SessionSummary | undefined => {
  if (run.sweepSessionId !== null) return sessions.find((session) => session.id === run.sweepSessionId) ?? { id: run.sweepSessionId, displayName: `Day report · ${run.day}`, alive: true }
  return sessions.find((session) => session.refs?.some((ref) => ref.kind === REF_KIND && ref.id === run.key))
}

const waitForSweep = async (tend: Tend<DayDraw>, sessionId: string): Promise<string> => {
  for (;;) {
    const answer = await tend.sessions.await({ session: { id: sessionId, until: "resting" }, timeoutMs: 30_000 })
    if (answer.kind === "session" && answer.state === "resting") break
    if (answer.kind === "session" && answer.state === "gone") throw new Error("The report sweep session ended before it returned a draft.")
  }
  const transcript = await tend.sessions.transcript({ id: sessionId }) as ConversationTranscriptAnswer
  const output = transcript.items.flatMap((row) => row.item.role === "agent" ? [row.item.parts.flatMap((part) => part.kind === "text" ? [part.text] : []).join("\n")] : []).at(-1) ?? ""
  const json = output.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")
  let parsed: { recap?: unknown; changes?: unknown }
  try { parsed = JSON.parse(json) as { recap?: unknown; changes?: unknown } }
  catch { throw new Error("The report sweep returned a malformed draft.") }
  if (typeof parsed.recap !== "string" || !Array.isArray(parsed.changes)) throw new Error("The report sweep returned a malformed draft.")
  return JSON.stringify(parsed)
}

const parseResult = (text: string): { recap: string; changes: readonly ProposedBacklogChange[] } => {
  const result = JSON.parse(text) as { recap: string; changes: ProposedBacklogChange[] }
  if (typeof result.recap !== "string" || !Array.isArray(result.changes)) throw new Error("The report sweep returned a malformed draft.")
  return result
}

export const createReportSweep = () => ({
  run: async ({ tend, run, inputs, sessions, onSession }: { tend: Tend<DayDraw>; run: ReportRun; inputs: ReportInputs; sessions: readonly SessionSummary[]; onSession: (id: string) => Promise<void> }): Promise<SweepResult> => {
    const prompt = promptOf(run, inputs)
    const existing = sessionFor(run, sessions)
    if (existing !== undefined && !existing.alive) await tend.sessions.revive(existing.id)
    const session = existing === undefined ? await tend.sessions.spawn({
      displayName: `Day report · ${run.day}`,
      refs: [{ kind: REF_KIND, id: run.key }],
      conversation: { prompt },
    }) : { id: existing.id }
    await onSession(session.id)
    const result = parseResult(await waitForSweep(tend, session.id))
    return { sessionId: session.id, ...result }
  },
})

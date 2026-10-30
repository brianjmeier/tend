import type { SessionAskRequest, Tend } from "tend"

import { isRecord } from "./lib/decode"
import { restoringReader, saveDurableFile } from "./lib/durable-file"
import { BRIAN_WORKING_HOURS, createWorkingHours, type WorkingHours, type WorkingHoursConfig } from "./lib/working-hours"
import type { DueDate } from "./sources/contract"

export type DueDateSettings = { workingHours: WorkingHoursConfig; hoursPerTicket: number }

export const DUE_DATES: DueDateSettings = { workingHours: BRIAN_WORKING_HOURS, hoursPerTicket: 4 }

export type AtRisk = DueDate & { needed: number; left: number }

/** A due date is at risk when its open tickets need more working hours than are left before it; a date already past is overdue, never at risk. */
export const atRiskOf = (dues: readonly DueDate[], hours: WorkingHours, hoursPerTicket: number, now: number): AtRisk[] =>
  dues.flatMap((due) => {
    const end = hours.endOfWorkingDay(due.due)
    const needed = due.open.length * hoursPerTicket
    const left = hours.workingHoursBetween(now, end)
    return due.open.length > 0 && end > now && needed > left ? [{ ...due, needed, left }] : []
  })

const LISTED_AT_MOST = 10

const listOf = (open: DueDate["open"]): string => {
  const named = open.slice(0, LISTED_AT_MOST).map((ticket) => `${ticket.id} ${ticket.title}`).join("; ")
  return open.length > LISTED_AT_MOST ? `${named}; and ${String(open.length - LISTED_AT_MOST)} more` : named
}

const hoursWord = (hours: number): string => `${String(Math.round(hours * 10) / 10)} working hour${hours === 1 ? "" : "s"}`

const QUESTION_TAIL = " at this pace. How should it be reprioritized or simplified?"

const dueQuestionOf = (name: string, due: string): string => `${name} will not make ${due}${QUESTION_TAIL}`

const isDueQuestion = (question: string): boolean => / will not make \d{4}-\d{2}-\d{2} at this pace\. /.test(question) && question.endsWith(QUESTION_TAIL)

export const dueAskOf = (risk: AtRisk, hoursPerTicket: number): SessionAskRequest => ({
  context: `Backlog reads the due dates of the projects and tickets it loads. ${risk.project.name} is due ${risk.due} with ${String(risk.open.length)} open tickets: about ${hoursWord(risk.needed)} of work at ${String(hoursPerTicket)} per ticket, and ${hoursWord(risk.left)} are left before the date. Open: ${listOf(risk.open)}.`,
  questions: [{
    question: dueQuestionOf(risk.project.name, risk.due),
    options: [
      { label: "Cut scope", consequence: `Keep only the tickets that fit the ${hoursWord(risk.left)} left and move the rest out of ${risk.project.name}.` },
      { label: "Move the date", consequence: `Move ${risk.due} later, to when about ${hoursWord(risk.needed)} of work fits.` },
      { label: `Prioritize ${risk.project.name} over other work`, consequence: `Put its open tickets ahead of other projects' work until ${risk.due}.` },
    ],
  }],
  waits: false,
  assumption: `Work on ${risk.project.name} goes on as planned; nothing is cut, moved or reprioritized until you answer.`,
})

type Asked = { project: string; due: string; open: number; ask: string }
type AskedFile = { version: 1; asked: Asked[] }

const keyOf = (project: string, due: string): string => `${project}:${due}`

const decodeAsked = (path: string) => (raw: unknown): AskedFile => {
  if (!isRecord(raw) || raw.version !== 1 || !Array.isArray(raw.asked)) throw new Error(`${path} is not Backlog's due-date asks.`)
  const asked = raw.asked.filter((entry): entry is Asked => isRecord(entry) && typeof entry.project === "string" && typeof entry.due === "string" && typeof entry.open === "number" && typeof entry.ask === "string")
  return { version: 1, asked }
}

/** Who raises a project's ask: its lead, or Backlog's own lead; null when neither is on the board. */
export type AskerOf = (project: string) => string | null

/** An open ask Backlog raised, on the session that holds it. */
export type OpenAsk = { holder: string; id: string; question: string }

export type DueBoard = {
  raise: (sessionId: string, request: SessionAskRequest) => Promise<{ id: string }>
  withdraw: ((holder: string, ask: string, why: string) => Promise<void>) | null
  open: readonly OpenAsk[]
}

type BoardSession = { readonly id: string; readonly asks?: readonly { readonly id: string; readonly raisedBy: { readonly kind: string; readonly stationId?: string }; readonly questions: readonly { readonly question: string }[]; readonly answer: unknown }[] }

type Withdraw = (id: string, input: { ask: string; why: string }) => Promise<void>

/** The board as Backlog's due-date asks see it: the open asks this station raised, and the verbs to raise and withdraw; on a Tend without withdrawAsk nothing is withdrawn. */
export const dueBoardOf = (tend: Pick<Tend, "sessions">, sessions: readonly BoardSession[], stationId: string): DueBoard => {
  const verb: unknown = (tend.sessions as { withdrawAsk?: unknown }).withdrawAsk
  const withdrawAsk = typeof verb === "function" ? (verb as Withdraw).bind(tend.sessions) : null
  return {
    raise: (sessionId, request) => tend.sessions.ask(sessionId, request),
    withdraw: withdrawAsk === null ? null : (holder, ask, why) => withdrawAsk(holder, { ask, why }),
    open: sessions.flatMap((session) => (session.asks ?? [])
      .filter((ask) => ask.answer === null && ask.raisedBy.kind === "station" && ask.raisedBy.stationId === stationId)
      .map((ask) => ({ holder: session.id, id: ask.id, question: ask.questions[0]?.question ?? "" }))),
  }
}

export type DueDateAsks = {
  pass: (dues: readonly DueDate[], askerOf: AskerOf, board: DueBoard) => Promise<void>
}

const NO_LONGER_AT_RISK = "Backlog no longer asks this: the project is not one you lead, its open work fits before the date, or the date has passed."
const ASKED_AGAIN = "Fewer tickets are open now; Backlog asks again with the current count."
const ASKED_TWICE = "Backlog asked this more than once; one copy stays open."

/** At most one open ask per project and due date Brian leads. It asks again only when the date moves or fewer tickets stand open than when it asked, withdrawing the earlier ask; an ask that no longer qualifies is withdrawn. */
export const createDueDateAsks = (path: string, settings: DueDateSettings, now: () => number, log: (line: string) => void): DueDateAsks => {
  const hours = createWorkingHours(settings.workingHours)
  const read = restoringReader(path, { decode: decodeAsked(path), missing: (): AskedFile => ({ version: 1, asked: [] }) }, log)
  return {
    pass: async (dues, askerOf, board) => {
      const before = await read()
      const risks = new Map(atRiskOf(dues, hours, settings.hoursPerTicket, now()).map((risk) => [keyOf(risk.project.id, risk.due), risk]))
      const open = new Map(board.open.filter((ask) => isDueQuestion(ask.question)).map((ask) => [ask.id, ask]))
      const withdraw = async (ask: string, why: string) => {
        const standing = open.get(ask)
        if (standing === undefined || board.withdraw === null) return
        await board.withdraw(standing.holder, ask, why)
        open.delete(ask)
      }
      const asked = new Map<string, Asked>()
      let changed = false
      for (const entry of before.asked) {
        const key = keyOf(entry.project, entry.due)
        if (risks.has(key)) asked.set(key, entry)
        else {
          await withdraw(entry.ask, NO_LONGER_AT_RISK)
          changed = true
        }
      }
      const tracked = new Set([...asked.values()].map((entry) => entry.ask))
      for (const ask of [...open.values()].filter((each) => !tracked.has(each.id))) {
        const [key, risk] = [...risks].find(([, each]) => dueQuestionOf(each.project.name, each.due) === ask.question) ?? []
        if (key === undefined || risk === undefined) await withdraw(ask.id, NO_LONGER_AT_RISK)
        else if (open.has(asked.get(key)?.ask ?? "")) await withdraw(ask.id, ASKED_TWICE)
        else {
          asked.set(key, { project: risk.project.id, due: risk.due, open: risk.open.length, ask: ask.id })
          changed = true
        }
      }
      for (const [key, risk] of risks) {
        const standing = asked.get(key)
        if (standing !== undefined && risk.open.length >= standing.open) continue
        const asker = askerOf(risk.project.id)
        if (asker === null) continue
        if (standing !== undefined) await withdraw(standing.ask, ASKED_AGAIN)
        const raised = await board.raise(asker, dueAskOf(risk, settings.hoursPerTicket))
        asked.set(key, { project: risk.project.id, due: risk.due, open: risk.open.length, ask: raised.id })
        await saveDurableFile(path, { version: 1, asked: [...asked.values()] })
      }
      if (changed) await saveDurableFile(path, { version: 1, asked: [...asked.values()] })
    },
  }
}

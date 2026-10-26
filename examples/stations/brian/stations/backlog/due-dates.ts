import type { SessionAskRequest } from "tend"

import { isRecord } from "./lib/decode"
import { restoringReader, saveDurableFile } from "./lib/durable-file"
import { BRIAN_WORKING_HOURS, createWorkingHours, type WorkingHours, type WorkingHoursConfig } from "./lib/working-hours"
import type { DueDate } from "./sources/contract"

export type DueDateSettings = { workingHours: WorkingHoursConfig; hoursPerTicket: number }

export const DUE_DATES: DueDateSettings = { workingHours: BRIAN_WORKING_HOURS, hoursPerTicket: 4 }

export type AtRisk = DueDate & { needed: number; left: number }

/** A due date is at risk when its open tickets need more working hours than are left before it. */
export const atRiskOf = (dues: readonly DueDate[], hours: WorkingHours, hoursPerTicket: number, now: number): AtRisk[] =>
  dues.flatMap((due) => {
    const needed = due.open.length * hoursPerTicket
    const left = hours.workingHoursBetween(now, hours.endOfWorkingDay(due.due))
    return due.open.length > 0 && needed > left ? [{ ...due, needed, left }] : []
  })

const LISTED_AT_MOST = 10

const listOf = (open: DueDate["open"]): string => {
  const named = open.slice(0, LISTED_AT_MOST).map((ticket) => `${ticket.id} ${ticket.title}`).join("; ")
  return open.length > LISTED_AT_MOST ? `${named}; and ${String(open.length - LISTED_AT_MOST)} more` : named
}

const hoursWord = (hours: number): string => `${String(Math.round(hours * 10) / 10)} working hour${hours === 1 ? "" : "s"}`

export const dueAskOf = (risk: AtRisk, hoursPerTicket: number): SessionAskRequest => ({
  context: `Backlog reads the due dates of the projects and tickets it loads. ${risk.project.name} is due ${risk.due} with ${String(risk.open.length)} open tickets: about ${hoursWord(risk.needed)} of work at ${String(hoursPerTicket)} per ticket, and ${hoursWord(risk.left)} are left before the date. Open: ${listOf(risk.open)}.`,
  questions: [{
    question: `${risk.project.name} will not make ${risk.due} at this pace. How should it be reprioritized or simplified?`,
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

export type DueDateAsks = {
  pass: (dues: readonly DueDate[], askerOf: AskerOf, raise: (sessionId: string, request: SessionAskRequest) => Promise<{ id: string }>) => Promise<void>
}

/** One ask per project and due date. It asks again only when the date moves or fewer tickets stand open than when it asked. */
export const createDueDateAsks = (path: string, settings: DueDateSettings, now: () => number, log: (line: string) => void): DueDateAsks => {
  const hours = createWorkingHours(settings.workingHours)
  const read = restoringReader(path, { decode: decodeAsked(path), missing: (): AskedFile => ({ version: 1, asked: [] }) }, log)
  return {
    pass: async (dues, askerOf, raise) => {
      const before = await read()
      const asked = new Map(before.asked.map((entry) => [keyOf(entry.project, entry.due), entry]))
      for (const risk of atRiskOf(dues, hours, settings.hoursPerTicket, now())) {
        const key = keyOf(risk.project.id, risk.due)
        const standing = asked.get(key)
        if (standing !== undefined && risk.open.length >= standing.open) continue
        const asker = askerOf(risk.project.id)
        if (asker === null) continue
        const raised = await raise(asker, dueAskOf(risk, settings.hoursPerTicket))
        asked.set(key, { project: risk.project.id, due: risk.due, open: risk.open.length, ask: raised.id })
        await saveDurableFile(path, { version: 1, asked: [...asked.values()] })
      }
    },
  }
}

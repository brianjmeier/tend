/**
 * The vocabulary the Backlog's view tests speak: what the source says about
 * a ticket, what Tend remembers about it, and what Brian sees on the page.
 * Nothing here names the implementation — `board.ts` turns a world into
 * rows through whatever code stands behind the page.
 */

import type { Priority, Status } from "../sources/contract"

export type Plate = "now" | "next" | "later" | "notNow"
export type Tone = "bad" | "warn" | "ok" | "none"
export type Mode = "off" | "on"

/** `me` stands for Brian wherever an assignee is named. */
export const ME = "me"
export const NOW = "2026-09-15T10:00:00Z"

export type WorkerState = "running" | "resting"

/** A comment on the ticket, as a person would say it. */
export type Comment = { by: string; body: string; hoursAgo?: number }

/** What Tend remembers about the ticket: the sessions per lane, whether it is specced, a drafted spec, the worker's word on landing, an ask to Brian, a mute. */
export type Remembered = {
  sessions?: { spec?: { id: string; state?: WorkerState }; start?: { id: string; state?: WorkerState } }
  specced?: boolean
  /** The ticket changed since the spec was posted. */
  changedSinceSpec?: boolean
  /** A drafted spec waiting for Post, and why the worker held it. */
  draft?: { body: string; why?: string }
  /** The worker's last word on landing at this text: the spec or the build landed, or held for Brian, and why. */
  landing?: { by: "spec" | "start"; land: boolean; why: string }
  ask?: { id?: string; from?: string; question: string; kind?: "text" | "select" | "confirm"; options?: string[] }
  /** The builder sent it back with questions. */
  backToSpec?: string[]
  failedTwice?: boolean
  pending?: "spec" | "start"
  refusal?: string
  muted?: boolean
  /** The pull request the builder said it was done with; the ticket keeps it after the builder has gone. */
  pr?: { id: string; url?: string }
  /** A wait on another party, as the row prints it. */
  wait?: string
  /** The spec the spec worker posted on the ticket. */
  spec?: { body: string; hoursAgo?: number }
}

/** What the source says about one ticket. */
export type Ticket = {
  id: string
  title?: string
  body?: string
  status?: Status
  priority?: Priority
  project?: string
  assignee?: string | null
  parent?: string
  blockedBy?: string[]
  updatedHoursAgo?: number
  cycle?: number
  comments?: Comment[]
  url?: string
}

export type WorldTicket = Ticket & { remembered?: Remembered }

export type Clause = { assignee?: string; cycle?: string; status?: Status[]; project?: string }

export type World = {
  me?: string
  now?: string
  sources?: string[]
  switches?: { speccing?: Mode; starting?: Mode }
  filter?: { clauses?: Clause[]; isDefault?: boolean; listed?: number; cost?: "fast" | "slow"; cycles?: { number: number; relative?: "current" | "next" | "previous"; starts?: string; ends?: string }[]; assignees?: (string | { id: string; name: string })[]; projects?: string[] }
  readAgeMinutes?: number
  tickets: WorldTicket[]
}

/** A row as Brian sees it. */
export type Seen = {
  id: string
  plate: Plate
  headline: string
  tone: Tone
  /** The lead standing on the row; null where the next move is not his. */
  lead: string | null
  priority: Priority
  status: Status
  parent: string | null
  isMuted: boolean
  refusal: string | null
  /** The row's life: needs · working · broken · resting. */
  dot: string
}


import type { Priority, Status } from "../sources/contract"

export type Plate = "now" | "next" | "later" | "notNow"
export type Tone = "bad" | "warn" | "ok" | "none"
export type Mode = "off" | "on"

export const ME = "me"
export const NOW = "2026-09-15T10:00:00Z"

export type WorkerState = "running" | "resting"

export type Comment = { by: string; body: string; hoursAgo?: number }

export type Remembered = {
  sessions?: { spec?: { id: string; state?: WorkerState }; start?: { id: string; state?: WorkerState } }
  specced?: boolean
  changedSinceSpec?: boolean
  draft?: { body: string; why?: string }
  landing?: { by: "spec" | "start"; land: boolean; why: string }
  ask?: { id?: string; from?: string; question: string; kind?: "text" | "select" | "confirm"; options?: string[] }
  backToSpec?: string[]
  gaveUp?: boolean
  pending?: "spec" | "start"
  refusal?: string
  muted?: boolean
  pr?: { id: string; url?: string }
  wait?: string
  spec?: { body: string; hoursAgo?: number }
  buildsOnceSpecced?: boolean
  trouble?: string
  specStalled?: string
}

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
  estimate?: number
  labels?: readonly string[]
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
  filter?: { clauses?: Clause[]; listed?: number; cost?: "fast" | "slow"; cycles?: { number: number; relative?: "current" | "next" | "previous"; starts?: string; ends?: string }[]; assignees?: (string | { id: string; name: string })[]; projects?: string[] }
  readAgeMinutes?: number
  /** The team's projects by name, in Linear's order; absent, the names the tickets carry. */
  projects?: string[]
  tickets: WorldTicket[]
}

export type Seen = {
  id: string
  plate: Plate
  headline: string
  tone: Tone
  lead: string | null
  priority: Priority
  status: Status
  parent: string | null
  isMuted: boolean
  refusal: string | null
  dot: string
}

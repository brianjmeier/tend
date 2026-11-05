import type { TicketIndex } from "../lib/item-shapes"


export type Status = "triage" | "backlog" | "prioritized" | "inProgress" | "inReview" | "done"
export const STATUSES: readonly Status[] = ["triage", "backlog", "prioritized", "inProgress", "inReview", "done"]
export const OPEN_STATUSES: readonly Status[] = ["triage", "backlog", "prioritized", "inProgress", "inReview"]

export type Priority = "urgent" | "high" | "medium" | "low" | "none"
export const PRIORITIES: readonly Priority[] = ["urgent", "high", "medium", "low", "none"]

export type TicketComment = { id: string; body: string; at: string }

/** The ticket a duplicate was closed into, and the comment that said so when one names it. */
export type Duplicate = { of: string; said: string | null }

export type Ticket = {
  id: string
  title: string
  body: string
  text: string
  url: string | null
  project: { id: string; name: string } | null
  parent: string | null
  priority: Priority
  status: Status
  state: string
  cycle: number | null
  estimate: number | null
  labels: readonly string[]
  sortOrder: number
  blockedBy: readonly string[]
  assignee: string | null
  updatedAt: string
  comments?: readonly TicketComment[]
  isGone: boolean
  duplicateOf: Duplicate | null
}

/** What a ticket's line on a project desk shows. */
export type TicketGlance = Pick<Ticket, "id" | "title" | "url" | "priority" | "status" | "state" | "cycle" | "sortOrder">

export type TicketStanding = "open" | "closed"

/** A date a project's open work is due by: the project's target date with all its open tickets, or a ticket's due date with the open tickets due by then. */
export type DueDate = { project: { id: string; name: string; lead: string | null }; due: string; open: readonly { id: string; title: string }[] }

export type Patch = Partial<{ status: Status; priority: Priority; assignee: string | null; parent: string | null; title: string; body: string; project: string | null; cycle: number | null; estimate: number; duplicate: string }>

export type Draft = { title: string; body: string; parent?: string; priority?: Priority; relatedTo?: string; labels?: readonly string[] }

export type AssigneeChoice = "me" | "anyone" | "unassigned" | { id: string }
export type CycleChoice = "current" | "next" | "previous" | "any" | { number: number }

export type ProjectChoice = string | { id: string }

export type Clause = { assignee: AssigneeChoice; cycle: CycleChoice; status: readonly Status[]; project: readonly ProjectChoice[] }
export type Filter = { clauses: readonly Clause[] }

export const DEFAULT_FILTER: Filter = {
  clauses: [
    { assignee: "me", cycle: "any", status: OPEN_STATUSES, project: [] },
    { assignee: "anyone", cycle: "current", status: OPEN_STATUSES, project: [] },
  ],
}

export type Facets = {
  members: readonly { id: string; name: string; isMe: boolean }[]
  projects: readonly { id: string; name: string }[]
  cycles: readonly { number: number; name: string; startsAt: string; endsAt: string; isCurrent: boolean; isNext: boolean; isPrevious: boolean }[]
}

export class TicketNotFound extends Error {}

export type TicketSource = {
  name: string
  list: (filter: Filter) => Promise<Ticket[]>
  read: (id: string) => Promise<Ticket>
  search: (words: string) => Promise<Ticket[]>
  /** A project's open or closed tickets, with only what a desk shows. */
  projectTickets: (project: string, standing: TicketStanding) => Promise<TicketGlance[]>
  /** The due dates of the team's open projects and their open tickets. */
  dueDates: () => Promise<DueDate[]>
  facets: () => Promise<Facets>
  /** Every open or recently closed ticket's project, whatever the filter. */
  index: () => Promise<TicketIndex>
  comment: (id: string, text: string) => Promise<string>
  create: (draft: Draft) => Promise<string>
  update: (id: string, patch: Patch) => Promise<void>
}

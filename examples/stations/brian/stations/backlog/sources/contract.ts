
export type Status = "triage" | "backlog" | "prioritized" | "inProgress" | "inReview" | "done"
export const STATUSES: readonly Status[] = ["triage", "backlog", "prioritized", "inProgress", "inReview", "done"]
export const OPEN_STATUSES: readonly Status[] = ["triage", "backlog", "prioritized", "inProgress", "inReview"]

export type Priority = "urgent" | "high" | "medium" | "low" | "none"
export const PRIORITIES: readonly Priority[] = ["urgent", "high", "medium", "low", "none"]

export type TicketComment = { id: string; body: string; at: string }

export type Ticket = {
  id: string
  title: string
  body: string
  text: string
  url: string | null
  project: string | null
  parent: string | null
  priority: Priority
  status: Status
  state: string
  cycle: number | null
  blockedBy: readonly string[]
  assignee: string | null
  updatedAt: string
  comments?: readonly TicketComment[]
  isGone: boolean
}

export type Patch = Partial<{ status: Status; priority: Priority; assignee: string | null; parent: string | null; title: string; body: string; project: string | null; cycle: number | null; estimate: number }>

export type Draft = { title: string; body: string; parent?: string; priority?: Priority }

export type AssigneeChoice = "me" | "anyone" | "unassigned" | { id: string }
export type CycleChoice = "current" | "next" | "previous" | "any" | { number: number }

export type Clause = { assignee: AssigneeChoice; cycle: CycleChoice; status: readonly Status[]; project: readonly string[] }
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

export type TicketSource = {
  name: string
  list: (filter: Filter) => Promise<Ticket[]>
  read: (id: string) => Promise<Ticket>
  search: (words: string) => Promise<Ticket[]>
  facets: () => Promise<Facets>
  comment: (id: string, text: string) => Promise<string>
  create: (draft: Draft) => Promise<string>
  update: (id: string, patch: Patch) => Promise<void>
  remove: (id: string) => Promise<void>
  unblock: (id: string, blockedBy: string) => Promise<void>
  block: (id: string, blockedBy: string) => Promise<void>
}

// contract.ts — the one shape every tracker answers, and what a tracker can be asked. Imports nothing.

/** Where a ticket stands, one word per fact; the page files them onto plates (Now = inProgress ∪ inReview · Next = prioritized · Later = backlog ∪ triage). The adapter maps each team's state names once. */
export type Status = "triage" | "backlog" | "prioritized" | "inProgress" | "inReview" | "done"
export const STATUSES: readonly Status[] = ["triage", "backlog", "prioritized", "inProgress", "inReview", "done"]

/** Linear's five, generalized: rows sit in priority bands inside a plate, Urgent first. */
export type Priority = "urgent" | "high" | "medium" | "low" | "none"
export const PRIORITIES: readonly Priority[] = ["urgent", "high", "medium", "low", "none"]

export type Ticket = {
  /** `THE-4335` · `#212` · `CS-08` — the source's own name for it, unique within the source. */
  id: string
  title: string
  /** Markdown, as the source holds it. */
  body: string
  /** Everything a spec is written over — title, body, the comments — hashed into the stamp: a spec is stale when this changes. */
  text: string
  url: string | null
  project: string | null
  /** The parent issue's id: a sub-issue nests under it when both share a plate. */
  parent: string | null
  priority: Priority
  status: Status
  /** The team's own name for the status: `In Progress`, `Todo`. */
  state: string
  blockedBy: readonly string[]
  assignee: string | null
  /** When the source last saw it change; age is since then. */
  updatedAt: string
  /** The source no longer lists it; kept only while a session is on it. */
  isGone: boolean
}

/** What one update may change; the adapter maps each field. Sorting is a write: between plates `status`, inside one `priority`. */
export type Patch = Partial<{ status: Status; priority: Priority; assignee: string | null; parent: string | null; title: string; body: string }>

/** A tracker, as the backlog reads and writes it. Plugging one in is one file that returns this. */
export type TicketSource = {
  name: string
  list: () => Promise<Ticket[]>
  comment: (id: string, text: string) => Promise<void>
  update: (id: string, patch: Patch) => Promise<void>
}

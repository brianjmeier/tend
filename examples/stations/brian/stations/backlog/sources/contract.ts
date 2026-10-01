// contract.ts — the one shape every tracker answers, and what a tracker can be asked. Imports nothing.

/** Where a ticket stands, one word per fact; the page files them onto plates (Now = inProgress ∪ inReview · Next = prioritized · Later = backlog ∪ triage). The adapter maps each team's state names once. */
export type Status = "triage" | "backlog" | "prioritized" | "inProgress" | "inReview" | "done"
export const STATUSES: readonly Status[] = ["triage", "backlog", "prioritized", "inProgress", "inReview", "done"]
/** Every status but done: what a listing shows unless a filter says otherwise. */
export const OPEN_STATUSES: readonly Status[] = ["triage", "backlog", "prioritized", "inProgress", "inReview"]

/** Linear's five, generalized: rows sit in priority bands inside a plate, Urgent first. */
export type Priority = "urgent" | "high" | "medium" | "low" | "none"
export const PRIORITIES: readonly Priority[] = ["urgent", "high", "medium", "low", "none"]

/** A comment as an ask's return path reads it (lib/asks): its id, its words and when it landed. */
export type TicketComment = { id: string; body: string; at: string }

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
  /** The cycle's number, for the row's chip; which cycle is current is the source's to say. */
  cycle: number | null
  /** The tickets still open that block this one; a closed blocker blocks nothing. */
  blockedBy: readonly string[]
  assignee: string | null
  /** When the source last saw it change; age is since then. */
  updatedAt: string
  /** The comments, oldest first, when the adapter reads them: a question posted on the ticket is answered by the next one. */
  comments?: readonly TicketComment[]
  /** The source no longer lists it; kept only while a session is on it. */
  isGone: boolean
}

/** What one update may change; the adapter maps each field. Sorting is a write: between plates `status`, inside one `priority`. `assignee` is `me`, a member's id from the facets, or null to unassign. `project` is a project's name from the facets and `cycle` a cycle's number from them, each null to take it out; `estimate` is the team's points. */
export type Patch = Partial<{ status: Status; priority: Priority; assignee: string | null; parent: string | null; title: string; body: string; project: string | null; cycle: number | null; estimate: number }>

/** A ticket Tend makes lands in the team's first state, assigned to Brian; a follow-up `update` moves it. */
export type Draft = { title: string; body: string; parent?: string; priority?: Priority }

/** Who a clause asks for: Brian whoever he is on the source, anybody, nobody, or one member by id (from the facets). */
export type AssigneeChoice = "me" | "anyone" | "unassigned" | { id: string }
/** Which cycle a clause asks for — relative by default, so the source resolves it and the query never goes stale; a literal number is a choice that can. */
export type CycleChoice = "current" | "next" | "previous" | "any" | { number: number }

/** One AND of facets: `anyone`, `any`, an empty status list and an empty project list narrow nothing. Projects are named (the facets list them by name), statuses are the ones listed. */
export type Clause = { assignee: AssigneeChoice; cycle: CycleChoice; status: readonly Status[]; project: readonly string[] }
/** The saved filter, as ⌘K's chips draw it: clauses OR-ed, each an AND of facets; no clause at all is the whole team. */
export type Filter = { clauses: readonly Clause[] }

/** Mine, or in the current cycle — open either way. */
export const DEFAULT_FILTER: Filter = {
  clauses: [
    { assignee: "me", cycle: "any", status: OPEN_STATUSES, project: [] },
    { assignee: "anyone", cycle: "current", status: OPEN_STATUSES, project: [] },
  ],
}

/** The values ⌘K's filter words open inline; `me` is the member whose `isMe` holds, the cycles are the three relative ones with their numbers and dates. */
export type Facets = {
  members: readonly { id: string; name: string; isMe: boolean }[]
  projects: readonly { id: string; name: string }[]
  cycles: readonly { number: number; name: string; startsAt: string; endsAt: string; isCurrent: boolean; isNext: boolean; isPrevious: boolean }[]
}

/** A tracker, as the backlog reads and writes it. Plugging one in is one file that returns this. */
export type TicketSource = {
  name: string
  /** What the filter lists — the filter drives the query, so a narrow filter is a short read. */
  list: (filter: Filter) => Promise<Ticket[]>
  /** One ticket, whatever the filter lists. */
  read: (id: string) => Promise<Ticket>
  /** The source's own search over every state — a duplicate is most often already done. */
  search: (words: string) => Promise<Ticket[]>
  facets: () => Promise<Facets>
  /** Posts a comment and answers its id, so the poster's own question is told from the reply that answers it. */
  comment: (id: string, text: string) => Promise<string>
  /** Makes the ticket and answers its id. */
  create: (draft: Draft) => Promise<string>
  update: (id: string, patch: Patch) => Promise<void>
  /** Takes the ticket out of the source as the source deletes: Linear's trash, which a person can still restore from. */
  remove: (id: string) => Promise<void>
  /** Takes away what makes `blockedBy` block the ticket; nothing when nothing does. */
  unblock: (id: string, blockedBy: string) => Promise<void>
  /** Makes `blockedBy` block the ticket again; nothing when it already does. */
  block: (id: string, blockedBy: string) => Promise<void>
}

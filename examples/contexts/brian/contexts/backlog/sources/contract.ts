// contract.ts — the one shape every tracker answers, and what a tracker can be asked. Imports nothing.

/** Where a ticket stands in the queue: filed by Brian, held by the source where it can, `null` while it is new. Not now is a mute, and Tend's to remember. */
export type Rank = "now" | "next" | "later"

export type Ticket = {
  /** `THE-4335` · `#212` · `CS-08` — the source's own name for it, unique within the source. */
  id: string
  title: string
  /** Markdown, as the source holds it. */
  body: string
  url: string | null
  project: string | null
  /** The source's own unit: `3 pts`, `M`. */
  size: string | null
  blockedBy: readonly string[]
  assignee: string | null
  rank: Rank | null
  /** The source's revision: work done at one stamp is not redone until the ticket changes. */
  updatedAt: string
  /** The source no longer lists it; kept only while a session is on it. */
  isGone: boolean
}

/** A tracker, as the backlog reads and writes it. Plugging one in is one file that returns this. */
export type TicketSource = {
  name: string
  list: () => Promise<Ticket[]>
  /** Writes the rank where the source can hold one; a source that cannot leaves it to Tend. */
  file: (id: string, rank: Rank) => Promise<void>
  comment: (id: string, text: string) => Promise<void>
}

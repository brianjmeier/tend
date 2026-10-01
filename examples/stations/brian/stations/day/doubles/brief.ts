import { titleOf } from "../block"
import { goalOf } from "../goal"
import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import { NO_ITEMS, type Item, type Items } from "../lib/item-shapes"
import { NO_SPECS, specTextOf, type Specs, type SpecText } from "../lib/spec-shapes"
import type { State } from "../memory"

type FoundWorker = { worker: DayWorkerLifecycleFact; root: DayWorkerLifecycleFact }

/** The rulings that bind the work a double carries on (docs/adr/2026-09-30-day-assistant.md, the needs-you rulings and the approved mandate, 2026-10-01), worded for the session that reads them: nobody is named, and nothing says who is answering. One table: a new ruling is a new row. */
export const DOUBLE_STANDING_DECISIONS: readonly string[] = [
  "Nothing lands from here: no merge, no auto merge, no deploy, no deleting work. A pull request stays open for review.",
  "Confirmations, permissions and secrets are never answered from here.",
  "Nearby fixes, small improvements to the code being changed, and refactors that make the feature easier belong in the same pull request. Say yes to them.",
  "Only drastic scope growth waits: a new feature or a different problem.",
  "A separate ticket is filed only for genuinely separate work that serves the goal and is cheap to take back; otherwise it is folded into this pull request or set aside as not needed, with the reason.",
  "Weigh what a wrong guess costs to redo against the work waiting on it: a leaf decision waits; a cheap-to-redo decision much depends on goes provisional (a mock, a stub, the simplest version); a data format, schema, public API, behaviour users see or a foundation waits.",
  "Every provisional decision is traced in the pull request description, in shared memory, and in one record for its claim.",
  "Where a rule can decide, a rule decides; a model writes words and judgements.",
  "Write to the agent plainly, as a colleague on the same work: never say who is answering, and never pass on anyone's words.",
]

/** Backlog publishes a specced ticket's spec text beside its items; where it published none, or clipped it, the gap is said, not guessed around. */
export const SPEC_TEXT_GAP = "Backlog published no spec text for this ticket: it publishes a spec's text once the ticket is specced. Read the ticket where it links, or ask the agent what it was given."
export const SPEC_CLIPPED_GAP = "Backlog clipped this spec's text. Read the rest where the ticket links."

const workerIn = (workers: readonly DayWorkerLifecycleFact[], sessionId: string, root?: DayWorkerLifecycleFact): FoundWorker | null => {
  for (const worker of workers) {
    const ancestor = root ?? worker
    if (worker.sessionId === sessionId) return { worker, root: ancestor }
    const child = workerIn(worker.children, sessionId, ancestor)
    if (child !== null) return child
  }
  return null
}

type BriefSpec = { state: string; sessionId?: string; text: string | null; gap?: string }
type BriefTicket = { kind: Item["kind"]; key: string; title: string; url: string; spec: BriefSpec }

const UNPUBLISHED_SPEC = { text: null, gap: SPEC_TEXT_GAP }

const specTextFor = (published: SpecText | null) => {
  if (published === null) return UNPUBLISHED_SPEC
  return published.isClipped ? { text: published.text, gap: SPEC_CLIPPED_GAP } : { text: published.text }
}

const ticketOf = (item: Item, specs: Specs): BriefTicket => {
  const state = item.kind === "ticket" ? item.spec ?? "unsaid" : "unsaid"
  const sessionId = item.kind === "ticket" ? item.specSessionId : undefined
  return { kind: item.kind, key: item.key, title: item.title, url: item.url, spec: { state, ...(sessionId === undefined ? {} : { sessionId }), ...specTextFor(specTextOf(specs, item.id)) } }
}

/** A double reads current Day authority, including a child's root block: the ticket its block names and its spec text as Backlog publishes them, the Goal, and the standing decisions.
 * A Worker absent from the projection has no brief to guess from. */
export const doubleBriefOf = (state: State, feed: DayWorkerFeed, workerId: string, items: Items = NO_ITEMS, specs: Specs = NO_SPECS) => {
  if (feed.status !== "fresh") return null
  const found = workerIn(feed.workers, workerId)
  if (found === null) return null
  const start = state.starts.filter((entry) => entry.state === "started" && entry.slot === found.root.slot && entry.sessionId === found.root.sessionId).at(-1)
  const block = state.blocks.find((entry) => entry.id === start?.block)
  const goal = block?.goalId === undefined ? null : goalOf(state.goals, block.goalId)
  const name = block?.name
  const item = name === undefined || name.kind === "text" ? undefined : items.items.find((each) => each.kind === name.kind && each.id === name.id)
  return {
    workerId,
    workerTitle: found.worker.title,
    sourceStatus: feed.status,
    block: block === undefined ? null : { id: block.id, title: titleOf(block.name) },
    ticket: item === undefined ? null : ticketOf(item, specs),
    goal: goal === null ? null : { id: goal.id, line: goal.line, revision: goal.revision },
    standingDecisions: DOUBLE_STANDING_DECISIONS,
  }
}

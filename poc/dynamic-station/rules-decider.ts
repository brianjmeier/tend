/**
 * The floor: the same brief answered by hand-written rules, the way a
 * station is written today. The eval reads it as the line a model has to
 * beat, and the page as the thing a model is replacing.
 */

import { NO_USAGE, type Brief, type Decider, type Decision } from "./decider"
import type { PrFact } from "./fixtures"
import type { Render, RenderRow } from "./render-schema"

type Placed = { readonly plate: string; readonly row: RenderRow }

const NEEDS_YOU = "Needs you"
const WORKING = "Working"
const LANDED = "Landed"
const LATER = "Later"

const clip = (value: string, bound: number): string => (value.length <= bound ? value : `${value.slice(0, bound - 1)}…`)

const nameOf = (fact: PrFact): string => clip(fact.title, 80)

const ciWord = (fact: PrFact): string => {
  if (fact.ci === "failing") return `CI red · ${(fact.failingChecks ?? []).slice(0, 2).join(", ") || "checks failing"}`
  if (fact.ci === "running") return "CI still running"
  return "CI green"
}

const isNothingOwed = (fact: PrFact): boolean =>
  !fact.isMine && !fact.isReviewAskedOfMe && !fact.isApprovalShort && fact.reviewDecision === "approved"

const placeOf = (fact: PrFact): Placed => {
  if (fact.worker?.state === "running") {
    const word = fact.worker.role === "review" ? "reviewing" : "fixing"
    return {
      plate: WORKING,
      row: { state: "working", word, name: nameOf(fact), second: `a worker is ${word} it now`, attention: 1, needsYou: 0.1 },
    }
  }
  if (fact.lastReport?.land === true) {
    return {
      plate: LANDED,
      row: {
        state: "settled",
        word: fact.lastReport.by === "review" ? "reviewed" : "pushed",
        name: nameOf(fact),
        second: clip(fact.lastReport.why, 140),
        attention: 0,
        needsYou: 0.1,
      },
    }
  }
  if (fact.lastReport?.land === false) {
    return {
      plate: NEEDS_YOU,
      row: {
        state: "needs",
        word: "held",
        name: nameOf(fact),
        second: clip(fact.lastReport.why, 140),
        attention: 3,
        needsYou: 0.9,
        lead: { verb: fact.lastReport.by === "review" ? "review" : "fix", label: "Read the hold" },
      },
    }
  }
  const asking = (fact.openThreads ?? []).find((thread) => !thread.isResolved)
  if (asking) {
    return {
      plate: NEEDS_YOU,
      row: {
        state: "needs",
        word: "asked",
        name: nameOf(fact),
        second: `${asking.by} asks: ${asking.asks}`.slice(0, 140),
        attention: 3,
        needsYou: 0.9,
        lead: { verb: "ask", label: "Answer" },
      },
    }
  }
  if (fact.isMine && fact.ci === "failing") {
    return {
      plate: NEEDS_YOU,
      row: {
        state: "broken",
        word: "broken",
        name: nameOf(fact),
        second: clip(ciWord(fact), 140),
        attention: 3,
        needsYou: 0.9,
        lead: { verb: "fix", label: "Fix" },
      },
    }
  }
  if (fact.isReviewAskedOfMe) {
    return {
      plate: NEEDS_YOU,
      row: {
        state: "needs",
        word: "asked you",
        name: nameOf(fact),
        second: `${fact.author} asked you ${fact.waitingHours ?? 0}h ago · ${ciWord(fact)}`.slice(0, 140),
        attention: 3,
        needsYou: 0.95,
        lead: { verb: "review", label: "Review" },
      },
    }
  }
  if (fact.isDraft) {
    return {
      plate: LATER,
      row: { state: "resting", word: "draft", name: nameOf(fact), second: "yours, not open yet", attention: 0, needsYou: 0.05 },
    }
  }
  return {
    plate: LATER,
    row: {
      state: "resting",
      word: fact.isMine ? "waiting" : "with the author",
      name: nameOf(fact),
      second: clip(ciWord(fact), 140),
      attention: 1,
      needsYou: 0.2,
    },
  }
}

export const renderOf = (facts: readonly PrFact[]): Render => {
  const rows: Record<string, RenderRow> = {}
  const held: Record<string, string[]> = { [NEEDS_YOU]: [], [WORKING]: [], [LANDED]: [], [LATER]: [] }
  const omitted: { id: string; why: string }[] = []
  for (const fact of facts) {
    if (isNothingOwed(fact)) {
      omitted.push({ id: fact.id, why: "approved already, and nobody asked you" })
      continue
    }
    const placed = placeOf(fact)
    rows[fact.id] = placed.row
    held[placed.plate]!.push(fact.id)
  }
  const plates = [NEEDS_YOU, WORKING, LANDED, LATER]
    .filter((label) => held[label]!.length > 0)
    .map((label) => ({ label, rowIds: held[label]! }))
  return { plates, rows, omitted, note: "" }
}

export const rulesDecider: Decider = {
  name: "rules",
  async decide(_brief: Brief, state: unknown): Promise<Decision> {
    const facts = (state as { rows?: readonly PrFact[] }).rows ?? []
    const started = Date.now()
    const render = renderOf(facts)
    return {
      render,
      attempts: [
        { model: "rules", latencyMs: Date.now() - started, usage: NO_USAGE, raw: JSON.stringify(render), errors: [] },
      ],
    }
  },
}

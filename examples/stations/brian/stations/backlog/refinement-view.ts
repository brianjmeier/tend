// refinement-view.ts — the refinement desk's words (DAY-03): a ticket's spec state and the proposal waiting on it as state words, a project's summary as the plate's facts, and the backlog read by project when no prep stands. Types only from lib/refinement-items, lib/published-items, presentation and memory: safe in a view bundle.

import type { SpecState } from "./lib/published-items"
import type { ProposalWord, Summary } from "./lib/refinement-items"
import type { DrawnRow } from "./presentation"

export const SPEC_WORD: Readonly<Record<SpecState, string>> = { none: "No spec", speccing: "Speccing", specced: "Specced" }

export const PROPOSAL_WORD: Readonly<Record<ProposalWord, string>> = {
  spec: "Spec ready",
  split: "Split proposed",
  move: "Move proposed",
  assign: "Reassign proposed",
  update: "Update proposed",
  comment: "Comment proposed",
  create: "Tickets proposed",
}

/** The project's summary as its plate prints it, each count beside its word; a zero is left out. */
export const summaryFacts = (summary: Summary): { word: string; count: number }[] =>
  [
    { word: "specced", count: summary.specced },
    { word: "speccing", count: summary.speccing },
    { word: "no spec", count: summary.none },
    { word: "open", count: summary.open },
    { word: "proposed", count: summary.proposed },
    { word: "split", count: summary.split },
  ].filter((fact) => fact.count > 0)

export const NO_PROJECT = "No project"

const isDrafted = (row: Pick<DrawnRow, "draft">): boolean => row.draft !== null && row.draft.kind === "spec"
const isWorked = (row: Pick<DrawnRow, "sessions">): boolean => row.sessions.spec !== undefined && row.sessions.spec.running

/** A listed row's spec state, as Backlog publishes it: specced, being specced (a spec drafted or a spec worker running), or none. */
export const specStateOfRow = (row: Pick<DrawnRow, "isSpecced" | "draft" | "sessions">): SpecState => {
  if (row.isSpecced) return "specced"
  return isDrafted(row) || isWorked(row) ? "speccing" : "none"
}

/** The page's rows read by project, the projects in name order and the rows without one last. */
export const byProjectOf = (rows: readonly DrawnRow[]): { project: string; rows: DrawnRow[] }[] => {
  const projects = [...new Set(rows.map((row) => row.project ?? NO_PROJECT))]
  const ordered = [...projects.filter((project) => project !== NO_PROJECT).sort(), ...projects.filter((project) => project === NO_PROJECT)]
  return ordered.map((project) => ({ project, rows: rows.filter((row) => (row.project ?? NO_PROJECT) === project) }))
}

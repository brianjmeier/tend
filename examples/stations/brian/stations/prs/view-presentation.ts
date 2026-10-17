import type { IconName, LifeState } from "tend/kit"

import type { Departure, HeldFor, Verdict } from "./memory"
import type { GateId, Row, Verb } from "./view"

export const PR_BOARD = "pr"
export const GATE_LABEL: Readonly<Record<GateId, string>> = { ci: "CI", review: "Review", rebase: "Rebase", land: "Merge" }

type Look = { label: string; icon: IconName }
const press = <V extends Verb | null>(label: string, icon: IconName, verb: (look: Look, pr: number) => V) => ({ label, icon, verb: (pr: number) => verb({ label, icon }, pr) })

export const PRESS = {
  fix: press("Fix", "bolt", (look, pr): Verb => ({ ...look, id: "fix", action: "fix", input: { pr } })),
  review: press("Review", "eye", (look, pr): Verb => ({ ...look, id: "review", action: "review", input: { pr } })),
  answer: press("Answer", "send", () => null),
  post: press("Post", "send", (look, pr): Verb => ({ ...look, id: "post", action: "post", input: { pr } })),
  push: press("Push", "send", (look, pr): Verb => ({ ...look, id: "push", action: "push", input: { pr } })),
  refile: press("Retry", "refresh", (look, pr): Verb => ({ ...look, id: "refile", action: "refile", input: { pr } })),
  retryVerdict: press("Retry", "refresh", (look, pr): Verb => ({ ...look, id: "retry-verdict", action: "verdict", input: { pr } })),
  retryFollowups: press("Retry", "refresh", (look, pr): Verb => ({ ...look, id: "retry-followups", action: "followups", input: { pr } })),
  autoMerge: press("Merge", "merge", (look, pr): Verb => ({ ...look, id: "autoMerge", action: "auto-merge", input: { pr, on: true } })),
  stop: press("Stop", "square", (look, pr): Verb => ({ ...look, id: "stop", action: "stop", input: { pr }, danger: true })),
  unmute: press("Unmute", "bell_off", (look, pr): Verb => ({ ...look, id: "unmute", action: "unmute", input: { pr } })),
} satisfies Readonly<Record<string, { label: string; icon: IconName; verb: (pr: number) => Verb | null }>>
export type Press = keyof typeof PRESS | null

const MUTE_TITLE = { mine: "Hide this PR and pause automatic work until you unmute it. Pending reviews and questions still need your attention.", theirs: "Hide this PR and pause automatic work until its head changes or you unmute it. Pending reviews still need your attention." }
export const VERB = {
  fix: PRESS.fix.verb,
  review: PRESS.review.verb,
  setDraft: (row: Pick<Row, "number" | "isDraft">): Verb => ({ id: "set-draft", label: row.isDraft ? "Mark ready for review" : "Convert to draft", icon: "git", action: "set-draft", input: { pr: row.number, draft: !row.isDraft } }),
  mute: (row: Pick<Row, "number" | "isMine">): Verb => ({ id: "mute", label: "Mute", title: row.isMine ? MUTE_TITLE.mine : MUTE_TITLE.theirs, icon: "bell_off", action: "mute", input: { pr: row.number } }),
  unmute: PRESS.unmute.verb,
  stop: PRESS.stop.verb,
  toWorkers: (pr: number): Verb => ({ id: "to-workers", label: "Send to Workers", title: "Move the fixer, its checkout and its board to Workers; you direct it from there.", icon: "users", action: "to-workers", input: { pr } }),
  post: PRESS.post.verb,
  reconcile: (pr: number): Verb => ({ id: "reconcile", label: "Verify outcome", icon: "refresh", action: "reconcile", input: { pr } }),
  discard: (pr: number): Verb => ({ id: "discard", label: "Discard", icon: "x", action: "discard", input: { pr }, danger: true }),
  push: PRESS.push.verb,
  autoMerge: PRESS.autoMerge.verb,
  answer: (pr: number, text: string): Verb => ({ id: "answer", label: PRESS.answer.label, icon: PRESS.answer.icon, action: "answer", input: { pr, text } }),
  choose: (pr: number, option: number): Verb => ({ id: "choose", label: "Choose", icon: "send", action: "choose", input: { pr, option } }),
  rebase: (row: Pick<Row, "number" | "base">): Verb => ({ id: "rebase", label: `Rebase onto ${row.base}`, icon: "git", action: "rebase", input: { pr: row.number } }),
  squash: (row: Pick<Row, "number" | "base">): Verb => ({ id: "squash", label: "Squash to one commit", title: `Squash the branch to one commit with the PR's title and body, rebase it onto ${row.base} and force-push it.`, icon: "git", action: "squash", input: { pr: row.number } }),
  close: (pr: number): Verb => ({ id: "close", label: "Close pull request", title: "Close it on GitHub without merging.", icon: "x", action: "close", input: { pr }, danger: true }),
}

export const isOnlyWaiting = (heldFor: readonly HeldFor[]): boolean => heldFor.length > 0 && heldFor.every((criterion) => criterion === "ci-pending")
export const VERDICT_WORD: Readonly<Record<Verdict, string>> = { APPROVE: "approve", REQUEST_CHANGES: "request changes" }

export const departureWord = (departure: Pick<Departure, "by" | "reason" | "left">): string => {
  const why = departure.reason === null ? "" : ` · ${departure.reason}`
  if (departure.left === true) return `On worker${why}`
  const who = departure.by === "fixer" ? "The fixer sent itself to Workers" : "Sent to Workers"
  return `${who} — it moves once its turn ends${why}`
}
export const WAIT_ID = "wait"

export const PLATE = {
  ready: { label: "Ready to merge", sidebar: true, folded: false, leadsPage: true, order: 0 },
  needsYou: { label: "Needs you", sidebar: true, folded: false, leadsPage: false, order: 1 },
  working: { label: "Working", sidebar: true, folded: false, leadsPage: false, order: 2 },
  landed: { label: "Landed", sidebar: true, folded: false, leadsPage: false, order: 3 },
  yours: { label: "Yours", sidebar: true, folded: false, leadsPage: false, order: 4 },
  yourDrafts: { label: "Your drafts", sidebar: true, folded: false, leadsPage: false, order: 5 },
  volunteers: { label: "Volunteers", sidebar: false, folded: false, leadsPage: false, order: 6 },
  later: { label: "Later", sidebar: false, folded: true, leadsPage: false, order: 7 },
  muted: { label: "Muted", sidebar: false, folded: true, leadsPage: false, order: 8 },
} satisfies Readonly<Record<string, { label: string; sidebar: boolean; folded: boolean; leadsPage: boolean; order: number }>>
export type Plate = keyof typeof PLATE
export const PLATES: readonly Plate[] = (Object.keys(PLATE) as Plate[]).sort((a, b) => PLATE[a].order - PLATE[b].order)
export const perPlate = <T>(of: (plate: Plate) => T) => Object.fromEntries(PLATES.map((plate) => [plate, of(plate)])) as Record<Plate, T>
export const placed = (plate: Plate, state: LifeState) => ({ plate, state, plateLabel: PLATE[plate].label, isWorking: plate === "working", isLanded: plate === "landed" })

export const leadOf = (row: Pick<Row, "number" | "press">): Verb | null => (row.press === null ? null : PRESS[row.press].verb(row.number))

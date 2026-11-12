import type { IconName, LifeState } from "tend/kit"

import type { Departure, HeldFor, Verdict } from "./memory"
import type { Gate, GateId, Row, Tone, Verb } from "./view"

export const PR_BOARD = "pr"
export const GATE_LABEL: Readonly<Record<GateId, string>> = { ci: "CI", review: "Review", rebase: "Rebase", land: "Merge" }

export type StatusTone = "failing" | "yours" | "moving" | "waiting" | "quiet"
export type Status = { words: string; tone: StatusTone; icon: IconName }

const BLOCKED: Readonly<Record<GateId, (gate: Gate) => Status>> = {
  ci: () => ({ words: "CI failing", tone: "failing", icon: "x" }),
  rebase: () => ({ words: "needs rebase", tone: "failing", icon: "git" }),
  land: () => ({ words: "dropped from queue", tone: "failing", icon: "x" }),
  review: (gate) => ({ words: gate.facts[0] ?? "changes requested", tone: "failing", icon: "pencil" }),
}
const WAITING: Readonly<Record<GateId, Status>> = {
  ci: { words: "checks running", tone: "waiting", icon: "clock" },
  review: { words: "awaiting review", tone: "waiting", icon: "eye" },
  rebase: { words: "needs rebase", tone: "waiting", icon: "git" },
  land: { words: "ready to merge", tone: "moving", icon: "check" },
}
const LANDING: Readonly<Record<string, Status>> = {
  "in the merge queue": { words: "in merge queue", tone: "moving", icon: "merge" },
  "auto merge on": { words: "merging when green", tone: "moving", icon: "merge" },
}
const BLOCKING_ORDER: readonly GateId[] = ["ci", "rebase", "land", "review"]
const WAITING_ORDER: readonly GateId[] = ["ci", "review", "rebase", "land"]

export const gateStatusOf = (gates: readonly Gate[]): Status => {
  const of = (id: GateId, tone: Tone) => gates.find((gate) => gate.id === id && gate.tone === tone)
  const blocked = BLOCKING_ORDER.map((id) => of(id, "bad")).find((gate) => gate !== undefined)
  if (blocked !== undefined) return BLOCKED[blocked.id](blocked)
  const waiting = WAITING_ORDER.find((id) => of(id, "warn") !== undefined)
  if (waiting !== undefined) return WAITING[waiting]
  const land = gates.find((gate) => gate.id === "land")
  return LANDING[land?.facts[0] ?? ""] ?? (land?.tone === "ok" ? WAITING.land : { words: "not ready", tone: "quiet", icon: "clock" })
}

const TONE_ICON: Readonly<Record<Tone, IconName>> = { bad: "x", warn: "clock", ok: "check", none: "clock" }
const WORD_TONE: Readonly<Record<Tone, StatusTone>> = { bad: "failing", warn: "yours", ok: "moving", none: "quiet" }
const wordToneOf = (row: Pick<Row, "headlineTone" | "isWorking">): StatusTone => (row.isWorking && row.headlineTone === "none" ? "waiting" : WORD_TONE[row.headlineTone])
const wordIconOf = (row: Pick<Row, "headlineGate" | "headlineTone" | "isWorking">): IconName => {
  if (row.headlineGate === "review") return "eye"
  return row.isWorking && row.headlineTone !== "bad" ? "bolt" : TONE_ICON[row.headlineTone]
}

export const statusOf = (row: Pick<Row, "isMine" | "isWorking" | "gates" | "headline" | "headlineGate" | "headlineTone" | "plateLabel">): Status => {
  if (row.isMine && row.headlineGate !== null) return gateStatusOf(row.gates)
  const [word = ""] = row.headline.split(" · ")
  return { words: word === "" ? row.plateLabel.toLowerCase() : word, tone: wordToneOf(row), icon: wordIconOf(row) }
}

type Look = { label: string; icon: IconName }
const press = <V extends Verb | null>(label: string, icon: IconName, verb: (look: Look, pr: number) => V) => ({ label, icon, verb: (pr: number) => verb({ label, icon }, pr) })

export const PRESS = {
  fix: press("Fix", "bolt", (look, pr): Verb => ({ ...look, id: "fix", action: "fix", input: { pr } })),
  fixThese: press("Fix these", "bolt", (look, pr): Verb => ({ ...look, id: "fix-these", action: "fix", input: { pr } })),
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
  discard: (pr: number): Verb => ({ id: "discard", label: "Discard", icon: "x", action: "discard", input: { pr }, danger: true }),
  push: PRESS.push.verb,
  autoMerge: PRESS.autoMerge.verb,
  answer: (pr: number, text: string): Verb => ({ id: "answer", label: PRESS.answer.label, icon: PRESS.answer.icon, action: "answer", input: { pr, text } }),
  choose: (pr: number, option: number): Verb => ({ id: "choose", label: "Choose", icon: "send", action: "choose", input: { pr, option } }),
  rebase: (row: Pick<Row, "number" | "base" | "stackedOn">): Verb => ({ id: "rebase", label: `Rebase onto ${row.stackedOn === null ? row.base : `#${row.stackedOn}`}`, icon: "git", action: "rebase", input: { pr: row.number } }),
  squash: (row: Pick<Row, "number" | "base">): Verb => ({ id: "squash", label: "Squash to one commit", title: `Squash the branch to one commit with the PR's title and body, rebase it onto ${row.base} and force-push it.`, icon: "git", action: "squash", input: { pr: row.number } }),
  close: (pr: number): Verb => ({ id: "close", label: "Close pull request", title: "Close it on GitHub without merging.", icon: "x", action: "close", input: { pr }, danger: true }),
  settle: (pr: number, lane: string, outcome: "never-ran" | "ran"): Verb => ({ id: `settle-${lane}-${outcome}`, label: `Settle ${lane}: ${outcome === "ran" ? "it ran" : "it never ran"}`, title: outcome === "ran" ? `Tend lost track of this PR's last ${lane} write: accept that it happened, so it does not run again.` : `Tend lost track of this PR's last ${lane} write: record that it never happened, so the lane may start again.`, icon: outcome === "ran" ? "check" : "refresh", action: "settleEffect", input: { pr, lane, outcome, reason: "Brian settled it from the Fixers or Reviewers page." } }),
  dismissFindings: (pr: number): Verb => ({ id: "dismiss-findings", label: "Dismiss", title: "Record that the bots' findings at this head get no change. Nothing is posted to GitHub.", icon: "x", action: "dismissFindings", input: { pr } }),
  giveLease: (pr: number, to: string): Verb => ({ id: "give-lease", label: "Give lease", icon: "users", action: "reassignLease", input: { pr, to } }),
  grantLease: (pr: number, to: string): Verb => ({ id: "grant-lease", label: `Grant to ${to}`, icon: "check", action: "decideLease", input: { pr, verdict: "grant", to, reason: "Brian granted it from the Fixers page." } }),
  unblock: (pr: number, id: string): Verb => ({ id: `unblock-${id}`, label: "Unblock", title: "Clear this blocker; its setter hears it.", icon: "check", action: "unblock", input: { pr, id } }),
  denyLease: (pr: number, to: string): Verb => ({ id: "deny-lease", label: "Deny", icon: "x", action: "decideLease", input: { pr, verdict: "deny", to, reason: "Brian denied it from the Fixers page." } }),
}

export const isOnlyWaiting = (heldFor: readonly HeldFor[]): boolean => heldFor.length > 0 && heldFor.every((criterion) => criterion === "ci-pending")
export const VERDICT_WORD: Readonly<Record<Verdict, string>> = { APPROVE: "approve", REQUEST_CHANGES: "request changes" }

const DEPARTURE_WORD: Readonly<Record<Departure["by"], string>> = { person: "Sent to Workers", fixer: "The fixer sent itself to Workers", station: "Self-review findings sent to Workers" }

export const departureWord = (departure: Pick<Departure, "by" | "reason" | "left">): string => {
  const why = departure.reason === null ? "" : ` · ${departure.reason}`
  if (departure.left === true) return `On worker${why}`
  const who = DEPARTURE_WORD[departure.by]
  return `${who} — it moves once its turn ends${why}`
}
export const WAIT_ID = "wait"

export const PLATE = {
  ready: { label: "Ready to merge", sidebar: true, folded: false, leadsPage: true, order: 0 },
  needsYou: { label: "Needs you", sidebar: true, folded: false, leadsPage: false, order: 1 },
  stuck: { label: "Stuck", sidebar: true, folded: false, leadsPage: false, order: 2 },
  working: { label: "Working", sidebar: true, folded: false, leadsPage: false, order: 3 },
  queued: { label: "Queued", sidebar: true, folded: false, leadsPage: false, order: 4 },
  landed: { label: "Done for now", sidebar: true, folded: false, leadsPage: false, order: 5 },
  yours: { label: "Yours", sidebar: true, folded: false, leadsPage: false, order: 6 },
  yourDrafts: { label: "Your drafts", sidebar: true, folded: false, leadsPage: false, order: 7 },
  volunteers: { label: "Volunteers", sidebar: false, folded: false, leadsPage: false, order: 8 },
  later: { label: "Later", sidebar: false, folded: true, leadsPage: false, order: 9 },
  muted: { label: "Muted", sidebar: false, folded: true, leadsPage: false, order: 10 },
} satisfies Readonly<Record<string, { label: string; sidebar: boolean; folded: boolean; leadsPage: boolean; order: number }>>
export type Plate = keyof typeof PLATE
export const PLATES: readonly Plate[] = (Object.keys(PLATE) as Plate[]).sort((a, b) => PLATE[a].order - PLATE[b].order)
export const perPlate = <T>(of: (plate: Plate) => T) => Object.fromEntries(PLATES.map((plate) => [plate, of(plate)])) as Record<Plate, T>
export const placed = (plate: Plate, state: LifeState) => ({ plate, state, plateLabel: PLATE[plate].label, isWorking: plate === "working", isLanded: plate === "landed" })

export const leadOf = (row: Pick<Row, "number" | "press">): Verb | null => (row.press === null ? null : PRESS[row.press].verb(row.number))

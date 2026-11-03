import type { GitHubFacts } from "./facts"
import { cleanupLane, fixLane, followupsLane, heldReplyLane, nudgeLane, rebaseLane, requeueLane, rerequestLane, reviewLane, reviseLane, selfReviewLane, verdictLane, type Lane } from "./lanes"
import type { SwitchName } from "./memory"
import { WRITE_ACTIONS } from "./writes"

export type SideName = "fixers" | "reviewers" | "prs"

// shortcut: a side's store carries the other side's dead branches, divide if TS outlives the Rust cutover.
export type PrSide = {
  readonly name: SideName
  readonly title: string
  readonly owns: (gh: GitHubFacts, me: string) => boolean
  readonly lanes: readonly Lane[]
  readonly switchName: SwitchName
  readonly actions: readonly string[]
  readonly read: "owns-the-read" | "reads-published"
  readonly lead: { readonly ref: string; readonly name: string; readonly actions: readonly string[] }
}

export const BOTH_SIDES_ACTIONS = ["review", "discard", "explain", "send", "answer", "choose", "stop", "mute", "unmute", "settleEffect", "refresh", "watch", "unwatch", "watchPrs", "lead", "resetLead", "overview", "inspectPr", "report", "progress"] as const
export const FIXERS_ONLY_ACTIONS = ["fix", "verdict", "followups", "refile", "to-workers", "push", "set-draft", "auto-merge", "rebase", "squash", "close", "fixing", "leases", "askLease", "releaseLease", "delegateLease", "setGate", "liftGate", "mergeRules", "ruleMet", "decideLease", "reassignLease", "setReviewerRule", "clearReviewerRule", "dismissFindings", "setRulings", "babysit", "find", "view", "diff", "checkLogs", ...WRITE_ACTIONS] as const
export const REVIEWERS_ONLY_ACTIONS = ["post", "reviewing"] as const

const BOTH_LEADS_ACTIONS = ["overview", "inspectPr", "explain", "refresh", "review", "send", "answer", "choose", "stop", "mute", "unmute", "discard", "settleEffect", "watchPrs"] as const
export const FIXERS_LEAD_ACTIONS = [...BOTH_LEADS_ACTIONS, "fix", "verdict", "followups", "refile", "to-workers", "push", "set-draft", "auto-merge", "rebase", "squash", "close", "reassignLease", "releaseLease", "delegateLease", "leases", "requestReview", "fixing", "setReviewerRule", "clearReviewerRule", "resolveCodeRabbit", "mergeRules", "ruleMet", "dismissFindings", "setRulings"] as const
export const REVIEWERS_LEAD_ACTIONS = [...BOTH_LEADS_ACTIONS, "post", "reviewing"] as const

export const FIXERS: PrSide = {
  name: "fixers",
  title: "Fixers",
  owns: (gh, me) => gh.author === me,
  lanes: [fixLane, reviseLane, selfReviewLane, verdictLane, followupsLane, rebaseLane, requeueLane, nudgeLane, rerequestLane, cleanupLane],
  switchName: "fixing",
  actions: [...BOTH_SIDES_ACTIONS, ...FIXERS_ONLY_ACTIONS],
  read: "owns-the-read",
  lead: { ref: "fixers-lead", name: "Fixers lead", actions: FIXERS_LEAD_ACTIONS },
}

export const REVIEWERS: PrSide = {
  name: "reviewers",
  title: "Reviewers",
  owns: (gh, me) => gh.author !== me,
  lanes: [reviewLane, heldReplyLane, cleanupLane],
  switchName: "reviewing",
  actions: [...BOTH_SIDES_ACTIONS, ...REVIEWERS_ONLY_ACTIONS],
  read: "reads-published",
  lead: { ref: "reviewers-lead", name: "Reviewers lead", actions: REVIEWERS_LEAD_ACTIONS },
}

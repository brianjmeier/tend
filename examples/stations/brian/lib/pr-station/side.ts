import type { StationAgentsFence } from "tend"
import type { GitHubFacts } from "./facts"
import { FIXERS_LEAD } from "./lease-targets"
import { REVIEWERS_LEAD_REF } from "../station-leads"
import { leadSkill, reviewersLeadSkill } from "./lead"
import type { LeadSkill } from "../lead"
import { cleanupLane, fixLane, followupsLane, heldReplyLane, nudgeLane, rebaseLane, requeueLane, rerequestLane, reviewLane, reviseLane, selfReviewLane, verdictLane, type Lane } from "./lanes"
import type { LaneName, SwitchName } from "./memory"
import { WRITE_ACTIONS } from "./writes"
import { secondPassLane } from "./second-pass"

export type SideName = "fixers" | "reviewers"

// shortcut: a side's store carries the other side's dead branches, divide if TS outlives the Rust cutover.
export type PrSide = {
  readonly name: SideName
  readonly title: string
  readonly owns: (gh: GitHubFacts, me: string) => boolean
  readonly lanes: readonly Lane[]
  readonly switchName: SwitchName
  readonly actions: readonly string[]
  readonly read: "owns-the-read" | "reads-published"
  readonly lead: { readonly ref: string; readonly name: string; readonly seat: string | null; readonly actions: readonly string[]; readonly reads: readonly string[]; readonly skill: (station: string) => LeadSkill }
}

export const BOTH_SIDES_ACTIONS = ["review", "discard", "explain", "send", "answer", "choose", "stop", "mute", "unmute", "settleEffect", "refresh", "watch", "unwatch", "watchPrs", "lead", "resetLead", "overview", "inspectPr", "report", "progress"] as const
export const FIXERS_ONLY_ACTIONS = ["fix", "verdict", "followups", "refile", "to-workers", "push", "set-draft", "auto-merge", "rebase", "squash", "close", "fixing", "leases", "askLease", "releaseLease", "delegateLease", "declineLease", "setGate", "liftGate", "block", "unblock", "mergeRules", "ruleMet", "startPreview", "previewAsk", "finishPreview", "decideLease", "reassignLease", "setReviewerRule", "clearReviewerRule", "dismissFindings", "setRulings", "babysit", "find", "view", "diff", "checkLogs", ...WRITE_ACTIONS] as const
export const REVIEWERS_ONLY_ACTIONS = ["post", "reviewing"] as const

const BOTH_LEADS_ACTIONS = ["overview", "inspectPr", "explain", "refresh", "review", "send", "answer", "choose", "stop", "mute", "unmute", "discard", "settleEffect", "watchPrs"] as const
export const FIXERS_LEAD_ACTIONS = [...BOTH_LEADS_ACTIONS, "fix", "verdict", "followups", "refile", "to-workers", "push", "set-draft", "auto-merge", "rebase", "squash", "close", "reassignLease", "block", "unblock", "releaseLease", "delegateLease", "leases", "requestReview", "fixing", "setReviewerRule", "clearReviewerRule", "resolveCodeRabbit", "mergeRules", "ruleMet", "startPreview", "previewAsk", "finishPreview", "dismissFindings", "setRulings"] as const
export const REVIEWERS_LEAD_ACTIONS = [...BOTH_LEADS_ACTIONS, "post", "reviewing"] as const

const LEAD_SEAT = "lead"

export const prAgentsOf = (leadLadder: string): StationAgentsFence => ({
  programs: ["pi"],
  credentials: { pi: ["home", "tag"] },
  seats: { [LEAD_SEAT]: { fence: { programs: ["claude-code", "pi"], credentials: { "claude-code": ["home", "own"], pi: ["home", "tag"] } }, ladder: leadLadder } },
})

export const FIXERS: PrSide = {
  name: "fixers",
  title: "Fixers",
  owns: (gh, me) => gh.author === me,
  lanes: [secondPassLane, fixLane, reviseLane, selfReviewLane, verdictLane, followupsLane, rebaseLane, requeueLane, nudgeLane, rerequestLane, cleanupLane],
  switchName: "fixing",
  actions: [...BOTH_SIDES_ACTIONS, ...FIXERS_ONLY_ACTIONS],
  read: "owns-the-read",
  lead: { ...FIXERS_LEAD, seat: LEAD_SEAT, actions: FIXERS_LEAD_ACTIONS, reads: [], skill: leadSkill },
}

export const REVIEWERS: PrSide = {
  name: "reviewers",
  title: "Reviewers",
  owns: (gh, me) => gh.author !== me,
  lanes: [reviewLane, heldReplyLane, cleanupLane],
  switchName: "reviewing",
  actions: [...BOTH_SIDES_ACTIONS, ...REVIEWERS_ONLY_ACTIONS],
  read: "reads-published",
  lead: { ref: REVIEWERS_LEAD_REF, name: "Reviewers lead", seat: LEAD_SEAT, actions: REVIEWERS_LEAD_ACTIONS, reads: ["actions.fixers.find", "actions.fixers.view", "actions.fixers.diff", "actions.fixers.checkLogs"], skill: reviewersLeadSkill },
}

export const PR_SIDES: readonly PrSide[] = [FIXERS, REVIEWERS]

export const sideOfLane = (lane: LaneName): SideName => (FIXERS.lanes.some((each) => each.name === lane) ? FIXERS.name : REVIEWERS.name)

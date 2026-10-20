import type { Property, Requirement } from "../lib/rules-engine/check"
import type { ObligationEvaluation } from "../lib/rules-engine"
import { fixWordTimingsOf, hasFixWordAtHead, type Code, type Mine, type Seen, type Theirs } from "./model"
import type { Lane } from "../lanes"

export const VISIBLE_FIX: ReadonlySet<string> = new Set(["isCaughtUp", "isNotMuted", "isNotStopping", "isNotBusy", "hasNoOpenQuestion", "hasNoDraft", "isParentNotOwingFix", "isNotGivenUp"])
export const VISIBLE_SELF_REVIEW: ReadonlySet<string> = new Set(["isCaughtUp", "isProviderUp", "isNotMuted", "isNotStopping", "isNotBusy", "hasNoOpenQuestion", "hasNoHeldFix", "hasNoDraftAtHead", "isNotGivenUp"])
export const VISIBLE_REVISE: ReadonlySet<string> = new Set(["isCaughtUp", "isNotMuted", "isNotStopping", "isNotBusy", "hasNoOpenQuestion", "hasNoHeldFix", "isNotGivenUp"])
export const VISIBLE_REVIEW: ReadonlySet<string> = new Set(["isCaughtUp", "isProviderUp", "isNotMuted", "isNotStopping", "isNotBusy", "hasNoOpenQuestion", "hasNoDraftAtHead", "isNotAdr", "isCiGreenToReview", "isNotClaimedByAnother", "isNotGivenUp"])

export const laneNamed = (code: Code, name: Lane["name"]): Lane => {
  const lane = code.lanes.find((candidate) => candidate.name === name)
  if (lane === undefined) throw new Error(`There is no ${name} lane.`)
  return lane
}

type PolicyDecision = ObligationEvaluation["decision"]
const decisionOf = (lane: Lane, seen: Seen): PolicyDecision => seen.policyFor(lane).decision
const said = (decision: PolicyDecision) => {
  if (decision.kind === "start") return "starts"
  if (decision.kind === "idle") return "has no work"
  return `refused by ${decision.name} ("${decision.reason}")`
}

export const isFixInScope = (state: Mine) => state.shape === "open" || state.shape === "promoting"
const isOpenOrDraft = (state: Mine) => state.shape === "open" || state.shape === "draft"
export const doesOweFix = (state: Mine) =>
  state.shape === "promoting" || fixWordTimingsOf(state).some((timing) => timing !== "none")
export const isOwedSinceFixWord = (state: Mine) =>
  !hasFixWordAtHead(state) || (state.conflictRelativeToFixWord !== "none" && state.baseSinceFixWord === "moved") || fixWordTimingsOf(state).includes("since")

const isVisibleFixRefusal = (decision: PolicyDecision) =>
  decision.kind === "start" || (decision.kind === "refused" && VISIBLE_FIX.has(decision.name))

export const noSilentFixStall = (code: Code): Property<Mine, Seen> => {
  const fix = laneNamed(code, "fix")
  return {
    name: "no silent stall (fix)",
    violation: (state, seen) => {
      if (!isFixInScope(state) || state.fixing !== "on" || !doesOweFix(state) || !isOwedSinceFixWord(state)) return null
      const decision = decisionOf(fix, seen)
      return isVisibleFixRefusal(decision) ? null : `owes a fix newer than its last word, ${said(decision)}`
    },
  }
}

export const fixOncePerObligation = (code: Code): Property<Mine, Seen> => {
  const fix = laneNamed(code, "fix")
  return {
    name: "once per obligation (fix)",
    violation: (state, seen) => {
      if (!hasFixWordAtHead(state) || isOwedSinceFixWord(state) || state.press === "fix") return null
      return decisionOf(fix, seen).kind === "start" ? "starts again without a new obligation" : null
    },
  }
}

export const fixRequirement = (state: Mine): Requirement => {
  const isPlain = state.shape === "open" && state.fixing === "on" && state.hold === "none" && state.parent === "none" && state.press === "none" && state.lastFixWord !== "held"
  if (!isPlain) return "either"
  if (doesOweFix(state) && isOwedSinceFixWord(state)) return "start"
  return hasFixWordAtHead(state) && !isOwedSinceFixWord(state) ? "hold" : "either"
}

export const noSilentSelfReviewStall = (code: Code): Property<Mine, Seen> => {
  const fix = laneNamed(code, "fix")
  const selfReview = laneNamed(code, "self-review")
  return {
    name: "no silent stall (self-review)",
    violation: (state, seen) => {
      if (!isOpenOrDraft(state) || state.selfReview !== "none") return null
      const owed = seen.policyFor(fix)
      const isFixTaken = state.fixing === "on" || state.press === "fix"
      if (owed.assigned.length > 0 || (owed.outstanding.length > 0 && isFixTaken)) return null
      const decision = decisionOf(selfReview, seen)
      return decision.kind === "start" || (decision.kind === "refused" && VISIBLE_SELF_REVIEW.has(decision.name)) ? null : `a PR of his owes no fix, yet self-review ${said(decision)}`
    },
  }
}

export const selfReviewFindingsGoBackToWorkers = (code: Code): Property<Mine, Seen> => {
  const revise = laneNamed(code, "revise")
  return {
    name: "findings go back to Workers (self-review)",
    violation: (state, seen) => {
      if (!isOpenOrDraft(state) || state.selfReview !== "held") return null
      const decision = decisionOf(revise, seen)
      return decision.kind === "start" || (decision.kind === "refused" && VISIBLE_REVISE.has(decision.name)) ? null : `its self-review asks for changes, yet the hand-back ${said(decision)}`
    },
  }
}

export const approvedSelfReviewRests = (code: Code): Property<Mine, Seen> => {
  const selfReview = laneNamed(code, "self-review")
  return {
    name: "an approval rests (self-review)",
    violation: (state, seen) => {
      if (state.selfReview !== "approved" || state.press === "self-review") return null
      return decisionOf(selfReview, seen).kind === "start" ? "self-reviews again after its approval" : null
    },
  }
}

const hasReviewWordAtHead = (state: Theirs) => state.lastReviewWord === "posted" || state.lastReviewWord === "nothing"

export const noSilentReviewStall = (code: Code): Property<Theirs, Seen> => {
  const review = laneNamed(code, "review")
  return {
    name: "no silent stall (review)",
    violation: (state, seen) => {
      if (state.shape !== "open" || state.reviewing !== "on" || state.asked === "no") return null
      if (hasReviewWordAtHead(state) && state.asked !== "rereview-ask") return null
      const decision = decisionOf(review, seen)
      return decision.kind === "start" || (decision.kind === "refused" && VISIBLE_REVIEW.has(decision.name)) ? null : `a review is wanted since its last word, ${said(decision)}`
    },
  }
}

export const reviewOncePerObligation = (code: Code): Property<Theirs, Seen> => {
  const review = laneNamed(code, "review")
  return {
    name: "once per obligation (review)",
    violation: (state, seen) => {
      if (!hasReviewWordAtHead(state) || state.press === "review" || state.asked === "rereview-ask") return null
      return decisionOf(review, seen).kind === "start" ? "starts again without a new review ask" : null
    },
  }
}

export const partition = <A>(code: Code): Property<A, Seen> => {
  const workers = code.lanes.filter((lane) => lane.needsWorker)
  return {
    name: "partition",
    violation: (_, seen) => {
      const starting = workers.filter((lane) => decisionOf(lane, seen).kind === "start").map((lane) => lane.name)
      return starting.length > 1 ? `${starting.join(" and ")} both start` : null
    },
  }
}

export const totality = <A>(code: Code): Property<A, Seen> => ({
  name: "totality",
  violation: (_, seen) => {
    for (const lane of code.lanes) {
      try {
        const decision = decisionOf(lane, seen)
        if (decision.kind === "refused" && decision.reason === "") return `${lane.name} refuses without a reason`
      } catch (error) {
        return `${lane.name} throws: ${error instanceof Error ? error.message : String(error)}`
      }
    }
    return null
  },
})

export const pressReaches = <A extends { press: string }>(code: Code, name: Lane["name"], holdsAgainstPress: ReadonlySet<string>): Property<A, Seen> => {
  const lane = laneNamed(code, name)
  return {
    name: `press reaches (${name})`,
    violation: (state, seen) => {
      if (state.press !== name) return null
      const decision = decisionOf(lane, seen)
      return decision.kind === "start" || (name === "fix" && decision.kind === "idle") || (decision.kind === "refused" && holdsAgainstPress.has(decision.name)) ? null : `a ${name} press is ${said(decision)}`
    },
  }
}

export const mineProperties = (code: Code, holdsAgainstPress: ReadonlySet<string>): Property<Mine, Seen>[] =>
  [noSilentFixStall(code), fixOncePerObligation(code), noSilentSelfReviewStall(code), selfReviewFindingsGoBackToWorkers(code), approvedSelfReviewRests(code), partition(code), totality(code), pressReaches(code, "fix", holdsAgainstPress)]
export const theirsProperties = (code: Code, holdsAgainstPress: ReadonlySet<string>): Property<Theirs, Seen>[] =>
  [noSilentReviewStall(code), reviewOncePerObligation(code), partition(code), totality(code), pressReaches(code, "review", holdsAgainstPress)]

export const refusalsUnderPress = <A extends { press: string }>(code: Code, name: Lane["name"], states: Iterable<A>, concrete: (state: A) => Seen): Set<string> => {
  const lane = laneNamed(code, name)
  const leading = new Set<string>()
  for (const state of states) {
    if (state.press !== name) continue
    const decision = decisionOf(lane, concrete(state))
    if (decision.kind === "refused") leading.add(decision.name)
  }
  return leading
}

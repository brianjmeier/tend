import { dismissalOf, dismissedByPerson, sameLogin, type PrFacts, type Review } from "../github/facts"
import { approvedByPerson, approvedFromOutside, mention } from "./hands"
import type { Rulings } from "./rulings"

export type GateName = "readWhole" | "approved" | "changesAnswered" | "ciGreen" | "noConflict" | "ready" | "unstacked" | "notAdr"

export type Gate = { readonly gate: GateName; readonly passes: boolean; readonly why: string }

export type GateReport = { readonly lands: boolean; readonly gates: readonly Gate[] }

const gate = (name: GateName, passes: boolean, why: string): Gate => ({ gate: name, passes, why })

const readWhole = (facts: PrFacts): Gate => {
  if (facts.tend === null) return gate("readWhole", false, "GitHub did not say which login the sign-in of the machine this runs on is, so no approval or dismissal can be told apart from Tend's own")
  if (!facts.whole) return gate("readWhole", false, "GitHub cut its list of reviews or dismissals short, so the review state is unknown")
  return gate("readWhole", true, "every review and dismissal was read")
}

const approved = (facts: PrFacts, rulings: Rulings): Gate => {
  if (!rulings.landNeedsApproval) return gate("approved", true, "the rulings land a pull request without an approval")
  const atHead = approvedByPerson(facts).filter((review) => review.head === facts.head)
  if (atHead.length > 0) return gate("approved", true, `${atHead.map((review) => mention(review.by)).join(", ")} approved the head`)
  if (approvedByPerson(facts).length > 0) return gate("approved", false, "its approval is of an older head: a person must approve the head")
  if (approvedFromOutside(facts).length > 0) return gate("approved", false, "no person with a say in this repository has approved it")
  return gate("approved", false, "no one but its author and Tend has approved it")
}

const wasChangeRequest = (facts: PrFacts, review: Review): boolean =>
  review.state === "CHANGES_REQUESTED" || (review.state === "DISMISSED" && dismissalOf(facts, review.id)?.was === "CHANGES_REQUESTED")

const approvedLater = (facts: PrFacts, review: Review): boolean =>
  facts.reviews.slice(facts.reviews.indexOf(review) + 1).some((later) => later.state === "APPROVED" && sameLogin(later.by.login, review.by.login))

const standingChangeRequests = (facts: PrFacts): readonly Review[] =>
  facts.reviews.filter((review) => wasChangeRequest(facts, review) && !approvedLater(facts, review) && !dismissedByPerson(facts, review.id))

const changesAnswered = (facts: PrFacts): Gate => {
  const standing = standingChangeRequests(facts)
  if (standing.length === 0) return gate("changesAnswered", true, "no change request stands")
  const who = [...new Set(standing.map((review) => mention(review.by)))].join(", ")
  return gate("changesAnswered", false, `${who} requested changes: it stands until they approve or a person dismisses it`)
}

const ciGreen = (facts: PrFacts): Gate => {
  if (facts.ci === "green") return gate("ciGreen", true, "CI is green at the head")
  if (facts.ci === "red") return gate("ciGreen", false, "CI fails at the head")
  if (facts.ci === "running") return gate("ciGreen", false, "CI is still running at the head")
  return gate("ciGreen", false, "the head has no CI result")
}

const noConflict = (facts: PrFacts): Gate => {
  if (facts.mergeable === "MERGEABLE") return gate("noConflict", true, `it merges cleanly into ${facts.baseRef}`)
  if (facts.mergeable === "CONFLICTING") return gate("noConflict", false, `it conflicts with ${facts.baseRef}`)
  return gate("noConflict", false, `GitHub has not worked out yet whether it merges cleanly into ${facts.baseRef}`)
}

const ready = (facts: PrFacts): Gate => (facts.draft ? gate("ready", false, "it is a draft") : gate("ready", true, "it is ready for review"))

const unstacked = (facts: PrFacts, rulings: Rulings): Gate => {
  if (!rulings.stackedStayDrafts) return gate("unstacked", true, "the rulings land a stacked pull request into its own base")
  if (facts.defaultBranch === null) return gate("unstacked", false, "GitHub did not say the repository's default branch")
  if (facts.baseRef !== facts.defaultBranch) return gate("unstacked", false, `it is stacked on ${facts.baseRef}: it stays a draft until its base is ${facts.defaultBranch}`)
  return gate("unstacked", true, `its base is ${facts.defaultBranch}`)
}

const notAdr = (facts: PrFacts, rulings: Rulings): Gate => {
  if (rulings.adrLabel === "" || !facts.labels.includes(rulings.adrLabel)) return gate("notAdr", true, "it is not an ADR")
  return gate("notAdr", false, `it has the ${rulings.adrLabel} label: an ADR lands only on a person's merge`)
}

export const gates = (facts: PrFacts, rulings: Rulings): GateReport => {
  const all = [readWhole(facts), approved(facts, rulings), changesAnswered(facts), ciGreen(facts), noConflict(facts), ready(facts), unstacked(facts, rulings), notAdr(facts, rulings)]
  return { lands: all.every((one) => one.passes), gates: all }
}

export const draftBlocks = (facts: PrFacts, rulings: Rulings, person: boolean): readonly Gate[] =>
  [ciGreen(facts), unstacked(facts, rulings), notAdr(facts, rulings)].filter((one) => !one.passes && !(person && one.gate === "notAdr"))

export const landBlocks = (facts: PrFacts, rulings: Rulings, person: boolean): readonly Gate[] => gates(facts, rulings).gates.filter((one) => !one.passes && !(person && one.gate === "notAdr"))

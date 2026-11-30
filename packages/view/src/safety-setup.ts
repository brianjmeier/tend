import { isRecord, keptFallbacksOf, LadderName, pairOfChain, pickedCredential, RoleId, samePicked, type Json, type Picked } from "../../protocol/src/index"

export const REVIEWER_ROLE = RoleId.spelled("safety-reviewer")

const REVIEWER_MAP = LadderName.spelled("safety-reviewer")

const asMaps = (item: Json): readonly Json[] => {
  const read = keptFallbacksOf(pickedCredential, samePicked, String)(item)
  return read.kind === "decoded" ? (read.value.maps as unknown as readonly Json[]) : [item]
}

const notReviewers = (item: Json): boolean => !isRecord(item) || (item as { readonly [key: string]: Json })["name"] !== REVIEWER_MAP

export const reviewerLadders = (ladders: Json, picked: Picked): Json => [
  ...(Array.isArray(ladders) ? ladders : []).flatMap(asMaps).filter(notReviewers),
  ...(pairOfChain(REVIEWER_MAP, [picked], [REVIEWER_ROLE], samePicked) as unknown as readonly Json[]),
]

export const SAFETY_QUESTION = "Should Safety check each call?"
export const SAFETY_SAYS = "Safety checks each call a Tendy makes before it runs: first by your rules, then by a reviewer, a second Tendy that reads the call and allows or refuses it."
export const SKIPPED_WORDS = "Skipped, every call a Tendy makes runs unchecked. Safety can be turned on later in Settings › Home and gardens."
export const NOTHING_PICKED = "Nothing is chosen yet."
export const PICK_FIRST = "Choose what the reviewer runs on first."

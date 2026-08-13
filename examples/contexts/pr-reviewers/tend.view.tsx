import type { RegionProps } from "tend/ui"
import { PullRequestStack } from "@ui/pull-request-stack"

import type { ReviewerCard, ReviewerRegion } from "./types"

/**
 * Every incoming review request is drawn — with its stack, its CI state, a
 * Review call to action, and a link out. Nothing here has a session until
 * the user chooses Review; the ones that do wear their session's card
 * instead. The whole policy is the shared
 * `@ui/pull-request-stack` — source you own; this file keeps only the
 * context's words.
 */
export default function PrReviewersView({
  draw,
  dispatch,
}: RegionProps<ReviewerRegion, ReviewerCard>) {
  return (
    <PullRequestStack
      pullRequests={draw?.pullRequests ?? []}
      act="review"
      cta="Review"
      empty="No pull requests waiting for review."
      dispatch={dispatch}
    />
  )
}

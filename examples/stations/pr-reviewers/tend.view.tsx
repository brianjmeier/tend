import type { RegionProps } from "tend/kit"
import { PullRequestStack } from "@ui/pull-request-stack"

import type { ReviewerCard, ReviewerRegion } from "./types"

export default function PrReviewersView({ draw, dispatch, stage }: RegionProps<ReviewerRegion, ReviewerCard>) {
  return <PullRequestStack pullRequests={draw?.pullRequests ?? []} act="review" cta="Review" empty="No pull requests waiting for review" dispatch={dispatch} stage={stage} />
}

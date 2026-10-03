import type { RegionProps } from "tend/kit"
import { PullRequestStack } from "@ui/pull-request-stack"

import type { BabysitterCard, BabysitterRegion } from "./types"

export default function PrBabysittersView({ draw, dispatch, stage }: RegionProps<BabysitterRegion, BabysitterCard>) {
  return <PullRequestStack pullRequests={draw?.pullRequests ?? []} act="babysit" cta="Babysit" empty="No open pull requests you authored" dispatch={dispatch} stage={stage} />
}

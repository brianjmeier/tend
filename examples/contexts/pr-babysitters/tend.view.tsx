import type { RegionProps } from "tend/ui"
import { PullRequestStack } from "@ui/pull-request-stack"

import type { BabysitterCard, BabysitterRegion } from "./types"

/**
 * The region is the world, not the work: every authored pull request is
 * drawn whether or not a session is babysitting it. A pull request the
 * user has not started wears its CI state and a Babysit call to action;
 * the one they started wears its session's card instead. The whole policy
 * is the shared `@ui/pull-request-stack` — source you own; this file keeps
 * only the context's words.
 */
export default function PrBabysittersView({
  draw,
  dispatch,
}: RegionProps<BabysitterRegion, BabysitterCard>) {
  return (
    <div className="grid gap-4">
      <PullRequestStack
        pullRequests={draw?.pullRequests ?? []}
        act="babysit"
        cta="Babysit"
        empty="No open pull requests you authored."
        dispatch={dispatch}
      />
    </div>
  )
}

import { useState } from "react"

import { Region } from "../../../../../../packages/kit/src/parts/region/region"
import type { BoardRegion } from "../../../../../../packages/view/src/index"
import { Proposed, RegionBody } from "../../region-kinds/region-body"
import { useOffered } from "../../../kit/offered"
import { Reading, regionPlacedIn, type Live, type Missing } from "../../live"
import { drawn } from "../drawing"
import { cx } from "../../../kit/icons"
import { useOutlined } from "../../outlined"

const noRegion = (region: string): Missing => ({ words: "This garden has no region by that name.", id: region })

export function Changes({ shown, live, named }: { readonly shown: BoardRegion; readonly live: Live; readonly named: boolean }) {
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set())
  const offers = useOffered()
  if (shown.proposals.length === 0 || !offers.arrangeBoards) return null
  return (
    <div className="flex flex-col gap-1 rounded-card bg-accent-wash py-[6px] pl-4 pr-[6px]" data-proposals={shown.region.id}>
      {named ? <span className="text-meta font-medium text-ink [overflow-wrap:anywhere]">{shown.region.title ?? shown.region.id}</span> : null}
      {shown.proposals.map((proposal) => (
        <Proposed
          key={proposal.id}
          proposal={proposal}
          kept={kept.has(proposal.id)}
          keep={() => setKept(new Set([...kept, proposal.id]))}
          drop={() => void live.act({ kind: "drop", tendy: live.here, proposal: proposal.id })}
        />
      ))}
    </div>
  )
}

export function Shown({ shown, live }: { readonly shown: BoardRegion; readonly live: Live }) {
  const outlined = useOutlined(shown.region.id)
  return (
    <section data-region-part={shown.region.id} data-component={shown.region.component} className={cx("flex min-w-0 flex-col gap-2 empty:hidden", outlined && "rounded-card outline-2 outline-offset-2 outline-accent")}>
      <Changes shown={shown} live={live} named={false} />
      <RegionBody region={shown.region} view={shown.view} trouble={shown.trouble} />
    </section>
  )
}

export const DrawnRegion = drawn(Region, ({ props }) => {
  const offered = useOffered()
  return (
    <Reading find={(live) => regionPlacedIn(live, props.region, offered)} missing={noRegion(props.region)}>
      {(placed, live) => (placed.kind === "shown" ? <Shown shown={placed.shown} live={live} /> : null)}
    </Reading>
  )
})

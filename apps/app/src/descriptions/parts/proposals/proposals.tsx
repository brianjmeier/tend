import { Proposals } from "../../../../../../packages/kit/src/parts/proposals/proposals"
import type { AsksView } from "../../../../../../packages/view/src/index"
import { DeletionCard, NameCard, WaitingCallLine } from "../../region-kinds/regions"
import type { Offered } from "../../../../../../packages/view/src/offered"
import { useOffered } from "../../../kit/offered"
import { Reading, regionIn, type Live, type Missing } from "../../live"
import { drawn } from "../drawing"

const noRegion = (region: string): Missing => ({ words: "This garden has no region by that name.", id: region })

const asksIn = (live: Live, region: string, offered: Offered): AsksView | null => {
  const view = regionIn(live, region, offered)?.view
  return view?.shape === "asks" ? view.view : null
}

function Proposed({ asks, live }: { readonly asks: AsksView; readonly live: Live }) {
  if (asks.names.length + asks.deletions.length + asks.waiting.length === 0) return null
  return (
    <>
      <section data-proposals-part="" className="flex min-w-0 flex-col divide-y divide-line">
        {asks.names.map((name) => (
          <NameCard key={name.key} name={name} />
        ))}
        {asks.deletions.map((deletion) => (
          <DeletionCard key={deletion.key} deletion={deletion} />
        ))}
        {asks.waiting.map((line) => (
          <WaitingCallLine key={line.key} line={line} />
        ))}
      </section>
    </>
  )
}

export const DrawnProposals = drawn(Proposals, ({ props }) => {
  const offered = useOffered()
  return (
    <Reading find={(live) => asksIn(live, props.region, offered)} missing={noRegion(props.region)}>
      {(asks, live) => <Proposed asks={asks} live={live} />}
    </Reading>
  )
})

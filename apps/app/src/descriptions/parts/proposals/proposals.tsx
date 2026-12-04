import { Proposals } from "../../../../../../packages/kit/src/parts/proposals/proposals"
import type { AsksView } from "../../../../../../packages/view/src/index"
import { DeletionCard, NameCard, WaitingCallLine } from "../../region-kinds/regions"
import type { Offered } from "../../../../../../packages/view/src/offered"
import { useOffered } from "../../../kit/offered"
import { regionIn, useLive, type Live } from "../../live"
import { drawn } from "../drawing"
import { Card, regionAbout } from "../../card"
import { cardNameOf } from "../region/region"
import { useDrawingNamer } from "../../drawing-name"

const asksIn = (live: Live, region: string, offered: Offered): AsksView | null => {
  const view = regionIn(live, region, offered)?.view
  return view?.shape === "asks" ? view.view : null
}

function Proposed({ asks, live, region }: { readonly asks: AsksView; readonly live: Live; readonly region: string }) {
  const offered = useOffered()
  const shown = regionIn(live, region, offered)
  const named = useDrawingNamer()
  if (shown === null || asks.names.length + asks.deletions.length + asks.waiting.length === 0) return null
  return (
    <>
      <Card tendy={live.here} about={regionAbout(shown.region.id, cardNameOf(shown, named))} name={cardNameOf(shown, named)} proposals={[]} erases={null} as="section" look="flex min-w-0 flex-col divide-y divide-line" marks={{ "data-proposals-part": "" }}>
        {asks.names.map((name) => (
          <NameCard key={name.key} name={name} />
        ))}
        {asks.deletions.map((deletion) => (
          <DeletionCard key={deletion.key} deletion={deletion} />
        ))}
        {asks.waiting.map((line) => (
          <WaitingCallLine key={line.key} line={line} />
        ))}
      </Card>
    </>
  )
}

export const DrawnProposals = drawn(Proposals, ({ props }) => {
  const offered = useOffered()
  const live = useLive()
  const asks = asksIn(live, props.region, offered)
  return asks === null ? null : <Proposed asks={asks} live={live} region={props.region} />
})

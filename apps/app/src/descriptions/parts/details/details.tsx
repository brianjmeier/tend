import { Details } from "../../../../../../packages/kit/src/parts/details/details"
import { gardenFactsOf } from "../../../../../../packages/view/src/fill"
import type { DetailsView } from "../../../../../../packages/view/src/index"
import { useOffered } from "../../../kit/offered"
import { Reading, subjectOf, tendyIn, type Live } from "../../live"
import { useSeats } from "../../seats"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const NOT_HERE = { words: "The garden in view is not here.", id: null }

const detailsIn = (live: Live): DetailsView | null => {
  const tendy = tendyIn(live.data, live.here)
  return tendy === null ? null : gardenFactsOf(subjectOf(live.data, tendy), live.data, live.now).details
}

function Shown({ name, details, live }: { readonly name: string; readonly details: DetailsView; readonly live: Live }) {
  const offers = useOffered()
  const { beside } = useSeats()
  const said = beside.shown(details.tendy) ? details.standing : details.said
  return (
    <section aria-label={name} className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <div className="flex min-w-0 flex-col gap-0.5">
        {details.state === "" ? null : <p className="m-0 text-meta text-muted [overflow-wrap:anywhere]">{details.state}</p>}
        {said === "" ? null : <p className="m-0 max-w-[60ch] text-pretty text-pane-title font-normal text-muted [overflow-wrap:anywhere]">{said}</p>}
      </div>
      {offers.openTerminals ? <PressButton look="ghost" glyph="terminal" word="Open terminal" onPress={() => void live.act({ kind: "open", subject: { kind: "terminal", tendy: details.tendy } })} /> : null}
    </section>
  )
}

export const DrawnDetails = drawn(Details, ({ props }) => (
  <Reading find={detailsIn} missing={NOT_HERE}>
    {(details, live) => <Shown name={props.name} details={details} live={live} />}
  </Reading>
))

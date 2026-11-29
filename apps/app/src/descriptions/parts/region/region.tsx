import { Region } from "../../../../../../packages/kit/src/parts/region/region"
import type { BoardRegion } from "../../../../../../packages/view/src/index"
import { Proposed, RegionBody } from "../../region-kinds/region-body"
import { nameOf } from "../../region-kinds/regions"
import { useOffered } from "../../../kit/offered"
import { Reading, regionPlacedIn, type Live, type Missing } from "../../live"
import { drawn } from "../drawing"
import { cx } from "../../../kit/icons"
import { useCardLook } from "../../outlined"
import { Card, regionAbout } from "../../card"

const noRegion = (region: string): Missing => ({ words: "This garden has no region by that name.", id: region })

export const cardNameOf = (shown: BoardRegion): string => {
  const view = shown.view
  if (view?.shape === "drawing") return nameOf(shown.region.title, view.view.drawing)
  if (view?.shape === "canvas" && view.view.drawn !== null) return nameOf(shown.region.title, view.view.drawn.drawing)
  const title = shown.region.title?.trim() ?? ""
  return title === "" ? shown.region.id : title
}

const emptyCanvas = (shown: BoardRegion): boolean => shown.view?.shape === "canvas" && shown.view.view.drawn === null

export function Changes({ shown }: { readonly shown: BoardRegion }) {
  const offers = useOffered()
  if (shown.proposals.length === 0 || !offers.arrangeBoards) return null
  const name = cardNameOf(shown)
  return (
    <div className="flex flex-col gap-1 rounded-card bg-accent-wash px-4 py-[6px]" data-proposals={shown.region.id}>
      {shown.proposals.map((proposal) => (
        <Proposed key={proposal.id} proposal={proposal} name={name} />
      ))}
    </div>
  )
}

export function Shown({ shown, live, body }: { readonly shown: BoardRegion; readonly live: Live; readonly body: "drawn" | "not drawn" }) {
  const look = useCardLook(shown.region.id)
  const proposed = shown.proposals.length > 0
  return (
    <Card
      tendy={live.here}
      about={regionAbout(shown.region.id, cardNameOf(shown))}
      name={cardNameOf(shown)}
      proposals={shown.proposals}
      as="section"
      look={cx("flex min-w-0 flex-col gap-2 empty:hidden", look)}
      marks={body === "drawn" ? { "data-card": shown.region.id, "data-region-part": shown.region.id, "data-component": shown.region.component } : { "data-card": shown.region.id, "data-changes-of": shown.region.id }}
    >
      <Changes shown={shown} />
      {body === "not drawn" || (proposed && emptyCanvas(shown)) ? null : <RegionBody region={shown.region} view={shown.view} trouble={shown.trouble} />}
    </Card>
  )
}

export const DrawnRegion = drawn(Region, ({ props }) => {
  const offered = useOffered()
  return (
    <Reading find={(live) => regionPlacedIn(live, props.region, offered)} missing={noRegion(props.region)}>
      {(placed, live) => (placed.kind === "shown" ? <Shown shown={placed.shown} live={live} body="drawn" /> : null)}
    </Reading>
  )
})

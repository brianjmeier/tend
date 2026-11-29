import { Page } from "../../../../../../packages/kit/src/parts/page/page"
import type { BoardRegion } from "../../../../../../packages/view/src/index"
import { CanvasShown, RENDERS } from "../../region-kinds/regions"
import { useOffered } from "../../../kit/offered"
import { Reading, regionPlacedIn, Unread, type Live, type Missing } from "../../live"
import { drawn } from "../drawing"
import { cx } from "../../../kit/icons"
import { useCardLook } from "../../outlined"
import { Card, regionAbout } from "../../card"
import { cardNameOf } from "../region/region"

const WORDS = { nothing: "Nothing is drawn here yet.", region: "This garden has no region by that name." } as const

const noRegion = (region: string): Missing => ({ words: WORDS.region, id: region })

function Drawing({ shown }: { readonly shown: BoardRegion }) {
  const view = shown.view
  if (view === null) return <Unread missing={{ words: shown.trouble ?? WORDS.nothing, id: null }} />
  if (view.shape === "canvas") return <CanvasShown title={shown.region.title} view={view.view} />
  if (view.shape === "drawing") return <RENDERS.drawn title={shown.region.title} view={view.view} />
  return <Unread missing={noRegion(shown.region.id)} />
}

function Paged({ shown, live }: { readonly shown: BoardRegion; readonly live: Live }) {
  const look = useCardLook(shown.region.id)
  return (
    <Card tendy={live.here} about={regionAbout(shown.region.id, cardNameOf(shown))} name={cardNameOf(shown)} proposals={[]} as="section" look={cx("flex min-w-0 flex-col", look)} marks={{ "data-page-part": shown.region.id, "data-card": shown.region.id }}>
      <Drawing shown={shown} />
    </Card>
  )
}

export const DrawnPage = drawn(Page, ({ props }) => {
  const offered = useOffered()
  return (
    <Reading find={(live) => regionPlacedIn(live, props.region, offered)} missing={noRegion(props.region)}>
      {(placed, live) => (placed.kind === "shown" ? <Paged shown={placed.shown} live={live} /> : null)}
    </Reading>
  )
})

import { Page } from "../../../../../../packages/kit/src/parts/page/page"
import type { BoardRegion } from "../../../../../../packages/view/src/index"
import { Acting } from "../../../regions/acting"
import { RENDERS } from "../../../regions/regions"
import { Reading, regionIn, Unread, type Live, type Missing } from "../../live"
import { drawn } from "../drawing"

const WORDS = { nothing: "Nothing is drawn here yet.", blank: "This Tendy has no canvas yet.", region: "This garden has no region by that name." } as const

const noRegion = (region: string): Missing => ({ words: WORDS.region, id: region })

function Drawing({ shown }: { readonly shown: BoardRegion }) {
  const view = shown.view
  if (view === null) return <Unread missing={{ words: shown.trouble ?? WORDS.nothing, id: null }} />
  if (view.shape === "canvas" && view.view.drawn === null) return <p className="m-0 text-meta text-muted">{WORDS.blank}</p>
  if (view.shape === "canvas") return <RENDERS.canvas title={null} view={view.view} />
  if (view.shape === "drawing") return <RENDERS.drawn title={shown.region.title} view={view.view} />
  return <Unread missing={noRegion(shown.region.id)} />
}

function Paged({ shown, live }: { readonly shown: BoardRegion; readonly live: Live }) {
  return (
    <Acting.Provider value={live.act}>
      <section data-page-part={shown.region.id} className="flex min-w-0 flex-col">
        <Drawing shown={shown} />
      </section>
    </Acting.Provider>
  )
}

export const DrawnPage = drawn(Page, ({ props }) => (
  <Reading find={(live) => regionIn(live, props.region)} missing={noRegion(props.region)}>
    {(shown, live) => <Paged shown={shown} live={live} />}
  </Reading>
))

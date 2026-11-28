import { Listed } from "../../../../../../packages/kit/src/parts/listed/listed"
import type { BoardRegion, ListView } from "../../../../../../packages/view/src/index"
import { ListRow } from "../../../kit/list-row"
import { useOffered } from "../../../kit/offered"
import { Reading, regionIn, Unread, type Live, type Missing } from "../../live"
import { drawn } from "../drawing"

const WORDS = { nothing: "Nothing is listed here yet.", region: "This garden has no region by that name.", from: (name: string) => `from ${name}` } as const

const noRegion = (region: string): Missing => ({ words: WORDS.region, id: region })

function Rows({ title, view, act }: { readonly title: string; readonly view: ListView; readonly act: Live["act"] }) {
  if (!view.here) return null
  return (
    <section aria-label={title} className="flex min-w-0 flex-col self-stretch">
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1">
        <div className="flex min-w-0 items-baseline gap-2">
          <h3 className="m-0 text-pane-title font-semibold text-ink">{title}</h3>
          <span className="font-mono text-fact text-faint">{view.items.length}</span>
        </div>
        {view.from === title ? null : <span className="text-meta text-muted">{WORDS.from(view.from)}</span>}
      </div>
      {view.unpressed === null ? null : <p className="m-0 pb-2 text-meta text-amber [overflow-wrap:anywhere]">{view.unpressed}</p>}
      {view.items.length === 0 ? <p className="m-0 text-meta text-muted">{WORDS.nothing}</p> : null}
      {view.items.map((item) => (
        <ListRow key={item.id} item={item} on={view.on} onOpen={(tendy) => act({ kind: "open", subject: { kind: "tendy", tendy } })} />
      ))}
    </section>
  )
}

function Shown({ shown, live }: { readonly shown: BoardRegion; readonly live: Live }) {
  const view = shown.view
  if (view === null || view.shape !== "list") return <Unread missing={{ words: shown.trouble ?? WORDS.nothing, id: null }} />
  return <Rows title={shown.region.title ?? shown.region.id} view={view.view} act={live.act} />
}

export const DrawnListed = drawn(Listed, ({ props }) => {
  const offered = useOffered()
  return (
    <Reading find={(live) => regionIn(live, props.region, offered)} missing={noRegion(props.region)}>
      {(shown, live) => <Shown shown={shown} live={live} />}
    </Reading>
  )
})

import { Listed } from "../../../../../../packages/kit/src/parts/listed/listed"
import type { BoardRegion, ListView, LineTone } from "../../../../../../packages/view/src/index"
import { cx } from "../../../kit/icons"
import { Acting } from "../../../regions/acting"
import { PressCard } from "../../../regions/press"
import { Reading, regionIn, Unread, type Live, type Missing } from "../../live"
import { drawn } from "../drawing"

const WORDS = { nothing: "Nothing is listed here yet.", region: "This garden has no region by that name.", from: "from" } as const

const TONE: Readonly<Record<LineTone, string>> = { plain: "text-muted", ok: "text-green", warn: "text-amber" }

const noRegion = (region: string): Missing => ({ words: WORDS.region, id: region })

function Rows({ title, view }: { readonly title: string; readonly view: ListView }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1">
        <h3 className="m-0 text-pane-title font-semibold text-ink">{title}</h3>
        <span className="font-mono text-fact text-muted">
          {WORDS.from} {view.from}
        </span>
      </div>
      {view.unpressed === null ? null : <p className="m-0 pb-2 text-meta text-amber [overflow-wrap:anywhere]">{view.unpressed}</p>}
      {view.items.length === 0 ? <p className="m-0 text-meta text-muted">{WORDS.nothing}</p> : null}
      {view.items.map((item) => (
        <div key={item.id} data-list-row={item.id} className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-line py-2 text-ui">
          <span className="font-mono text-fact text-muted">{item.id}</span>
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.title}</span>
          <span className="font-mono text-fact text-muted">{item.end}</span>
          {item.word === null ? null : <span className={cx("basis-full text-meta", TONE[item.tone])}>{item.word}</span>}
          {item.press === null ? null : (
            <div className="basis-full pt-1">
              <PressCard press={item.press} on={view.on} />
            </div>
          )}
        </div>
      ))}
    </section>
  )
}

function Shown({ shown, live }: { readonly shown: BoardRegion; readonly live: Live }) {
  const view = shown.view
  if (view === null || view.shape !== "list") return <Unread missing={{ words: shown.trouble ?? WORDS.nothing, id: null }} />
  return (
    <Acting.Provider value={live.act}>
      <Rows title={shown.region.title ?? shown.region.id} view={view.view} />
    </Acting.Provider>
  )
}

export const DrawnListed = drawn(Listed, ({ props }) => (
  <Reading find={(live) => regionIn(live, props.region)} missing={noRegion(props.region)}>
    {(shown, live) => <Shown shown={shown} live={live} />}
  </Reading>
))

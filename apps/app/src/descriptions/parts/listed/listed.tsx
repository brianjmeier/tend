import type { ReactNode } from "react"

import { Listed } from "../../../../../../packages/kit/src/parts/listed/listed"
import type { BoardRegion, ListView } from "../../../../../../packages/view/src/index"
import { ListRow } from "../../../kit/list-row"
import { useOffered } from "../../../kit/offered"
import { regionIn, Unread, useLive, type Live } from "../../live"
import { drawn } from "../drawing"

const WORDS = { nothing: "Nothing is listed here yet.", from: (name: string) => `from ${name}` } as const

const PARTS = " · "

export const fromWords = (title: string, from: string): string | null => {
  const said = new Set(title.split(PARTS))
  const left = from.split(PARTS).filter((part) => !said.has(part))
  return left.length === 0 ? null : left.join(PARTS)
}

function FromLine({ title, from }: { readonly title: string; readonly from: string }) {
  const words = fromWords(title, from)
  return words === null ? null : <span className="text-meta text-muted">{WORDS.from(words)}</span>
}

export function RowsHead({ title, view, count }: { readonly title: string; readonly view: ListView; readonly count: ReactNode }) {
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1">
        <div className="flex min-w-0 items-baseline gap-2">
          <h3 className="m-0 text-pane-title font-semibold text-ink">{title}</h3>
          {count}
        </div>
        <FromLine title={title} from={view.from} />
      </div>
      {view.unpressed === null ? null : <p className="m-0 pb-2 text-meta text-amber [overflow-wrap:anywhere]">{view.unpressed}</p>}
    </>
  )
}

function Rows({ title, view, act }: { readonly title: string; readonly view: ListView; readonly act: Live["act"] }) {
  if (!view.here) return null
  return (
    <section aria-label={title} className="flex min-w-0 flex-col self-stretch">
      <RowsHead title={title} view={view} count={<span className="font-mono text-fact text-faint">{view.items.length}</span>} />
      {view.items.length === 0 ? <p className="m-0 text-meta text-muted">{WORDS.nothing}</p> : null}
      {view.items.map((item) => (
        <ListRow key={item.id} item={item} on={view.on} onOpen={(tendy) => act({ kind: "open", subject: { kind: "tendy", tendy } })} />
      ))}
    </section>
  )
}

function Shown({ shown, live }: { readonly shown: BoardRegion; readonly live: Live }) {
  const view = shown.view
  if (view === null || view.shape !== "list") return <Unread missing={{ words: shown.trouble ?? WORDS.nothing }} />
  return <Rows title={shown.region.title ?? shown.region.id} view={view.view} act={live.act} />
}

export const DrawnListed = drawn(Listed, ({ props }) => {
  const offered = useOffered()
  const live = useLive()
  const shown = regionIn(live, props.region, offered)
  return shown === null ? null : <Shown shown={shown} live={live} />
})

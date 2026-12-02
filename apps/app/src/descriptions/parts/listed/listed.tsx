import { useState, type ReactNode } from "react"

import { Listed } from "../../../../../../packages/kit/src/parts/listed/listed"
import type { BoardRegion, ListView } from "../../../../../../packages/view/src/index"
import { ListRow } from "../../../kit/list-row"
import { useOffered } from "../../../kit/offered"
import { Icon } from "../../../kit/icons"
import { pressClass } from "../../../kit/primitives"
import { usePresses } from "../../presses"
import { useWindowPorts } from "../../window"
import { regionIn, Unread, useLive, type Live } from "../../live"
import { drawn } from "../drawing"
import { againWords, ageWords } from "./age"

const WORDS = { nothing: "Nothing is listed here yet.", unread: "Nothing has arrived here yet.", again: "Again", from: (name: string) => `from ${name}` } as const

const PARTS = " · "

export const fromWords = (title: string, from: string): string | null => {
  const said = new Set(title.split(PARTS))
  const left = from.split(PARTS).filter((part) => part !== "" && !said.has(part))
  return left.length === 0 ? null : left.join(PARTS)
}

function FromLine({ title, from }: { readonly title: string; readonly from: string }) {
  const words = fromWords(title, from)
  return words === null ? null : <span className="text-meta text-muted">{WORDS.from(words)}</span>
}

type Saying = { readonly kind: "idle" } | { readonly kind: "asking" } | { readonly kind: "said"; readonly words: string | null }

export function AgainPress({ view }: { readonly view: ListView }) {
  const { ask } = usePresses()
  const { viewer } = useWindowPorts()
  const { now } = useLive()
  const [saying, setSaying] = useState<Saying>({ kind: "idle" })
  const press = async () => {
    setSaying({ kind: "asking" })
    const answer = await ask({ kind: "readAgain", on: view.on, source: view.read.source })
    setSaying({ kind: "said", words: againWords(answer, now, viewer) })
  }
  return (
    <>
      <button type="button" aria-busy={saying.kind === "asking" || undefined} disabled={saying.kind === "asking"} className={pressClass("ghost")} onClick={() => void press()}>
        <Icon name="retry" size={14} />
        {WORDS.again}
      </button>
      {saying.kind === "said" && saying.words !== null ? (
        <p data-again-said="" role="status" className="m-0 basis-full text-right text-meta text-muted [overflow-wrap:anywhere]">
          {saying.words}
        </p>
      ) : null}
    </>
  )
}

export function AgeLine({ view }: { readonly view: ListView }) {
  const { viewer } = useWindowPorts()
  const { now } = useLive()
  const words = ageWords(view.read, now, viewer)
  return words === null ? null : (
    <p data-rows-age="" className={view.read.failed === null ? "m-0 pb-1 text-meta text-muted [overflow-wrap:anywhere]" : "m-0 pb-1 text-meta text-amber [overflow-wrap:anywhere]"}>
      {words}
    </p>
  )
}

export function RowsHead({ title, view, count }: { readonly title: string; readonly view: ListView; readonly count: ReactNode }) {
  const offered = useOffered()
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1">
        <div className="flex min-w-0 items-baseline gap-2">
          <h3 className="m-0 text-pane-title font-semibold text-ink">{title}</h3>
          {count}
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <FromLine title={title} from={view.from} />
          {offered.readAgain ? <AgainPress view={view} /> : null}
        </div>
      </div>
      <AgeLine view={view} />
      {view.unpressed === null ? null : <p className="m-0 pb-2 text-meta text-amber [overflow-wrap:anywhere]">{view.unpressed}</p>}
    </>
  )
}

function Rows({ title, view, act }: { readonly title: string; readonly view: ListView; readonly act: Live["act"] }) {
  if (!view.here) return null
  return (
    <section aria-label={title} className="flex min-w-0 flex-col self-stretch">
      <RowsHead title={title} view={view} count={<span className="font-mono text-fact text-faint">{view.items.length}</span>} />
      {view.items.length === 0 && view.read.at !== null ? <p className="m-0 text-meta text-muted">{WORDS.nothing}</p> : null}
      {view.items.map((item) => (
        <ListRow key={item.id} item={item} on={view.on} onOpen={(tendy) => act({ kind: "open", subject: { kind: "tendy", tendy } })} />
      ))}
    </section>
  )
}

function Shown({ shown, live }: { readonly shown: BoardRegion; readonly live: Live }) {
  const view = shown.view
  if (view === null || view.shape !== "list") return <Unread missing={{ words: shown.trouble ?? WORDS.unread }} />
  return <Rows title={shown.region.title ?? shown.region.id} view={view.view} act={live.act} />
}

export const DrawnListed = drawn(Listed, ({ props }) => {
  const offered = useOffered()
  const live = useLive()
  const shown = regionIn(live, props.region, offered)
  return shown === null ? null : <Shown shown={shown} live={live} />
})

import { useContext } from "react"

import type { LineTone, ListItem, PressedOn } from "../../../../packages/view/src/index"
import { cx, Icon } from "../kit/icons"
import { pressClass } from "../kit/primitives"
import { Acting } from "./acting"
import { PressCard } from "./press"

const FACT = "font-mono text-fact text-muted"

const TONE: Readonly<Record<LineTone, string>> = { plain: "text-muted", ok: "text-green", warn: "text-amber" }

const OPENS = pressClass("ghost").replace("whitespace-nowrap", "whitespace-normal break-words text-left").replace("h-6", "min-h-6 py-[3px]")

function Named({ item }: { readonly item: ListItem }) {
  const act = useContext(Acting)
  const opens = item.opens
  if (opens === null)
    return (
      <>
        <span className={FACT}>{item.id}</span>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.title}</span>
      </>
    )
  return (
    <span className="min-w-0 flex-1">
      <button type="button" className={OPENS} onClick={() => void act({ kind: "open", subject: { kind: "tendy", tendy: opens } })}>
        <Icon name="sprout" size={14} />
        <bdi>{item.title}</bdi>
      </button>
    </span>
  )
}

export function ListRow({ item, on }: { readonly item: ListItem; readonly on: PressedOn }) {
  return (
    <div data-list-row={item.id} className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-line py-2 text-ui">
      <Named item={item} />
      <span className={FACT}>{item.end}</span>
      {item.word === null ? null : <span className={cx("basis-full text-meta [overflow-wrap:anywhere]", TONE[item.tone])}>{item.word}</span>}
      {item.address === null ? null : <span className={cx(FACT, "basis-full [overflow-wrap:anywhere]")}>{item.address}</span>}
      {item.press === null ? null : (
        <div className="basis-full pt-1">
          <PressCard press={item.press} on={on} asks={item.asks} />
        </div>
      )}
    </div>
  )
}

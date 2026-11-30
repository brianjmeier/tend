import { useId } from "react"

import { TONES } from "../../../../../../packages/kit/src/parts/badge/badge"
import { Columns } from "../../../../../../packages/kit/src/parts/columns/columns"
import type { RowGroup, RowTone, TendyId } from "../../../../../../packages/protocol/src/index"
import type { BoardRegion, ListItem, ListView, PressedOn } from "../../../../../../packages/view/src/index"
import { cx } from "../../../kit/icons"
import { FACT, Named, TONE } from "../../../kit/list-row"
import { AlsoPress, RowPress } from "../../../kit/press-card"
import { useOffered } from "../../../kit/offered"
import { regionIn, Unread, useLive, type Live } from "../../live"
import { COUNT_VOICE } from "../../region-kinds/regions"
import { BadgeChip } from "../badge/badge"
import { CardFace } from "../card/card"
import { drawn, LAID_OUT, Nothing } from "../drawing"
import { RowsHead } from "../listed/listed"
import { MeterBar } from "../meter/meter"

const NOTHING_LISTED = "Nothing is listed here yet."

const TAG_TONE: Readonly<Record<RowTone, (typeof TONES)[number]>> = { plain: "plain", ok: "good", warn: "warn", waits: "waits" }

type Opening = { readonly on: PressedOn; readonly onOpen: (tendy: TendyId) => void }

function Presses({ item, on }: { readonly item: ListItem; readonly on: PressedOn }) {
  if (item.press !== null) return <RowPress press={item.press} also={item.also} on={on} asks={item.asks} before={null} />
  return item.also === null ? null : <AlsoPress press={item.also} on={on} />
}

function Card({ item, on, onOpen }: { readonly item: ListItem } & Opening) {
  return (
    <div data-card={item.id} className="min-w-0">
      <CardFace stop={false}>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 self-stretch text-ui">
          <Named item={item} onOpen={onOpen} />
        </div>
        {item.word === null ? null : <p className={cx("m-0 min-w-0 text-meta [overflow-wrap:anywhere]", TONE[item.tone])}>{item.word}</p>}
        {item.address === null ? null : <p className={cx(FACT, "m-0 min-w-0 [overflow-wrap:anywhere]")}>{item.address}</p>}
        {item.tags.length === 0 ? null : (
          <div className="flex min-w-0 flex-wrap gap-1.5">
            {item.tags.map((tag) => (
              <BadgeChip key={`${tag.tone}:${tag.word}`} words={tag.word} tone={TAG_TONE[tag.tone]} />
            ))}
          </div>
        )}
        {item.end === "" ? null : <p className="m-0 min-w-0 text-meta text-muted [overflow-wrap:anywhere]">{item.end}</p>}
        {item.progress === null ? null : <MeterBar words={item.progress.words} done={item.progress.done} of={item.progress.of} />}
        {item.press === null && item.also === null ? null : (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 self-stretch">
            <Presses item={item} on={on} />
          </div>
        )}
      </CardFace>
    </div>
  )
}

function Group({ group, items, on, onOpen }: { readonly group: RowGroup; readonly items: readonly ListItem[] } & Opening) {
  const id = useId()
  const count = items.length
  if (group.waits && count === 0) return null
  return (
    <section
      aria-labelledby={id}
      data-group={group.name}
      data-waits={group.waits ? "" : undefined}
      className={cx("flex min-w-0 flex-col gap-2", group.waits ? "" : "rounded-card bg-paper-deep p-2.5")}
    >
      <h4 id={id} className={cx("m-0 flex min-w-0 items-baseline gap-2 text-row-title font-semibold", group.waits ? "text-waits-text" : "text-ink")}>
        <span className="min-w-0 [overflow-wrap:anywhere]">{group.name}</span>
        <span className={group.waits ? COUNT_VOICE.loud : COUNT_VOICE.quiet}>{count}</span>
      </h4>
      {count === 0 ? (
        <Nothing />
      ) : (
        <div className={group.waits ? LAID_OUT.cards : "grid min-w-0 items-start gap-2"}>
          {items.map((item) => (
            <Card key={item.id} item={item} on={on} onOpen={onOpen} />
          ))}
        </div>
      )}
    </section>
  )
}

function Grouped({ title, view, act }: { readonly title: string; readonly view: ListView; readonly act: Live["act"] }) {
  if (!view.here) return null
  const opening: Opening = { on: view.on, onOpen: (tendy) => act({ kind: "open", subject: { kind: "tendy", tendy } }) }
  const itemsOf = (name: string) => view.items.filter((item) => item.group === name)
  const groupOf = (group: RowGroup) => <Group key={group.name} group={group} items={itemsOf(group.name)} {...opening} />
  const waiting = view.groups.filter((group) => group.waits && itemsOf(group.name).length > 0)
  const columns = view.groups.filter((group) => !group.waits)
  const empty = waiting.length === 0 && columns.length === 0 && view.items.length === 0
  return (
    <section aria-label={title} className="@container/columns flex min-w-0 flex-col gap-2.5 self-stretch">
      <RowsHead title={title} view={view} count={null} />
      {empty ? <p className="m-0 text-meta text-muted">{NOTHING_LISTED}</p> : null}
      {view.groups.length === 0 && view.items.length > 0 ? (
        <div className={LAID_OUT.cards}>
          {view.items.map((item) => (
            <Card key={item.id} item={item} {...opening} />
          ))}
        </div>
      ) : null}
      {waiting.map(groupOf)}
      {columns.length === 0 ? null : (
        <div data-columns="" className="grid items-start gap-2.5 @min-[720px]/columns:auto-cols-fr @min-[720px]/columns:grid-flow-col">
          {columns.map(groupOf)}
        </div>
      )}
    </section>
  )
}

function Shown({ shown, live }: { readonly shown: BoardRegion; readonly live: Live }) {
  const view = shown.view
  if (view === null || view.shape !== "list") return <Unread missing={{ words: shown.trouble ?? NOTHING_LISTED, id: null }} />
  return <Grouped title={shown.region.title ?? shown.region.id} view={view.view} act={live.act} />
}

export const DrawnColumns = drawn(Columns, ({ props }) => {
  const offered = useOffered()
  const live = useLive()
  const shown = regionIn(live, props.region, offered)
  return shown === null ? null : <Shown shown={shown} live={live} />
})

import { useId, useState, type CSSProperties } from "react"

import { TONES } from "../../../../../../packages/kit/src/parts/badge/badge"
import { Columns } from "../../../../../../packages/kit/src/parts/columns/columns"
import type { RowGroup, RowTone, TendyId } from "../../../../../../packages/protocol/src/index"
import type { BoardRegion, ListItem, ListView, PressedOn } from "../../../../../../packages/view/src/index"
import { cx, Icon } from "../../../kit/icons"
import { FACT, Named, OPENS, TONE } from "../../../kit/list-row"
import { useWords } from "../../../transcript/markdown"
import { CardPresses } from "../../../kit/press-card"
import { useOffered } from "../../../kit/offered"
import { regionIn, Unread, useLive, type Live } from "../../live"
import { PressButton } from "../press/press"
import { useCanvasSeat } from "../../selection"
import { COUNT_VOICE } from "../../region-kinds/count-voice"
import { BadgeChip } from "../badge/badge"
import { CardFace } from "../card/card"
import { drawn, LAID_OUT, Nothing } from "../drawing"
import { RowsHead } from "../listed/listed"
import { MeterBar } from "../meter/meter"

const NOTHING_LISTED = "Nothing is listed here yet."

const TAG_TONE: Readonly<Record<RowTone, (typeof TONES)[number]>> = { plain: "plain", ok: "good", warn: "warn", waits: "waits" }

type Opening = { readonly on: PressedOn; readonly onOpen: (tendy: TendyId) => void }

type InColumn = { readonly column: string | null }

const WEB = /^https?:\/\//

const webOf = (item: ListItem): string | null => (item.opens === null && item.address !== null && WEB.test(item.address) ? item.address : null)

function Head({ item, onOpen }: { readonly item: ListItem; readonly onOpen: (tendy: TendyId) => void }) {
  const open = useWords().open
  const web = webOf(item)
  if (web === null) return <Named item={item} onOpen={onOpen} />
  return (
    <>
      <span className={FACT}>{item.id}</span>
      <button type="button" className={cx(OPENS, "-ml-2 font-semibold")} onClick={() => open(web)}>
        <Icon name="external" size={14} />
        <bdi>{item.title}</bdi>
      </button>
    </>
  )
}

function Card({ item, on, onOpen, column }: { readonly item: ListItem } & Opening & InColumn) {
  return (
    <div data-card={item.id} className="min-w-0">
      <CardFace stop={false}>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 self-stretch text-ui">
          <Head item={item} onOpen={onOpen} />
        </div>
        {item.word === null || item.word === column ? null : <p className={cx("m-0 min-w-0 text-meta [overflow-wrap:anywhere]", TONE[item.tone])}>{item.word}</p>}
        {item.address === null || webOf(item) !== null ? null : <p className={cx(FACT, "m-0 min-w-0 [overflow-wrap:anywhere]")}>{item.address}</p>}
        {item.tags.length === 0 ? null : (
          <div className="flex min-w-0 flex-wrap gap-1.5">
            {item.tags.map((tag) => (
              <BadgeChip key={`${tag.tone}:${tag.word}`} words={tag.word} tone={TAG_TONE[tag.tone]} />
            ))}
          </div>
        )}
        {item.end === "" ? null : <p className="m-0 min-w-0 text-meta text-muted [overflow-wrap:anywhere]">{item.end}</p>}
        {item.progress === null ? null : <MeterBar words={item.progress.words} done={item.progress.done} of={item.progress.of} />}
        <CardPresses press={item.press} also={item.also} on={on} asks={item.asks} />
      </CardFace>
    </div>
  )
}

const WIDE_FOLD = 12

const STACKED_FOLD = 5

const STACKED = "@max-[420px]/columns:hidden phone:hidden"

const ONLY_STACKED = "hidden @max-[420px]/columns:flex phone:flex"

const WIDE_ONLY = "flex @max-[420px]/columns:hidden phone:hidden"

const OPENED = "max-h-[70dvh] overflow-y-auto overscroll-contain"

function FoldPress({ when, held, onOpen }: { readonly when: "wide" | "stacked"; readonly held: number; readonly onOpen: () => void }) {
  if (held <= 0) return null
  return (
    <div data-fold-when={when} className={when === "wide" ? WIDE_ONLY : ONLY_STACKED}>
      <PressButton look="ghost" glyph="chevron_d" word={`${held} more`} onPress={onOpen} />
    </div>
  )
}

function Group({ group, items, on, onOpen }: { readonly group: RowGroup; readonly items: readonly ListItem[] } & Opening) {
  const id = useId()
  const [opened, setOpened] = useState(false)
  const count = items.length
  if (group.waits && count === 0) return null
  const shown = opened ? items : items.slice(0, WIDE_FOLD)
  const cardAt = (item: ListItem, at: number) => {
    const card = <Card key={item.id} item={item} on={on} onOpen={onOpen} column={group.name} />
    if (opened || at < STACKED_FOLD) return card
    return (
      <div key={item.id} data-past-stacked-fold="" className={cx("min-w-0", STACKED)}>
        {card}
      </div>
    )
  }
  const open = () => setOpened(true)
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
        <div data-opened={opened ? "" : undefined} className={cx(group.waits ? LAID_OUT.cards : "grid min-w-0 items-start gap-2", opened && OPENED)}>
          {shown.map(cardAt)}
        </div>
      )}
      {opened ? null : (
        <>
          <FoldPress when="wide" held={count - WIDE_FOLD} onOpen={open} />
          <FoldPress when="stacked" held={count - STACKED_FOLD} onOpen={open} />
        </>
      )}
    </section>
  )
}

const COLUMN_GAP = "0.625rem"

export const columnsWidth = (count: number): string => `calc(${count} * var(--container-column) + ${count - 1} * ${COLUMN_GAP})`

const SPANS = { canvas: "min-w-(--wants) phone:min-w-0 phone:max-w-full", page: "min-w-0 max-w-full" } as const

export function ColumnsOf({ title, view, act }: { readonly title: string; readonly view: ListView; readonly act: Live["act"] }) {
  if (!view.here) return null
  const opening: Opening = { on: view.on, onOpen: (tendy) => act({ kind: "open", subject: { kind: "tendy", tendy } }) }
  const itemsOf = (name: string) => view.items.filter((item) => item.group === name)
  const groupOf = (group: RowGroup) => <Group key={group.name} group={group} items={itemsOf(group.name)} {...opening} />
  const waiting = view.groups.filter((group) => group.waits && itemsOf(group.name).length > 0)
  const columns = view.items.length === 0 ? [] : view.groups.filter((group) => !group.waits)
  const onCanvas = useCanvasSeat() !== null
  return (
    <section
      aria-label={title}
      data-wants={onCanvas ? "" : undefined}
      style={onCanvas ? ({ "--wants": columnsWidth(columns.length) } as CSSProperties) : undefined}
      className={`@container/columns ${SPANS[onCanvas ? "canvas" : "page"]} flex flex-col gap-2.5 self-stretch`}
    >
      <RowsHead title={title} view={view} count={null} />
      {view.items.length === 0 ? <p className="m-0 text-meta text-muted">{NOTHING_LISTED}</p> : null}
      {view.groups.length === 0 && view.items.length > 0 ? (
        <div className={LAID_OUT.cards}>
          {view.items.map((item) => (
            <Card key={item.id} item={item} {...opening} column={null} />
          ))}
        </div>
      ) : null}
      {waiting.map(groupOf)}
      {columns.length === 0 ? null : (
        <div
          data-columns=""
          className="grid min-w-0 max-w-full items-start gap-2.5 @min-[420px]/columns:grid-flow-col @min-[420px]/columns:auto-cols-[minmax(var(--container-column),1fr)] @min-[420px]/columns:overflow-x-auto @min-[420px]/columns:pb-1 phone:grid-flow-row phone:auto-cols-auto phone:overflow-x-visible phone:pb-0"
        >
          {columns.map(groupOf)}
        </div>
      )}
    </section>
  )
}

function Shown({ shown, live }: { readonly shown: BoardRegion; readonly live: Live }) {
  const view = shown.view
  if (view === null || view.shape !== "list") return <Unread missing={{ words: shown.trouble ?? NOTHING_LISTED }} />
  return <ColumnsOf title={shown.region.title ?? shown.region.id} view={view.view} act={live.act} />
}

export const DrawnColumns = drawn(Columns, ({ props }) => {
  const offered = useOffered()
  const live = useLive()
  const shown = regionIn(live, props.region, offered)
  return shown === null ? null : <Shown shown={shown} live={live} />
})

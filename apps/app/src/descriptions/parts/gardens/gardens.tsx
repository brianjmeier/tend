import { useEffect, useRef, useState, type KeyboardEvent } from "react"

import type { After, TendyId } from "../../../../../../packages/protocol/src/index"
import { Gardens } from "../../../../../../packages/kit/src/parts/gardens/gardens"
import { gardenTreeOf, placedBefore, type GardenTree } from "../../../../../../packages/view/src/fill"
import { listedAt, type Choice, type MoveAsked, type Palette, type TendyRowView } from "../../../../../../packages/view/src/index"
import { cx, Icon } from "../../../kit/icons"
import { NAV_GLYPH, navGround, navRowClass } from "../../../kit/primitives"
import { usePointerDrag, type Point, type PointerDrag } from "../../../kit/pointer-drag"
import { WordsDialog, type WordsAsked } from "../../../kit/words-dialog"
import { stepOf, treeLines, type ListedLine } from "../../region-kinds/lines"
import { WaitingCount } from "../../region-kinds/regions"
import { movingWhy, RowMenu } from "../../region-kinds/tendy-menu"
import { gardenInView, pathTo, Reading, waitsOnYou, type Live } from "../../live"
import { drawn } from "../drawing"
import { NameInPlace, sideSpot } from "../../name-in-place"
import { GlyphPress, glyphPressClass } from "../../../kit/glyph-press"
import { Tip } from "../../../kit/tip"

const NO_HOME = { words: "No garden is here yet." }

const WAITS = "waits on you"

const STEP = 16

const REACHED = "opacity-0 group-hover/line:opacity-100 group-focus-within/line:opacity-100 group-has-[[data-popup-open]]/line:opacity-100 [@media(hover:none)]:opacity-100"

const MARK: Readonly<Record<Palette, string>> = {
  "role-1": "text-role-1-mark",
  "role-2": "text-role-2-mark",
  "role-3": "text-role-3-mark",
  "role-4": "text-role-4-mark",
  "role-5": "text-role-5-mark",
  "role-6": "text-role-6-scarf",
  home: "text-home-mark",
  unlisted: "text-faint",
}

type Seen = { readonly live: Live; readonly chosen: TendyId | null; readonly path: ReadonlySet<TendyId>; readonly tree: GardenTree }

const parentOf = (seen: Seen, tendy: TendyId): TendyId | null => seen.live.data.tendies.find((one) => one.id === tendy)?.parent ?? null

const marked = (seen: Seen, { row, depth }: ListedLine): boolean =>
  depth > 0 && row.id !== seen.chosen && parentOf(seen, row.id) !== seen.chosen && !seen.path.has(row.id) && waitsOnYou(seen.live, row.id)

const opened = (seen: Seen, row: TendyRowView) => seen.live.act({ kind: "open", subject: seen.tree.lineOf(row).subject })

const homeLine = (tree: GardenTree): ListedLine => ({ row: tree.home, depth: 0, fold: "leaf", hides: [] })

const keep = (event: { readonly stopPropagation: () => void }) => event.stopPropagation()

type Band = { readonly left: number; readonly top: number; readonly width: number }

type Measured = Band & { readonly id: TendyId; readonly height: number; readonly level: number; readonly indent: number }

type Drop = { readonly kind: "order"; readonly after: After; readonly line: Band } | { readonly kind: "into"; readonly parent: Choice<TendyId> }

const EDGE = 0.25

const sameDrop = (a: Drop | null, b: Drop | null): boolean => JSON.stringify(a) === JSON.stringify(b)

const measured = (root: HTMLElement | null): readonly Measured[] =>
  [...(root?.querySelectorAll<HTMLElement>("[data-garden]") ?? [])].map((element) => {
    const box = element.getBoundingClientRect()
    const indent = parseFloat(element.style.paddingLeft)
    return { id: element.dataset.garden as TendyId, left: box.left, top: box.top, width: box.width, height: box.height, level: Number(element.getAttribute("aria-level")), indent }
  })

const lastInside = (rows: readonly Measured[], under: Measured): Measured => {
  const at = rows.indexOf(under)
  const end = rows.findIndex((one, index) => index > at && one.level <= under.level)
  return rows[(end < 0 ? rows.length : end) - 1]!
}

const orderLine = (rows: readonly Measured[], under: Measured, above: boolean): Band => {
  const edge = above ? under.top : (({ top, height }) => top + height)(lastInside(rows, under))
  return { left: under.left + under.indent, top: edge, width: under.width - under.indent }
}

const dropAt = (at: Point, rows: readonly Measured[], row: TendyRowView): Drop | null => {
  const beside = row.moves.beside
  const under = rows.find((one) => at.y >= one.top && at.y < one.top + one.height)
  if (under === undefined || under.id === row.id) return null
  const part = (at.y - under.top) / under.height
  if ((part < EDGE || part > 1 - EDGE) && beside.includes(under.id)) {
    const above = part < EDGE
    const after = placedBefore(beside, row.id, above ? under.id : (beside[beside.indexOf(under.id) + 1] ?? null))
    return after === null ? null : { kind: "order", after, line: orderLine(rows, under, above) }
  }
  const parent = row.moves.parents.find((one) => one.value === under.id && one.value !== row.moves.parent)
  return parent === undefined ? null : { kind: "into", parent }
}

const refusingWhy = (asked: MoveAsked): WordsAsked => ({ title: `Refuse moving ${asked.name} from ${asked.from} into ${asked.into}?`, label: "Why", verb: "Refuse", icon: "x", press: "danger" })

type Asking = { readonly kind: "move"; readonly row: TendyRowView; readonly parent: Choice<TendyId> } | { readonly kind: "refuse"; readonly head: TendyId; readonly asked: MoveAsked }

const indentOf = (depth: number): number => 8 + Math.max(0, depth - 1) * STEP

const BESIDE_MARK = 22

function AskedOf({ head, depth, asked, seen, onRefuse }: { readonly head: TendyId; readonly depth: number; readonly asked: MoveAsked; readonly seen: Seen; readonly onRefuse: (asking: Asking) => void }) {
  const moving = `${asked.name} from ${asked.from} into ${asked.into}`
  return (
    <div role="group" aria-label={asked.question} style={{ paddingLeft: `${indentOf(depth) + BESIDE_MARK}px` }} className="flex w-full min-w-0 items-start gap-1 pb-2 pr-1 text-meta">
      <span className="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
        <span className="text-ink">{asked.question}</span>
        <span className="text-muted">{asked.why}</span>
        {asked.changes.map((change) => (
          <span key={change} className="text-warning-text">
            {change}
          </span>
        ))}
      </span>
      <GlyphPress glyph="check" words={`Agree to move ${moving}`} keys={null} look="row" current={false} disabled={false} onPress={() => void seen.live.act({ kind: "answerMove", tendy: asked.tendy, head, answer: "agree", words: "" })} />
      <GlyphPress glyph="x" words={`Refuse moving ${moving}…`} keys={null} look="row" current={false} disabled={false} onPress={() => onRefuse({ kind: "refuse", head, asked })} />
    </div>
  )
}

type LineProps = {
  readonly seen: Seen
  readonly line: ListedLine
  readonly stop: boolean
  readonly onStop: (tendy: TendyId) => void
  readonly onFold: (tendy: TendyId, folded: boolean) => void
  readonly drag: PointerDrag<TendyRowView, Drop>
  readonly onAsk: (asking: Asking) => void
}

function Line({ seen, line, stop, onStop, onFold, drag, onAsk }: LineProps) {
  const { row, depth, fold } = line
  const here = row.id === seen.chosen
  const said = seen.tree.lineOf(row)
  const name = said.name
  const waits = marked(seen, line)
  const moving = row.moves.moving
  const held = drag.held?.dragged.id === row.id
  const into = drag.target?.kind === "into" && drag.target.parent.value === row.id
  const ground = into ? "bg-accent-wash ring-1 ring-inset ring-accent" : held ? "" : navGround(here)
  return (
    <>
    <div
      role="treeitem"
      aria-level={depth + 1}
      aria-current={here ? "page" : undefined}
      aria-expanded={fold === "leaf" ? undefined : fold === "open"}
      aria-label={[name, ...(moving === null ? [] : [moving]), ...(waits ? [WAITS] : [])].join(", ")}
      tabIndex={stop ? 0 : -1}
      data-garden={row.id}
      data-name-spot={sideSpot(row.id)}
      data-group={depth === 1 ? "" : undefined}
      style={{ paddingLeft: `${indentOf(depth)}px` }}
      className={cx(navRowClass("window"), "group/line pr-1", depth === 1 && "font-semibold", ground, held && "opacity-50")}
      onClick={() => {
        if (!drag.swallowsClick()) opened(seen, row)
      }}
      onPointerDown={(event) => {
        if (said.subject.kind !== "home") drag.begin(event, row, event.currentTarget)
      }}
      onFocus={() => onStop(row.id)}
    >
      {fold === "leaf" ? (
        <span className={cx("flex flex-none", MARK[row.palette])}>
          <Icon name={said.glyph} size={NAV_GLYPH} />
        </span>
      ) : (
        <Tip text={fold === "folded" ? `Unfold ${name}` : `Fold ${name}`} keys={null}>
          <button
            type="button"
            tabIndex={-1}
            aria-label={fold === "folded" ? `Unfold ${name}` : `Fold ${name}`}
            className={cx(glyphPressClass("tree"), MARK[row.palette])}
            onClick={(event) => {
              keep(event)
              onFold(row.id, fold === "open")
            }}
          >
            <Icon name={fold === "folded" ? "chevron_r" : "chevron_d"} size={NAV_GLYPH} />
          </button>
        </Tip>
      )}
      <span className="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
        {said.subject.kind === "home" ? (
          name
        ) : (
          <NameInPlace tendy={row.id} name={row.name} spot={sideSpot(row.id)} act={seen.live.act}>
            {name}
          </NameInPlace>
        )}
        {moving === null ? null : <span className="text-meta font-normal text-muted">{moving}</span>}
      </span>
      <WaitingCount row={row} />
      {waits ? <span aria-hidden="true" className="size-2 flex-none rounded-full bg-waits" /> : null}
      {said.subject.kind === "home" ? null : (
        <span className={cx("flex flex-none", REACHED)} onClick={keep} onKeyDown={keep}>
          <RowMenu row={row} spot={sideSpot(row.id)} />
        </span>
      )}
    </div>
      {row.moves.asked.map((asked) => (
        <AskedOf key={asked.tendy} head={row.id} depth={depth} asked={asked} seen={seen} onRefuse={onAsk} />
      ))}
    </>
  )
}

function Tree({ name, tree, live }: { readonly name: string; readonly tree: GardenTree; readonly live: Live }) {
  const [held, setHeld] = useState<ReadonlyMap<TendyId, boolean>>(new Map())
  const [cursor, setCursor] = useState<TendyId | null>(null)
  const current = gardenInView(live)
  const chosen = current === null ? null : listedAt(live.data, current)
  const seen: Seen = { live, chosen, path: new Set(chosen === null ? [] : pathTo(live.data, chosen).map((one) => one.id)), tree }
  const listed = listedAt(live.data, live.here)
  const [arrived, setArrived] = useState(listed)
  if (arrived !== listed) {
    const above = new Set(pathTo(live.data, listed).map((one) => one.id))
    setArrived(listed)
    setHeld((was) => new Map([...was].filter(([id]) => id === listed || !above.has(id))))
  }
  const folds = { current: listed, folds: new Map([...tree.gardens.map((row) => [row.id, false] as const), ...held]) }
  const lines = [homeLine(tree), ...treeLines(tree.gardens, 1, folds)]
  const stop = [cursor, listed].find((id) => lines.some((line) => line.row.id === id)) ?? tree.home.id
  const fold = (tendy: TendyId, folded: boolean) => setHeld((was) => new Map([...was, [tendy, folded]]))
  const root = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    root.current?.querySelector<HTMLElement>(`[data-garden="${CSS.escape(listed)}"]`)?.scrollIntoView?.({ block: "nearest" })
  }, [listed])
  const [asking, setAsking] = useState<Asking | null>(null)
  const drag = usePointerDrag<TendyRowView, Drop>({
    targetAt: (at, row) => dropAt(at, measured(root.current), row),
    same: sameDrop,
    onDrop: (row, drop) => {
      if (drop?.kind === "order") void live.act({ kind: "order", tendy: row.id, after: drop.after })
      if (drop?.kind === "into") setAsking({ kind: "move", row, parent: drop.parent })
    },
  })
  const answered = (words: string) => {
    setAsking(null)
    if (asking?.kind === "move") void live.act({ kind: "move", tendy: asking.row.id, parent: asking.parent.value, why: words })
    if (asking?.kind === "refuse") void live.act({ kind: "answerMove", tendy: asking.asked.tendy, head: asking.head, answer: "refuse", words })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]')]
    const at = items.indexOf(event.target as HTMLElement)
    const step = at === -1 ? null : stepOf(lines, at, event.key)
    if (step === null) return
    event.preventDefault()
    if (step.kind === "go") items[step.to]?.focus()
    if (step.kind === "fold") fold(step.tendy, step.folded)
    if (step.kind === "open") opened(seen, lines[at]!.row)
  }
  return (
    <>
      <div ref={root} role="tree" aria-label={name} className="@container flex flex-col gap-px" onKeyDown={onKeyDown}>
        {lines.map((line) => (
          <Line key={line.row.id} seen={seen} line={line} stop={line.row.id === stop} onStop={setCursor} onFold={fold} drag={drag} onAsk={setAsking} />
        ))}
      </div>
      {drag.target?.kind === "order" ? <div aria-hidden="true" data-drop-line="" className="pointer-events-none fixed z-[var(--z-drag)] h-0.5 rounded-full bg-accent" style={{ left: drag.target.line.left, top: drag.target.line.top - 1, width: drag.target.line.width }} /> : null}
      {asking === null ? null : <WordsDialog asked={asking.kind === "move" ? movingWhy(asking.row.name, asking.parent.label) : refusingWhy(asking.asked)} onSend={answered} onCancel={() => setAsking(null)} />}
    </>
  )
}

export const DrawnGardens = drawn(Gardens, ({ props }) => (
  <Reading find={(live) => gardenTreeOf(live.data, live.now)} missing={NO_HOME}>
    {(tree, live) => <Tree name={props.name} tree={tree} live={live} />}
  </Reading>
))

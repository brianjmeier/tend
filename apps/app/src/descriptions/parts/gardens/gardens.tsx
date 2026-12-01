import { useState, type KeyboardEvent } from "react"

import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { Gardens } from "../../../../../../packages/kit/src/parts/gardens/gardens"
import { gardenTreeOf, type GardenTree } from "../../../../../../packages/view/src/fill"
import { listedAt, type Palette, type TendyRowView } from "../../../../../../packages/view/src/index"
import { cx, Icon } from "../../../kit/icons"
import { stepOf, treeLines, type ListedLine } from "../../region-kinds/lines"
import { RowMenu, WaitingCount } from "../../region-kinds/regions"
import { gardenInView, pathTo, Reading, waitsOnYou, type Live } from "../../live"
import { drawn } from "../drawing"
import { NameInPlace, sideSpot } from "../../name-in-place"

const NO_HOME = { words: "No garden is here yet.", id: null }

const WAITS = ", waits on you"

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

type LineProps = { readonly seen: Seen; readonly line: ListedLine; readonly stop: boolean; readonly onStop: (tendy: TendyId) => void; readonly onFold: (tendy: TendyId, folded: boolean) => void }

function Line({ seen, line, stop, onStop, onFold }: LineProps) {
  const { row, depth, fold } = line
  const here = row.id === seen.chosen
  const said = seen.tree.lineOf(row)
  const name = said.name
  const waits = marked(seen, line)
  const ground = "text-ink hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
  const chosen = "bg-selected font-semibold"
  return (
    <div
      role="treeitem"
      aria-level={depth + 1}
      aria-current={here ? "page" : undefined}
      aria-expanded={fold === "leaf" ? undefined : fold === "open"}
      aria-label={waits ? `${name}${WAITS}` : name}
      tabIndex={stop ? 0 : -1}
      data-garden={row.id}
      data-name-spot={sideSpot(row.id)}
      data-group={depth === 1 ? "" : undefined}
      style={{ paddingLeft: `${8 + Math.max(0, depth - 1) * STEP}px` }}
      className={cx("group/line flex min-h-8 w-full min-w-0 cursor-pointer select-none items-center gap-2 rounded-row py-1 pr-1 text-left text-ui", depth === 1 && "font-semibold", ground, here && chosen)}
      onClick={() => opened(seen, row)}
      onFocus={() => onStop(row.id)}
    >
      {fold === "leaf" ? (
        <span className={cx("flex flex-none", MARK[row.palette])}>
          <Icon name={said.glyph} size={14} />
        </span>
      ) : (
        <button
          type="button"
          tabIndex={-1}
          aria-label={fold === "folded" ? `Unfold ${name}` : `Fold ${name}`}
          className={cx("flex flex-none cursor-pointer border-0 bg-transparent p-0", MARK[row.palette])}
          onClick={(event) => {
            keep(event)
            onFold(row.id, fold === "open")
          }}
        >
          <Icon name={fold === "folded" ? "chevron_r" : "chevron_d"} size={14} />
        </button>
      )}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{said.subject.kind === "home" ? (
          name
        ) : (
          <NameInPlace tendy={row.id} name={row.name} spot={sideSpot(row.id)} act={seen.live.act}>
            {name}
          </NameInPlace>
        )}</span>
      <WaitingCount row={row} />
      {waits ? <span aria-hidden="true" className="size-2 flex-none rounded-full bg-waits" /> : null}
      {said.subject.kind === "home" ? null : (
        <span className={cx("flex flex-none", REACHED)} onClick={keep} onKeyDown={keep}>
          <RowMenu row={row} box={20} spot={sideSpot(row.id)} />
        </span>
      )}
    </div>
  )
}

function Tree({ name, tree, live }: { readonly name: string; readonly tree: GardenTree; readonly live: Live }) {
  const [held, setHeld] = useState<ReadonlyMap<TendyId, boolean>>(new Map())
  const [cursor, setCursor] = useState<TendyId | null>(null)
  const current = gardenInView(live)
  const chosen = current === null ? null : listedAt(live.data, current)
  const seen: Seen = { live, chosen, path: new Set(chosen === null ? [] : pathTo(live.data, chosen).map((one) => one.id)), tree }
  const listed = listedAt(live.data, live.here)
  const folds = { current: listed, folds: new Map([...tree.gardens.map((row) => [row.id, false] as const), ...held]) }
  const lines = [homeLine(tree), ...treeLines(tree.gardens, 1, folds)]
  const stop = [cursor, listed].find((id) => lines.some((line) => line.row.id === id)) ?? tree.home.id
  const fold = (tendy: TendyId, folded: boolean) => setHeld((was) => new Map([...was, [tendy, folded]]))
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
      <div role="tree" aria-label={name} className="@container flex flex-col gap-px" onKeyDown={onKeyDown}>
        {lines.map((line) => (
          <Line key={line.row.id} seen={seen} line={line} stop={line.row.id === stop} onStop={setCursor} onFold={fold} />
        ))}
      </div>
    </>
  )
}

export const DrawnGardens = drawn(Gardens, ({ props }) => (
  <Reading find={(live) => gardenTreeOf(live.data, live.now)} missing={NO_HOME}>
    {(tree, live) => <Tree name={props.name} tree={tree} live={live} />}
  </Reading>
))

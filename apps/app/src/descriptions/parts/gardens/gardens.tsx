import { useState, type KeyboardEvent } from "react"

import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { Gardens } from "../../../../../../packages/kit/src/parts/gardens/gardens"
import { gardenTreeOf, type GardenTree } from "../../../../../../packages/view/src/fill"
import type { Palette, TendyRowView } from "../../../../../../packages/view/src/index"
import { cx, Icon } from "../../../kit/icons"
import { Acting } from "../../../regions/acting"
import { stepOf, treeLines, type ListedLine } from "../../../regions/lines"
import { RowMenu, WaitingCount } from "../../../regions/regions"
import { useGround } from "../../ground"
import { asksUnder, pathTo, Reading, type Live } from "../../live"
import { drawn } from "../drawing"

const NO_HOME = { words: "No garden is here yet.", id: null }

const WAITS = ", waits on you"

const HOME_WORD = "Home"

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
}

type Seen = { readonly live: Live; readonly path: ReadonlySet<TendyId>; readonly chrome: boolean; readonly home: TendyId }

const parentOf = (seen: Seen, tendy: TendyId): TendyId | null => seen.live.data.tendies.find((one) => one.id === tendy)?.parent ?? null

const marked = (seen: Seen, { row, depth }: ListedLine): boolean =>
  depth > 0 && row.id !== seen.live.here && parentOf(seen, row.id) !== seen.live.here && !seen.path.has(row.id) && asksUnder(seen.live, row.id).length > 0

const opened = (seen: Seen, tendy: TendyId) => seen.live.act({ kind: "open", subject: tendy === seen.home ? { kind: "home" } : { kind: "tendy", tendy } })

const homeLine = (tree: GardenTree): ListedLine => ({ kind: "tendy", row: tree.home, depth: 0, fold: "leaf", hides: [] })

const keep = (event: { readonly stopPropagation: () => void }) => event.stopPropagation()

const nameOf = (seen: Seen, row: TendyRowView): string => (row.id === seen.home ? HOME_WORD : row.name)

type LineProps = { readonly seen: Seen; readonly line: ListedLine; readonly stop: boolean; readonly onStop: (tendy: TendyId) => void; readonly onFold: (tendy: TendyId, folded: boolean) => void }

function Line({ seen, line, stop, onStop, onFold }: LineProps) {
  const { row, depth, fold } = line
  const here = row.id === seen.live.here
  const name = nameOf(seen, row)
  const isHome = row.id === seen.home
  const waits = marked(seen, line)
  const ground = seen.chrome ? "text-chrome-ink hover:bg-chrome-raised focus-visible:outline-2 focus-visible:outline-chrome-focus" : "text-ink hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
  const chosen = seen.chrome ? "bg-chrome-high font-semibold" : "bg-selected font-semibold"
  return (
    <div
      role="treeitem"
      aria-level={depth + 1}
      aria-current={here ? "page" : undefined}
      aria-expanded={fold === "leaf" ? undefined : fold === "open"}
      aria-label={waits ? `${name}${WAITS}` : name}
      tabIndex={stop ? 0 : -1}
      data-garden={row.id}
      data-group={depth === 1 ? "" : undefined}
      style={{ paddingLeft: `${8 + Math.max(0, depth - 1) * STEP}px` }}
      className={cx("group/line flex min-h-8 w-full min-w-0 cursor-pointer select-none items-center gap-2 rounded-row py-1 pr-1 text-left text-ui", depth === 1 && "mt-2 font-semibold", ground, here && chosen)}
      onClick={() => opened(seen, row.id)}
      onFocus={() => onStop(row.id)}
    >
      {fold === "leaf" ? (
        <span className={cx("flex flex-none", MARK[row.palette])}>
          <Icon name={isHome ? "home" : "leaf"} size={14} />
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
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{name}</span>
      <WaitingCount row={row} />
      {waits ? <span aria-hidden="true" className="size-2 flex-none rounded-full bg-waits" /> : null}
      {isHome ? null : (
        <span className={cx("flex flex-none", REACHED)} onClick={keep} onKeyDown={keep}>
          <RowMenu row={row} box={20} />
        </span>
      )}
    </div>
  )
}

function Tree({ name, tree, live }: { readonly name: string; readonly tree: GardenTree; readonly live: Live }) {
  const [held, setHeld] = useState<ReadonlyMap<TendyId, boolean>>(new Map())
  const [cursor, setCursor] = useState<TendyId | null>(null)
  const seen: Seen = { live, path: new Set(pathTo(live.data, live.here).map((one) => one.id)), chrome: useGround() === "chrome", home: tree.home.id }
  const folds = { current: live.here, folds: new Map([...tree.gardens.map((row) => [row.id, false] as const), ...held]) }
  const lines = [homeLine(tree), ...treeLines(tree.gardens, 1, folds)]
  const stop = [cursor, live.here].find((id) => lines.some((line) => line.row.id === id)) ?? tree.home.id
  const fold = (tendy: TendyId, folded: boolean) => setHeld((was) => new Map([...was, [tendy, folded]]))
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]')]
    const at = items.indexOf(event.target as HTMLElement)
    const step = at === -1 ? null : stepOf(lines, at, event.key)
    if (step === null) return
    event.preventDefault()
    if (step.kind === "go") items[step.to]?.focus()
    if (step.kind === "fold") fold(step.tendy, step.folded)
    if (step.kind === "open") opened(seen, lines[at]!.row.id)
  }
  return (
    <Acting.Provider value={live.act}>
      <div role="tree" aria-label={name} className="@container flex flex-col gap-px" onKeyDown={onKeyDown}>
        {lines.map((line) => (
          <Line key={line.row.id} seen={seen} line={line} stop={line.row.id === stop} onStop={setCursor} onFold={fold} />
        ))}
      </div>
    </Acting.Provider>
  )
}

export const DrawnGardens = drawn(Gardens, ({ props }) => (
  <Reading find={(live) => gardenTreeOf(live.data, live.now)} missing={NO_HOME}>
    {(tree, live) => <Tree name={props.name} tree={tree} live={live} />}
  </Reading>
))

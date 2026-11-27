import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import { useOffered } from "../kit/offered"

import { TendyId, type Subject } from "../../../../packages/protocol/src/index"
import type { Acts, Board } from "../../../../packages/view/src/index"
import type { Layout } from "../screen/screen"
import { GardenBoard, type Arranged, type Seat } from "../board/board"
import { cx, Icon, type IconName } from "../kit/icons"
import type { MenuEntry } from "../kit/menu"
import { BackPress, EmptyState, FOCUS_RING, IconButton, Kbd, Press, TOUCHED } from "../kit/primitives"
import { PaneTab } from "../kit/tab"
import { ListingKept, Surfacing, type Surfaces } from "../regions/regions"
import { dropWords, washRectOf } from "./drag-target"
import { printedFor } from "./keys"
import {
  activated,
  allClosed,
  closable,
  closedIn,
  focusedLeaf,
  focusedOn,
  HOME,
  leaves,
  movedInto,
  othersClosed,
  paneClosed,
  PANE_MIN_HEIGHT,
  PANE_MIN_WIDTH,
  rightClosed,
  splitWith,
  adjusted,
  evened,
  tabKey,
  type Leaf,
  type PaneId,
  type Panes,
  type Path,
  type Room,
  type Workspace,
} from "./layout"
import { TAB_ICON, type HeldTabs } from "./tabs"
import { backHome, shownIn } from "./shown"
import { withoutTree } from "./tree"
import { usePaneDrag, type DragDrop, type PaneDrag } from "./use-pane-drag"
import { GROUND_UNDER_HOME_BAR, SAFE_BOTTOM } from "../screen/ground"

const SETTINGS: Subject = { kind: "settings" }

const ARCHIVE: Subject = { kind: "archive" }

export const roomOf = (pane: PaneId): Room => {
  const box = document.querySelector(`[data-pane="${pane}"]`)?.getBoundingClientRect()
  return box === undefined ? { width: 0, height: 0 } : { width: box.width, height: box.height }
}

export const NARROW_WORDS = "This pane is too narrow to split."

export type ShellProps = {
  readonly layout: Layout
  readonly held: HeldTabs
  readonly home: TendyId
  readonly boardOf: (tab: Subject) => Board | null
  readonly describedOf: (tab: Subject) => ReactNode | null
  readonly onAct: Acts
  readonly surfaces: Surfaces
  readonly settings: ReactNode
  readonly archive: ReactNode
  readonly ended: (tendy: TendyId, gone: ReactNode) => ReactNode
  readonly health: ReactNode
  readonly kit: ReactNode
  readonly terminal: (tendy: TendyId) => ReactNode
  readonly onWindow: (tab: Subject, from: PaneId) => void
  readonly onNotice: (words: string) => void
}

type PaneProps = ShellProps & {
  readonly leaf: Leaf
  readonly first: boolean
  readonly many: boolean
  readonly focused: boolean
  readonly seats: ReadonlyMap<string, Seat>
  readonly onSeat: (key: string, seat: Seat) => void
  readonly drag: PaneDrag
}

type PanelProps = ShellProps & {
  readonly shownTab: Subject
  readonly arranged: Arranged
  readonly seats: ReadonlyMap<string, Seat>
  readonly onSeat: (key: string, seat: Seat) => void
}

function Gone({ label, archived, onAct }: { readonly label: string; readonly archived: boolean; readonly onAct: Acts }) {
  if (!archived)
    return (
      <div role="tabpanel" className="flex min-h-0 flex-1 items-center justify-center">
        <EmptyState icon="leaf">{label} has ended.</EmptyState>
      </div>
    )
  return (
    <div role="tabpanel" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3">
      <EmptyState icon="leaf">{label} is no longer here. It may have been archived.</EmptyState>
      <Press kind="quiet" icon="archive" onClick={() => void onAct({ kind: "open", subject: ARCHIVE })}>
        Open the Archive
      </Press>
    </div>
  )
}

function Panel({ shownTab, arranged, held, boardOf, describedOf, onAct, surfaces, settings, archive, ended, health, kit, terminal, seats, onSeat }: PanelProps) {
  const { tabs } = held
  const offers = useOffered()
  const label = tabs.labelOf(shownTab)
  const key = tabKey(shownTab)
  if (shownTab.kind === "settings") {
    return (
      <div role="tabpanel" aria-label="Settings" className={cx("flex min-h-0 flex-1 flex-col bg-paper", GROUND_UNDER_HOME_BAR)}>
        {settings}
      </div>
    )
  }
  if (shownTab.kind === "archive") {
    return (
      <div role="tabpanel" aria-label="Archive" className={cx("flex min-h-0 flex-1 flex-col bg-paper", GROUND_UNDER_HOME_BAR)}>
        {archive}
      </div>
    )
  }
  if (shownTab.kind === "health") {
    return (
      <div role="tabpanel" aria-label="Health" className={cx("flex min-h-0 flex-1 flex-col bg-paper", GROUND_UNDER_HOME_BAR)}>
        {health}
      </div>
    )
  }
  if (shownTab.kind === "kit") {
    return (
      <div role="tabpanel" aria-label="The kit" className={cx("flex min-h-0 flex-1 flex-col bg-paper", GROUND_UNDER_HOME_BAR)}>
        {kit}
      </div>
    )
  }
  if (shownTab.kind === "terminal") {
    return (
      <div role="tabpanel" aria-label={label} className={cx("flex min-h-0 flex-1 flex-col bg-paper", GROUND_UNDER_HOME_BAR)}>
        {terminal(shownTab.tendy)}
      </div>
    )
  }
  const described = describedOf(shownTab)
  if (described !== null)
    return (
      <div role="tabpanel" aria-label={label} data-described="" className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5">
        {described}
      </div>
    )
  const drawn = boardOf(shownTab)
  if (drawn !== null) {
    const board = tabs.workspace.tree === "hidden" && arranged === "grid" ? withoutTree(drawn) : drawn
    return (
      <div role="tabpanel" aria-label={label} className="flex min-h-0 flex-1 flex-col">
        <Surfacing.Provider value={surfaces}>
          <GardenBoard key={key} board={board} onAct={onAct} seat={seats.get(key) ?? null} onSeat={(seat) => onSeat(key, seat)} arranged={arranged} />
        </Surfacing.Provider>
      </div>
    )
  }
  const gone =
    shownTab.kind === "tendy" && tabs.seen.has(shownTab.tendy) ? (
      <Gone label={label} archived={offers.readArchive} onAct={onAct} />
    ) : (
      <div role="tabpanel" className="flex min-h-0 flex-1 items-center justify-center">
        <EmptyState icon="leaf">{label} has no board yet.</EmptyState>
      </div>
    )
  return shownTab.kind === "tendy" && offers.readArchive ? ended(shownTab.tendy, gone) : gone
}

const tabMenu = (workspace: Workspace, leaf: Leaf, tab: Subject, change: HeldTabs["change"]): readonly MenuEntry[] => {
  const verb = (label: string, icon: IconName, keys: string | null, edit: (held: Workspace) => Workspace, allowed: boolean): MenuEntry => ({
    kind: "verb",
    label,
    icon,
    keys,
    enabled: allowed && edit(workspace) !== workspace,
    onSelect: () => change(edit),
  })
  return [
    verb("Close tab", "x", printedFor("close-tab"), (held) => closedIn(held, leaf.id, tab), true),
    verb("Close others", "close_others", null, (held) => othersClosed(held, leaf.id, tab), true),
    verb("Close to the right", "close_right", null, (held) => rightClosed(held, leaf.id, tab), true),
    verb("Close all", "close_all", null, (held) => allClosed(held, leaf.id), leaf.tabs.length > 1),
  ]
}

const ownWindowFor = (tab: Subject): boolean => tab.kind === "home" || tab.kind === "tendy"

function Pane(props: PaneProps) {
  const { leaf, first, many, focused, held, home, boardOf, onAct, onWindow, onNotice, drag } = props
  const { tabs } = held
  const drawn = boardOf(leaf.active)
  const onScreen = drawn === null ? home : drawn.of
  const change = held.change
  const splitRight = () => {
    const splitting = splitWith(tabs.workspace, leaf.id, "right", { tab: leaf.active, from: null }, roomOf(leaf.id))
    if (splitting.kind === "narrow") return onNotice(NARROW_WORDS)
    change(() => splitting.workspace)
  }
  const offers = useOffered()
  const begin = (event: ReactPointerEvent<HTMLElement>) => {
    const tabElement = (event.target as Element).closest<HTMLElement>("[data-tab-id]")
    if (tabElement === null || (event.target as Element).closest("button") !== null) return
    const tab = leaf.tabs.find((each) => tabKey(each) === tabElement.dataset.tabId)
    if (tab !== undefined) drag.begin(event, { tab, key: tabKey(tab), label: tabs.labelOf(tab), from: leaf.id })
  }
  return (
    <section
      data-pane={leaf.id}
      data-pane-focused={focused ? "" : undefined}
      aria-label={tabs.labelOf(leaf.active)}
      className={cx("relative flex min-h-0 min-w-0 flex-1 flex-col bg-paper", many && focused && "shadow-[inset_0_0_0_1px_var(--color-line-strong)]")}
      onPointerDownCapture={() => {
        if (!focused) change((held) => focusedOn(held, leaf.id))
      }}
    >
      <div data-pane-strip="" className="flex h-10 flex-none items-end gap-2 border-b border-line bg-paper px-[14px]" onPointerDown={begin}>
        <div role="tablist" aria-label="Gardens and Tendies" className="-mb-px flex min-w-0 flex-1 items-end gap-[2px] overflow-x-auto [scrollbar-width:none]">
          {leaf.tabs.map((tab) => (
            <PaneTab
              key={tabKey(tab)}
              tabId={tabKey(tab)}
              label={tabs.labelOf(tab)}
              icon={TAB_ICON[tab.kind]}
              active={tabKey(tab) === tabKey(leaf.active)}
              onSelect={() => change((held) => activated(held, leaf.id, tab))}
              onClose={closable(tabs.workspace, tab) ? () => change((held) => closedIn(held, leaf.id, tab)) : null}
              menu={tabMenu(tabs.workspace, leaf, tab, change)}
            />
          ))}
          {offers.startTendies ? <IconButton name="plus" label="Spawn a Tendy" size={13} box={26} className="mb-[3px]" onClick={() => void onAct({ kind: "spawn", parent: onScreen })} /> : null}
        </div>
        {first ? (
          <button
            type="button"
            onClick={() => void onAct({ kind: "jump", tendy: onScreen })}
            className={cx("mb-[6px] flex h-7 w-[280px] min-w-[120px] flex-shrink cursor-pointer items-center gap-2 rounded-press border border-line px-[10px] text-ui text-muted hover:bg-hover", FOCUS_RING)}
          >
            <Icon name="search" size={13} />
            <span className="min-w-0 flex-1 truncate text-left">Jump to a garden or a Tendy</span>
            <Kbd>{printedFor("palette")}</Kbd>
          </button>
        ) : null}
        <span className="mb-[6px] flex flex-none items-center gap-[2px]">
          <IconButton name="split_right" label="Split right" size={14} box={28} className="" onClick={splitRight} />
          {ownWindowFor(leaf.active) ? <IconButton name="window" label="Open in its own window" size={14} box={28} className="" onClick={() => onWindow(leaf.active, leaf.id)} /> : null}
          {many ? <IconButton name="x" label="Close pane" size={14} box={28} className="" onClick={() => change((held) => paneClosed(held, leaf.id))} /> : null}
          {first ? <IconButton name="settings" label="Settings" size={14} box={28} className="" onClick={() => void onAct({ kind: "open", subject: SETTINGS })} /> : null}
        </span>
      </div>
      <Panel {...props} shownTab={leaf.active} arranged="grid" />
    </section>
  )
}

function Divider({ direction, onDrag, onEven }: { readonly direction: "row" | "column"; readonly onDrag: (delta: number, across: number) => void; readonly onEven: () => void }) {
  const row = direction === "row"
  const [held, setHeld] = useState(false)
  return (
    <div
      role="separator"
      aria-orientation={row ? "vertical" : "horizontal"}
      data-held={held ? "" : undefined}
      className={cx(
        "relative z-[1] flex-none after:absolute after:content-['']",
        row ? "w-px cursor-col-resize after:inset-y-0 after:-left-[3px] after:w-[7px]" : "h-px cursor-row-resize after:inset-x-0 after:-top-[3px] after:h-[7px]",
        held ? "bg-ink" : "bg-line-strong",
      )}
      onDoubleClick={onEven}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const bounds = event.currentTarget.parentElement?.getBoundingClientRect()
        const across = row ? bounds?.width : bounds?.height
        if (across === undefined || across <= 0) return
        const pointer = event.pointerId
        const handle = event.currentTarget
        let last = row ? event.clientX : event.clientY
        handle.setPointerCapture?.(pointer)
        setHeld(true)
        const move = (moved: PointerEvent) => {
          if (moved.pointerId !== pointer) return
          moved.preventDefault()
          const now = row ? moved.clientX : moved.clientY
          onDrag(now - last, across)
          last = now
        }
        const release = () => {
          setHeld(false)
          handle.removeEventListener("lostpointercapture", release)
          window.removeEventListener("pointermove", move)
          window.removeEventListener("pointerup", finish)
          window.removeEventListener("pointercancel", finish)
        }
        const finish = (finished: PointerEvent) => {
          if (finished.pointerId === pointer) release()
        }
        handle.addEventListener("lostpointercapture", release)
        window.addEventListener("pointermove", move, { passive: false })
        window.addEventListener("pointerup", finish)
        window.addEventListener("pointercancel", finish)
      }}
    />
  )
}

type TreeProps = Omit<PaneProps, "leaf" | "first" | "focused"> & { readonly panes: Panes; readonly path: Path; readonly firstId: PaneId; readonly focusId: PaneId }

function PaneTree(props: TreeProps) {
  const { panes, path, firstId, focusId, held } = props
  if (panes.kind === "leaf") return <Pane {...props} leaf={panes} first={panes.id === firstId} focused={panes.id === focusId} />
  const total = panes.children.reduce((sum, child) => sum + child.ratio, 0)
  const floor = panes.direction === "row" ? PANE_MIN_WIDTH : PANE_MIN_HEIGHT
  return (
    <div className={cx("flex min-h-0 min-w-0 flex-1", panes.direction === "row" ? "flex-row" : "flex-col")} data-split={path.join(".")}>
      {panes.children.flatMap((child, index) => [
        <div key={`part-${index}`} className="flex min-h-0 min-w-0 basis-0" style={{ flexGrow: child.ratio }}>
          <PaneTree {...props} panes={child.node} path={[...path, index]} />
        </div>,
        ...(index === panes.children.length - 1
          ? []
          : [
              <Divider
                key={`divider-${index}`}
                direction={panes.direction}
                onDrag={(delta, across) => held.change((workspace) => adjusted(workspace, path, index, (delta / across) * total, Math.min((floor / across) * total, total / panes.children.length)))}
                onEven={() => held.change((workspace) => evened(workspace, path))}
              />,
            ]),
      ])}
    </div>
  )
}

const dropped = (workspace: Workspace, drop: DragDrop): Workspace | "narrow" => {
  const { target, dragged } = drop
  if (target === null) return workspace
  const moving = { tab: dragged.tab, from: dragged.from }
  if (target.kind === "into") {
    const leaf = leaves(workspace.panes).find((each) => each.id === target.pane)
    const before = leaf?.tabs.find((tab) => tabKey(tab) === target.before) ?? null
    return movedInto(workspace, moving, target.pane, before)
  }
  const splitting = splitWith(workspace, target.pane, target.edge, moving, roomOf(target.pane))
  return splitting.kind === "split" ? splitting.workspace : "narrow"
}

const treeRowAt = (target: Element): TendyId | null => {
  const row = target.closest<HTMLElement>("[data-garden]")
  if (row === null || target.closest("button") !== null) return null
  const parsed = TendyId.parse(row.dataset.garden ?? "")
  return parsed.kind === "id" ? parsed.id : null
}

function Bar({ title, back, end }: { readonly title: string; readonly back: (() => void) | null; readonly end: ReactNode }) {
  return (
    <header className="flex h-12 flex-none items-center gap-1 border-b border-line bg-paper px-1">
      {back === null ? <span className="w-3 flex-none" /> : <BackPress onBack={back} />}
      <h1 className="m-0 min-w-0 flex-1 truncate text-pane-title font-semibold text-ink">{title}</h1>
      {end}
    </header>
  )
}

const settingsPress = (onAct: Acts): ReactNode => <IconButton name="settings" label="Settings" size={16} box={TOUCHED} className="" onClick={() => void onAct({ kind: "open", subject: SETTINGS })} />

export const SAFE_EDGES = `pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] ${SAFE_BOTTOM} pl-[env(safe-area-inset-left)]`

type Seated = { readonly seats: ReadonlyMap<string, Seat>; readonly onSeat: (key: string, seat: Seat) => void }

function OnePane(props: ShellProps & Seated & { readonly shown: Subject; readonly back: boolean }) {
  const { held, onAct, shown, back } = props
  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col bg-paper text-ink" data-layout="one">
      <Bar title={held.tabs.labelOf(shown)} back={back ? () => held.change(backHome) : null} end={back ? null : settingsPress(onAct)} />
      <Panel {...props} shownTab={shown} arranged="list" />
    </div>
  )
}

function Beside(props: ShellProps & Seated & { readonly shown: Subject | null }) {
  const { held, onAct, shown } = props
  return (
    <div className="flex h-full min-h-0 flex-1 bg-paper text-ink" data-layout="beside">
      <div className="relative flex w-[380px] flex-none flex-col border-r border-line">
        <Bar title={held.tabs.labelOf(HOME)} back={null} end={settingsPress(onAct)} />
        <Panel {...props} shownTab={HOME} arranged="list" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        {shown === null ? (
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <EmptyState icon="leaf">Open a Tendy from the list.</EmptyState>
          </div>
        ) : (
          <>
            <Bar title={held.tabs.labelOf(shown)} back={null} end={null} />
            <Panel {...props} shownTab={shown} arranged="list" />
          </>
        )}
      </div>
    </div>
  )
}

export function GardenShell(props: ShellProps) {
  const { held, onWindow, onNotice } = props
  const { workspace } = held.tabs
  const root = useRef<HTMLDivElement | null>(null)
  const [seats, setSeats] = useState<ReadonlyMap<string, Seat>>(new Map())
  const focusedTab = focusedLeaf(workspace).active
  const [last, setLast] = useState<TendyId | null>(held.left)
  if (focusedTab.kind === "tendy" && focusedTab.tendy !== last) setLast(focusedTab.tendy)
  const lastIn = leaves(workspace.panes).some((leaf) => leaf.tabs.some((tab) => tab.kind === "tendy" && tab.tendy === last)) ? last : null
  const drag = usePaneDrag(root, (drop) => {
    if (drop.outside) {
      if (drop.dragged.from !== null) onWindow(drop.dragged.tab, drop.dragged.from)
      return
    }
    const next = dropped(workspace, drop)
    if (next === "narrow") return onNotice(NARROW_WORDS)
    held.change(() => next)
  })
  const rowDown = useRef((_event: PointerEvent) => {})
  rowDown.current = (event) => {
    const tendy = event.target instanceof Element && root.current !== null ? treeRowAt(event.target) : null
    if (tendy !== null) drag.begin(event, { tab: { kind: "tendy", tendy }, key: tabKey({ kind: "tendy", tendy }), label: held.tabs.labelOf({ kind: "tendy", tendy }), from: null })
  }
  const swallows = useRef<() => boolean>(() => false)
  swallows.current = drag.swallowsClick
  useEffect(() => {
    const down = (event: PointerEvent) => rowDown.current(event)
    const click = (event: MouseEvent) => {
      if (!swallows.current()) return
      event.preventDefault()
      event.stopPropagation()
    }
    document.addEventListener("pointerdown", down, true)
    document.addEventListener("click", click, true)
    return () => {
      document.removeEventListener("pointerdown", down, true)
      document.removeEventListener("click", click, true)
    }
  }, [])
  const all = leaves(workspace.panes)
  const wash = drag.target === null ? null : washRectOf(drag.target)
  const shown = shownIn(workspace, props.layout)
  const seated = { seats, onSeat: (key: string, seat: Seat) => setSeats(new Map([...seats, [key, seat]])) }
  if (shown.kind === "one")
    return (
      <ListingKept current={lastIn}>
        <OnePane {...props} {...seated} shown={shown.shown} back={shown.back} />
      </ListingKept>
    )
  if (shown.kind === "beside")
    return (
      <ListingKept current={lastIn}>
        <Beside {...props} {...seated} shown={shown.shown} />
      </ListingKept>
    )
  return (
    <div
      ref={root}
      className="relative flex h-full min-h-0 flex-1 flex-col bg-paper text-ink"
    >
      <ListingKept current={lastIn}>
        <PaneTree {...props} {...seated} panes={workspace.panes} path={[]} firstId={all[0]!.id} focusId={focusedLeaf(workspace).id} many={all.length > 1} drag={drag} />
      </ListingKept>
      {wash === null || drag.target === null ? null : (
        <div
          data-drop-target={drag.target.kind === "edge" ? drag.target.edge : "into"}
          className="pointer-events-none fixed z-[var(--z-drag)] flex items-start justify-center rounded-pane border border-line-strong bg-selection p-3"
          style={{ left: wash.left, top: wash.top, width: wash.width, height: wash.height }}
        >
          <span className="rounded-press bg-card px-2 py-[3px] text-meta font-medium text-ink shadow-pop">{dropWords(drag.target)}</span>
        </div>
      )}
      {drag.ghost === null ? null : (
        <div data-drag-ghost="" className="pointer-events-none fixed z-[var(--z-drag)] flex items-center gap-[6px] rounded-press border border-line-strong bg-card px-2 py-1 text-ui text-ink shadow-pop" style={{ left: drag.ghost.at.x + 12, top: drag.ghost.at.y - 40 }}>
          <Icon name="users" size={13} />
          {drag.ghost.label}
        </div>
      )}
    </div>
  )
}

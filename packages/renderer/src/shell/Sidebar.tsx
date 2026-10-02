/**
 * The sidebar (h2; gen_s2.py sidebar) — 244px, paper-deep: wordmark +
 * collapse, Jump to… (⌘K), Home, one section per station with its
 * rows, '+ N more', the foot (archive · settings · machines). Collapsed
 * (⌘B, or a session pane on a compact screen) it is the 84px icon rail
 * (page 5 G18-A). ONE component for every screen (h7, ledger 178): on the
 * tablet's portrait it slides over the one pane (T3); on the phone it IS
 * the Home screen (M2) — 44px rows with chevrons, the bar's archive and
 * settings, the search as a field. Presentational over `sidebar-model.ts`;
 * every press is the shell's.
 */

import { Fragment, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react"

import {
  cx,
  CarryGhost,
  DropLine,
  EmptyState,
  FOCUS_RING,
  Icon,
  IconButton,
  Loader,
  Press,
  SidebarRow,
  SidebarSection,
  StateDot,
  useCarry,
} from "../../../kit/src/index"
import type { TendBoardStation } from "../../../protocol/src/client"
import { FRAME_WORD, frameBusy } from "./StationPage"
import { Opening } from "./Opening"
import type { SidebarRowModel, SidebarSectionModel } from "./sidebar-model"
import { RAIL_WIDTH } from "./window-chrome"

export type SidebarHandlers = {
  readonly onCollapse: () => void
  readonly onJump: () => void
  readonly onHome: () => void
  readonly onArchive: () => void
  readonly onSettings: () => void
  readonly onMachines: () => void
  /** The phone's Home with no station at all (TDA-04): its one press is
   *  New station… (CB-01) — Settings › Stations, where installing the
   *  shipped builder is offered; the press adds nothing itself. */
  readonly onAddStation: () => void
  readonly onRow: (row: SidebarRowModel, event: MouseEvent<HTMLElement>) => void
  readonly onRowMenu: (row: SidebarRowModel, event: MouseEvent<HTMLElement>) => void
  readonly onRowPointerDown: (row: SidebarRowModel, event: PointerEvent<HTMLElement>) => void
  /** Held under a finger: the same menu the right-click opens (h7). */
  readonly onRowLongPress: (row: SidebarRowModel, event: PointerEvent<HTMLElement>) => void
  readonly onToggleSection: (stationId: string) => void
  readonly onExpandSection: (stationId: string, expanded: boolean) => void
  readonly onAdd: (stationId: string) => void
  readonly onOpenPage: (stationId: string) => void
  readonly onSectionMore: (stationId: string, anchor: HTMLElement) => void
  readonly onSectionMenu: (stationId: string, event: MouseEvent<HTMLElement>) => void
  readonly onRetryFrame: (stationId: string) => void
}

/**
 * A station's own group inside its section (folders, decided): quieter than
 * the section above it and aligned with the rows under it, so the column
 * reads section › group › row. The shell draws the words the station
 * published and reads nothing else out of them.
 */
function GroupHeader({ label, count, phone }: { readonly label: string; readonly count: number; readonly phone: boolean }) {
  return (
    <div
      data-sidebar-group-header={label}
      className={cx(
        "flex items-center gap-[6px] text-faint",
        phone ? "h-9 px-4 pt-[6px] text-[12px] font-semibold uppercase tracking-[0.04em]" : "mt-[2px] h-6 pl-[22px] pr-2 text-meta",
      )}
    >
      <span className="min-w-0 flex-1 truncate text-muted">{label}</span>
      <span className="font-mono text-[10.5px] font-normal">{count}</span>
    </div>
  )
}

/** h8: provisioning / reconnecting / unreachable print as ONE row under
 *  the section header — spinner or red dot · word · Retry. */
function FrameRow({
  frame,
  phone,
  onRetry,
}: {
  readonly frame: NonNullable<TendBoardStation["frame"]>
  readonly phone?: boolean
  readonly onRetry: () => void
}) {
  const busy = frameBusy(frame.kind)
  return (
    <div
      className={cx("flex items-center gap-2 rounded-press text-muted", phone ? "h-11 pl-7 pr-4 text-[15px]" : "h-7 pl-[26px] pr-2 text-ui")}
      title={frame.detail}
      role="status"
    >
      {/* The S leaf in the wind while busy, in the word's amber (Loaders
          rows 05/16, the LoaderMotion in-station card: a 20px box in the
          28px row); the red dot when lost. */}
      {busy ? (
        <span aria-hidden="true" className="inline-flex flex-none text-amber" data-busy="">
          <Loader size="sm" quiet />
        </span>
      ) : (
        <StateDot state="broken" size={6} />
      )}
      <span className="flex-1 truncate">{FRAME_WORD[frame.kind] ?? frame.kind}</span>
      {busy ? null : (
        <Press kind="ghost" size={phone ? "touch" : "sm"} onClick={onRetry}>
          Retry
        </Press>
      )}
    </div>
  )
}

/** The strip the window's traffic lights ride (ledger 128): the drag
 *  region, nothing drawn in it. */
function WindowInset({ height }: { readonly height: number }) {
  return height === 0 ? null : <div className="flex-none" style={{ height }} data-tauri-drag-region="" data-window-inset="" />
}

export const SIDEBAR_WIDTH = 244
/** The column is one list, so its stations stand in one zone. */
const STATION_ZONE = "stations"
/** How far the hand may take the edge before the sidebar folds to the rail
 *  (the sheet's own rule: drag to the edge and the column goes away). */
export const SIDEBAR_MIN = 180
export const SIDEBAR_MAX = 420
/** ← → step; with Shift they step further (the sheet divider's grammar). */
const WIDTH_STEP = 8
const WIDTH_LEAP = 32

/**
 * The sidebar's own edge (folders, decided): the divider the sheet already
 * has, at the column's right. Drag it, double-click to come back to 244,
 * ← → to step, End to fold to the rail — and the width is this person's,
 * kept beside the column widths and never on the wire.
 */
function SidebarEdge({
  width,
  onWidth,
  onFold,
  touch,
}: {
  readonly width: number
  readonly onWidth: (width: number) => void
  readonly onFold: () => void
  readonly touch: boolean
}) {
  const held = useRef<{ readonly start: number; readonly width: number } | null>(null)
  const settle = (next: number) => {
    if (next < SIDEBAR_MIN) {
      onFold()
      return
    }
    onWidth(Math.min(SIDEBAR_MAX, next))
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Sidebar divider"
      aria-valuenow={width}
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      title="Drag to the edge for the rail · Double-click to reset"
      tabIndex={0}
      data-sidebar-divider=""
      className={cx(
        /* The bar is thin; its hit zone is not — 44px of it on a finger
           (DK-06), which is what makes this usable on the iPad. */
        "relative z-[2] flex-none cursor-col-resize touch-none bg-transparent after:absolute after:inset-y-0",
        touch ? "w-2 after:-inset-x-5" : "w-1 after:-inset-x-2",
        "hover:bg-line-strong",
        FOCUS_RING,
      )}
      onDoubleClick={() => onWidth(SIDEBAR_WIDTH)}
      onKeyDown={(event) => {
        if (event.key === "End") {
          event.preventDefault()
          onFold()
          return
        }
        if (event.key === "Home" || event.key === "Enter") {
          event.preventDefault()
          onWidth(SIDEBAR_WIDTH)
          return
        }
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
        event.preventDefault()
        const step = event.shiftKey ? WIDTH_LEAP : WIDTH_STEP
        settle(width + (event.key === "ArrowRight" ? step : -step))
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        held.current = { start: event.clientX, width }
        event.currentTarget.setPointerCapture?.(event.pointerId)
      }}
      onPointerMove={(event) => {
        const hand = held.current
        if (hand === null) return
        const next = hand.width + (event.clientX - hand.start)
        /* The fold only happens on release: dragging past the floor keeps
           the column at its floor and says so by not following. */
        onWidth(Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, next)))
      }}
      onPointerUp={(event) => {
        const hand = held.current
        held.current = null
        if (hand === null) return
        settle(hand.width + (event.clientX - hand.start))
      }}
      onPointerCancel={() => {
        held.current = null
      }}
      onLostPointerCapture={() => {
        held.current = null
      }}
    />
  )
}

export function Sidebar({
  sections,
  activeTab,
  machines,
  openMenu,
  inset = 0,
  railWidth = RAIL_WIDTH,
  folded: rail = false,
  phone = false,
  slideOver = false,
  peeking = false,
  opening = false,
  width,
  touch = false,
  onWidth,
  onSortStations,
  handlers: h,
}: {
  readonly sections: readonly SidebarSectionModel[]
  readonly activeTab: string | null
  readonly machines: number
  /** The top inset the window's traffic lights ride, px (0 = none). */
  readonly inset?: number
  /** The folded rail's width, px (window-chrome.ts). */
  readonly railWidth?: number
  /** The section whose ⋯ is open. */
  readonly openMenu: string | null
  /** Folded to the 84px icon rail (⌘B, G18-A). ONE element in both states:
   *  the width animates (motion-safe, 160ms) and the icon column stays at
   *  x 42, so only the labels go (ledger 175). */
  readonly folded?: boolean
  /** The phone: the sidebar as the Home SCREEN (page 3 M2). */
  readonly phone?: boolean
  /** The tablet's portrait: the sidebar slid over the one pane (T3). */
  readonly slideOver?: boolean
  /** Folded, with the pointer resting on the rail (`rail-peek.ts`): the
   *  rail keeps its place in the row and the full column is drawn over
   *  it, so the stage never moves for a look at a name. */
  readonly peeking?: boolean
  /** The phone's Home while the daemon connects: the wait under the bar. */
  readonly opening?: boolean
  /** The width this person pinned the column to; absent is the drawn 244. */
  readonly width?: number
  /** Touch sizing for the edge's hit zone (DK-06, the iPad). */
  readonly touch?: boolean
  /** Where the hand left the edge. Absent = no edge is drawn (the phone's
   *  Home, a slide-over drawer: neither is a column beside anything). */
  readonly onWidth?: (width: number) => void
  /** Where the hand left the stations: the station ids in their new
   *  order. Absent = a column whose stations cannot be sorted (the
   *  phone's Home, which is stack navigation and not a column). */
  readonly onSortStations?: (stationIds: readonly string[]) => void
  readonly handlers: SidebarHandlers
}) {
  /* The column's own width, bounded: a document written by an older build
     (or by hand) never draws a column nobody can use. */
  const standing = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, width ?? SIDEBAR_WIDTH))
  /* Parents folded by hand (h2: a session with children folds them). */
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const toggleFold = (tab: string) =>
    setFolded((held) => {
      const next = new Set(held)
      if (next.has(tab)) next.delete(tab)
      else next.add(tab)
      return next
    })
  /* A peek is the rail's own thing (`rail-peek.ts`): folded, with the
     pointer resting on the rail, the full column is drawn fixed over the
     rail that keeps its place in the row. */
  const peeks = rail && peeking
  /* The stations stand in one zone, in the order they are drawn. A column
     whose hand may sort them is the desktop's and the slide-over's — the
     phone's Home is stack navigation, and the rail maps the same sections.
     A peek is a look and not a workbench: it goes back the moment the hand
     leaves the column, which is exactly what carrying a station out of it
     would do, so it draws no handles. */
  const sortable = onSortStations !== undefined && !phone && !rail
  const carry = useCarry({
    zones: [{ zone: STATION_ZONE, label: "Stations", keys: sections.map((section) => section.stationId) }],
    enabled: sortable,
    onDrop: ({ key, before }) => {
      if (onSortStations === undefined) return
      const rest = sections.map((section) => section.stationId).filter((stationId) => stationId !== key)
      const at = before === null ? rest.length : rest.indexOf(before)
      onSortStations([...rest.slice(0, at), key, ...rest.slice(at)])
    },
  })
  /* Every depth uses the same row affordances and independent fold state. */
  const rowOf = (row: SidebarRowModel, child?: boolean) => (
    <SidebarRow
      key={row.tab}
      name={row.name}
      subtitle={row.subtitle}
      state={row.state}
      selected={row.tab === activeTab}
      child={child}
      phone={phone}
      age={row.age}
      title={row.title}
      glyph={row.glyph}
      folds={row.children !== undefined}
      folded={folded.has(row.tab)}
      onFold={() => toggleFold(row.tab)}
      onOpen={(event) => h.onRow(row, event)}
      onContextMenu={(event) => h.onRowMenu(row, event)}
      onPointerDown={(event) => h.onRowPointerDown(row, event)}
      onLongPress={(event) => h.onRowLongPress(row, event)}
    />
  )
  const branchOf = (row: SidebarRowModel, depth = 0): ReactNode => (
    <div key={row.tab} data-sidebar-depth={depth} className={depth > 1 ? "ml-3" : undefined}>
      {rowOf(row, depth > 0)}
      {folded.has(row.tab) ? null : row.children?.map(child => branchOf(child, depth + 1))}
    </div>
  )
  const rows = (
    <div
      className={cx("min-h-0 flex-1 overflow-y-auto", phone && "pb-[env(safe-area-inset-bottom)]")}
      {...(sortable ? carry.zoneProps(STATION_ZONE) : {})}
    >
      {sections.map((section) => {
        const props = sortable ? carry.rowProps(STATION_ZONE, section.stationId) : null
        return (
          <Fragment key={section.stationId}>
            {props?.insertBefore === true ? <DropLine /> : null}
            <div
              className={cx(phone ? "" : "mt-[6px]", props?.lifted === true && "opacity-40")}
              data-sidebar-section={section.stationId}
              {...(props === null
                ? {}
                : { onPointerEnter: props.onPointerEnter, onPointerMove: props.onPointerMove, "data-carry-key": props["data-carry-key"] })}
            >
              <SidebarSection
                label={section.title}
                icon={section.icon}
                count={section.count}
                needsYou={section.needsYou}
                machine={section.machine}
                open={section.open}
                add={section.add}
                pending={section.pending}
                {...(section.cue === undefined ? {} : { cue: section.cue })}
                {...(sortable ? { grip: carry.grip(STATION_ZONE, section.stationId, section.title) } : {})}
                menuOpen={openMenu === section.stationId}
                phone={phone}
                onToggle={() => h.onToggleSection(section.stationId)}
                onAdd={() => h.onAdd(section.stationId)}
                onOpen={() => h.onOpenPage(section.stationId)}
                onMore={(anchor) => h.onSectionMore(section.stationId, anchor)}
                onContextMenu={(event) => h.onSectionMenu(section.stationId, event)}
              />
              {section.frame === null ? null : (
                <FrameRow frame={section.frame} phone={phone} onRetry={() => h.onRetryFrame(section.stationId)} />
              )}
              {section.open
                ? section.groups === undefined
                  ? section.rows.map(row => branchOf(row))
                  : section.groups.map((group) => (
                      <div key={group.id} data-sidebar-group={group.id}>
                        {group.label.length === 0 ? null : <GroupHeader label={group.label} count={group.rows.length} phone={phone} />}
                        {group.rows.map(row => branchOf(row))}
                      </div>
                    ))
                : null}
              {section.open && (section.hidden > 0 || section.expanded) ? (
                <button
                  type="button"
                  className={cx(
                    "block cursor-pointer rounded-chip border-0 bg-transparent text-left text-faint hover:text-muted",
                    phone ? "pb-1 pl-11 text-[13px]" : "pl-[26px] pt-[2px] text-meta",
                    FOCUS_RING,
                  )}
                  onClick={() => h.onExpandSection(section.stationId, !section.expanded)}
                >
                  {section.expanded ? "show less" : `+ ${section.hidden} more`}
                </button>
              ) : null}
            </div>
          </Fragment>
        )
      })}
      {sortable && carry.insertAtEnd(STATION_ZONE) ? <DropLine /> : null}
    </div>
  )
  const column = (
    <aside
      aria-label="Sidebar"
      data-slide-over={slideOver ? "" : undefined}
      data-peek={peeks ? "" : undefined}
      className={cx(
        "flex flex-none flex-col overflow-hidden border-r border-line bg-paper-deep px-2 pb-2 transition-[width] duration-[160ms] ease-out motion-reduce:transition-none",
        slideOver && "fixed bottom-0 left-0 top-[max(env(safe-area-inset-top),var(--system-inset-top,0px))] z-[var(--z-menu)] shadow-pop",
        rail && "h-full",
      )}
      style={{ width: standing }}
    >
      <WindowInset height={inset} />
      <div className="flex h-11 flex-none items-center gap-2 pl-[10px] pr-1" data-tauri-drag-region="">
        {/* The mark is Home's door (rulings 4, G14 A + G19-C): the leaf and
            the wordmark; no search row, no Home row — ⌘K is the overlay. */}
        <button
          type="button"
          aria-label="Home"
          title="Home"
          className={cx("inline-flex cursor-pointer items-center gap-2 rounded-press border-0 bg-transparent p-0 text-ink hover:bg-hover", FOCUS_RING)}
          onClick={h.onHome}
        >
          <Icon name="leaf" size={18} />
          <span className="font-hand text-wordmark font-semibold leading-none">Tend</span>
        </button>
        <span className="flex-1" />
        <IconButton name="panel_left" label="Collapse" size={15} onClick={h.onCollapse} />
      </div>
      {rows}
      <div className="mt-auto flex flex-none items-center gap-1 border-t border-line px-1 pt-[6px]">
        <IconButton name="archive" label="Archive" size={15} onClick={h.onArchive} />
        <IconButton name="settings" label="Settings" size={15} onClick={h.onSettings} />
        <span className="flex-1" />
        <button
          type="button"
          className={cx(
            "inline-flex cursor-pointer items-center gap-[6px] rounded-chip border-0 bg-transparent px-[6px] font-mono text-[10.5px] text-faint hover:bg-hover",
            FOCUS_RING,
          )}
          onClick={h.onMachines}
        >
          <StateDot state="settled" size={6} />
          {machines} {machines === 1 ? "machine" : "machines"}
        </button>
      </div>
    </aside>
  )
  if (rail) {
    return (
      <>
        <aside
          aria-label="Sidebar"
          data-rail=""
          className="flex flex-none flex-col items-center overflow-hidden border-r border-line bg-paper-deep pb-2 transition-[width] duration-[160ms] ease-out motion-reduce:transition-none"
          style={{ width: railWidth }}
        >
          <RailBody sections={sections} activeTab={activeTab} inset={inset} handlers={h} />
        </aside>
        <div
          data-peek-shell=""
          aria-hidden={!peeking}
          inert={!peeking}
          className="fixed bottom-0 left-0 top-[max(env(safe-area-inset-top),var(--system-inset-top,0px))] z-[var(--z-menu)] overflow-hidden shadow-pop transition-[width,visibility] duration-[160ms] ease-out motion-reduce:transition-none"
          style={{
            width: peeking ? standing : railWidth,
            visibility: peeking ? "visible" : "hidden",
            transitionDelay: peeking ? "0s, 0s" : "0s, 160ms",
            pointerEvents: peeking ? "auto" : "none",
          }}
        >
          {column}
        </div>
      </>
    )
  }
  if (phone) {
    /* Home on the phone (page 3 M2): the bar (wordmark · archive · settings),
       the sections as the sidebar lists them — 44px rows, chevrons, children folded under. */
    return (
      <section aria-label="Home" data-phone-home="" className="flex h-full min-h-0 min-w-0 flex-1 basis-0 flex-col bg-paper">
        <div className="flex h-[calc(48px+env(safe-area-inset-top))] flex-none items-center gap-1 border-b border-line pl-1 pr-2 pt-[env(safe-area-inset-top)]">
          <button type="button" aria-label="Home" className={cx("inline-flex cursor-pointer items-center gap-[6px] border-0 bg-transparent pl-3 text-ink", FOCUS_RING)} onClick={h.onHome}>
            <Icon name="leaf" size={20} />
            <span className="font-hand text-wordmark font-semibold leading-none">Tend</span>
          </button>
          <span className="flex-1" />
          {/* The bar's search press opens the Home page (rulings 4). */}
          <IconButton name="search" label="Jump to…" size={20} box={44} className="rounded-card" onClick={h.onJump} />
          <IconButton name="archive" label="Archive" size={20} box={44} className="rounded-card" onClick={h.onArchive} />
          <IconButton name="settings" label="Settings" size={20} box={44} className="rounded-card" onClick={h.onSettings} />
        </div>
        {opening ? (
          <Opening phone />
        ) : sections.length === 0 ? (
        /* No station at all (TDA-04): the same empty voice as the desktop's
            resting stage; a populated Home is the sections, untouched. */
          <div data-phone-home-empty="">
            <EmptyState
              icon="leaf"
              verb={
                <Press kind="primary" size="touch" icon="plus" onClick={h.onAddStation}>
                  New station…
                </Press>
              }
            >
              No stations yet
            </EmptyState>
          </div>
        ) : (
          rows
        )}
      </section>
    )
  }
  /* What the hand is holding, read once for the ghost's label. */
  const carried = carry.carried
  const carriedSection = carried === null ? undefined : sections.find((section) => section.stationId === carried.key)
  return (
    <>
      {column}
      {onWidth === undefined ? null : (
        <SidebarEdge width={standing} touch={touch} onWidth={onWidth} onFold={h.onCollapse} />
      )}
      {carriedSection === undefined ? null : (
        <CarryGhost at={carry.at}>{carriedSection.title}</CarryGhost>
      )}
      <span aria-live="polite" className="sr-only">{carry.announcement}</span>
    </>
  )
}

/** The rail (⌘B; page 5 G18-A): the leaf alone at the top under the lights'
 *  inset, then 40px cells centred in the 84px column — one per station,
 *  settings and expand — so every icon
 *  sits on the open sidebar's column, x 42. */
function RailBody({
  sections,
  activeTab,
  inset = 0,
  handlers: h,
}: {
  readonly sections: readonly SidebarSectionModel[]
  readonly activeTab: string | null
  readonly inset?: number
  readonly handlers: Pick<SidebarHandlers, "onCollapse" | "onJump" | "onHome" | "onSettings" | "onOpenPage">
}) {
  const cell = (name: Parameters<typeof IconButton>[0]["name"], label: string, onClick: () => void, active = false, size = 18) => (
    <IconButton name={name} label={label} size={size} box={40} active={active} onClick={onClick} />
  )
  return (
    <>
      <WindowInset height={inset} />
      {/* The leaf alone is the mark in the rail (G14 A) and Home's door. */}
      <span className="mt-1 inline-flex" data-tauri-drag-region="">
        <IconButton name="leaf" label="Home" size={20} box={40} className="!h-7 text-ink" onClick={h.onHome} />
      </span>
      <div className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-hidden pt-1">
        {sections.map((section) => (
          <span key={section.stationId} data-sidebar-section={section.stationId}>
            {cell(section.icon, section.title, () => h.onOpenPage(section.stationId), activeTab === section.stationId)}
          </span>
        ))}
      </div>
      <div className="mt-auto flex flex-none flex-col items-center gap-1 pt-1">
        {cell("settings", "Settings", h.onSettings, false, 16)}
        {cell("panel_left", "Expand", h.onCollapse, false, 16)}
      </div>
    </>
  )
}

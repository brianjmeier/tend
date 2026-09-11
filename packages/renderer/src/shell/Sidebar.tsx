/**
 * The sidebar (h2; gen_s2.py sidebar) — 244px, paper-deep: wordmark +
 * collapse, Jump to… (⌘K), Inbox · Home, one section per context with its
 * rows, '+ N more', the foot (archive · settings · machines). Collapsed
 * (⌘B, or a session pane on a compact screen) it is the 84px icon rail
 * (page 5 G18-A). ONE component for every screen (h7, ledger 178): on the
 * tablet's portrait it slides over the one pane (T3); on the phone it IS
 * the Home screen (M2) — 44px rows with chevrons, the bar's archive and
 * settings, the search as a field. Presentational over `sidebar-model.ts`;
 * every press is the shell's.
 */

import { useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react"

import {
  Chip,
  cx,
  EmptyState,
  FOCUS_RING,
  Icon,
  IconButton,
  Loader,
  Press,
  SidebarRow,
  SidebarSection,
  StateDot,
} from "../../../kit/src/index"
import type { TendBoardContext } from "../../../protocol/src/client"
import { FRAME_WORD, frameBusy } from "./ContextPage"
import { Opening } from "./Opening"
import type { SidebarRowModel, SidebarSectionModel } from "./sidebar-model"
import { RAIL_WIDTH } from "./window-chrome"

export type SidebarHandlers = {
  readonly onCollapse: () => void
  readonly onJump: () => void
  readonly onInbox: () => void
  readonly onHome: () => void
  readonly onArchive: () => void
  readonly onSettings: () => void
  readonly onMachines: () => void
  /** The phone's Home with no context at all (TDA-04): its one press is
   *  New context… (CB-01) — Settings › Contexts, where installing the
   *  shipped builder is offered; the press adds nothing itself. */
  readonly onAddContext: () => void
  readonly onRow: (row: SidebarRowModel, event: MouseEvent<HTMLElement>) => void
  readonly onRowMenu: (row: SidebarRowModel, event: MouseEvent<HTMLElement>) => void
  readonly onRowPointerDown: (row: SidebarRowModel, event: PointerEvent<HTMLElement>) => void
  /** Held under a finger: the same menu the right-click opens (h7). */
  readonly onRowLongPress: (row: SidebarRowModel, event: PointerEvent<HTMLElement>) => void
  readonly onToggleSection: (contextId: string) => void
  readonly onExpandSection: (contextId: string, expanded: boolean) => void
  readonly onAdd: (contextId: string) => void
  readonly onOpenPage: (contextId: string) => void
  readonly onSectionMore: (contextId: string, anchor: HTMLElement) => void
  readonly onSectionMenu: (contextId: string, event: MouseEvent<HTMLElement>) => void
  readonly onRetryFrame: (contextId: string) => void
}

/**
 * A context's own group inside its section (folders, decided): quieter than
 * the section above it and aligned with the rows under it, so the column
 * reads section › group › row. The shell draws the words the context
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
  readonly frame: NonNullable<TendBoardContext["frame"]>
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
          rows 05/16, the LoaderMotion in-context card: a 20px box in the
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

function NavRow({
  icon,
  label,
  chip,
  onPress,
  bold,
  phone,
}: {
  readonly icon: "inbox" | "map"
  readonly label: string
  readonly chip?: number
  readonly onPress: () => void
  readonly bold?: boolean
  readonly phone?: boolean
}) {
  return (
    <button
      type="button"
      className={cx(
        "flex w-full cursor-pointer items-center rounded-press border-0 bg-transparent text-left text-ink hover:bg-hover",
        phone ? "h-11 gap-[10px] rounded-none px-4 text-[15px]" : "h-7 gap-2 px-[10px] text-ui",
        bold && "font-semibold",
        FOCUS_RING,
      )}
      onClick={onPress}
    >
      <span className="text-muted">
        <Icon name={icon} size={phone ? 18 : 14} />
      </span>
      <span className="flex-1">{label}</span>
      {chip === undefined || chip === 0 ? null : <Chip tone="accent">{chip}</Chip>}
      {phone ? (
        <span className="text-faint">
          <Icon name="chevron_r" size={14} />
        </span>
      ) : null}
    </button>
  )
}

/** The strip the window's traffic lights ride (ledger 128): the drag
 *  region, nothing drawn in it. */
function WindowInset({ height }: { readonly height: number }) {
  return height === 0 ? null : <div className="flex-none" style={{ height }} data-tauri-drag-region="" data-window-inset="" />
}

export const SIDEBAR_WIDTH = 244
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
  inbox,
  activeTab,
  machines,
  openMenu,
  inset = 0,
  railWidth = RAIL_WIDTH,
  folded: rail = false,
  phone = false,
  slideOver = false,
  opening = false,
  width,
  touch = false,
  onWidth,
  handlers: h,
}: {
  readonly sections: readonly SidebarSectionModel[]
  /** Unread, all kinds; undefined until the feed exists (slice 3). */
  readonly inbox?: number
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
  /** The phone's Home while the daemon connects: the wait under the bar. */
  readonly opening?: boolean
  /** The width this person pinned the column to; absent is the drawn 244. */
  readonly width?: number
  /** Touch sizing for the edge's hit zone (DK-06, the iPad). */
  readonly touch?: boolean
  /** Where the hand left the edge. Absent = no edge is drawn (the phone's
   *  Home, a slide-over drawer: neither is a column beside anything). */
  readonly onWidth?: (width: number) => void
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
  if (rail) {
    return (
      <aside
        aria-label="Sidebar"
        data-rail=""
        className="flex flex-none flex-col items-center overflow-hidden border-r border-line bg-paper-deep pb-2 transition-[width] duration-[160ms] ease-out motion-reduce:transition-none"
        style={{ width: railWidth }}
      >
        <RailBody sections={sections} inbox={inbox} activeTab={activeTab} inset={inset} handlers={h} />
      </aside>
    )
  }
  /* Every depth uses the same row affordances and independent fold state. */
  const rowOf = (row: SidebarRowModel, child?: boolean) => (
    <SidebarRow
      key={row.tab}
      name={row.name}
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
    <div className={cx("min-h-0 flex-1 overflow-y-auto", phone && "pb-[env(safe-area-inset-bottom)]")}>
      {sections.map((section) => (
        <div key={section.contextId} className={phone ? "" : "mt-[6px]"} data-sidebar-section={section.contextId}>
          <SidebarSection
            label={section.title}
            icon={section.icon}
            count={section.count}
            machine={section.machine}
            open={section.open}
            add={section.add}
            pending={section.pending}
            {...(section.cue === undefined ? {} : { cue: section.cue })}
            menuOpen={openMenu === section.contextId}
            phone={phone}
            onToggle={() => h.onToggleSection(section.contextId)}
            onAdd={() => h.onAdd(section.contextId)}
            onOpen={() => h.onOpenPage(section.contextId)}
            onMore={(anchor) => h.onSectionMore(section.contextId, anchor)}
            onContextMenu={(event) => h.onSectionMenu(section.contextId, event)}
          />
          {section.frame === null ? null : (
            <FrameRow frame={section.frame} phone={phone} onRetry={() => h.onRetryFrame(section.contextId)} />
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
              onClick={() => h.onExpandSection(section.contextId, !section.expanded)}
            >
              {section.expanded ? "show less" : `+ ${section.hidden} more`}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  )
  if (phone) {
    /* Home on the phone (page 3 M2): the bar (wordmark · archive · settings),
       the search as a field, the Inbox row, then the sections as the
       sidebar lists them — 44px rows, chevrons, children folded under. */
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
        <div className="flex-none pt-[6px]">
          <NavRow icon="inbox" label="Inbox" chip={inbox} onPress={h.onInbox} phone />
        </div>
        {/* The first connect (Loaders row 02, TDA-26): the bar and the Inbox
            row stand, and the M leaf with 'Opening Tend…' waits under them —
            never an empty Home, never a second bar. */}
        {opening ? (
          <Opening phone />
        ) : sections.length === 0 ? (
        /* No context at all (TDA-04): the same empty voice as the desktop's
            resting stage; a populated Home is the sections, untouched. */
          <div data-phone-home-empty="">
            <EmptyState
              icon="leaf"
              verb={
                <Press kind="primary" size="touch" icon="plus" onClick={h.onAddContext}>
                  New context…
                </Press>
              }
            >
              No contexts yet
            </EmptyState>
          </div>
        ) : (
          rows
        )}
      </section>
    )
  }
  return (
    <>
    <aside
      aria-label="Sidebar"
      data-slide-over={slideOver ? "" : undefined}
      className={cx(
        "flex flex-none flex-col overflow-hidden border-r border-line bg-paper-deep px-2 pb-2 transition-[width] duration-[160ms] ease-out motion-reduce:transition-none",
        slideOver && "fixed bottom-0 left-0 top-[env(safe-area-inset-top)] z-[var(--z-menu)] shadow-pop",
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
      <NavRow icon="inbox" label="Inbox" chip={inbox} onPress={h.onInbox} bold={activeTab === "p:inbox"} />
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
      {onWidth === undefined ? null : (
        <SidebarEdge width={standing} touch={touch} onWidth={onWidth} onFold={h.onCollapse} />
      )}
    </>
  )
}

/** The rail (⌘B; page 5 G18-A): the leaf alone at the top under the lights'
 *  inset, then 40px cells centred in the 84px column — search · Inbox (its
 *  unread dot) · Home · one per context · settings · expand — so every icon
 *  sits on the open sidebar's column, x 42. */
function RailBody({
  sections,
  inbox,
  activeTab,
  inset = 0,
  handlers: h,
}: {
  readonly sections: readonly SidebarSectionModel[]
  readonly inbox?: number
  readonly activeTab: string | null
  readonly inset?: number
  readonly handlers: Pick<SidebarHandlers, "onCollapse" | "onJump" | "onInbox" | "onHome" | "onSettings" | "onOpenPage">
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
      <div className="mt-1 flex flex-none flex-col items-center gap-1">
        <span aria-hidden="true" className="my-1 h-px w-6 bg-line" />
        <span className="relative inline-flex">
          {cell("inbox", "Inbox", h.onInbox, activeTab === "p:inbox")}
          {inbox === undefined || inbox === 0 ? null : (
            <span aria-hidden="true" className="absolute right-[6px] top-[6px] size-[7px] rounded-full bg-accent" />
          )}
        </span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-hidden pt-1">
        {sections.map((section) => (
          <span key={section.contextId} data-sidebar-section={section.contextId}>
            {cell(section.icon, section.title, () => h.onOpenPage(section.contextId), activeTab === section.contextId)}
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

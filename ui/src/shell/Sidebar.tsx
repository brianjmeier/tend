/**
 * The sidebar (h2; gen_s2.py sidebar) — 244px, paper-deep: wordmark +
 * collapse, Jump to… (⌘K), Inbox · Home, one section per context with its
 * rows, '+ N more', the foot (archive · settings · machines). Collapsed
 * (⌘B) it is the 56px icon rail the tablet uses (gen_mobile.py rail).
 * Presentational over `sidebar-model.ts`; every press is the shell's.
 */

import { useState, type MouseEvent, type PointerEvent } from "react"

import {
  Chip,
  cx,
  FOCUS_RING,
  Icon,
  IconButton,
  Kbd,
  Press,
  SidebarRow,
  SidebarSection,
  StateDot,
} from "../kit"
import type { TendBoardContext } from "../client"
import { FRAME_WORD, frameBusy } from "./ContextPage"
import type { SidebarRowModel, SidebarSectionModel } from "./sidebar-model"

export type SidebarHandlers = {
  readonly onCollapse: () => void
  readonly onJump: () => void
  readonly onInbox: () => void
  readonly onHome: () => void
  readonly onArchive: () => void
  readonly onSettings: () => void
  readonly onMachines: () => void
  readonly onRow: (row: SidebarRowModel, event: MouseEvent<HTMLElement>) => void
  readonly onRowMenu: (row: SidebarRowModel, event: MouseEvent<HTMLElement>) => void
  readonly onRowPointerDown: (row: SidebarRowModel, event: PointerEvent<HTMLElement>) => void
  readonly onToggleSection: (contextId: string) => void
  readonly onExpandSection: (contextId: string, expanded: boolean) => void
  readonly onAdd: (contextId: string) => void
  readonly onOpenPage: (contextId: string) => void
  readonly onSectionMore: (contextId: string, anchor: HTMLElement) => void
  readonly onSectionMenu: (contextId: string, event: MouseEvent<HTMLElement>) => void
  readonly onRetryFrame: (contextId: string) => void
}

/** h8: provisioning / reconnecting / unreachable print as ONE row under
 *  the section header — spinner or red dot · word · Retry. */
function FrameRow({
  frame,
  onRetry,
}: {
  readonly frame: NonNullable<TendBoardContext["frame"]>
  readonly onRetry: () => void
}) {
  const busy = frameBusy(frame.kind)
  return (
    <div
      className="flex h-7 items-center gap-2 rounded-press pl-[26px] pr-2 text-ui text-muted"
      title={frame.detail}
      role="status"
    >
      {/* The same piece as the page's banner: a sweeping clock while busy,
          the red dot when lost. */}
      {busy ? (
        <span aria-hidden="true" className="inline-flex flex-none text-amber motion-safe:animate-frame-busy" data-busy="">
          <Icon name="clock" size={12} />
        </span>
      ) : (
        <StateDot state="broken" size={6} />
      )}
      <span className="flex-1 truncate">{FRAME_WORD[frame.kind] ?? frame.kind}</span>
      {busy ? null : (
        <Press kind="ghost" size="sm" onClick={onRetry}>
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
}: {
  readonly icon: "inbox" | "map"
  readonly label: string
  readonly chip?: number
  readonly onPress: () => void
  readonly bold?: boolean
}) {
  return (
    <button
      type="button"
      className={cx(
        "flex h-7 w-full cursor-pointer items-center gap-2 rounded-press border-0 bg-transparent px-[10px] text-left text-ui text-ink hover:bg-hover",
        bold && "font-semibold",
        FOCUS_RING,
      )}
      onClick={onPress}
    >
      <span className="text-muted">
        <Icon name={icon} size={14} />
      </span>
      <span className="flex-1">{label}</span>
      {chip === undefined || chip === 0 ? null : <Chip tone="accent">{chip}</Chip>}
    </button>
  )
}

/** The strip the window's traffic lights ride (ledger 128): the drag
 *  region, nothing drawn in it. */
function WindowInset({ height }: { readonly height: number }) {
  return height === 0 ? null : <div className="flex-none" style={{ height }} data-tauri-drag-region="" data-window-inset="" />
}

export const SIDEBAR_WIDTH = 244
export const RAIL_WIDTH = 56

export function Sidebar({
  sections,
  inbox,
  activeTab,
  machines,
  openMenu,
  inset = 0,
  folded: rail = false,
  handlers: h,
}: {
  readonly sections: readonly SidebarSectionModel[]
  /** Unread, all kinds; undefined until the feed exists (slice 3). */
  readonly inbox?: number
  readonly activeTab: string | null
  readonly machines: number
  /** The top inset the window's traffic lights ride, px (0 = none). */
  readonly inset?: number
  /** The section whose ⋯ is open. */
  readonly openMenu: string | null
  /** Folded to the 56px icon rail (⌘B). ONE element in both states: the
   *  width animates (motion-safe, 160ms) and every row keeps its height,
   *  so the icons stay on their rows and only the labels go (ledger 175). */
  readonly folded?: boolean
  readonly handlers: SidebarHandlers
}) {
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
        style={{ width: RAIL_WIDTH }}
      >
        <RailBody sections={sections} inbox={inbox} activeTab={activeTab} inset={inset} handlers={h} />
      </aside>
    )
  }
  return (
    <aside
      aria-label="Sidebar"
      className="flex flex-none flex-col overflow-hidden border-r border-line bg-paper-deep px-2 pb-2 transition-[width] duration-[160ms] ease-out motion-reduce:transition-none"
      style={{ width: SIDEBAR_WIDTH }}
    >
      <WindowInset height={inset} />
      <div className="flex h-11 flex-none items-center gap-2 pl-[10px] pr-1" data-tauri-drag-region="">
        <span className="font-hand text-wordmark font-semibold text-ink">Tend</span>
        <span className="flex-1" />
        <IconButton name="panel_left" label="Collapse" size={15} onClick={h.onCollapse} />
      </div>
      <button
        type="button"
        className={cx(
          "mb-[6px] flex h-[30px] w-full cursor-pointer items-center gap-2 rounded-tab border border-line bg-surface px-[10px] text-left text-ui text-faint hover:bg-hover",
          FOCUS_RING,
        )}
        onClick={h.onJump}
      >
        <Icon name="search" size={14} />
        <span className="flex-1">Jump to…</span>
        <Kbd>⌘K</Kbd>
      </button>
      <NavRow icon="inbox" label="Inbox" chip={inbox} onPress={h.onInbox} bold={activeTab === "p:inbox"} />
      <NavRow icon="map" label="Home" onPress={h.onHome} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {sections.map((section) => (
          <div key={section.contextId} className="mt-[6px]" data-sidebar-section={section.contextId}>
            <SidebarSection
              label={section.title}
              icon={section.icon}
              count={section.count}
              {...(section.machine === undefined ? {} : { machine: section.machine })}
              open={section.open}
              add={section.add}
              pending={section.pending}
              menuOpen={openMenu === section.contextId}
              onToggle={() => h.onToggleSection(section.contextId)}
              onAdd={() => h.onAdd(section.contextId)}
              onOpen={() => h.onOpenPage(section.contextId)}
              onMore={(anchor) => h.onSectionMore(section.contextId, anchor)}
              onContextMenu={(event) => h.onSectionMenu(section.contextId, event)}
            />
            {section.frame === null ? null : (
              <FrameRow frame={section.frame} onRetry={() => h.onRetryFrame(section.contextId)} />
            )}
            {section.open
              ? section.rows.map((row) => (
                  <div key={row.tab}>
                    <SidebarRow
                      name={row.name}
                      state={row.state}
                      selected={row.tab === activeTab}
                      {...(row.age === undefined ? {} : { age: row.age })}
                      {...(row.title === undefined ? {} : { title: row.title })}
                      {...(row.glyph === undefined ? {} : { glyph: row.glyph })}
                      folds={row.children !== undefined}
                      folded={folded.has(row.tab)}
                      onFold={() => toggleFold(row.tab)}
                      onOpen={(event) => h.onRow(row, event)}
                      onContextMenu={(event) => h.onRowMenu(row, event)}
                      onPointerDown={(event) => h.onRowPointerDown(row, event)}
                    />
                    {folded.has(row.tab) ? null : row.children?.map((child) => (
                      <SidebarRow
                        key={child.tab}
                        name={child.name}
                        state={child.state}
                        selected={child.tab === activeTab}
                        child
                        {...(child.age === undefined ? {} : { age: child.age })}
                        {...(child.title === undefined ? {} : { title: child.title })}
                        {...(child.glyph === undefined ? {} : { glyph: child.glyph })}
                        onOpen={(event) => h.onRow(child, event)}
                        onContextMenu={(event) => h.onRowMenu(child, event)}
                        onPointerDown={(event) => h.onRowPointerDown(child, event)}
                      />
                    ))}
                  </div>
                ))
              : null}
            {section.open && (section.hidden > 0 || section.expanded) ? (
              <button
                type="button"
                className={cx(
                  "block cursor-pointer rounded-chip border-0 bg-transparent pl-[26px] pt-[2px] text-left text-meta text-faint hover:text-muted",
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
}

/** The rail's rows (⌘B; the tablet's, page 3 T1) on the open sidebar's
 *  rhythm — wordmark 44 · jump 36 · Inbox 28 · Home 28 · a section 6 + 28 —
 *  so a fold moves nothing up or down (ledger 175). */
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
  const cell = (name: Parameters<typeof IconButton>[0]["name"], label: string, onClick: () => void, active = false, size = 16) => (
    <IconButton name={name} label={label} size={size} box={28} active={active} onClick={onClick} />
  )
  return (
    <>
      <WindowInset height={inset} />
      <div className="flex h-11 flex-none items-center" data-tauri-drag-region="">
        <span className="font-hand text-[19px] font-semibold text-ink" data-tauri-drag-region="">T</span>
      </div>
      <div className="mb-[6px] flex h-[30px] flex-none items-center">{cell("search", "Jump to…", h.onJump)}</div>
      <div className="relative flex h-7 flex-none items-center">
        {cell("inbox", "Inbox", h.onInbox, activeTab === "p:inbox")}
        {inbox === undefined || inbox === 0 ? null : (
          <span aria-hidden="true" className="absolute right-0 top-[2px] size-[7px] rounded-full bg-accent" />
        )}
      </div>
      <div className="flex h-7 flex-none items-center">{cell("map", "Home", h.onHome)}</div>
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-hidden">
        {sections.map((section) => (
          <div key={section.contextId} className="mt-[6px] flex h-7 flex-none items-center" data-sidebar-section={section.contextId}>
            {cell(section.icon, section.title, () => h.onOpenPage(section.contextId), activeTab === section.contextId, 14)}
          </div>
        ))}
      </div>
      <div className="mt-auto flex flex-none flex-col items-center gap-1 border-t border-line pt-[6px]">
        {cell("settings", "Settings", h.onSettings, false, 15)}
        {cell("panel_left", "Expand", h.onCollapse, false, 15)}
      </div>
    </>
  )
}

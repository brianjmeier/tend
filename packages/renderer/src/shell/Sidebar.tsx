
import { Fragment, useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react"
import { ChecksOffRow } from "./checks-off"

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
import { frameBusy, frameRecovery, frameWordOf, type FrameRecovery } from "./StationPage"
import { useMachineRecovery } from "./machine-recovery"
import { Opening } from "./Opening"
import { pathTo, type MachineReachModel, type SidebarRowModel, type SidebarSectionModel } from "./sidebar-model"
import { RAIL_WIDTH } from "./window-chrome"

export type SidebarHandlers = {
  readonly onCollapse: () => void
  readonly onJump: () => void
  readonly onHome: () => void
  readonly onArchive: () => void
  readonly onQuestions: () => void
  readonly onSettings: () => void
  readonly onMachines: () => void
  readonly onAddStation: () => void
  readonly onRow: (row: SidebarRowModel, event: MouseEvent<HTMLElement>) => void
  readonly onKeepRow: (row: SidebarRowModel) => void
  readonly onRowMenu: (row: SidebarRowModel, event: MouseEvent<HTMLElement>) => void
  readonly onRowPointerDown: (row: SidebarRowModel, event: PointerEvent<HTMLElement>) => void
  readonly onRowLongPress: (row: SidebarRowModel, event: PointerEvent<HTMLElement>) => void
  readonly onToggleSection: (stationId: string) => void
  readonly onExpandSection: (stationId: string, expanded: boolean) => void
  readonly onAdd: (stationId: string) => void
  readonly onOpenPage: (stationId: string) => void
  readonly onSectionMore: (stationId: string, anchor: HTMLElement) => void
  readonly onSectionMenu: (stationId: string, event: MouseEvent<HTMLElement>) => void
  readonly onRetryFrame: (stationId: string) => void
}

export type QuestionCounts = { readonly open: number; readonly waiting: number }

function QuestionsButton({ questions, phone, onPress }: { readonly questions: QuestionCounts; readonly phone: boolean; readonly onPress: () => void }) {
  const label = questions.open === 0 ? "Questions" : `${questions.open} open ${questions.open === 1 ? "question" : "questions"}`
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-open-questions={questions.open}
      className={cx(
        "inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent hover:bg-hover",
        phone ? "h-11 min-w-11 justify-center rounded-card px-2" : "h-7 min-w-7 justify-center rounded-press px-[6px]",
        questions.waiting > 0 ? "text-amber" : "text-muted",
        FOCUS_RING,
      )}
      onClick={onPress}
    >
      <Icon name="inbox" size={phone ? 20 : 15} />
      {questions.open > 0 ? <span className="font-mono text-[10.5px]">{questions.open}</span> : null}
    </button>
  )
}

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

function RecoveryPress({ recovery, phone, onPress }: { readonly recovery: FrameRecovery; readonly phone: boolean; readonly onPress: () => void }) {
  return (
    <Press kind="ghost" size={phone ? "touch" : "sm"} icon={recovery.icon} label={recovery.label} title={recovery.label} onClick={onPress}>
      {recovery.word}
    </Press>
  )
}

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
  const recovery = frameRecovery(frame.kind, useMachineRecovery())
  return (
    <div
      className={cx("flex items-center gap-2 rounded-press text-muted", phone ? "h-11 pl-7 pr-4 text-[15px]" : "h-7 pl-[26px] pr-2 text-ui")}
      title={frame.detail}
      role="status"
    >
      {

}
      {busy ? (
        <span aria-hidden="true" className="inline-flex flex-none text-amber" data-busy="">
          <Loader size="sm" quiet />
        </span>
      ) : (
        <StateDot state="broken" size={6} />
      )}
      <span className="flex-1 truncate">{frameWordOf(frame.kind)}</span>
      {busy || recovery === null ? null : (
        <RecoveryPress recovery={recovery} phone={phone === true} onPress={onRetry} />
      )}
    </div>
  )
}

function ReachRow({
  reach,
  phone,
  onRetry,
}: {
  readonly reach: MachineReachModel
  readonly phone: boolean
  readonly onRetry: () => void
}) {
  const busy = frameBusy(reach.frame.kind)
  const recovery = frameRecovery(reach.frame.kind, useMachineRecovery())
  return (
    <div
      className={cx("flex items-center gap-[6px] rounded-press text-muted", phone ? "h-11 px-4 text-[15px]" : "h-7 pl-[10px] pr-1 text-ui")}
      title={reach.frame.detail}
      role="status"
      data-machine-reach={reach.machine ?? ""}
    >
      {busy ? (
        <span aria-hidden="true" className="inline-flex flex-none text-amber" data-busy="">
          <Loader size="sm" quiet />
        </span>
      ) : (
        <StateDot state="broken" size={6} />
      )}
      {reach.machine === null ? null : <span className="min-w-0 truncate font-mono text-fact text-faint">{reach.machine}</span>}
      <span className="flex-none">{frameWordOf(reach.frame.kind)}</span>
      {busy || recovery === null ? null : (
        <span className="ml-auto flex-none">
          <RecoveryPress recovery={recovery} phone={phone} onPress={onRetry} />
        </span>
      )}
    </div>
  )
}

function WindowInset({ height }: { readonly height: number }) {
  return height === 0 ? null : <div className="flex-none" style={{ height }} data-tauri-drag-region="" data-window-inset="" />
}

export const SIDEBAR_WIDTH = 244
const STATION_ZONE = "stations"
export const SIDEBAR_MIN = 180
export const SIDEBAR_MAX = 420
const WIDTH_STEP = 8
const WIDTH_LEAP = 32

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
  signIn,
  questions,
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
  readonly signIn: (() => void) | null
  readonly questions: QuestionCounts
  readonly inset?: number
  readonly railWidth?: number
  readonly openMenu: string | null
  readonly folded?: boolean
  readonly phone?: boolean
  readonly slideOver?: boolean
  readonly peeking?: boolean
  readonly opening?: boolean
  readonly width?: number
  readonly touch?: boolean
  readonly onWidth?: (width: number) => void
  readonly onSortStations?: (stationIds: readonly string[]) => void
  readonly handlers: SidebarHandlers
}) {
  const standing = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, width ?? SIDEBAR_WIDTH))
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const toggleFold = (tab: string) =>
    setFolded((held) => {
      const next = new Set(held)
      if (next.has(tab)) next.delete(tab)
      else next.add(tab)
      return next
    })
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroller.current?.querySelector("[aria-current]")?.scrollIntoView?.({ block: "nearest" })
  }, [activeTab])
  const peeks = rail && peeking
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
      onKeep={() => h.onKeepRow(row)}
      onContextMenu={(event) => h.onRowMenu(row, event)}
      onPointerDown={(event) => h.onRowPointerDown(row, event)}
      onLongPress={(event) => h.onRowLongPress(row, event)}
    />
  )
  const branchOf = (row: SidebarRowModel, depth = 0): ReactNode => (
    <div key={row.tab} data-sidebar-depth={depth} className={depth > 1 ? "ml-3" : undefined}>
      {rowOf(row, depth > 0)}
      {(folded.has(row.tab) ? (row.children ?? []).flatMap((child) => (activeTab === null ? [] : pathTo(child, activeTab) ?? [])) : row.children)
        ?.map((child) => branchOf(child, depth + 1))}
    </div>
  )
  const rows = (
    <div
      ref={scroller}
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
              {section.reach === null ? null : (
                <ReachRow reach={section.reach} phone={phone} onRetry={() => h.onRetryFrame(section.stationId)} />
              )}
              <SidebarSection
                label={section.title}
                icon={section.icon}
                count={section.count}
                needsYou={section.needsYou}
                machine={section.machine}
                open={section.open}
                add={section.add}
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
              {section.checksOffSince === null ? null : <ChecksOffRow offSince={section.checksOffSince} phone={phone} />}
              {section.groups === undefined
                ? section.rows.map(row => branchOf(row))
                : section.groups.map((group) => (
                    <div key={group.id} data-sidebar-group={group.id}>
                      {group.label.length === 0 ? null : <GroupHeader label={group.label} count={group.rows.length} phone={phone} />}
                      {group.rows.map(row => branchOf(row))}
                    </div>
                  ))}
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
        {
}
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
        <QuestionsButton questions={questions} phone={false} onPress={h.onQuestions} />
        <IconButton name="archive" label="Archive" size={15} onClick={h.onArchive} />
        <IconButton name="settings" label="Settings" size={15} onClick={h.onSettings} />
        <span className="flex-1" />
        <button
          type="button"
          className={cx(
            "inline-flex cursor-pointer items-center gap-[6px] rounded-chip border-0 bg-transparent px-[6px] font-mono text-[10.5px] text-faint hover:bg-hover",
            FOCUS_RING,
          )}
          onClick={signIn ?? h.onMachines}
        >
          <StateDot state={signIn === null ? "settled" : "needs"} size={6} />
          {signIn === null ? `${machines} ${machines === 1 ? "machine" : "machines"}` : "Signed out · Sign in"}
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
    return (
      <section aria-label="Home" data-phone-home="" className="flex h-full min-h-0 min-w-0 flex-1 basis-0 flex-col bg-paper">
        <div className="flex h-[calc(48px+env(safe-area-inset-top))] flex-none items-center gap-1 border-b border-line pl-1 pr-2 pt-[env(safe-area-inset-top)]">
          <button type="button" aria-label="Home" className={cx("inline-flex cursor-pointer items-center gap-[6px] border-0 bg-transparent pl-3 text-ink", FOCUS_RING)} onClick={h.onHome}>
            <Icon name="leaf" size={20} />
            <span className="font-hand text-wordmark font-semibold leading-none">Tend</span>
          </button>
          <span className="flex-1" />
          { }
          <IconButton name="search" label="Jump to…" size={20} box={44} className="rounded-card" onClick={h.onJump} />
          <QuestionsButton questions={questions} phone onPress={h.onQuestions} />
          <IconButton name="archive" label="Archive" size={20} box={44} className="rounded-card" onClick={h.onArchive} />
          <IconButton name="settings" label="Settings" size={20} box={44} className="rounded-card" onClick={h.onSettings} />
        </div>
        {opening ? (
          <Opening phone />
        ) : sections.length === 0 ? (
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
      { }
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

import { useState, type ReactNode } from "react"

import type { Subject, TendyId } from "../../../../packages/protocol/src/index"
import type { Acts, Board } from "../../../../packages/view/src/index"
import { GardenBoard, type Seat } from "../board/board"
import { cx, Icon, type IconName } from "../kit/icons"
import { EmptyState, FOCUS_RING, IconButton, Kbd, Press } from "../kit/primitives"
import { PaneTab } from "../kit/tab"
import { ListingKept, Surfacing, type Surfaces } from "../regions/regions"
import { tabKey, type Tabs } from "./tabs"

const HOME: Subject = { kind: "home" }

const SETTINGS: Subject = { kind: "settings" }

const ARCHIVE: Subject = { kind: "archive" }

const TAB_ICON: Readonly<Record<Subject["kind"], IconName>> = { home: "home", tendy: "users", settings: "settings", archive: "archive" }

export function GardenShell({
  tabs,
  board,
  onScreen,
  onAct,
  surfaces,
  settings,
  archive,
}: {
  readonly tabs: Tabs
  readonly board: Board | null
  readonly onScreen: TendyId
  readonly onAct: Acts
  readonly surfaces: Surfaces
  readonly settings: ReactNode
  readonly archive: ReactNode
}) {
  const all: readonly Subject[] = [HOME, ...tabs.open]
  const shownTab = all.find((tab) => tabKey(tab) === tabKey(tabs.active)) ?? HOME
  const label = tabs.labelOf(shownTab)
  const [seats, setSeats] = useState<ReadonlyMap<string, Seat>>(new Map())
  const seatKey = tabKey(shownTab)
  const [last, setLast] = useState<TendyId | null>(null)
  if (shownTab.kind === "tendy" && shownTab.tendy !== last) setLast(shownTab.tendy)
  const lastIn = tabs.open.some((tab) => tab.kind === "tendy" && tab.tendy === last) ? last : null
  const panel = (): ReactNode => {
    if (shownTab.kind === "settings") {
      return (
        <div role="tabpanel" aria-label="Settings" className="flex min-h-0 flex-1 flex-col">
          {settings}
        </div>
      )
    }
    if (shownTab.kind === "archive") {
      return (
        <div role="tabpanel" aria-label="Archive" className="flex min-h-0 flex-1 flex-col">
          {archive}
        </div>
      )
    }
    if (board !== null) {
      return (
        <div role="tabpanel" aria-label={label} className="flex min-h-0 flex-1 flex-col">
          <Surfacing.Provider value={surfaces}>
            <GardenBoard key={seatKey} board={board} onAct={onAct} seat={seats.get(seatKey) ?? null} onSeat={(seat) => setSeats(new Map([...seats, [seatKey, seat]]))} />
          </Surfacing.Provider>
        </div>
      )
    }
    if (shownTab.kind === "tendy" && tabs.seen.has(shownTab.tendy)) {
      return (
        <div role="tabpanel" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3">
          <EmptyState icon="leaf">{label} is no longer here. It may have been archived.</EmptyState>
          <Press kind="quiet" icon="archive" onClick={() => void onAct({ kind: "open", subject: ARCHIVE })}>
            Open the Archive
          </Press>
        </div>
      )
    }
    return (
      <div role="tabpanel" className="flex min-h-0 flex-1 items-center justify-center">
        <EmptyState icon="leaf">{label} has no board yet.</EmptyState>
      </div>
    )
  }
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-paper text-ink">
      <div className="flex h-10 flex-none items-end gap-2 border-b border-line bg-paper px-[14px]">
        <div role="tablist" aria-label="Gardens and Tendies" className="-mb-px flex min-w-0 flex-1 items-end gap-[2px] overflow-x-auto [scrollbar-width:none]">
          {all.map((tab) => (
            <PaneTab
              key={tabKey(tab)}
              tabId={tabKey(tab)}
              label={tabs.labelOf(tab)}
              icon={TAB_ICON[tab.kind]}
              active={tabKey(tab) === tabKey(shownTab)}
              onSelect={() => void onAct({ kind: "open", subject: tab })}
              onClose={tab.kind === "home" ? null : () => void onAct({ kind: "close", subject: tab })}
            />
          ))}
          <IconButton name="plus" label="Spawn a Tendy" size={13} box={26} className="mb-[3px]" onClick={() => void onAct({ kind: "spawn", parent: onScreen })} />
        </div>
        <button
          type="button"
          onClick={() => void onAct({ kind: "jump", tendy: onScreen })}
          className={cx("mb-[6px] flex h-7 w-[280px] flex-none cursor-pointer items-center gap-2 rounded-press border border-line px-[10px] text-ui text-muted hover:bg-hover", FOCUS_RING)}
        >
          <Icon name="search" size={13} />
          <span className="flex-1 text-left">Jump to a garden or a Tendy</span>
          <Kbd>⌘K</Kbd>
        </button>
        <IconButton name="settings" label="Settings" size={14} box={28} className="mb-[6px]" onClick={() => void onAct({ kind: "open", subject: SETTINGS })} />
      </div>
      <ListingKept current={lastIn}>{panel()}</ListingKept>
    </div>
  )
}

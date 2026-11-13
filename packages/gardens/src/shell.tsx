import { useState, type ReactNode } from "react"

import { cx } from "../../kit/src/cx"
import { Icon, type IconName } from "../../kit/src/icons"
import { PaneTab, type TabKind } from "../../kit/src/panes"
import { FOCUS_RING, IconButton, Kbd, Press } from "../../kit/src/primitives"
import { EmptyState } from "../../kit/src/rows"
import { GardenBoard, type Seat } from "./board"
import { ListingKept, Surfacing, type Surfaces } from "./regions"
import type { Tabs } from "./tabs"
import { tabKey, type Acts, type Board, type Tab } from "./views"

const HOME: Tab = { kind: "home" }

const TAB_ICON: Readonly<Record<Tab["kind"], IconName>> = { home: "home", tendy: "users", archive: "archive" }
const TAB_KIND: Readonly<Record<Tab["kind"], TabKind>> = { home: "home", tendy: "session", archive: "archive" }

export function GardenShell({
  tabs,
  board,
  garden,
  onAct,
  surfaces,
  archive,
}: {
  readonly tabs: Tabs
  readonly board: Board | null
  readonly garden: string
  readonly onAct: Acts
  readonly surfaces: Surfaces
  readonly archive: ReactNode
}) {
  const all: readonly Tab[] = [HOME, ...tabs.open]
  const shownTab = all.find((tab) => tabKey(tab) === tabKey(tabs.active)) ?? HOME
  const label = tabs.labelOf(shownTab)
  const [seats, setSeats] = useState<ReadonlyMap<string, Seat>>(new Map())
  const seatKey = tabKey(shownTab)
  const [last, setLast] = useState<string | null>(null)
  if (shownTab.kind === "tendy" && shownTab.id !== last) setLast(shownTab.id)
  const lastIn = tabs.open.some((tab) => tab.kind === "tendy" && tab.id === last) ? last : null
  const panel = (): ReactNode => {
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
    if (shownTab.kind === "tendy" && tabs.seen.has(shownTab.id)) {
      return (
        <div role="tabpanel" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3">
          <EmptyState icon="leaf">{label} is no longer here. It may have been archived.</EmptyState>
          <Press size="sm" icon="archive" onClick={() => onAct({ kind: "open", tab: { kind: "archive" } })}>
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
              kind={TAB_KIND[tab.kind]}
              icon={TAB_ICON[tab.kind]}
              active={tabKey(tab) === tabKey(shownTab)}
              closable={tab.kind !== "home"}
              onSelect={() => onAct({ kind: "open", tab })}
              onClose={tab.kind === "home" ? undefined : () => onAct({ kind: "close", tab })}
            />
          ))}
          <IconButton name="plus" label="Spawn a Tendy" size={13} box={26} className="mb-[3px]" onClick={() => onAct({ kind: "spawn", garden })} />
        </div>
        <button
          type="button"
          onClick={() => onAct({ kind: "jump", garden })}
          className={cx("mb-[6px] flex h-7 w-[280px] flex-none cursor-pointer items-center gap-2 rounded-press border border-line px-[10px] text-ui text-muted hover:bg-hover", FOCUS_RING)}
        >
          <Icon name="search" size={13} />
          <span className="flex-1 text-left">Jump to a garden or a Tendy</span>
          <Kbd>⌘K</Kbd>
        </button>
      </div>
      <ListingKept current={lastIn}>{panel()}</ListingKept>
    </div>
  )
}

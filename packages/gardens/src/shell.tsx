import { useState, type ReactNode } from "react"

import { cx } from "../../kit/src/cx"
import { Icon, type IconName } from "../../kit/src/icons"
import { PaneTab, type TabKind } from "../../kit/src/panes"
import { FOCUS_RING, IconButton, Kbd } from "../../kit/src/primitives"
import { EmptyState } from "../../kit/src/rows"
import { GardenBoard } from "./board"
import { Conversing } from "./regions"
import type { Act, Board, Tab } from "./views"

export type OpenTab = Exclude<Tab, { readonly kind: "home" }>

const HOME: Tab = { kind: "home" }
const HOME_GARDEN = "home"

const TAB_ICON: Readonly<Record<Tab["kind"], IconName>> = { home: "home", garden: "leaf", tendy: "users" }
const TAB_KIND: Readonly<Record<Tab["kind"], TabKind>> = { home: "home", garden: "home", tendy: "session" }

const keyOf = (tab: Tab): string => (tab.kind === "home" ? "home" : `${tab.kind}:${tab.id}`)
const labelOf = (tab: Tab): string => (tab.kind === "home" ? "Home" : tab.name)

export function GardenShell({
  initialTabs,
  initialActive,
  boardOf,
  onAct,
  conversation,
}: {
  readonly initialTabs: readonly OpenTab[]
  readonly initialActive: Tab
  readonly boardOf: (tab: Tab) => Board | null
  readonly onAct: (act: Act) => void
  readonly conversation: (tendy: string) => ReactNode
}) {
  const [tabs, setTabs] = useState<readonly OpenTab[]>(initialTabs)
  const [current, setCurrent] = useState(keyOf(initialActive))
  const all: readonly Tab[] = [HOME, ...tabs]
  const shown = all.find((tab) => keyOf(tab) === current) ?? HOME
  const board = boardOf(shown)
  const act = (next: Act) => {
    if (next.kind !== "open") {
      onAct(next)
      return
    }
    const tab = next.tab
    if (tab.kind !== "home" && !tabs.some((open) => keyOf(open) === keyOf(tab))) setTabs([...tabs, tab])
    setCurrent(keyOf(tab))
  }
  const close = (tab: OpenTab) => {
    setTabs(tabs.filter((open) => keyOf(open) !== keyOf(tab)))
    if (keyOf(tab) === current) setCurrent(keyOf(HOME))
  }
  return (
    <div className="flex h-full min-h-0 flex-col bg-paper text-ink" data-garden-shell="">
      <div className="flex h-10 flex-none items-end gap-2 border-b border-line bg-paper px-[14px]">
        <div role="tablist" aria-label="Gardens and Tendies" className="-mb-px flex min-w-0 flex-1 items-end gap-[2px] overflow-x-auto [scrollbar-width:none]">
          {all.map((tab) => (
            <PaneTab
              key={keyOf(tab)}
              tabId={keyOf(tab)}
              label={labelOf(tab)}
              kind={TAB_KIND[tab.kind]}
              icon={TAB_ICON[tab.kind]}
              active={keyOf(tab) === keyOf(shown)}
              closable={tab.kind !== "home"}
              onSelect={() => setCurrent(keyOf(tab))}
              onClose={tab.kind === "home" ? undefined : () => close(tab)}
            />
          ))}
          <IconButton name="plus" label="New garden" size={13} box={26} className="mb-[3px]" onClick={() => onAct({ kind: "new-garden", garden: HOME_GARDEN })} />
        </div>
        <button
          type="button"
          onClick={() => onAct({ kind: "jump" })}
          className={cx("mb-[6px] flex h-7 w-[280px] flex-none cursor-pointer items-center gap-2 rounded-press border border-line px-[10px] text-ui text-muted hover:bg-hover", FOCUS_RING)}
        >
          <Icon name="search" size={13} />
          <span className="flex-1 text-left">Jump to a garden or a Tendy</span>
          <Kbd>⌘K</Kbd>
        </button>
      </div>
      {board === null ? (
        <div role="tabpanel" className="flex min-h-0 flex-1 items-center justify-center">
          <EmptyState icon="leaf">{labelOf(shown)} has no board yet.</EmptyState>
        </div>
      ) : (
        <div role="tabpanel" aria-label={labelOf(shown)} className="flex min-h-0 flex-1 flex-col">
          <Conversing.Provider value={conversation}>
            <GardenBoard key={keyOf(shown)} board={board} onAct={act} />
          </Conversing.Provider>
        </div>
      )}
    </div>
  )
}

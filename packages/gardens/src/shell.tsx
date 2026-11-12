import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react"

import { cx } from "../../kit/src/cx"
import { Icon, type IconName } from "../../kit/src/icons"
import { PaneTab, type TabKind } from "../../kit/src/panes"
import { FOCUS_RING, IconButton, Kbd } from "../../kit/src/primitives"
import { EmptyState } from "../../kit/src/rows"
import { HOME_GARDEN_ID } from "../../protocol/src/garden-tree"
import { GardenBoard } from "./board"
import { Canvases, Conversing } from "./regions"
import type { Act, Board, Tab } from "./views"

export type OpenTab = Exclude<Tab, { readonly kind: "home" }>

export type GardenShellHandle = { readonly open: (tab: Tab) => void }

const HOME: Tab = { kind: "home" }

const TAB_ICON: Readonly<Record<Tab["kind"], IconName>> = { home: "home", tendy: "users", archive: "archive" }
const TAB_KIND: Readonly<Record<Tab["kind"], TabKind>> = { home: "home", tendy: "session", archive: "archive" }
const TAB_LABEL = { home: "Home", archive: "Archive" } as const

const keyOf = (tab: Tab): string => (tab.kind === "tendy" ? `tendy:${tab.id}` : tab.kind)
const gardenOf = (tab: Tab): string => (tab.kind === "tendy" ? tab.id : HOME_GARDEN_ID)
const labelOf = (tab: Tab): string => (tab.kind === "tendy" ? tab.name : TAB_LABEL[tab.kind])

export function GardenShell({
  ref,
  initialTabs,
  initialActive,
  boardOf,
  onAct,
  conversation,
  canvas,
  archive,
}: {
  readonly ref?: Ref<GardenShellHandle>
  readonly initialTabs: readonly OpenTab[]
  readonly initialActive: Tab
  readonly boardOf: (tab: Tab) => Board | null
  readonly onAct: (act: Act) => void
  readonly conversation: (tendy: string) => ReactNode
  readonly canvas: (tendy: string) => ReactNode
  readonly archive: ReactNode
}) {
  const [tabs, setTabs] = useState<readonly OpenTab[]>(initialTabs)
  const [current, setCurrent] = useState(keyOf(initialActive))
  const all: readonly Tab[] = [HOME, ...tabs]
  const shown = all.find((tab) => keyOf(tab) === current) ?? HOME
  const board = boardOf(shown)
  const open = (tab: Tab) => {
    if (tab.kind !== "home") setTabs((held) => (held.some((each) => keyOf(each) === keyOf(tab)) ? held : [...held, tab]))
    setCurrent(keyOf(tab))
  }
  useImperativeHandle(ref, () => ({ open }))
  const garden = gardenOf(shown)
  const acting = useRef(onAct)
  acting.current = onAct
  useEffect(() => {
    const jump = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "k") return
      event.preventDefault()
      acting.current({ kind: "jump", garden })
    }
    window.addEventListener("keydown", jump)
    return () => window.removeEventListener("keydown", jump)
  }, [garden])
  const act = (next: Act) => {
    if (next.kind === "open") open(next.tab)
    else onAct(next)
  }
  const close = (tab: OpenTab) => {
    setTabs(tabs.filter((open) => keyOf(open) !== keyOf(tab)))
    if (keyOf(tab) === current) setCurrent(keyOf(HOME))
  }
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-paper text-ink" data-garden-shell="">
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
          <IconButton name="plus" label="New Tendy" size={13} box={26} className="mb-[3px]" onClick={() => onAct({ kind: "new-tendy", garden })} />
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
      {shown.kind === "archive" ? (
        <div role="tabpanel" aria-label="Archive" className="flex min-h-0 flex-1 flex-col">
          {archive}
        </div>
      ) : (
        <BoardPanel label={labelOf(shown)} board={board}>
          {board === null ? null : (
            <Conversing.Provider value={conversation}>
              <Canvases.Provider value={canvas}>
                <GardenBoard key={keyOf(shown)} board={board} onAct={act} />
              </Canvases.Provider>
            </Conversing.Provider>
          )}
        </BoardPanel>
      )}
    </div>
  )
}

function BoardPanel({ label, board, children }: { readonly label: string; readonly board: Board | null; readonly children: ReactNode }) {
  if (board === null) {
    return (
      <div role="tabpanel" className="flex min-h-0 flex-1 items-center justify-center">
        <EmptyState icon="leaf">{label} has no board yet.</EmptyState>
      </div>
    )
  }
  return (
    <div role="tabpanel" aria-label={label} className="flex min-h-0 flex-1 flex-col">
      {children}
    </div>
  )
}

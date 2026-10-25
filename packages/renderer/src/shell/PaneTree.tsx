
import { useEffect, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react"

import { cx, Menu, PaneTab, PaneTabs, type IconName, type LifeState, type MenuItem, type PaneNav, type TabKind } from "../../../kit/src/index"
import { dividerClass } from "../../../kit/src/divider"
import {
  samePath,
  TILE_MIN_HEIGHT,
  TILE_MIN_WIDTH,
  type WorkspaceTile,
  type WorkspaceTree,
} from "../boards/workspace-layout"
import { writesText } from "./keys"

export type TabFacts = {
  readonly label: string
  readonly subtitle?: string
  readonly kind: TabKind
  readonly icon?: IconName
  readonly state?: LifeState
}

export type PaneTreeHandlers = {
  readonly tabOf: (tabId: string) => TabFacts
  readonly renderBody: (tabId: string, path: readonly number[], active: boolean, nav: PaneNav) => ReactNode
  readonly navOf: (path: readonly number[]) => PaneNav
  readonly closable: boolean
  readonly onePane?: boolean
  readonly bare?: boolean
  readonly onFocus: (path: readonly number[]) => void
  readonly onSelectTab: (tabId: string) => void
  readonly onKeepTab: (tabId: string) => void
  readonly onCloseTab: (tabId: string) => void
  readonly onAdd: (path: readonly number[]) => void
  readonly onSplit: (path: readonly number[]) => void
  readonly onMore: (path: readonly number[], anchor: HTMLElement) => void
  readonly paneMenu: (path: readonly number[]) => readonly MenuItem[]
  readonly onTabPointerDown: (tabId: string, event: PointerEvent<HTMLElement>) => void
  readonly onTabContextMenu: (tabId: string, event: MouseEvent<HTMLElement>) => void
  readonly onAdjust: (path: readonly number[], index: number, deltaRatio: number, minRatio: number) => void
  readonly onEqualize: (path: readonly number[]) => void
  readonly firstStripLeading?: ReactNode
}

const isPath = (a: readonly number[] | null, b: readonly number[]): boolean =>
  a !== null && samePath(a, b)

const slug = (value: string): string =>
  value.replace(/[^A-Za-z0-9_-]/g, (char) => `_${char.charCodeAt(0).toString(16)}`)
const idAt = (kind: string, path: readonly number[], tabId: string): string =>
  `${kind}-${path.join("-") || "root"}-${slug(tabId)}`
export const tabElementId = (path: readonly number[], tabId: string): string => idAt("tab", path, tabId)
export const panelId = (path: readonly number[], tabId: string): string => idAt("panel", path, tabId)

function Pane({
  tile,
  path,
  focused,
  menuOpen,
  first,
  h,
}: {
  readonly tile: WorkspaceTile
  readonly path: readonly number[]
  readonly focused: boolean
  readonly menuOpen: boolean
  readonly first: boolean
  readonly h: PaneTreeHandlers
}) {
  const active = tile.tabs.includes(tile.active) ? tile.active : tile.tabs[0]!
  const nav = h.navOf(path)
  const pathKey = path.join(".")
  useEffect(() => {
    document.getElementById(tabElementId(path, active))?.scrollIntoView?.({ inline: "nearest", block: "nearest" })
  }, [pathKey, active])
  return (
    <section
      data-pane-path={path.join(".")}
      data-pane-active={active}
      aria-label={h.tabOf(active).label}
      className={cx(
        "relative flex min-h-0 min-w-0 flex-1 flex-col bg-surface",
        focused && "shadow-[inset_0_0_0_1px_var(--color-line-strong)]",
      )}
      onPointerDownCapture={() => {
        if (!focused) h.onFocus(path)
      }}
    >
      {h.bare ? null : (
        <PaneTabs
          nav={nav}
          {...(first && h.firstStripLeading !== undefined ? { leading: h.firstStripLeading } : {})}
          onAdd={() => h.onAdd(path)}
          onSplit={h.onePane ? undefined : () => h.onSplit(path)}
          onMore={(anchor) => h.onMore(path, anchor)}
          moreOpen={menuOpen}
          onKeyDown={(event) => {
            const at = tile.tabs.indexOf(active)
            const count = tile.tabs.length
            const next =
              event.key === "ArrowRight"
                ? tile.tabs[(at + 1) % count]
                : event.key === "ArrowLeft"
                  ? tile.tabs[(at - 1 + count) % count]
                  : event.key === "Home"
                    ? tile.tabs[0]
                    : event.key === "End"
                      ? tile.tabs[count - 1]
                      : undefined
            if (next === undefined) return
            event.preventDefault()
            h.onSelectTab(next)
            document.getElementById(tabElementId(path, next))?.focus()
          }}
        >
          {tile.tabs.map((tabId) => {
            const facts = h.tabOf(tabId)
            return (
              <PaneTab
                key={tabId}
                tabId={tabId}
                label={facts.label}
                subtitle={facts.subtitle}
                kind={facts.kind}
                {...(facts.icon === undefined ? {} : { icon: facts.icon })}
                {...(facts.state === undefined ? {} : { state: facts.state })}
                active={tabId === active}
                preview={tile.preview === tabId}
                id={tabElementId(path, tabId)}
                controls={panelId(path, tabId)}
                closable={h.closable}
                onSelect={() => h.onSelectTab(tabId)}
                onKeep={() => h.onKeepTab(tabId)}
                onClose={() => h.onCloseTab(tabId)}
                onPointerDown={(event) => h.onTabPointerDown(tabId, event)}
                onContextMenu={(event) => h.onTabContextMenu(tabId, event)}
              />
            )
          })}
        </PaneTabs>
      )}
      {menuOpen ? (
        <div className="absolute right-2 top-10 z-[3]" data-pane-menu="">
          <Menu label="Pane" items={h.paneMenu(path)} width={220} />
        </div>
      ) : null}
      {tile.tabs.map((tabId) => (
        <div
          key={tabId}
          role="tabpanel"
          id={panelId(path, tabId)}
          aria-labelledby={tabElementId(path, tabId)}
          className={tabId === active ? "flex min-h-0 min-w-0 flex-1 flex-col" : undefined}
          hidden={tabId !== active}
          data-pane-body={tabId}
          onInput={tile.preview === tabId ? (event) => {
            if (writesText(event.target)) h.onKeepTab(tabId)
          } : undefined}
        >
          {h.renderBody(tabId, path, tabId === active, nav)}
        </div>
      ))}
    </section>
  )
}

function Divider({
  direction,
  onDrag,
  onEqualize,
}: {
  readonly direction: "row" | "column"
  readonly onDrag: (deltaPx: number, acrossPx: number) => void
  readonly onEqualize: () => void
}) {
  const row = direction === "row"
  const orientation = row ? "vertical" : "horizontal"
  const [held, setHeld] = useState(false)
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      data-held={held ? "" : undefined}
      className={dividerClass(orientation, "thin")}
      onDoubleClick={onEqualize}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const bounds = event.currentTarget.parentElement?.getBoundingClientRect()
        const across = row ? bounds?.width : bounds?.height
        if (across === undefined || across <= 0) return
        let last = row ? event.clientX : event.clientY
        const pointerId = event.pointerId
        const handle = event.currentTarget
        handle.setPointerCapture?.(pointerId)
        setHeld(true)
        const move = (moveEvent: globalThis.PointerEvent) => {
          if (moveEvent.pointerId !== pointerId) return
          moveEvent.preventDefault()
          const now = row ? moveEvent.clientX : moveEvent.clientY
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
        const finish = (finishEvent: globalThis.PointerEvent) => {
          if (finishEvent.pointerId === pointerId) release()
        }
        handle.addEventListener("lostpointercapture", release)
        window.addEventListener("pointermove", move, { passive: false })
        window.addEventListener("pointerup", finish)
        window.addEventListener("pointercancel", finish)
      }}
    />
  )
}

export function PaneTree({
  tree,
  focusedPath,
  menuPath,
  handlers: h,
  path = [],
}: {
  readonly tree: WorkspaceTree
  readonly focusedPath: readonly number[] | null
  readonly menuPath: readonly number[] | null
  readonly handlers: PaneTreeHandlers
  readonly path?: readonly number[]
}) {
  if (tree.kind === "tile") {
    return (
      <Pane
        tile={tree}
        path={path}
        focused={isPath(focusedPath, path)}
        menuOpen={isPath(menuPath, path)}
        first={path.every((step) => step === 0)}
        h={h}
      />
    )
  }
  const ratios = tree.children.reduce((sum, child) => sum + child.ratio, 0)
  const floor = tree.direction === "row" ? TILE_MIN_WIDTH : TILE_MIN_HEIGHT
  return (
    <div
      className={cx("flex min-h-0 min-w-0 flex-1", tree.direction === "row" ? "flex-row" : "flex-col")}
      data-split-path={path.join(".")}
    >
      {tree.children.flatMap((child, index) => [
        <div
          key={`child-${index}`}
          className="flex min-h-0 min-w-0 basis-0"
          style={{ flexGrow: child.ratio }}
        >
          <PaneTree
            tree={child.node}
            focusedPath={focusedPath}
            menuPath={menuPath}
            handlers={h}
            path={[...path, index]}
          />
        </div>,
        ...(index === tree.children.length - 1
          ? []
          : [
              <Divider
                key={`divider-${index}`}
                direction={tree.direction}
                onDrag={(deltaPx, across) =>
                  h.onAdjust(path, index, (deltaPx / across) * ratios, (floor / across) * ratios)
                }
                onEqualize={() => h.onEqualize(path)}
              />,
            ]),
      ])}
    </div>
  )
}

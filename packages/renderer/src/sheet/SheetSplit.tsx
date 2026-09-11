/**
 * The sheet beside the chat in the same pane (h4; gen_board.py board /
 * board_wide / board_detached_main): the sheet takes its share, an 8px
 * divider stands between, the chat takes the rest. A container rule on
 * the pane: under 900px of width the divider goes horizontal, sheet above,
 * chat below. Dragging to the end hides chat; double-click = sheet 60 /
 * chat 40. While the sheet is
 * out in a window of its own the pane is the chat and a 40px dock at its
 * right edge stands for the sheet. The shares are `divider.ts`; the
 * remembered share is the caller's.
 */

import { useLayoutEffect, useRef, useState, type ReactNode } from "react"

import { cx, Dock, FOCUS_RING, Icon } from "../../../kit/src/index"
import {
  DIVIDER_PX,
  DRAWN_SHEET_SHARE,
  draggedShare,
  EQUAL_SHEET_SHARE,
  orientationOf,
  splitPx,
  type DividerOrientation,
} from "./divider"

export function SheetSplit({
  sheet,
  chat,
  share: givenShare = DRAWN_SHEET_SHARE,
  onShare,
  dock,
  fixedWidth,
  className,
  drawer,
  chatPx,
}: {
  /** The sheet, or null while it is closed or out in a window. */
  readonly sheet: ReactNode | null
  readonly chat: ReactNode
  /** The phone (page 3 M5): the sheet fills the pane and the chat is a
   *  bottom DRAWER — folded, the handle line and the composer; pulled up,
   *  the transcript takes 70% of the pane. */
  readonly drawer?: { readonly open: boolean }
  /** The sheet's share of the pane along the divider's axis. */
  readonly share?: number
  readonly onShare?: (share: number) => void
  /** The sheet is out in a window of its own: the dock stands for it. */
  readonly dock?: { readonly name: string; readonly tooltip: string; readonly onBringBack?: () => void }
  /** The harness pins the pane's width (no layout in a test DOM). */
  readonly fixedWidth?: number
  /** A fixed chat length while no share is remembered: the tablet's 340px
   *  column beside the sheet (T1), its 300px under it (T3). */
  readonly chatPx?: { readonly row: number; readonly column: number }
  readonly className?: string
}) {
  const root = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState<{ readonly width: number; readonly height: number }>({ width: fixedWidth ?? 0, height: 0 })
  useLayoutEffect(() => {
    const element = root.current
    if (element === null || fixedWidth !== undefined) return
    const measure = () => {
      const rect = element.getBoundingClientRect()
      setSize((held) => (held.width === rect.width && held.height === rect.height ? held : { width: rect.width, height: rect.height }))
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [fixedWidth])
  const orientation: DividerOrientation = orientationOf(size.width)
  const row = orientation === "row"
  const across = Math.max(0, (row ? size.width : size.height) - DIVIDER_PX)
  const fixedChat = chatPx === undefined ? undefined : row ? chatPx.row : chatPx.column
  const share = givenShare === 1 ? 1 : fixedChat !== undefined && across > fixedChat ? 1 - fixedChat / across : givenShare
  const px = across > 0 ? splitPx(share, across) : undefined
  const collapsed = sheet !== null && share === 1
  const dragging = useRef<{ readonly start: number; readonly share: number } | null>(null)
  const previousShare = useRef(DRAWN_SHEET_SHARE)
  const restoreButton = useRef<HTMLButtonElement>(null)
  const separator = useRef<HTMLDivElement>(null)
  const chatSide = useRef<HTMLDivElement>(null)
  const wasCollapsed = useRef(collapsed)
  useLayoutEffect(() => {
    if (!collapsed && dragging.current === null && share > 0 && share < 1) previousShare.current = share
    if (collapsed && !wasCollapsed.current &&
      (document.activeElement === separator.current || chatSide.current?.contains(document.activeElement))) {
      restoreButton.current?.focus({ preventScroll: true })
    }
    if (!collapsed && wasCollapsed.current) {
      (separator.current ?? chatSide.current?.querySelector<HTMLButtonElement>("button"))?.focus({ preventScroll: true })
    }
    wasCollapsed.current = collapsed
  }, [collapsed, share])
  const restore = collapsed ? (
    <button ref={restoreButton} type="button" aria-label="Show chat" title="Show chat"
      className={cx("absolute right-0 top-1/2 z-[8] flex h-11 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-l-tab border border-r-0 border-line bg-paper text-muted hover:bg-hover hover:text-ink", FOCUS_RING)}
      onClick={() => onShare?.(previousShare.current)}>
      <Icon name="chevron_l" size={14} />
    </button>
  ) : null
  if (sheet !== null && drawer !== undefined) {
    return (
      <div ref={root} data-sheet-split="" data-orientation="drawer" className={cx("relative flex min-h-0 min-w-0 flex-1", className)}>
        <div data-sheet-side="" className="absolute inset-0 flex min-h-0 min-w-0 flex-col">
          {sheet}
        </div>
        <div
          ref={chatSide}
          style={collapsed ? { display: "none" } : undefined}
          data-chat-side=""
          data-drawer={drawer.open ? "open" : "closed"}
          className={cx(
            "absolute inset-x-0 bottom-0 z-[7] flex flex-col rounded-t-[16px] bg-paper shadow-pop transition-[height] duration-[200ms] ease-out motion-reduce:transition-none",
            drawer.open ? "h-[70%]" : "h-auto",
          )}
        >
          {chat}
        </div>
        {restore}
      </div>
    )
  }
  return (
    <div
      ref={root}
      data-sheet-split=""
      data-orientation={sheet === null ? undefined : orientation}
      className={cx("relative flex min-h-0 min-w-0 flex-1", sheet === null || row ? "flex-row" : "flex-col", className)}
    >
      {sheet === null ? null : (
        <>
          <div
            data-sheet-side=""
            className="flex min-h-0 min-w-0 flex-none flex-col"
            style={collapsed ? { flex: "1 1 0%" } : px === undefined ? { flexBasis: `${share * 100}%` } : row ? { width: px.sheet } : { height: px.sheet }}
          >
            {sheet}
          </div>
          <div
            ref={separator}
            style={collapsed ? { display: "none" } : undefined}
            role="separator"
            aria-orientation={row ? "vertical" : "horizontal"}
            aria-label="Sheet divider"
            aria-valuenow={Math.round((px === undefined || across <= 0 ? share : px.sheet / across) * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuetext={collapsed ? "Chat hidden" : `Board ${Math.round((px === undefined || across <= 0 ? share : px.sheet / across) * 100)}%`}
            title="Drag to the edge to hide chat · Double-click to reset"
            tabIndex={0}
            data-sheet-divider=""
            className={cx(
              "relative z-[8] flex-none touch-none bg-paper",
              FOCUS_RING,
              row ? "w-2 cursor-col-resize border-l border-r border-line after:absolute after:-inset-x-2 after:inset-y-0" : "h-2 cursor-row-resize border-b border-t border-line after:absolute after:inset-x-0 after:-inset-y-2",
            )}
            onDoubleClick={() => onShare?.(EQUAL_SHEET_SHARE)}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 0.1 : 0.02
              const less = row ? "ArrowLeft" : "ArrowUp"
              const more = row ? "ArrowRight" : "ArrowDown"
              if (event.key === "End") { event.preventDefault(); onShare?.(1); return }
              if (event.key === "Home" || event.key === "Enter") { event.preventDefault(); onShare?.(EQUAL_SHEET_SHARE); return }
              if (event.key !== less && event.key !== more) return
              event.preventDefault()
              onShare?.(draggedShare(share, (event.key === more ? step : -step) * across, across))
            }}
            onPointerDown={(event) => {
              if (event.button !== 0 || across <= 0) return
              event.preventDefault()
              previousShare.current = share
              dragging.current = { start: row ? event.clientX : event.clientY, share: px === undefined ? share : px.sheet / across }
              event.currentTarget.setPointerCapture?.(event.pointerId)
            }}
            onPointerMove={(event) => {
              const held = dragging.current
              if (held === null) return
              onShare?.(draggedShare(held.share, (row ? event.clientX : event.clientY) - held.start, across))
            }}
            onPointerUp={() => {
              dragging.current = null
            }}
            onLostPointerCapture={() => { dragging.current = null }}
            onPointerCancel={() => {
              dragging.current = null
            }}
          >
            {/* The drawn grip: 2 × 28 line_strong, centred. */}
            <span
              aria-hidden="true"
              className={cx(
                "absolute rounded-[2px] bg-line-strong",
                row ? "left-[2px] top-1/2 h-7 w-[2px] -translate-y-1/2" : "left-1/2 top-[2px] h-[2px] w-7 -translate-x-1/2",
              )}
            />
          </div>
        </>
      )}
      {/* The chat owns its half of the split. Its transcript has local
          scrollers (tables, code) but no child may paint back beneath the
          sheet when a long streamed or user-authored line arrives. */}
      <div ref={chatSide} style={collapsed ? { display: "none" } : undefined} data-chat-side="" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface">
        {chat}
      </div>
      {restore}
      {dock === undefined ? null : <Dock name={dock.name} tooltip={dock.tooltip} onBringBack={dock.onBringBack} />}
    </div>
  )
}

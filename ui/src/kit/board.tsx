/**
 * Board chrome — floating islands on the sheet: boards, zoom, the selection
 * island, presence, the tool strip with key hints. Values from gen_board.py
 * sheet_chrome / sheet and gen_s2kit.py island.
 */

import type { ReactNode } from "react"

import { cx } from "./cx"
import { ToolGlyph, type ToolName } from "./icons"
import { FOCUS_RING, IconButton, StateDot } from "./primitives"

/* ——— the selection island and its parts ——— */

export function Island({
  children,
  className,
}: {
  readonly children: ReactNode
  readonly className?: string
}) {
  return (
    <div
      role="toolbar"
      className={cx(
        "inline-flex h-8 items-center gap-[10px] whitespace-nowrap rounded-card bg-surface px-[10px] shadow-pop",
        className,
      )}
    >
      {children}
    </div>
  )
}

export function IslandRule() {
  return <span aria-hidden="true" className="h-4 w-px bg-line-strong" />
}

export type SwatchName = "ink" | "accent" | "green" | "amber" | "red" | "faint"

const SWATCH_BG: Readonly<Record<SwatchName, string>> = {
  ink: "bg-ink",
  accent: "bg-accent",
  green: "bg-green",
  amber: "bg-amber",
  red: "bg-red",
  faint: "bg-faint",
}

export function IslandSwatch({
  colour,
  on,
  onPick,
}: {
  readonly colour: SwatchName
  readonly on?: boolean
  readonly onPick?: () => void
}) {
  return (
    <button
      type="button"
      aria-label={colour}
      aria-pressed={on}
      className={cx(
        "size-[14px] cursor-pointer rounded-full border-0 p-0",
        SWATCH_BG[colour],
        on
          ? "shadow-[0_0_0_2px_var(--color-surface),0_0_0_3px_var(--color-ink)]"
          : "hover:shadow-[0_0_0_3px_var(--color-hover)]",
        FOCUS_RING,
      )}
      onClick={onPick}
    />
  )
}

/** S M L = text size; B = bold. */
export function IslandKey({
  children,
  on,
  bold,
  onPick,
}: {
  readonly children: ReactNode
  readonly on?: boolean
  readonly bold?: boolean
  readonly onPick?: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={cx(
        "cursor-pointer rounded-chip border-0 px-[5px] py-[2px] font-mono text-fact",
        on ? "bg-selected text-ink" : "bg-transparent text-muted hover:bg-hover",
        bold && "font-bold",
        FOCUS_RING,
      )}
      onClick={onPick}
    >
      {children}
    </button>
  )
}

export function IslandVerb({
  children,
  danger,
  onPress,
}: {
  readonly children: ReactNode
  readonly danger?: boolean
  readonly onPress?: () => void
}) {
  return (
    <button
      type="button"
      className={cx(
        "cursor-pointer rounded-chip border-0 bg-transparent px-1 py-[2px] text-ui hover:bg-hover",
        danger ? "text-red" : "text-ink",
        FOCUS_RING,
      )}
      onClick={onPress}
    >
      {children}
    </button>
  )
}

/* ——— the tool strip ——— */

export const TOOLS: ReadonlyArray<readonly [ToolName, string]> = [
  ["select", "V"],
  ["hand", "H"],
  ["smart", "S"],
  ["rect", "R"],
  ["diamond", "D"],
  ["ellipse", "O"],
  ["arrow", "A"],
  ["line", "L"],
  ["pencil", "P"],
  ["text", "T"],
  ["eraser", "E"],
]

export function ToolStrip({
  active,
  touch,
  keys = !touch,
  canUndo = true,
  canRedo = false,
  onPick,
  onUndo,
  onRedo,
  onColour,
  bottom = 12,
}: {
  readonly active: ToolName
  /** 40px cells, no key letters (tablet, phone). */
  readonly touch?: boolean
  /** Key hints print only when a hardware keyboard is present. */
  readonly keys?: boolean
  readonly canUndo?: boolean
  readonly canRedo?: boolean
  readonly onPick?: (tool: ToolName) => void
  readonly onUndo?: () => void
  readonly onRedo?: () => void
  readonly onColour?: () => void
  /** Its distance from the sheet's bottom edge, px. */
  readonly bottom?: number
}) {
  const cell = touch ? "w-10 h-10 pt-0" : "w-[34px] h-9 pt-1"
  return (
    <div
      role="toolbar"
      className="absolute left-1/2 z-[5] flex -translate-x-1/2 items-center gap-px rounded-pane bg-surface p-[3px] shadow-pop"
      style={{ bottom }}
    >
      {TOOLS.map(([tool, key]) => (
        <button
          key={tool}
          type="button"
          aria-label={tool}
          aria-pressed={tool === active}
          className={cx(
            "flex cursor-pointer flex-col items-center justify-center gap-px rounded-tab border-0",
            cell,
            tool === active ? "bg-selected text-ink" : "bg-transparent text-muted hover:bg-hover",
            FOCUS_RING,
          )}
          onClick={() => onPick?.(tool)}
        >
          <ToolGlyph name={tool} />
          {keys ? (
            <span className="font-mono text-[9px] leading-none text-faint">{key}</span>
          ) : null}
        </button>
      ))}
      <span aria-hidden="true" className="mx-1 h-[22px] w-px bg-line-strong" />
      <button
        type="button"
        aria-label="Colour"
        className={cx(
          "flex h-9 w-[34px] cursor-pointer flex-col items-center gap-px rounded-tab border-0 bg-transparent pt-[5px] hover:bg-hover",
          FOCUS_RING,
        )}
        onClick={onColour}
      >
        <span className="size-[14px] rounded-full bg-ink shadow-[0_0_0_2px_var(--color-surface),0_0_0_3px_var(--color-line-strong)]" />
        {keys ? <span className="font-mono text-[9px] leading-none text-faint">C</span> : null}
      </button>
      <span aria-hidden="true" className="mx-1 h-[22px] w-px bg-line-strong" />
      <IconButton
        name="chevron_l"
        label="Undo"
        size={14}
        box={28}
        className="!h-[30px]"
        disabled={!canUndo}
        reason="Nothing to undo"
        onClick={onUndo}
      />
      <IconButton
        name="chevron_r"
        label="Redo"
        size={14}
        box={28}
        className="!h-[30px]"
        disabled={!canRedo}
        reason="Nothing to redo"
        onClick={onRedo}
      />
    </div>
  )
}

/* ——— zoom: fit · % · menu ——— */

export function ZoomPill({
  zoom,
  onFit,
  onMenu,
}: {
  readonly zoom: string
  readonly onFit?: () => void
  readonly onMenu?: () => void
}) {
  return (
    <div className="absolute right-[10px] top-[10px] z-[5] flex items-center gap-[2px] rounded-card bg-surface p-[3px] shadow-pop">
      <button
        type="button"
        className={cx(
          "inline-flex h-6 cursor-pointer items-center rounded-press border-0 bg-transparent px-2 text-note text-muted hover:bg-hover",
          FOCUS_RING,
        )}
        onClick={onFit}
      >
        fit
      </button>
      <span aria-hidden="true" className="h-[14px] w-px bg-line-strong" />
      <span className="inline-flex h-6 items-center px-2 font-mono text-fact text-ink">{zoom}</span>
      <IconButton name="chevron_d" label="Zoom menu" size={12} box={24} className="!w-[22px]" onClick={onMenu} />
    </div>
  )
}

/* ——— boards: name pills · + ——— */

export function BoardTabs({
  boards,
  onSelect,
  onAdd,
}: {
  readonly boards: ReadonlyArray<{ readonly name: string; readonly active?: boolean }>
  readonly onSelect?: (name: string) => void
  readonly onAdd?: () => void
}) {
  return (
    <div
      role="tablist"
      className="absolute left-[10px] top-[10px] z-[5] flex items-center gap-[2px] rounded-card bg-surface p-[3px] shadow-pop"
    >
      {boards.map((board) => (
        <button
          key={board.name}
          type="button"
          role="tab"
          aria-selected={board.active === true}
          className={cx(
            "inline-flex h-6 cursor-pointer items-center rounded-press border-0 px-[9px] text-note",
            board.active ? "bg-selected font-medium text-ink" : "bg-transparent text-muted hover:bg-hover",
            FOCUS_RING,
          )}
          onClick={() => onSelect?.(board.name)}
        >
          {board.name}
        </button>
      ))}
      <IconButton name="plus" label="New board" size={13} box={24} onClick={onAdd} />
    </div>
  )
}

/* ——— the agent's hand label on the shape it is editing ——— */

export function Presence({
  children,
  size = 15,
  className,
}: {
  readonly children: ReactNode
  readonly size?: 15 | 14
  readonly className?: string
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-[6px] rounded-press bg-surface px-2 py-[2px] font-hand text-amber shadow-card",
        size === 15 ? "text-hand" : "text-[14px]",
        className,
      )}
    >
      <StateDot state="needs" size={6} />
      {children}
    </span>
  )
}

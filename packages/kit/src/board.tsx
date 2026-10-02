/**
 * Board chrome — floating islands on the sheet: boards, zoom, the selection
 * island, presence, the tool strip with key hints. Values from gen_board.py
 * sheet_chrome / sheet and gen_s2kit.py island. Presentational: what a
 * press does is the sheet's (packages/renderer/src/boards/BoardCanvas.tsx).
 */

import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"

import { cx } from "./cx"
import { useTimers } from "./clock"
import { Icon, ToolGlyph, type ToolName } from "./icons"
import { Menu, type MenuItem } from "./overlays"
import { FOCUS_RING, IconButton } from "./primitives"
import { nothingBesidesTheSheet, useDismiss } from "./use-dismiss"

/* ——— the selection island and its parts ——— */

export function Island({
  children,
  className,
  label = "Selection",
  tall = false,
}: {
  readonly children: ReactNode
  readonly className?: string
  readonly label?: string
  /** The island's height follows what it holds — keys sized for a finger,
   *  or a row wrapped onto two — instead of the one 32px row. A prop, not a
   *  class laid over `h-8`: which of two height utilities wins is the order
   *  of the sheets on the page, and a station view's sheet can come later. */
  readonly tall?: boolean
}) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      className={cx(
        "inline-flex items-center gap-[10px] whitespace-nowrap rounded-card bg-surface px-[10px] shadow-pop",
        tall ? "h-auto" : "h-8",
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

export const SWATCHES: readonly SwatchName[] = ["ink", "accent", "green", "amber", "red", "faint"]

const SWATCH_BG: Readonly<Record<SwatchName, string>> = {
  ink: "bg-board-ink",
  accent: "bg-board-accent",
  green: "bg-board-green",
  amber: "bg-board-amber",
  red: "bg-board-brick",
  faint: "bg-board-muted",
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
  label,
  onPick,
}: {
  readonly children: ReactNode
  readonly on?: boolean
  readonly bold?: boolean
  readonly label?: string
  readonly onPick?: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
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
  strong,
  label,
  onPress,
}: {
  readonly children: ReactNode
  readonly danger?: boolean
  /** The primary verb (L1: 'Open beside', 'Delegate…' at 600). */
  readonly strong?: boolean
  readonly label?: string
  readonly onPress?: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className={cx(
        "cursor-pointer rounded-chip border-0 bg-transparent px-1 py-[2px] text-ui hover:bg-hover",
        danger ? "text-red" : "text-ink",
        strong && "font-semibold",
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
  ["comment", "N"],
]

export const TOOL_TITLE: Readonly<Record<ToolName, string>> = {
  select: "Select",
  hand: "Hand",
  smart: "Smart draw",
  rect: "Rectangle",
  diamond: "Diamond",
  ellipse: "Ellipse",
  arrow: "Arrow",
  line: "Line",
  pencil: "Pencil",
  text: "Text",
  eraser: "Eraser",
  comment: "Comment",
}

/** The phone's strip (page 3 M5): seven tools and a ⋯; the ⋯ sheet holds
 *  the rest (diamond · ellipse · line · text · eraser · colour · undo ·
 *  redo). Eight 44px cells are all 390px holds, and reviewing is the
 *  phone's likeliest board job (D3): Comment stands in the strip, one tap
 *  away, and Text rides the sheet (a shape's words are edited by a double
 *  tap on it from any tool). */
export const PHONE_STRIP_TOOLS: readonly ToolName[] = ["select", "hand", "smart", "rect", "arrow", "pencil", "comment"]
export const PHONE_STRIP_MORE: readonly ToolName[] = ["diamond", "ellipse", "line", "text", "eraser"]
/** Long-press on the phone's rect / arrow: the shapes behind them (h7). */
const LONG_PRESS_ALT: Partial<Record<ToolName, readonly ToolName[]>> = { rect: ["diamond", "ellipse"], arrow: ["line"] }
const LONG_PRESS_MS = 450
/** Where the phone's strip stands: above the chat drawer (M5). */
export const PHONE_STRIP_BOTTOM = 150

export function ToolStrip({
  active,
  tools,
  touch,
  keys = !touch,
  colour = "ink",
  coloursOpen,
  canUndo = true,
  canRedo = false,
  onPick,
  onUndo,
  onRedo,
  onColour,
  onPickColour,
  bottom = 12,
  redo = true,
  companion,
  badges,
}: {
  readonly active: ToolName
  /** A count a tool wears at its corner (the Comment tool's unsent
   *  drafts); absent or 0 draws nothing. */
  readonly badges?: Partial<Record<ToolName, number>>
  /** The phone's strip has no redo (slice 5). */
  readonly redo?: boolean
  /** The touch companion the strip serves, as a mark for the harness. */
  readonly companion?: string
  /** The tools shown, in order — the strip's eleven when absent. */
  readonly tools?: readonly ToolName[]
  /** 40px cells, no key letters (tablet, phone). */
  readonly touch?: boolean
  /** Key hints print only when a hardware keyboard is present. */
  readonly keys?: boolean
  /** The colour the next shape takes — the well. */
  readonly colour?: SwatchName
  /** The well's swatches, open above it. */
  readonly coloursOpen?: boolean
  readonly canUndo?: boolean
  readonly canRedo?: boolean
  readonly onPick?: (tool: ToolName) => void
  readonly onUndo?: () => void
  readonly onRedo?: () => void
  readonly onColour?: () => void
  readonly onPickColour?: (colour: SwatchName) => void
  /** Its distance from the sheet's bottom edge, px. */
  readonly bottom?: number
}) {
  const phone = companion === "phone"
  const cell = phone ? "w-11 h-11 pt-0" : touch ? "w-10 h-10 pt-0" : "w-[34px] h-9 pt-1"
  /* The phone's strip is its seven tools and a ⋯ sheet (h7) unless the
     caller names its own; the desktop's is every tool. */
  const shownTools = tools ?? (companion === "phone" ? PHONE_STRIP_TOOLS : undefined)
  const shown = shownTools === undefined ? TOOLS : TOOLS.filter(([tool]) => shownTools.includes(tool))
  const [more, setMore] = useState(false)
  const [alt, setAlt] = useState<ToolName | null>(null)
  /* The hold runs on the kit's timers (clock.ts). */
  const timers = useTimers()
  const hold = useRef<unknown>(null)
  const fired = useRef(false)
  /* The ⋯ sheet closes on its scrim and on Esc (ledger 285 #25); a press
     inside the sheet is the sheet's own (use-dismiss). */
  const closeMore = useCallback(() => setMore(false), [])
  useDismiss(more, nothingBesidesTheSheet, closeMore)
  const pressTool = (tool: ToolName) => {
    onPick?.(tool)
    setAlt(null)
    setMore(false)
  }
  const badgeOf = (tool: ToolName): number => badges?.[tool] ?? 0
  if (phone) {
    /* A ⋯ row's fact: whether the tool is on, and what waits on it. */
    const factOf = (tool: ToolName): string | undefined => {
      const words = [...(tool === active ? ["on"] : []), ...(badgeOf(tool) > 0 ? [`${badgeOf(tool)} draft${badgeOf(tool) === 1 ? "" : "s"}`] : [])]
      return words.length === 0 ? undefined : words.join(" · ")
    }
    const moreItems: readonly MenuItem[] = [
      ...PHONE_STRIP_MORE.map((tool) => { const fact = factOf(tool); return { label: TOOL_TITLE[tool], onSelect: () => pressTool(tool), ...(fact === undefined ? {} : { fact }) } }),
      { label: `Colour · ${colour}`, choice: { value: colour, options: SWATCHES.map((name) => ({ value: name, label: name })), onChoose: (value: string) => { onPickColour?.(value as SwatchName); setMore(false) } } },
      { label: "Undo", disabled: !canUndo, onSelect: () => { onUndo?.(); setMore(false) } },
      { label: "Redo", disabled: !canRedo, onSelect: () => { onRedo?.(); setMore(false) } },
    ]
    const releaseHold = () => {
      if (hold.current !== null) timers.clearTimeout(hold.current)
      hold.current = null
    }
    return (
      <div
        role="toolbar"
        aria-label="Tools"
        className="absolute left-1/2 z-[5] flex -translate-x-1/2 items-center gap-[2px] rounded-[12px] bg-surface p-1 shadow-pop"
        style={{ bottom }}
        data-companion={companion}
      >
        {shown.map(([tool]) => {
          /* The shapes behind this cell, and whether one of them stands in
             for it: the cell then wears that shape's glyph, pressed. */
          const behind = LONG_PRESS_ALT[tool]
          const standing = behind?.includes(active) ?? false
          return (
            <span key={tool} className="relative inline-flex">
              <button
                type="button"
                aria-label={TOOL_TITLE[tool]}
                title={TOOL_TITLE[tool]}
                aria-pressed={tool === active || standing}
                className={cx(
                  "relative flex cursor-pointer items-center justify-center rounded-card border-0",
                  cell,
                  tool === active || standing ? "bg-selected text-ink" : "bg-transparent text-muted",
                  FOCUS_RING,
                )}
                onPointerDown={() => {
                  if (behind === undefined) return
                  hold.current = timers.setTimeout(() => {
                    hold.current = null
                    fired.current = true
                    if (behind.length === 1) pressTool(behind[0]!)
                    else setAlt(tool)
                  }, LONG_PRESS_MS)
                }}
                onPointerUp={releaseHold}
                onPointerLeave={releaseHold}
                onClick={() => {
                  /* The click after a long press is the press's tail (codex #8). */
                  if (fired.current) {
                    fired.current = false
                    return
                  }
                  if (alt !== null) return
                  pressTool(tool)
                }}
              >
                <ToolGlyph name={standing ? active : tool} size={20} />
                {badgeOf(tool) > 0 ? (
                  <span data-badge="" aria-hidden="true" className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-accent px-1 text-center font-mono text-[9px] leading-4 text-accent-foreground">{badgeOf(tool)}</span>
                ) : null}
              </button>
              {alt === tool && behind !== undefined ? (
                <span role="group" aria-label={`${TOOL_TITLE[tool]} shapes`} className="absolute bottom-[calc(100%+8px)] left-1/2 flex -translate-x-1/2 gap-[2px] rounded-[12px] bg-surface p-1 shadow-pop">
                  {behind.map((choice) => (
                    <button key={choice} type="button" aria-label={TOOL_TITLE[choice]} className={cx("flex size-11 cursor-pointer items-center justify-center rounded-card border-0 bg-transparent text-muted", FOCUS_RING)} onClick={() => pressTool(choice)}>
                      <ToolGlyph name={choice} size={20} />
                    </button>
                  ))}
                </span>
              ) : null}
            </span>
          )
        })}
        <span className="relative inline-flex" data-menu-trigger={more ? "" : undefined}>
          <IconButton name="dots" label="More tools" size={20} box={44} className="rounded-card" active={more} onClick={() => setMore((open) => !open)} />
          {more ? <Menu items={moreItems} title={{ label: "Tools" }} /> : null}
        </span>
      </div>
    )
  }
  return (
    <div
      role="toolbar"
      aria-label="Tools"
      className="absolute left-1/2 z-[5] flex -translate-x-1/2 items-center gap-px rounded-pane bg-surface p-[3px] shadow-pop"
      style={{ bottom }}
      data-companion={companion}
    >
      {shown.map(([tool, key]) => (
        <button
          key={tool}
          type="button"
          aria-label={TOOL_TITLE[tool]}
          title={keys ? `${TOOL_TITLE[tool]} · ${key}` : TOOL_TITLE[tool]}
          aria-pressed={tool === active}
          className={cx(
            "relative flex cursor-pointer flex-col items-center justify-center gap-px rounded-tab border-0",
            cell,
            tool === active ? "bg-selected text-ink" : "bg-transparent text-muted hover:bg-hover",
            FOCUS_RING,
          )}
          onClick={() => onPick?.(tool)}
        >
          <span className="flex h-5 w-5 shrink-0 items-center justify-center"><ToolGlyph name={tool} /></span>
          {keys ? (
            <span className="font-mono text-[9px] leading-none text-faint">{key}</span>
          ) : null}
          {badgeOf(tool) > 0 ? (
            <span data-badge="" aria-hidden="true" className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-accent px-1 text-center font-mono text-[9px] leading-4 text-accent-foreground">{badgeOf(tool)}</span>
          ) : null}
        </button>
      ))}
      <span aria-hidden="true" className="mx-1 h-[22px] w-px bg-line-strong" />
      <span className="relative inline-flex">
        <button
          type="button"
          aria-label={`Colour · ${colour}`}
          title={keys ? `Colour · ${colour} · C` : `Colour · ${colour}`}
          aria-haspopup="true"
          aria-expanded={coloursOpen}
          data-colour={colour}
          className={cx(
            "flex cursor-pointer flex-col items-center justify-center gap-px rounded-tab border-0 bg-transparent hover:bg-hover",
            cell,
            FOCUS_RING,
          )}
          onClick={onColour}
        >
          <span className="flex h-5 w-5 shrink-0 items-center justify-center"><span
            className={cx(
              "size-[14px] rounded-full shadow-[0_0_0_2px_var(--color-surface),0_0_0_3px_var(--color-line-strong)]",
              SWATCH_BG[colour],
            )}
          /></span>
          {keys ? <span className="font-mono text-[9px] leading-none text-faint">C</span> : null}
        </button>
        {coloursOpen ? (
          <div
            role="group"
            aria-label="Colours"
            className="absolute bottom-[calc(100%+8px)] left-1/2 flex -translate-x-1/2 items-center gap-[7px] rounded-card bg-surface px-[10px] py-2 shadow-pop"
          >
            {SWATCHES.map((name) => (
              <IslandSwatch key={name} colour={name} on={name === colour} onPick={() => onPickColour?.(name)} />
            ))}
          </div>
        ) : null}
      </span>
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
      {redo ? (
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
      ) : null}
    </div>
  )
}

/* ——— zoom: fit · % · menu ——— */

export function ZoomPill({
  zoom,
  menuOpen,
  onFit,
  onActual,
  onMenu,
}: {
  /** The camera's scale, 1 = 100%. */
  readonly zoom: number
  readonly menuOpen?: boolean
  readonly onFit?: () => void
  /** The % press: 1:1 (⇧0). */
  readonly onActual?: () => void
  readonly onMenu?: (anchor: HTMLElement) => void
}) {
  const percent = Math.round(zoom * 100)
  return (
    <div className="absolute right-[10px] top-[10px] z-[5] flex items-center gap-[2px] rounded-card bg-surface p-[3px] shadow-pop">
      <button
        type="button"
        aria-label="Fit the drawing"
        title="Fit · ⇧1"
        className={cx(
          "inline-flex h-6 cursor-pointer items-center rounded-press border-0 bg-transparent px-2 text-meta text-muted hover:bg-hover",
          FOCUS_RING,
        )}
        onClick={onFit}
      >
        fit
      </button>
      <span aria-hidden="true" className="h-[14px] w-px bg-line-strong" />
      <button
        type="button"
        aria-label="Zoom to 100%"
        title="1:1 · ⇧0"
        data-zoom={percent}
        className={cx("inline-flex h-6 cursor-pointer items-center rounded-press border-0 bg-transparent px-2 font-mono text-fact text-ink hover:bg-hover", FOCUS_RING)}
        onClick={onActual}
      >
        {percent}%
      </button>
      <IconButton
        name="chevron_d"
        label="Zoom menu"
        size={12}
        box={24}
        className="!w-[22px]"
        active={menuOpen}
        onClick={onMenu === undefined ? undefined : (event) => onMenu(event.currentTarget)}
      />
    </div>
  )
}

/* ——— boards: name pills · + ——— */

export type BoardPill = {
  readonly id?: string
  readonly name: string
  readonly active?: boolean
}

export function BoardTabs({
  boards,
  renaming,
  onSelect,
  onAdd,
  onRename,
  onMore,
  menuOpen,
  onPointerDown,
  touch,
  className,
}: {
  readonly boards: readonly BoardPill[]
  /** Under a finger the pills stand 40px (h7). */
  readonly touch?: boolean
  /** The pill whose name is a field (double-click; Enter saves, Esc cancels). */
  readonly renaming?: { readonly id: string; readonly value: string; readonly onInput: (value: string) => void; readonly onCommit: () => void; readonly onCancel: () => void }
  readonly onSelect?: (id: string) => void
  readonly onAdd?: () => void
  /** Double-click on a pill: rename it. */
  readonly onRename?: (id: string) => void
  /** The pill's ⋯ (right-click, or the ⋯ that appears beside the island on
   *  hover): archive lives there. */
  readonly onMore?: (id: string, at: { readonly x: number; readonly y: number }) => void
  /** The active pill's menu stands open: the ⋯ stays, pressed (the rows'
   *  rule, ledger 272). */
  readonly menuOpen?: boolean
  /** The island under the hand: the sheet may carry it to the window's
   *  edge (h4 detach). */
  readonly onPointerDown?: (event: PointerEvent<HTMLElement>) => void
  readonly className?: string
}) {
  const active = boards.find((board) => board.active)
  const keyOf = (board: BoardPill): string => board.id ?? board.name
  return (
    <div
      role="tablist"
      aria-label="Boards"
      data-boards-island=""
      className={cx(
        "group/boards absolute left-[10px] top-[10px] z-[5] flex items-center gap-[2px] rounded-card bg-surface p-[3px] shadow-pop",
        className,
      )}
      onPointerDown={onPointerDown}
    >
      {boards.map((board) =>
        renaming !== undefined && renaming.id === keyOf(board) ? (
          <input
            key={keyOf(board)}
            aria-label="Board name"
            autoFocus
            value={renaming.value}
            className="h-6 w-[120px] rounded-press border border-line-strong bg-surface px-[8px] font-sans text-meta font-medium text-ink outline-none"
            onInput={(event) => renaming.onInput((event.target as HTMLInputElement).value)}
            onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
              if (event.key === "Enter") {
                event.preventDefault()
                renaming.onCommit()
              } else if (event.key === "Escape") {
                event.preventDefault()
                event.stopPropagation()
                renaming.onCancel()
              }
            }}
            onBlur={renaming.onCommit}
          />
        ) : (
          <button
            key={keyOf(board)}
            type="button"
            role="tab"
            aria-selected={board.active === true}
            data-board-pill={keyOf(board)}
            className={cx(
              "inline-flex cursor-pointer items-center rounded-press border-0 px-[9px] text-meta",
              touch ? "h-10" : "h-6",
              board.active ? "bg-selected font-medium text-ink" : "bg-transparent text-muted hover:bg-hover",
              FOCUS_RING,
            )}
            onClick={() => onSelect?.(keyOf(board))}
            onDoubleClick={() => onRename?.(keyOf(board))}
            onContextMenu={
              onMore === undefined
                ? undefined
                : (event) => {
                    event.preventDefault()
                    onMore(keyOf(board), { x: event.clientX, y: event.clientY })
                  }
            }
          >
            {board.name}
          </button>
        ),
      )}
      <IconButton name="plus" label="New board" size={13} box={touch ? 40 : 24} onClick={onAdd} />
      {active === undefined || onMore === undefined ? null : (
        /* The pill's ⋯: beside the island on hover, so the island keeps its
           drawn width; right-click on a pill opens the same menu. The 4px of
           air is PADDING inside the hovered box, never a margin outside it —
           a gap the pointer crossed lost the hover and the ⋯ with it
           (ledger 272); while the menu stands the ⋯ stays, pressed. */
        <span
          data-boards-more=""
          className={cx(
            "absolute left-full top-0 h-[30px] items-center pl-1",
            menuOpen === true ? "inline-flex" : "hidden group-hover/boards:inline-flex has-[:focus-visible]:inline-flex",
          )}
        >
          <IconButton
            name="dots"
            label={`Board menu · ${active.name}`}
            size={13}
            box={24}
            active={menuOpen === true}
            className="rounded-card bg-surface shadow-pop"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              onMore(keyOf(active), { x: rect.left, y: rect.bottom + 2 })
            }}
          />
        </span>
      )}
    </div>
  )
}

/* ——— the agent's hand label on the shape it is editing, in its ring's colour ——— */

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
        "inline-flex items-center gap-[6px] rounded-press bg-surface px-2 py-[2px] text-board-presence shadow-card",
        size === 15 ? "text-ui" : "text-meta",
        className,
      )}
    >
      <span aria-hidden="true" className="inline-block size-[6px] flex-none rounded-full bg-board-presence" />
      {children}
    </span>
  )
}

/* ——— the dock: the 40px strip that stands for a detached sheet ——— */

export function Dock({
  name,
  tooltip,
  onBringBack,
}: {
  readonly name: string
  readonly tooltip: string
  readonly onBringBack?: () => void
}) {
  const [tip, setTip] = useState(false)
  return (
    <div
      data-dock=""
      className="relative flex w-10 flex-none flex-col items-center gap-[6px] border-l border-line bg-paper pt-[10px]"
    >
      <span
        className="relative inline-flex"
        onPointerEnter={() => setTip(true)}
        onPointerLeave={() => setTip(false)}
        onFocus={() => setTip(true)}
        onBlur={() => setTip(false)}
      >
        <IconButton name="shapes" label={tooltip} size={16} active onClick={onBringBack} />
        <span
          aria-hidden="true"
          className="absolute bottom-[2px] right-[2px] inline-grid size-3 place-items-center rounded-[3px] bg-surface text-muted"
        >
          <Icon name="external" size={9} />
        </span>
      </span>
      {tip ? (
        <span
          role="tooltip"
          className="pointer-events-none absolute right-11 top-[44px] z-[8] whitespace-nowrap rounded-press bg-ink px-2 py-[5px] text-meta text-paper"
          data-dock-tip=""
        >
          {tooltip}
        </span>
      ) : null}
    </div>
  )
}

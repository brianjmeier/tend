
import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"

import { cx } from "./cx"
import { useTimers } from "./clock"
import { Icon, ToolGlyph, type ToolName } from "./icons"
import { Menu, type MenuItem } from "./overlays"
import { FOCUS_RING, IconButton } from "./primitives"
import { nothingBesidesTheSheet, useDismiss } from "./use-dismiss"
import { NavArrows, type NavKeys, type PaneNav } from "./panes"


export function Island({
  children,
  className,
  label = "Selection",
  tall = false,
}: {
  readonly children: ReactNode
  readonly className?: string
  readonly label?: string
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

export const PHONE_STRIP_TOOLS: readonly ToolName[] = ["select", "hand", "smart", "rect", "arrow", "pencil", "comment"]
export const PHONE_STRIP_MORE: readonly ToolName[] = ["diamond", "ellipse", "line", "text", "eraser"]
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
  readonly badges?: Partial<Record<ToolName, number>>
  readonly redo?: boolean
  readonly companion?: string
  readonly tools?: readonly ToolName[]
  readonly touch?: boolean
  readonly keys?: boolean
  readonly colour?: SwatchName
  readonly coloursOpen?: boolean
  readonly canUndo?: boolean
  readonly canRedo?: boolean
  readonly onPick?: (tool: ToolName) => void
  readonly onUndo?: () => void
  readonly onRedo?: () => void
  readonly onColour?: () => void
  readonly onPickColour?: (colour: SwatchName) => void
  readonly bottom?: number
}) {
  const phone = companion === "phone"
  const cell = phone ? "w-11 h-11 pt-0" : touch ? "w-10 h-10 pt-0" : "w-[34px] h-9 pt-1"
  const shownTools = tools ?? (companion === "phone" ? PHONE_STRIP_TOOLS : undefined)
  const shown = shownTools === undefined ? TOOLS : TOOLS.filter(([tool]) => shownTools.includes(tool))
  const [more, setMore] = useState(false)
  const [alt, setAlt] = useState<ToolName | null>(null)
  const timers = useTimers()
  const hold = useRef<unknown>(null)
  const fired = useRef(false)
  const closeMore = useCallback(() => setMore(false), [])
  useDismiss(more, nothingBesidesTheSheet, closeMore)
  const pressTool = (tool: ToolName) => {
    onPick?.(tool)
    setAlt(null)
    setMore(false)
  }
  const badgeOf = (tool: ToolName): number => badges?.[tool] ?? 0
  if (phone) {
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


export function ZoomPill({
  zoom,
  menuOpen,
  onFit,
  onActual,
  onMenu,
}: {
  readonly zoom: number
  readonly menuOpen?: boolean
  readonly onFit?: () => void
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


export type BoardPill = {
  readonly id?: string
  readonly name: string
  readonly active?: boolean
}

export type BoardStep = { readonly label: string; readonly go: () => void }

const BOARD_KEYS: NavKeys = { back: "⌥←", forward: "⌥→" }

export function BoardSteps({ back, forward, touch }: { readonly back: BoardStep | null; readonly forward: BoardStep | null; readonly touch: boolean }) {
  const nav: PaneNav = {
    back: back === null ? null : back.label,
    forward: forward === null ? null : forward.label,
    onBack: () => back?.go(),
    onForward: () => forward?.go(),
  }
  return (
    <span data-board-steps="" className="inline-flex shrink-0 items-center pr-[2px]">
      <NavArrows nav={nav} box={touch ? 40 : 24} size={13} keys={BOARD_KEYS} />
    </span>
  )
}

export type BoardGoStanding = { readonly kind: "live" } | { readonly kind: "stale"; readonly word: string | null }

export type BoardGoMark = { readonly board: string; readonly title: string; readonly standing: BoardGoStanding }

export type BoardGoHow = "here" | "window"

export function BoardGo({ mark, onGo }: { readonly mark: BoardGoMark; readonly onGo: (how: BoardGoHow) => void }) {
  const press = (event: { readonly metaKey: boolean; readonly ctrlKey: boolean }) => onGo(event.metaKey || event.ctrlKey ? "window" : "here")
  const { standing } = mark
  if (standing.kind === "live") {
    return (
      <button
        type="button"
        data-board-go=""
        aria-label={`Go to ${mark.board}`}
        title={mark.title}
        className={cx("inline-flex size-5 cursor-pointer items-center justify-center rounded-press border-0 bg-surface p-0 text-accent-text hover:bg-hover", FOCUS_RING)}
        onClick={press}
      >
        <Icon name="arrow_ur" size={14} />
      </button>
    )
  }
  return (
    <button
      type="button"
      data-board-go="stale"
      aria-label={`Go to ${mark.board}${standing.word === null ? "" : ` — ${standing.word}`}`}
      title={mark.title}
      className={cx("inline-flex h-5 cursor-pointer items-center gap-[3px] whitespace-nowrap rounded-press border-0 bg-surface px-[3px] text-meta text-muted hover:bg-hover", FOCUS_RING)}
      onClick={press}
    >
      <Icon name="arrow_ur" size={12} />
      {standing.word === null ? null : <span>{standing.word}</span>}
    </button>
  )
}

export function BoardTabs({
  lead,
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
  readonly lead?: ReactNode
  readonly boards: readonly BoardPill[]
  readonly touch?: boolean
  readonly renaming?: { readonly id: string; readonly value: string; readonly onInput: (value: string) => void; readonly onCommit: () => void; readonly onCancel: () => void }
  readonly onSelect?: (id: string) => void
  readonly onAdd?: () => void
  readonly onRename?: (id: string) => void
  readonly onMore?: (id: string, at: { readonly x: number; readonly y: number }) => void
  readonly menuOpen?: boolean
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
        "group/boards absolute left-[10px] z-[5] flex items-center gap-[2px] rounded-card bg-surface p-[3px] shadow-pop",
        touch ? "top-[48px]" : "top-[10px]",
        className,
      )}
      style={{ maxWidth: `calc(100% - ${touch || active === undefined || onMore === undefined ? 20 : 48}px)` }}
      onPointerDown={onPointerDown}
    >
      {lead}
      <div data-board-tabs-scroll="" className="flex min-w-0 flex-1 items-center gap-[2px] overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" onPointerDown={(event) => { if (event.target === event.currentTarget) event.stopPropagation() }}>
      {boards.map((board) =>
        renaming !== undefined && renaming.id === keyOf(board) ? (
          <input
            key={keyOf(board)}
            aria-label="Board name"
            autoFocus
            value={renaming.value}
            className="h-6 w-[120px] shrink-0 rounded-press border border-line-strong bg-surface px-[8px] font-sans text-meta font-medium text-ink outline-none"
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
            title={board.name}
            className={cx(
              "inline-flex max-w-[180px] shrink-0 cursor-pointer items-center whitespace-nowrap rounded-press border-0 px-[9px] text-meta",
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
            <span className="min-w-0 truncate">{board.name}</span>
          </button>
        ),
      )}
      </div>
      <span className="shrink-0"><IconButton name="plus" label="New board" size={13} box={touch ? 40 : 24} onClick={onAdd} /></span>
      {active === undefined || onMore === undefined ? null : (
        <span
          data-boards-more=""
          className={cx(
            touch ? "inline-flex h-10 shrink-0" : "absolute left-full top-0 h-[30px] items-center pl-1",
            !touch && (menuOpen === true ? "inline-flex" : "hidden group-hover/boards:inline-flex group-focus-within/boards:inline-flex has-[:focus-visible]:inline-flex"),
          )}
        >
          <IconButton
            name="dots"
            label={`Board menu · ${active.name}`}
            size={13}
            box={touch ? 40 : 24}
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

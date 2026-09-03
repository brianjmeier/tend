/**
 * A pane's chrome: the tab strip (icon · name · state dot · ×; + adds a
 * tab; split and ⋯ at the end) and the session header (name · crumb line ·
 * state · board · ⋯). Values from gen_s2.py pane_tab / pane / session_head.
 */

import type { KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from "react"

import { cx } from "./cx"
import { Icon, type IconName } from "./icons"
import { FOCUS_RING, IconButton, STATE_WORD, StateDot, StateWord, type LifeState } from "./primitives"

export type TabKind =
  | "session"
  | "desk"
  | "context"
  | "prs"
  | "term"
  | "inbox"
  | "archive"
  | "settings"
  /** A pane just split, holding nothing yet (h2: + opens ⌘K 'open here'). */
  | "empty"

const TAB_ICON: Readonly<Record<TabKind, IconName>> = {
  session: "leaf",
  desk: "git",
  context: "users",
  prs: "git",
  term: "terminal",
  inbox: "inbox",
  archive: "archive",
  settings: "settings",
  empty: "search",
}

export function PaneTab({
  label,
  kind,
  active,
  state,
  tabId,
  id,
  controls,
  closable = true,
  onSelect,
  onClose,
  onPointerDown,
  onContextMenu,
}: {
  readonly label: string
  readonly kind: TabKind
  readonly active?: boolean
  readonly state?: LifeState
  /** The tab's id, for the strip's geometry and the tests. */
  readonly tabId?: string
  /** The tab's element id and the panel it controls (WAI-ARIA tabs). */
  readonly id?: string
  readonly controls?: string
  /** A window of its own holds one tab that cannot close. */
  readonly closable?: boolean
  readonly onSelect?: () => void
  readonly onClose?: () => void
  readonly onPointerDown?: (event: PointerEvent<HTMLElement>) => void
  readonly onContextMenu?: (event: MouseEvent<HTMLElement>) => void
}) {
  return (
    <div
      role="tab"
      id={id}
      aria-selected={active === true}
      aria-controls={controls}
      /* Roving: only the active tab is in the tab order; ←/→ move. */
      tabIndex={active ? 0 : -1}
      data-tab-id={tabId}
      data-workspace-tab-id={tabId}
      className={cx(
        "-mb-px flex h-8 max-w-[260px] cursor-pointer select-none items-center gap-[7px] whitespace-nowrap rounded-t-tab border px-[10px] text-ui font-medium",
        active
          ? "border-line border-b-surface bg-surface text-ink"
          : "border-transparent bg-transparent text-muted hover:bg-hover",
        FOCUS_RING,
      )}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          onSelect?.()
        }
      }}
      onPointerDown={onPointerDown}
      onContextMenu={onContextMenu}
      onAuxClick={(event) => {
        if (event.button === 1) onClose?.()
      }}
    >
      <span className="text-muted">
        <Icon name={TAB_ICON[kind]} size={13} />
      </span>
      <span className="truncate">{label}</span>
      {state === undefined ? null : (
        <>
          <StateDot state={state} size={6} />
          <span className="sr-only">{STATE_WORD[state]}</span>
        </>
      )}
      {active && closable ? (
        <button
          type="button"
          aria-label={`Close ${label}`}
          className={cx("ml-[2px] flex cursor-pointer rounded-chip border-0 bg-transparent p-0 text-faint hover:bg-hover", FOCUS_RING)}
          onClick={(event) => {
            event.stopPropagation()
            onClose?.()
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <Icon name="x" size={11} />
        </button>
      ) : null}
    </div>
  )
}

export function PaneTabs({
  children,
  onAdd,
  onSplit,
  onMore,
  moreOpen,
  onKeyDown,
  insetLeft,
  className,
}: {
  readonly children: ReactNode
  readonly onAdd?: () => void
  readonly onSplit?: () => void
  readonly onMore?: (anchor: HTMLElement) => void
  readonly moreOpen?: boolean
  readonly onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void
  /** Extra left padding, px (the window's lights beside a folded rail). */
  readonly insetLeft?: number
  readonly className?: string
}) {
  return (
    <div
      role="tablist"
      data-pane-strip=""
      data-tauri-drag-region=""
      onKeyDown={onKeyDown}
      className={cx(
        "flex h-10 flex-none items-end border-b border-line bg-paper px-2 pt-2",
        className,
      )}
      style={insetLeft === undefined ? undefined : { paddingLeft: 8 + insetLeft }}
    >
      {/* The tabs scroll sideways past the width (ledger 52); the 33px box
          with its 1px bottom padding keeps the active tab's -1px overlap of
          the strip's line inside the scroller. */}
      {/* The strip's empty room is the window's drag region (double-click
          zooms, Tauri's own rule); the tabs, +, split and ⋯ are children
          without the attribute, so they stay presses (Brian, notes 3). */}
      <div
        data-pane-tabs=""
        data-tauri-drag-region=""
        className="-mb-px flex h-[33px] min-w-0 flex-1 items-end gap-[2px] overflow-x-auto overflow-y-hidden pb-px [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {children}
        <IconButton name="plus" label="New tab" size={13} box={26} className="mb-[3px]" onClick={onAdd} />
      </div>
      <div className="mb-[3px] ml-[2px] flex flex-none gap-px">
        <IconButton name="split" label="Split right" size={14} box={26} onClick={onSplit} />
        <IconButton
          name="dots"
          label="Pane menu"
          size={14}
          box={26}
          active={moreOpen}
          onClick={onMore === undefined ? undefined : (event) => onMore(event.currentTarget)}
        />
      </div>
    </div>
  )
}

export function SessionHeader({
  name,
  meta,
  state,
  word,
  inside,
  detached,
  sheetOpen,
  link,
  editing,
  menuOpen,
  menu,
  onRename,
  onRenameSubmit,
  onRenameCancel,
  onBoard,
  onMore,
}: {
  readonly name: string
  /** context · machine · repo/branch · model · age. */
  readonly meta: string
  readonly state: LifeState
  readonly word: string
  /** Background workers under this session: 'N inside'. */
  readonly inside?: number
  /** The sheet is out in its own window: the toggle wears the window glyph
   *  (gen_board.py view_switch 'window'). */
  readonly detached?: boolean
  /** The sheet is open beside the chat: the toggle is pressed. */
  readonly sheetOpen?: boolean
  /** A board's box stands for this session (page 4): the chip in the crumb
   *  line — shapes glyph · board › box — jumps back to the shape. */
  readonly link?: { readonly board: string; readonly box: string; readonly title?: string; readonly onJump?: () => void }
  /** The name is a field: Enter saves, Esc cancels (h3). */
  readonly editing?: boolean
  readonly menuOpen?: boolean
  /** The ⋯ menu, placed under the header's right end while open. */
  readonly menu?: ReactNode
  readonly onRename?: () => void
  readonly onRenameSubmit?: (name: string) => void
  readonly onRenameCancel?: () => void
  readonly onBoard?: () => void
  readonly onMore?: (anchor: HTMLElement) => void
}) {
  return (
    <div className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3" data-tauri-drag-region="">
      <div className="min-w-0">
        {editing ? (
          <input
            aria-label="Session name"
            autoFocus
            defaultValue={name}
            className="block w-full min-w-[240px] border-0 bg-transparent p-0 font-sans text-pane-title font-semibold text-ink outline-none"
            onKeyDownCapture={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                onRenameSubmit?.((event.target as HTMLInputElement).value.trim())
              } else if (event.key === "Escape") {
                event.preventDefault()
                event.stopPropagation()
                onRenameCancel?.()
              }
            }}
            onBlur={() => onRenameCancel?.()}
          />
        ) : (
          <button
            type="button"
            title="Rename · R"
            className={cx(
              "block max-w-full cursor-text truncate rounded-chip border-0 bg-transparent p-0 text-left text-pane-title font-semibold text-ink",
              FOCUS_RING,
            )}
            onClick={onRename}
          >
            {name}
          </button>
        )}
        <div className="flex items-center gap-[6px] truncate text-meta text-muted">
          <span className="truncate">{meta}</span>
          {link === undefined ? null : (
            <>
              <span className="text-faint">·</span>
              <button
                type="button"
                data-link-chip=""
                title={link.title ?? `${link.board} › ${link.box}`}
                className={cx(
                  "inline-flex flex-none cursor-pointer items-center gap-1 rounded-[4px] border-0 bg-accent-wash px-[6px] text-[11px] leading-[1.4] text-accent-text hover:underline",
                  FOCUS_RING,
                )}
                onClick={link.onJump}
              >
                <Icon name="shapes" size={11} />
                {link.board} › {link.box}
              </button>
            </>
          )}
        </div>
      </div>
      {inside === undefined || inside === 0 ? null : (
        <span className="ml-2 inline-flex items-center gap-[6px] whitespace-nowrap font-mono text-fact text-muted">
          <Icon name="users" size={12} />
          {inside} inside
        </span>
      )}
      <span className="flex-1" data-tauri-drag-region="" />
      <StateWord state={state}>{word}</StateWord>
      <span className="relative inline-flex">
        <IconButton name="shapes" label="Board · B" size={16} active={sheetOpen === true || detached === true} onClick={onBoard} />
        {detached ? (
          <span
            aria-hidden="true"
            data-sheet-out=""
            className="absolute bottom-[3px] right-[3px] inline-grid size-3 place-items-center rounded-[3px] bg-surface text-muted"
          >
            <Icon name="external" size={9} />
          </span>
        ) : null}
      </span>
      <IconButton
        name="dots"
        label="More"
        size={15}
        active={menuOpen}
        onClick={onMore === undefined ? undefined : (event) => onMore(event.currentTarget)}
      />
      {menuOpen && menu !== undefined ? (
        <div className="absolute right-2 top-11 z-[3]">{menu}</div>
      ) : null}
    </div>
  )
}

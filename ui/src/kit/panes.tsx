/**
 * A pane's chrome: the tab strip (icon · name · state dot · ×; + adds a
 * tab; split and ⋯ at the end) and the session header (name · crumb line ·
 * state · board · ⋯). Values from gen_s2.py pane_tab / pane / session_head.
 */

import type { ReactNode } from "react"

import { cx } from "./cx"
import { Icon, type IconName } from "./icons"
import { FOCUS_RING, IconButton, StateWord, type LifeState } from "./primitives"

export type TabKind =
  | "session"
  | "desk"
  | "context"
  | "prs"
  | "term"
  | "inbox"
  | "archive"
  | "settings"

const TAB_ICON: Readonly<Record<TabKind, IconName>> = {
  session: "leaf",
  desk: "git",
  context: "users",
  prs: "git",
  term: "terminal",
  inbox: "inbox",
  archive: "archive",
  settings: "settings",
}

export function PaneTab({
  label,
  kind,
  active,
  state,
  onSelect,
  onClose,
}: {
  readonly label: string
  readonly kind: TabKind
  readonly active?: boolean
  readonly state?: LifeState
  readonly onSelect?: () => void
  readonly onClose?: () => void
}) {
  return (
    <div
      role="tab"
      aria-selected={active === true}
      tabIndex={0}
      className={cx(
        "-mb-px flex h-8 max-w-[260px] cursor-pointer items-center gap-[7px] whitespace-nowrap rounded-t-tab border px-[10px] text-ui font-medium",
        active
          ? "border-line border-b-surface bg-surface text-ink"
          : "border-transparent bg-transparent text-muted hover:bg-hover",
        FOCUS_RING,
      )}
      onClick={onSelect}
    >
      <span className="text-muted">
        <Icon name={TAB_ICON[kind]} size={13} />
      </span>
      <span className="truncate">{label}</span>
      {state === undefined ? null : <StateWord state={state} size={6}>{null}</StateWord>}
      {active ? (
        <button
          type="button"
          aria-label={`Close ${label}`}
          className="ml-[2px] flex cursor-pointer border-0 bg-transparent p-0 text-faint"
          onClick={(event) => {
            event.stopPropagation()
            onClose?.()
          }}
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
  className,
}: {
  readonly children: ReactNode
  readonly onAdd?: () => void
  readonly onSplit?: () => void
  readonly onMore?: () => void
  readonly className?: string
}) {
  return (
    <div
      role="tablist"
      className={cx(
        "flex h-10 items-end gap-[2px] border-b border-line bg-paper px-2 pt-2",
        className,
      )}
    >
      {children}
      <IconButton name="plus" label="New tab" size={13} box={26} className="mb-[3px]" onClick={onAdd} />
      <span className="flex-1" />
      <div className="mb-[3px] flex gap-px">
        <IconButton name="split" label="Split right" size={14} box={26} onClick={onSplit} />
        <IconButton name="dots" label="More" size={14} box={26} onClick={onMore} />
      </div>
    </div>
  )
}

export function SessionHeader({
  name,
  meta,
  state,
  word,
  detached,
  menuOpen,
  menu,
  onRename,
  onBoard,
  onMore,
}: {
  readonly name: string
  /** context · machine · repo/branch · model · age. */
  readonly meta: string
  readonly state: LifeState
  readonly word: string
  /** The sheet is out in its own window: the toggle wears the window glyph. */
  readonly detached?: boolean
  readonly menuOpen?: boolean
  /** The ⋯ menu, placed under the header's right end while open. */
  readonly menu?: ReactNode
  readonly onRename?: () => void
  readonly onBoard?: () => void
  readonly onMore?: () => void
}) {
  return (
    <div className="relative flex h-[50px] items-center gap-[10px] border-b border-line pl-5 pr-3">
      <div className="min-w-0">
        <div
          className="flex items-center gap-2 truncate text-pane-title font-semibold text-ink"
          onClick={onRename}
        >
          {name}
        </div>
        <div className="truncate text-meta text-muted">{meta}</div>
      </div>
      <span className="flex-1" />
      <StateWord state={state}>{word}</StateWord>
      <IconButton
        name={detached ? "external" : "shapes"}
        label="Board · B"
        size={15}
        onClick={onBoard}
      />
      <IconButton name="dots" label="More" size={15} active={menuOpen} onClick={onMore} />
      {menuOpen && menu !== undefined ? (
        <div className="absolute right-2 top-11 z-[3]">{menu}</div>
      ) : null}
    </div>
  )
}

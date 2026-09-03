/**
 * What floats: the ⋯ menu, the ⌘K palette, and the three undrawn pieces
 * built from h8 — banner (icon · sentence · Retry), toast (a refusal, 4s)
 * and confirm (Kill, Archive all resting, revoke a device). Values from
 * gen_s2kit.py menu / pal and gen_s2.py palette.
 */

import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react"

import { cx } from "./cx"
import { Icon, type IconName } from "./icons"
import { FOCUS_RING, Kbd, Press, StateDot, type DotState } from "./primitives"

/* ——— menu ——— */

export type MenuItem = {
  readonly label: string
  readonly kbd?: string
  /** A value beside the label as a mono fact (the context menu's 'Kimi K3',
   *  'dev-brian', 'outdated', '1', '⌘W' — gen_s2.py contexts menu). */
  readonly fact?: string
  readonly danger?: boolean
  readonly disabled?: boolean
  /** The reason, when disabled. */
  readonly title?: string
  /** A fact row: ink label, faint value, no hover, no verb (the context
   *  menu's Machine when the pin is where it should be). */
  readonly inert?: boolean
  readonly onSelect?: () => void
}

export function Menu({
  items,
  active,
  width = 200,
  className,
}: {
  readonly items: readonly MenuItem[]
  /** The highlighted row (keyboard or pointer). */
  readonly active?: number
  readonly width?: number
  readonly className?: string
}) {
  return (
    <div
      role="menu"
      className={cx("rounded-menu bg-surface p-1 shadow-pop", className)}
      style={{ width }}
    >
      {items.map((item, index) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          title={item.title}
          data-inert={item.inert ? "" : undefined}
          tabIndex={item.inert ? -1 : undefined}
          className={cx(
            "flex h-7 w-full items-center justify-between rounded-row border-0 px-[10px] text-left text-ui",
            item.inert ? "cursor-default" : "cursor-pointer",
            item.danger ? "text-red" : "text-ink",
            index === active && !item.inert ? "bg-hover" : "bg-transparent",
            item.inert ? "" : "enabled:hover:bg-hover",
            "disabled:cursor-default disabled:opacity-40",
            FOCUS_RING,
          )}
          onClick={item.onSelect}
        >
          <span>{item.label}</span>
          {item.kbd === undefined ? null : <Kbd>{item.kbd}</Kbd>}
          {item.fact === undefined ? null : <span className="font-mono text-fact text-faint">{item.fact}</span>}
        </button>
      ))}
    </div>
  )
}

/* ——— palette ——— */

export type PaletteRowProps = {
  /** The option's element id (aria-activedescendant on the field). */
  readonly id?: string
  readonly icon: IconName
  readonly label: string
  readonly sub?: string
  readonly kbd?: string
  readonly state?: DotState
  readonly selected?: boolean
  /** The shell's ⌘K rows are 36px with a 15px icon (page 1); the page-2
   *  sheet's 34px with 14. */
  readonly size?: "sheet" | "shell"
  readonly onSelect?: () => void
  readonly onHover?: () => void
}

export function PaletteRow({ id, icon, label, sub, kbd, state, selected, size = "sheet", onSelect, onHover }: PaletteRowProps) {
  return (
    <div
      role="option"
      id={id}
      aria-selected={selected === true}
      className={cx(
        "flex cursor-pointer items-center gap-[10px] rounded-tab px-3",
        size === "shell" ? "h-9" : "h-[34px]",
        selected ? "bg-selected" : "bg-transparent hover:bg-hover",
      )}
      onClick={onSelect}
      onPointerMove={onHover}
    >
      <span className="text-muted">
        <Icon name={icon} size={size === "shell" ? 15 : 14} />
      </span>
      <span className={cx("truncate text-ink", size === "shell" ? "text-[13.5px]" : "text-row-title")}>{label}</span>
      {state === undefined ? null : <StateDot state={state} size={6} />}
      {sub === undefined ? null : <span className="truncate text-note text-faint">{sub}</span>}
      <span className="flex-1" />
      {kbd === undefined ? null : <Kbd>{kbd}</Kbd>}
    </div>
  )
}

export type PaletteSection = {
  /** Actions / Sessions / Pull requests / Plans / Contexts — shown only
   *  when the section has matches. */
  readonly label?: string
  readonly rows: readonly PaletteRowProps[]
}

export function Palette({
  query,
  onQuery,
  onKeyDown,
  sections,
  foot,
  width = 520,
  size = "sheet",
  className,
}: {
  readonly query: string
  readonly onQuery?: (query: string) => void
  /** The field's keys, captured: ↑↓ ↵ ⌘↵ Esc are the shell's. */
  readonly onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
  readonly sections: readonly PaletteSection[]
  /** The key hints line under the rows. */
  readonly foot?: ReactNode
  readonly width?: number
  /** shell = the ⌘K geometry on page 1 (48px head, 15px, 36px rows). */
  readonly size?: "sheet" | "shell"
  readonly className?: string
}) {
  const filled = sections.filter((section) => section.rows.length > 0)
  const shell = size === "shell"
  const listId = useId()
  const activeId = filled.flatMap((section) => section.rows).find((row) => row.selected)?.id
  return (
    <div
      role="dialog"
      aria-label="Jump to"
      className={cx("overflow-hidden rounded-palette bg-surface shadow-pop", className)}
      style={{ width }}
    >
      <div
        className={cx(
          "flex items-center gap-[10px] border-b border-line text-ink",
          shell ? "h-12 px-4 text-[15px]" : "h-11 px-[14px] text-[14px]",
        )}
      >
        <span className="text-muted">
          <Icon name="search" size={shell ? 16 : 15} />
        </span>
        <input
          aria-label="Jump to"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          autoFocus={shell}
          className={cx(
            "min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-ink outline-none placeholder:text-faint",
            shell ? "text-[15px]" : "text-[14px]",
          )}
          value={query}
          placeholder="Jump to…"
          /* onInput fires where React's delegated onChange does not (the ui test-dom). */
          onInput={(event) => onQuery?.((event.target as HTMLInputElement).value)}
          onKeyDownCapture={onKeyDown}
        />
      </div>
      <div role="listbox" id={listId} className="max-h-[60vh] overflow-y-auto p-[6px]">
        {filled.length === 0 ? (
          <div className="px-3 py-2 text-row-title text-muted">No matches</div>
        ) : (
          filled.map((section, index) => (
            <div key={section.label ?? index}>
              {section.label === undefined ? null : (
                <div className="px-3 pb-1 pt-[6px] text-eyebrow uppercase tracking-[.04em] text-faint">
                  {section.label}
                </div>
              )}
              {section.rows.map((row) => (
                <PaletteRow key={`${row.label} ${row.sub ?? ""}`} size={size} {...row} />
              ))}
            </div>
          ))
        )}
      </div>
      {foot === undefined ? null : (
        <div className="flex h-[34px] items-center gap-[14px] border-t border-line px-[14px] text-meta text-faint">
          {foot}
        </div>
      )}
    </div>
  )
}

/* ——— h8: one banner row at the top of the pane; never a red heading ——— */

export function Banner({
  tone = "warn",
  children,
  onRetry,
  detail,
  title,
  busy,
}: {
  readonly tone?: "warn" | "lost"
  readonly children: ReactNode
  readonly onRetry?: () => void
  /** The state is in motion (reconnecting, provisioning): the clock sweeps. */
  readonly busy?: boolean
  /** Folded detail — the compiler line, the two versions. */
  readonly detail?: ReactNode
  /** The sentence behind the word, as the row's tooltip (h1: the row
   *  prints data, never the explanation). */
  readonly title?: string
}) {
  return (
    <div
      role={tone === "lost" ? "alert" : "status"}
      title={title}
      className="border-b border-line bg-paper-deep px-3 py-[6px] text-ui text-ink"
    >
      <div className="flex min-h-6 items-center gap-[10px]">
        <span className={cx("inline-flex", tone === "lost" ? "text-red" : "text-amber", busy && "motion-safe:animate-frame-busy")} data-busy={busy ? "" : undefined}>
          <Icon name={tone === "lost" ? "x" : "clock"} size={14} />
        </span>
        <span className="flex-1">{children}</span>
        {onRetry === undefined ? null : (
          <Press kind="quiet" size="sm" onClick={onRetry}>
            Retry
          </Press>
        )}
      </div>
      {detail === undefined ? null : (
        <div className="mt-1 pl-6 font-mono text-fact text-muted">{detail}</div>
      )}
    </div>
  )
}

/* ——— h8: refusals from verbs = toast (4s) with the reason ——— */

export function Toast({ children }: { readonly children: ReactNode }) {
  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 z-[var(--z-drag)] inline-flex h-8 -translate-x-1/2 items-center gap-[10px] whitespace-nowrap rounded-card bg-surface px-3 text-ui text-ink shadow-pop"
    >
      <span className="text-red">
        <Icon name="x" size={14} />
      </span>
      {children}
    </div>
  )
}

/* ——— h8: Kill, Archive all resting, revoke a device ——— */

export function Confirm({
  title,
  children,
  verb,
  danger = true,
  onConfirm,
  onCancel,
}: {
  readonly title: string
  readonly children?: ReactNode
  readonly verb: string
  readonly danger?: boolean
  readonly onConfirm: () => void
  readonly onCancel: () => void
}) {
  /* Focus lands on Cancel and returns to the invoker; Esc cancels (h3: Esc
     closes a dialog first). */
  const cancel = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    const invoker = document.activeElement
    cancel.current?.focus()
    return () => {
      if (invoker instanceof HTMLElement) invoker.focus()
    }
  }, [])
  return (
    <div
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-dialog-overlay"
      onClick={onCancel}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          onCancel()
        }
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        className="w-[360px] rounded-palette bg-surface p-4 shadow-pop"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="text-pane-title font-semibold text-ink">{title}</div>
        {children === undefined ? null : (
          <div className="mt-1 text-ui text-muted">{children}</div>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Press ref={cancel} kind="quiet" onClick={onCancel}>
            Cancel
          </Press>
          <Press kind={danger ? "danger" : "primary"} onClick={onConfirm}>
            {verb}
          </Press>
        </div>
      </div>
    </div>
  )
}

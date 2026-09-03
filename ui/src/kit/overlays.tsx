/**
 * What floats: the ⋯ menu, the ⌘K palette, and the three undrawn pieces
 * built from h8 — banner (icon · sentence · Retry), toast (a refusal, 4s)
 * and confirm (Kill, Archive all resting, revoke a device). Values from
 * gen_s2kit.py menu / pal and gen_s2.py palette.
 */

import type { ReactNode } from "react"

import { cx } from "./cx"
import { Icon, type IconName } from "./icons"
import { FOCUS_RING, Kbd, Press } from "./primitives"

/* ——— menu ——— */

export type MenuItem = {
  readonly label: string
  readonly kbd?: string
  readonly danger?: boolean
  readonly disabled?: boolean
  /** The reason, when disabled. */
  readonly title?: string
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
          className={cx(
            "flex h-7 w-full cursor-pointer items-center justify-between rounded-row border-0 px-[10px] text-left text-ui",
            item.danger ? "text-red" : "text-ink",
            index === active ? "bg-hover" : "bg-transparent enabled:hover:bg-hover",
            "disabled:cursor-default disabled:opacity-40",
            FOCUS_RING,
          )}
          onClick={item.onSelect}
        >
          <span>{item.label}</span>
          {item.kbd === undefined ? null : <Kbd>{item.kbd}</Kbd>}
        </button>
      ))}
    </div>
  )
}

/* ——— palette ——— */

export type PaletteRowProps = {
  readonly icon: IconName
  readonly label: string
  readonly sub?: string
  readonly kbd?: string
  readonly selected?: boolean
  readonly onSelect?: () => void
}

export function PaletteRow({ icon, label, sub, kbd, selected, onSelect }: PaletteRowProps) {
  return (
    <div
      role="option"
      aria-selected={selected === true}
      className={cx(
        "flex h-[34px] cursor-pointer items-center gap-[10px] rounded-tab px-3",
        selected ? "bg-selected" : "bg-transparent hover:bg-hover",
      )}
      onClick={onSelect}
    >
      <span className="text-muted">
        <Icon name={icon} size={14} />
      </span>
      <span className="text-row-title text-ink">{label}</span>
      {sub === undefined ? null : <span className="text-note text-faint">{sub}</span>}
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
  sections,
  foot,
  width = 520,
  className,
}: {
  readonly query: string
  readonly onQuery?: (query: string) => void
  readonly sections: readonly PaletteSection[]
  /** The key hints line under the rows. */
  readonly foot?: ReactNode
  readonly width?: number
  readonly className?: string
}) {
  const filled = sections.filter((section) => section.rows.length > 0)
  return (
    <div
      role="dialog"
      aria-label="Jump to"
      className={cx("overflow-hidden rounded-palette bg-surface shadow-pop", className)}
      style={{ width }}
    >
      <div className="flex h-11 items-center gap-[10px] border-b border-line px-[14px] text-[14px] text-ink">
        <span className="text-muted">
          <Icon name="search" size={15} />
        </span>
        <input
          aria-label="Jump to"
          className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-[14px] text-ink outline-none placeholder:text-faint"
          value={query}
          placeholder="Jump to…"
          /* onInput fires where React's delegated onChange does not (the ui test-dom). */
          onInput={(event) => onQuery?.((event.target as HTMLInputElement).value)}
        />
      </div>
      <div role="listbox" className="p-[6px]">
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
                <PaletteRow key={`${row.label} ${row.sub ?? ""}`} {...row} />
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
}: {
  readonly tone?: "warn" | "lost"
  readonly children: ReactNode
  readonly onRetry?: () => void
  /** Folded detail — the compiler line, the two versions. */
  readonly detail?: ReactNode
}) {
  return (
    <div role="status" className="border-b border-line bg-paper-deep px-3 py-[6px] text-ui text-ink">
      <div className="flex min-h-6 items-center gap-[10px]">
        <span className={tone === "lost" ? "text-red" : "text-amber"}>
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
  return (
    <div
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-[rgb(0_0_0/22%)]"
      onClick={onCancel}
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
          <Press kind="quiet" onClick={onCancel}>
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

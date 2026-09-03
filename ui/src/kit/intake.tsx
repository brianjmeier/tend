/**
 * The intake popover (h5; gen_s2.py new_worker): the card every context's +
 * opens before anything spawns — a title, fields (a goal, then choices as
 * quiet presses in a two-column grid), and the foot '⌘↵ start' · Cancel ·
 * the context's verb as the primary press. Every size and colour is the
 * drawing's; the fields are the caller's (their shape comes from the
 * action's input schema). Presentational: opening, closing and the submit
 * belong to the caller.
 */

import { useCallback, useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import { cx } from "./cx"
import { Loader } from "./loader"
import type { IconName } from "./icons"
import { Menu, type MenuItem } from "./overlays"
import { FOCUS_RING, Kbd, Press } from "./primitives"
import { useDismiss } from "./use-dismiss"

export const INTAKE_WIDTH = 420

export function Intake({
  title,
  children,
  submitLabel,
  submitIcon = "bolt",
  hint = "start",
  canSubmit = true,
  busy,
  refusal,
  onSubmit,
  onCancel,
  className,
}: {
  readonly title: string
  /** The fields, in the caller's order. */
  readonly children: ReactNode
  /** The context's verb: Start worker · Open shell · Send · New plan. */
  readonly submitLabel: string
  readonly submitIcon?: IconName
  /** The word after ⌘↵ in the foot. */
  readonly hint?: string
  readonly canSubmit?: boolean
  readonly busy?: boolean
  /** A refusal prints under the fields (h8), never as a heading. */
  readonly refusal?: string
  readonly onSubmit: () => void
  readonly onCancel: () => void
  readonly className?: string
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      if (canSubmit && busy !== true) onSubmit()
      return
    }
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      onCancel()
    }
  }
  return (
    <div
      role="dialog"
      aria-label={title}
      className={cx("w-[420px] rounded-palette bg-surface p-[14px] shadow-pop", className)}
      onKeyDown={onKeyDown}
    >
      <div className="text-[14px] font-semibold text-ink">{title}</div>
      <div className="mt-[10px] flex flex-col gap-3">
        {children}
        {refusal === undefined ? null : <div className="text-note text-red">{refusal}</div>}
        <div className="flex items-center gap-2">
          <span className="flex flex-1 items-center gap-1 text-meta text-faint">
            <Kbd>⌘↵</Kbd> {hint}
          </span>
          <Press kind="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Press>
          {busy === true ? <Loader size="sm" label={`${submitLabel}…`} /> : null}
          <Press kind="primary" size="sm" icon={submitIcon} disabled={!canSubmit || busy === true} onClick={onSubmit}>
            {busy === true ? `${submitLabel}…` : submitLabel}
          </Press>
        </div>
      </div>
    </div>
  )
}

/** A labelled field: 11.5px/500 muted label, 5px above its control. */
export function IntakeField({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <label className="flex flex-col gap-[5px]">
      <span className="text-meta font-medium text-muted">{label}</span>
      {children}
    </label>
  )
}

/** Two choices side by side (Repository · Branch, Model · Where). */
export function IntakeGrid({ children }: { readonly children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-[10px]">{children}</div>
}

/** The goal: a 72px-min textarea, 13.5px/1.5, on the card surface. */
export function IntakeText({
  value,
  placeholder,
  autoFocus,
  rows,
  onInput,
}: {
  readonly value: string
  readonly placeholder?: string
  readonly autoFocus?: boolean
  /** Absent: the drawn 72px box. */
  readonly rows?: number
  readonly onInput: (value: string) => void
}) {
  return (
    <textarea
      /* The drawn box is 72px tall: no rows, the minimum is the height. */
      className="h-[72px] min-h-[72px] w-full resize-none rounded-card border border-line-strong bg-card px-[10px] py-2 font-sans text-prose leading-[1.5] text-ink outline-none placeholder:text-faint"
      value={value}
      placeholder={placeholder}
      autoFocus={autoFocus}
      {...(rows === undefined ? {} : { rows })}
      onInput={(event) => onInput((event.target as HTMLTextAreaElement).value)}
    />
  )
}

/** A one-line field (a title, a directory). */
export function IntakeInput({
  value,
  placeholder,
  autoFocus,
  mono,
  onInput,
}: {
  readonly value: string
  readonly placeholder?: string
  readonly autoFocus?: boolean
  readonly mono?: boolean
  readonly onInput: (value: string) => void
}) {
  return (
    <input
      className={cx(
        "h-7 w-full rounded-card border border-line-strong bg-card px-[10px] text-row-title text-ink outline-none placeholder:text-faint",
        mono ? "font-mono text-fact" : "font-sans",
      )}
      value={value}
      placeholder={placeholder}
      autoFocus={autoFocus}
      onInput={(event) => onInput((event.target as HTMLInputElement).value)}
    />
  )
}

/** A choice: the value as a quiet sm press; pressing opens a menu of the
 *  options under it. */
export function IntakeChoice({
  value,
  icon,
  options,
  onChoose,
}: {
  readonly value: string
  readonly icon?: IconName
  readonly options: readonly { readonly label: string; readonly value: string }[]
  readonly onChoose: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement | null>(null)
  const pressRef = useRef<HTMLButtonElement | null>(null)
  const inside = useCallback((target: EventTarget | null) => target instanceof Node && root.current?.contains(target) === true, [])
  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, inside, close)
  const items: readonly MenuItem[] = options.map((option) => ({
    label: option.label,
    onSelect: () => {
      onChoose(option.value)
      setOpen(false)
    },
  }))
  return (
    <div
      ref={root}
      className="relative"
      /* Esc closes the menu first (h3); the intake hears the next one. */
      onKeyDownCapture={(event) => {
        if (!open || event.key !== "Escape") return
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        pressRef.current?.focus()
      }}
    >
      <Press
        ref={pressRef}
        kind="quiet"
        size="sm"
        {...(icon === undefined ? {} : { icon })}
        /* Full column width, no chevron, as drawn (ledger 131). */
        className={cx("w-full max-w-full", FOCUS_RING)}
        onClick={() => setOpen((held) => !held)}
      >
        <span className="truncate">{value}</span>
      </Press>
      {open ? (
        <div className="absolute left-0 top-[28px] z-[30]">
          <Menu items={items} width={220} />
        </div>
      ) : null}
    </div>
  )
}

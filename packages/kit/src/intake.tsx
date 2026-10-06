
import { createContext, isValidElement, useCallback, useContext, useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import { cx } from "./cx"
import { Announce, Loader, useWait } from "./loader"
import { Icon, type IconName } from "./icons"
import { Menu, type MenuItem } from "./overlays"
import { FOCUS_RING, Kbd, Press } from "./primitives"
import { useDismiss } from "./use-dismiss"
import { useScreen } from "./screen"

export const INTAKE_WIDTH = 420

const PhoneForm = createContext(false)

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
  foot,
  className,
}: {
  readonly title: string
  readonly children: ReactNode
  readonly submitLabel: string
  readonly submitIcon?: IconName
  readonly hint?: string
  readonly canSubmit?: boolean
  readonly busy?: boolean
  readonly refusal?: string
  readonly onSubmit: () => void
  readonly onCancel?: () => void
  readonly foot?: ReactNode
  readonly className?: string
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      if (canSubmit && busy !== true) onSubmit()
      return
    }
    if (event.key === "Escape" && onCancel !== undefined) {
      event.preventDefault()
      event.stopPropagation()
      onCancel()
    }
  }
  const phone = useScreen().kind === "phone"
  const running = busy === true
  const verb = running ? `${submitLabel}…` : submitLabel
  const announcement = running ? <Announce>{verb}</Announce> : null
  if (phone) {
    return (
      <PhoneForm.Provider value>
        <div role="dialog" aria-label={title} data-intake-screen="" className={cx("fixed inset-0 z-20 flex flex-col bg-paper", className)} onKeyDown={onKeyDown}>
          <div className="flex h-[calc(48px+env(safe-area-inset-top))] flex-none items-center gap-1 border-b border-line pl-1 pr-2 pt-[env(safe-area-inset-top)]">
            {onCancel === undefined ? null : (
              <button type="button" className={cx("h-11 cursor-pointer border-0 bg-transparent px-3 text-touch text-muted", FOCUS_RING)} onClick={onCancel}>
                Cancel
              </button>
            )}
            <div className="flex-1 truncate text-center text-touch font-semibold text-ink">{title}</div>
            <span className="w-[70px]" />
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[calc(24px+env(safe-area-inset-bottom))]">
            {children}
            {refusal === undefined ? null : <div className="px-4 pt-3 text-meta text-red">{refusal}</div>}
            <div className="px-4 pt-6">
              {foot === undefined ? null : <div className="flex justify-end pb-3">{foot}</div>}
              <TouchSubmit icon={submitIcon} busy={running} disabled={!canSubmit || running} onClick={onSubmit}>
                {verb}
              </TouchSubmit>
              {announcement}
            </div>
          </div>
        </div>
      </PhoneForm.Provider>
    )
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
        {refusal === undefined ? null : <div className="text-meta text-red">{refusal}</div>}
        <div className="flex items-center gap-2">
          <span className="flex flex-1 items-center gap-1 text-meta text-faint">
            <Kbd>⌘↵</Kbd> {hint}
          </span>
          {onCancel === undefined ? null : (
            <Press kind="ghost" size="sm" onClick={onCancel}>
              Cancel
            </Press>
          )}
          {foot}
          <Press kind="primary" size="sm" icon={submitIcon} busy={running} disabled={!canSubmit || running} onClick={onSubmit}>
            {verb}
          </Press>
          {announcement}
        </div>
      </div>
    </div>
  )
}

function TouchSubmit({
  icon,
  busy,
  disabled,
  onClick,
  children,
}: {
  readonly icon: IconName
  readonly busy: boolean
  readonly disabled: boolean
  readonly onClick: () => void
  readonly children: ReactNode
}) {
  const wait = useWait(busy)
  return (
    <button
      type="button"
      disabled={disabled}
      aria-busy={busy || undefined}
      className={cx("inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] border-0 bg-ink text-touch font-semibold text-paper disabled:cursor-default disabled:opacity-40", FOCUS_RING)}
      onClick={onClick}
    >
      {wait === "hidden" ? <Icon name={icon} size={16} /> : <Loader size="sm" quiet phase={wait} />}
      {children}
    </button>
  )
}

/** A labelled field: 11.5px/500 muted label, 5px above its control. */
export function IntakeField({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  const phone = useContext(PhoneForm)
  const choice = isValidElement(children) && children.type === IntakeChoice
  if (phone && choice) {
    return (
      <label className="mx-4 flex h-11 items-center gap-[10px] border-b border-line text-[15px] text-ink">
        <span className="w-24 flex-none text-muted">{label}</span>
        {children}
      </label>
    )
  }
  if (choice) {
    return (
      <div className="flex flex-col gap-[5px]">
        <span className="text-meta font-medium text-muted">{label}</span>
        {children}
      </div>
    )
  }
  return (
    <label className={cx("flex flex-col gap-[5px]", phone && "px-4 pt-[14px]")}>
      <span className="text-meta font-medium text-muted">{label}</span>
      {children}
    </label>
  )
}

/** Two choices side by side (Repository · Branch, Model · Where); rows on
 *  the phone. */
export function IntakeGrid({ children }: { readonly children: ReactNode }) {
  const phone = useContext(PhoneForm)
  return <div className={phone ? "flex flex-col pt-[10px]" : "grid grid-cols-2 gap-[10px]"}>{children}</div>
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
  readonly rows?: number
  readonly onInput: (value: string) => void
}) {
  const phone = useContext(PhoneForm)
  return (
    <textarea
      className={cx(
        "w-full resize-none rounded-card border border-line-strong bg-card px-[10px] py-2 font-sans leading-[1.5] text-ink outline-none placeholder:text-faint",
        phone ? "min-h-[120px] rounded-[10px] px-3 py-[10px] text-[15px]" : "h-[72px] min-h-[72px] text-prose",
      )}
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
  id,
  describedBy,
  invalid,
  value,
  placeholder,
  autoFocus,
  mono,
  disabled,
  onInput,
}: {
  readonly id?: string
  readonly describedBy?: string
  readonly invalid?: boolean
  readonly value: string
  readonly placeholder?: string
  readonly autoFocus?: boolean
  readonly mono?: boolean
  readonly disabled?: boolean
  readonly onInput: (value: string) => void
}) {
  return (
    <input
      id={id}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      className={cx(
        "h-7 w-full rounded-card border border-line-strong bg-card px-[10px] text-row-title text-ink outline-none placeholder:text-faint",
        mono ? "font-mono text-fact" : "font-sans",
      )}
      value={value}
      placeholder={placeholder}
      autoFocus={autoFocus}
      disabled={disabled}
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
  size = "sm",
  describedBy,
}: {
  readonly value: string
  readonly icon?: IconName
  readonly options: readonly { readonly label: string; readonly value: string }[]
  readonly onChoose: (value: string) => void
  readonly size?: "sm" | "comfortable"
  readonly describedBy?: string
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
  const phone = useContext(PhoneForm)
  if (phone) {
    return (
      <div ref={root} className="flex min-w-0 flex-1 items-center gap-[10px]">
        <button
          ref={pressRef}
          type="button"
          aria-describedby={describedBy}
          className={cx("flex h-11 min-w-0 flex-1 cursor-pointer items-center gap-[10px] border-0 bg-transparent p-0 text-left text-[15px] text-ink", FOCUS_RING)}
          onClick={() => setOpen((held) => !held)}
        >
          {icon === undefined ? null : (
            <span className="text-muted">
              <Icon name={icon} size={14} />
            </span>
          )}
          <span className="min-w-0 flex-1 truncate">{value}</span>
          <span className="text-faint">
            <Icon name="chevron_r" size={14} />
          </span>
        </button>
        {open ? <Menu items={items} title={{ label: value }} /> : null}
      </div>
    )
  }
  return (
    <div
      ref={root}
      className="relative"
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
        size={size}
        describedBy={describedBy}
        {...(icon === undefined ? {} : { icon })}
        className={cx("w-full max-w-full", size === "comfortable" && "min-h-10 justify-start", FOCUS_RING)}
        onClick={() => setOpen((held) => !held)}
      >
        <span className="truncate">{value}</span>
      </Press>
      {open ? (
        <div className={cx("absolute left-0 z-[30]", size === "comfortable" ? "top-[44px]" : "top-[28px]")}>
          <Menu items={items} width={220} />
        </div>
      ) : null}
    </div>
  )
}

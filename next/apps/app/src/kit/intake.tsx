import { Menu as BaseMenu } from "@base-ui/react/menu"
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react"

import type { Choice } from "../../../../packages/view/src/index"
import { cx, Icon, type IconName } from "./icons"
import { FOCUS_RING, Kbd, pressClass } from "./primitives"

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])'

const focusablesIn = (container: HTMLElement): readonly HTMLElement[] =>
  [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.closest("[hidden]") === null && item.closest('[aria-hidden="true"]') === null)

const trapTabKey = (event: KeyboardEvent<HTMLElement>, container: HTMLElement): void => {
  if (event.key !== "Tab") return
  const items = focusablesIn(container)
  const first = items[0]
  const last = items[items.length - 1]
  if (first === undefined || last === undefined) {
    event.preventDefault()
    return
  }
  const active = document.activeElement
  if (!container.contains(active)) {
    event.preventDefault()
    first.focus()
    return
  }
  if (event.shiftKey && active === first) {
    event.preventDefault()
    last.focus()
    return
  }
  if (!event.shiftKey && active === last) {
    event.preventDefault()
    first.focus()
  }
}

export const ALWAYS_RETURNS_FOCUS = (): boolean => true

export const useOverlayFocus = (root: RefObject<HTMLElement | null>, into: string, returnsFocus: () => boolean): ((event: KeyboardEvent<HTMLElement>) => void) => {
  const [opener] = useState<Element | null>(() => document.activeElement)
  const returning = useRef(returnsFocus)
  returning.current = returnsFocus
  useEffect(() => {
    const element = root.current
    if (element === null) return
    const target = [...element.querySelectorAll<HTMLElement>(into)].find((item) => !(item as HTMLButtonElement).disabled)
    ;(target ?? element).focus()
    return () => {
      if (returning.current() && opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])
  return useCallback((event: KeyboardEvent<HTMLElement>) => {
    if (root.current !== null) trapTabKey(event, root.current)
  }, [root])
}

export function Intake({
  title,
  children,
  submitLabel,
  submitIcon,
  hint,
  canSubmit,
  busy,
  refusal,
  onSubmit,
  foot,
}: {
  readonly title: string
  readonly children: ReactNode
  readonly submitLabel: string
  readonly submitIcon: IconName
  readonly hint: string
  readonly canSubmit: boolean
  readonly busy: boolean
  readonly refusal: string | null
  readonly onSubmit: () => void
  readonly foot: ReactNode
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return
    event.preventDefault()
    if (canSubmit && !busy) onSubmit()
  }
  const verb = busy ? `${submitLabel}…` : submitLabel
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="w-[420px] rounded-palette bg-surface p-[14px] shadow-pop" onKeyDown={onKeyDown}>
      <div className="text-[14px] font-semibold text-ink">{title}</div>
      <div className="mt-[10px] flex flex-col gap-3">
        {children}
        {refusal === null ? null : <div className="text-meta text-red">{refusal}</div>}
        <div className="flex items-center gap-2">
          <span className="flex flex-1 items-center gap-1 text-meta text-faint">
            <Kbd>⌘↵</Kbd> {hint}
          </span>
          {foot}
          <button type="button" aria-busy={busy || undefined} disabled={!canSubmit || busy} className={pressClass("primary")} onClick={onSubmit}>
            <Icon name={submitIcon} size={14} />
            {verb}
          </button>
        </div>
      </div>
    </div>
  )
}

export function IntakeField({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <label className="flex flex-col gap-[5px]">
      <span className="text-meta font-medium text-muted">{label}</span>
      {children}
    </label>
  )
}

export function IntakeLine({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="flex flex-col gap-[5px]">
      <span className="text-meta font-medium text-muted">{label}</span>
      {children}
    </div>
  )
}

export function IntakeText({ value, placeholder, onInput }: { readonly value: string; readonly placeholder: string; readonly onInput: (value: string) => void }) {
  return (
    <textarea
      className="h-[72px] min-h-[72px] w-full resize-none rounded-card border border-line-strong bg-card px-[10px] py-2 font-sans text-prose leading-[1.5] text-ink outline-none placeholder:text-faint"
      value={value}
      placeholder={placeholder}
      onInput={(event) => onInput((event.target as HTMLTextAreaElement).value)}
    />
  )
}

export function IntakeOneLine({ value, placeholder, onInput }: { readonly value: string; readonly placeholder: string; readonly onInput: (value: string) => void }) {
  return (
    <input
      type="text"
      className="h-8 w-full rounded-card border border-line-strong bg-card px-[10px] font-sans text-prose text-ink outline-none placeholder:text-faint"
      value={value}
      placeholder={placeholder}
      onInput={(event) => onInput((event.target as HTMLInputElement).value)}
    />
  )
}

const ITEM = "flex h-7 w-full items-center gap-4 rounded-row px-[10px] text-left text-ui text-ink cursor-pointer outline-none data-highlighted:bg-hover"

export function IntakeChoice<Value extends string>({
  value,
  icon,
  options,
  onChoose,
}: {
  readonly value: string
  readonly icon: IconName
  readonly options: readonly Choice<Value>[]
  readonly onChoose: (value: Value) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <BaseMenu.Root open={open} onOpenChange={setOpen} modal={false}>
      <BaseMenu.Trigger type="button" className={cx(pressClass("quiet"), "w-full max-w-full", FOCUS_RING)}>
        <Icon name={icon} size={14} />
        <span className="truncate">{value}</span>
      </BaseMenu.Trigger>
      <BaseMenu.Portal>
        <BaseMenu.Positioner side="bottom" align="start" sideOffset={4} className="z-[var(--z-dialog)]">
          <BaseMenu.Popup aria-label={value} className="rounded-menu bg-surface p-1 shadow-pop outline-none" style={{ width: 220 }}>
            {options.map((option) => (
              <BaseMenu.Item key={option.value} title={option.label} onClick={() => onChoose(option.value)} className={ITEM}>
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
              </BaseMenu.Item>
            ))}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  )
}

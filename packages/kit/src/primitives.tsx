
import { useRef, type HTMLAttributes, type MouseEvent, type ReactNode, type Ref } from "react"

import { RadioGroup } from "@base-ui/react/radio-group"
import { Radio } from "@base-ui/react/radio"

import { cx } from "./cx"
import { HeldBox, Loader, useWait } from "./loader"
import { Icon, type IconName } from "./icons"
import { Tip } from "./tip"

export const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-0"

const DISABLED = "disabled:cursor-default disabled:opacity-40"


import type { LifeState } from "../../protocol/src/presentation"
export type { LifeState } from "../../protocol/src/presentation"

/** Every dot: the lifecycle plus `unread`, which a tucked conversation's
 *  row wears for new activity (h1), and `idle`, which only a session-owned
 *  station's sidebar row wears while it holds no sessions. */
export type DotState = LifeState | "unread" | "idle"

const SILENT = "border-transparent bg-transparent"

const DOT_LOOK: Readonly<Record<DotState, string>> = {
  working: "border-green bg-green animate-working",
  stopping: "border-muted bg-transparent animate-working",
  settled: "border-green bg-green",
  queued: "border-green bg-transparent",
  needs: "border-amber bg-amber",
  returned: SILENT,
  resting: SILENT,
  gone: SILENT,
  broken: "border-red bg-red",
  lost: "border-red bg-red",
  unread: "border-accent bg-accent",
  idle: SILENT,
}

const isSilent = (state: DotState): boolean => DOT_LOOK[state] === SILENT

/** The word each state prints (h1) — beside a dot, or for a screen reader
 *  where only the dot is drawn. */
export const STATE_WORD: Readonly<Record<DotState, string>> = {
  working: "working",
  stopping: "stopping",
  settled: "settled",
  queued: "queued",
  needs: "needs you",
  returned: "returned",
  resting: "resting",
  gone: "gone",
  broken: "broken",
  lost: "lost",
  unread: "unread",
  idle: "idle",
}

export function StateDot({
  state,
  size = 7,
  className,
}: {
  readonly state: DotState
  readonly size?: number
  readonly className?: string
}) {
  return (
    <span
      aria-hidden="true"
      data-state={state}
      {...(isSilent(state) ? { "data-silent": "" } : {})}
      className={cx(
        "inline-block flex-none rounded-full border-[1.5px]",
        DOT_LOOK[state],
        className,
      )}
      style={{ width: size, height: size }}
    />
  )
}

/** dot · word — the pair every header, row and legend prints. */
export function StateWord({
  state,
  children,
  size = 7,
  className,
}: {
  readonly state: DotState
  readonly children: ReactNode
  readonly size?: number
  readonly className?: string
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-[6px] whitespace-nowrap text-meta text-muted",
        className,
      )}
    >
      <StateDot state={state} size={size} />
      {state === "returned" ? (
        <Icon name="check" size={12} stroke={2.2} className="text-green" />
      ) : null}
      {children}
    </span>
  )
}


export type ChipTone = "neutral" | "accent" | "green" | "amber" | "red"

const CHIP_LOOK: Readonly<Record<ChipTone, string>> = {
  neutral: "text-muted bg-hover",
  accent: "text-accent-text bg-accent-wash",
  green: "text-green bg-transparent",
  amber: "text-amber bg-transparent",
  red: "text-red bg-red-wash",
}

export function Chip({
  ref,
  tone = "neutral",
  mono = true,
  children,
  className,
  title,
  ...rest
}: {
  readonly ref?: Ref<HTMLSpanElement>
  readonly tone?: ChipTone
  readonly mono?: boolean
  readonly children: ReactNode
  readonly className?: string
  readonly title?: string
} & Omit<HTMLAttributes<HTMLSpanElement>, "children" | "className" | "title">) {
  return (
    <span
      ref={ref}
      {...rest}
      data-tone={tone}
      title={title}
      className={cx(
        "inline-flex h-[18px] items-center overflow-hidden text-ellipsis whitespace-nowrap rounded-chip px-[6px] text-fact",
        mono ? "font-mono" : "font-sans",
        CHIP_LOOK[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Kbd({ children }: { readonly children: ReactNode }) {
  return (
    <kbd className="inline-flex h-[18px] items-center rounded-chip border border-line-strong bg-surface px-[5px] font-mono text-[10.5px] font-normal text-muted">
      {children}
    </kbd>
  )
}


export type PressKind = "primary" | "quiet" | "ghost" | "danger" | "accent"

const PRESS_SIZE: Readonly<Record<"md" | "sm" | "touch" | "comfortable", string>> = {
  comfortable: "h-8 rounded-press px-[10px] text-ui",
  md: "h-7 rounded-press px-[10px] text-ui",
  sm: "h-6 rounded-press px-2 text-ui",
  touch: "h-9 rounded-card px-[14px] text-[14px]",
}

const PRESS_LOOK: Readonly<Record<PressKind, string>> = {
  primary: "bg-ink text-paper border-transparent",
  quiet: "bg-transparent text-ink border-line-strong enabled:hover:bg-hover",
  ghost: "bg-transparent text-muted border-transparent enabled:hover:bg-hover",
  danger: "bg-transparent text-red border-line-strong enabled:hover:bg-hover",
  accent: "bg-control text-control-ink border-transparent enabled:hover:bg-control-hover",
}

export const pressClass = (
  kind: PressKind,
  size: "md" | "sm" | "touch" | "comfortable",
  className?: string,
): string =>
  cx(
    "inline-flex cursor-pointer items-center gap-[6px] whitespace-nowrap border font-medium",
    PRESS_SIZE[size],
    PRESS_LOOK[kind],
    DISABLED,
    FOCUS_RING,
    className,
  )

const IN_ICON_SLOT = "-mx-[3px]"
function BusySlot({ busy, icon }: { readonly busy: boolean; readonly icon: IconName | undefined }) {
  const wait = useWait(busy)
  if (wait !== "hidden") return <Loader size="sm" quiet phase={wait} className={IN_ICON_SLOT} />
  if (icon !== undefined) return <Icon name={icon} size={14} />
  return busy ? (
    <span className={cx("inline-flex flex-none", IN_ICON_SLOT)} data-held-slot="">
      <HeldBox size="sm" />
    </span>
  ) : null
}

export function Press({
  ref,
  kind = "quiet",
  size = "md",
  icon,
  busy = false,
  children,
  onClick,
  disabled,
  title,
  label,
  describedBy,
  className,
}: {
  readonly kind?: PressKind
  readonly size?: "md" | "sm" | "touch" | "comfortable"
  readonly icon?: IconName
  readonly busy?: boolean
  readonly children: ReactNode
  readonly onClick?: () => void
  readonly disabled?: boolean
  readonly title?: string
  readonly label?: string
  readonly describedBy?: string
  readonly className?: string
  readonly ref?: Ref<HTMLButtonElement>
}) {
  const everBusy = useRef(busy)
  if (busy) everBusy.current = true
  const slot = everBusy.current ? <BusySlot busy={busy} icon={icon} /> : icon === undefined ? null : <Icon name={icon} size={14} />
  const tipText = disabled === true ? undefined : title
  const button = (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      aria-describedby={describedBy}
      aria-busy={busy || undefined}
      className={pressClass(kind, size, className)}
      onClick={onClick}
      disabled={disabled}
      title={tipText === undefined ? title : undefined}
    >
      {slot}
      {children}
    </button>
  )
  return tipText === undefined ? button : <Tip text={tipText}>{button}</Tip>
}

export type SegmentedOption<T extends string> = {
  readonly value: T
  readonly label: string
  readonly disabled?: { readonly reason: string }
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  size = "sm",
  className,
}: {
  readonly label: string
  readonly value: T
  readonly options: ReadonlyArray<SegmentedOption<T>>
  readonly onChange: (value: T) => void
  readonly size?: "sm" | "touch"
  readonly className?: string
}) {
  return (
    <RadioGroup
      value={value}
      onValueChange={onChange}
      aria-label={label}
      data-segmented=""
      className={cx("inline-flex items-center", size === "touch" ? "gap-[6px]" : "gap-1", className)}
    >
      {options.map((option) => (
        <Radio.Root
          key={option.value}
          value={option.value}
          disabled={option.disabled !== undefined}
          title={option.disabled?.reason}
          className={cx(
            "inline-flex cursor-pointer items-center whitespace-nowrap border-0 font-medium",
            PRESS_SIZE[size],
            "bg-transparent text-muted not-data-disabled:hover:bg-hover data-checked:bg-selected data-checked:text-ink",
            "data-disabled:cursor-default data-disabled:opacity-40",
            FOCUS_RING,
          )}
        >
          {option.label}
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}

const ICON_BUTTON_TONE: Readonly<Record<"muted" | "faint" | "danger", string>> = {
  muted: "text-muted",
  faint: "text-faint group-hover:text-muted group-focus-within:text-muted",
  danger: "text-red",
}

export const iconButtonClass = (
  tone: "muted" | "faint" | "danger",
  active: boolean,
  className?: string,
): string =>
  cx(
    "inline-flex flex-none cursor-pointer items-center justify-center rounded-press border-0 p-0",
    ICON_BUTTON_TONE[tone],
    active ? "bg-selected" : "bg-transparent enabled:hover:bg-hover",
    DISABLED,
    FOCUS_RING,
    className,
  )

export function IconButton({
  name,
  label,
  size = 16,
  box = 28,
  active,
  tone = "muted",
  busy = false,
  onClick,
  disabled,
  reason,
  describedBy,
  title,
  className,
}: {
  readonly name: IconName
  readonly label: string
  readonly title?: string
  readonly size?: number
  readonly box?: number
  readonly active?: boolean
  readonly tone?: "muted" | "faint" | "danger"
  readonly busy?: boolean
  readonly onClick?: (event: MouseEvent<HTMLButtonElement>) => void
  readonly disabled?: boolean
  readonly reason?: string
  readonly describedBy?: string
  readonly className?: string
}) {
  const fallbackTitle = title === undefined ? label : title
  const tipText = disabled === true ? reason : title
  const button = (
    <button
      type="button"
      aria-label={label}
      aria-describedby={describedBy}
      aria-busy={busy || undefined}
      title={tipText === undefined ? fallbackTitle : undefined}
      aria-pressed={active}
      data-menu-trigger={name === "dots" && active === true ? "" : undefined}
      className={iconButtonClass(tone, active === true, className)}
      style={{ width: box, height: box }}
      onClick={onClick}
      disabled={disabled}
    >
      {busy ? <Loader size="sm" quiet label={label} /> : <Icon name={name} size={size} />}
    </button>
  )
  return tipText === undefined ? button : <Tip text={tipText}>{button}</Tip>
}

/** CI pass/fail as a drawn 11px icon (never a font glyph). */
export function CiMark({ ok }: { readonly ok: boolean }) {
  return (
    <span
      className={cx("inline-flex align-[-1px]", ok ? "text-green" : "text-red")}
    >
      <Icon name={ok ? "check" : "x"} size={11} stroke={2.25} />
    </span>
  )
}

/**
 * The smallest pieces: the state dot (one language everywhere), chips,
 * keys, presses and icon buttons. Utilities only, every value from page 2.
 *
 * Focus, hover, disabled (h1): hover = the hover token behind the control;
 * keyboard focus = a 2px accent ring outside it (:focus-visible only);
 * disabled = 40% opacity, no hover, the reason as a tooltip.
 */

import type { MouseEvent, ReactNode, Ref } from "react"

import { cx } from "./cx"
import { Icon, type IconName } from "./icons"

export const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-0"

/** Disabled: 40% opacity, no hover, the reason as a tooltip. */
const DISABLED = "disabled:cursor-default disabled:opacity-40"

/* ——— the state dot ——— */

/** A session's state — what sidebar rows, tabs, headers and cards wear. */
export type LifeState =
  | "working"
  | "settled"
  | "queued"
  | "needs"
  | "returned"
  | "resting"
  | "gone"
  | "broken"
  /** A shell whose attachment failed (page 5 G8): red, the word 'lost'. */
  | "lost"

/** Every dot: the lifecycle plus `unread`, which only Inbox rows may wear (h1). */
export type DotState = LifeState | "unread"

/* h1: working = green pulsing · settled = green still · queued = green
   hollow · needs you = amber · returned = faint hollow (+ a green ✓ before
   the word) · resting = faint hollow · gone = faint hollow, card greyed ·
   broken / failed / lost = red · unread = accent, Inbox rows only. */
const DOT_LOOK: Readonly<Record<DotState, string>> = {
  working: "border-green bg-green animate-working",
  settled: "border-green bg-green",
  queued: "border-green bg-transparent",
  needs: "border-amber bg-amber",
  returned: "border-faint bg-transparent",
  resting: "border-faint bg-transparent",
  gone: "border-faint bg-transparent",
  broken: "border-red bg-red",
  lost: "border-red bg-red",
  unread: "border-accent bg-accent",
}

/** The word each state prints (h1) — beside a dot, or for a screen reader
 *  where only the dot is drawn. */
export const STATE_WORD: Readonly<Record<DotState, string>> = {
  working: "working",
  settled: "settled",
  queued: "queued",
  needs: "needs you",
  returned: "returned",
  resting: "resting",
  gone: "gone",
  broken: "broken",
  lost: "lost",
  unread: "unread",
}

export const isHollow = (state: DotState): boolean =>
  state === "queued" || state === "returned" || state === "resting" || state === "gone"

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
        "inline-flex items-center gap-[6px] whitespace-nowrap text-note text-muted",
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

/* ——— chips and keys ——— */

export type ChipTone = "neutral" | "accent" | "green" | "amber" | "red"

const CHIP_LOOK: Readonly<Record<ChipTone, string>> = {
  neutral: "text-muted bg-hover",
  accent: "text-accent-text bg-accent-wash",
  green: "text-green bg-transparent",
  amber: "text-amber bg-transparent",
  red: "text-red bg-red-wash",
}

export function Chip({
  tone = "neutral",
  mono = true,
  children,
  className,
  title,
}: {
  readonly tone?: ChipTone
  /** Ids, branches, machines and counts are mono; words are sans. */
  readonly mono?: boolean
  readonly children: ReactNode
  readonly className?: string
  /** The whole value, for a chip that truncates (a long branch). */
  readonly title?: string
}) {
  return (
    <span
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

/* ——— presses ——— */

export type PressKind = "primary" | "quiet" | "ghost" | "danger" | "accent"

const PRESS_LOOK: Readonly<Record<PressKind, string>> = {
  primary: "bg-ink text-paper border-transparent",
  quiet: "bg-surface text-ink border-line-strong shadow-card enabled:hover:bg-hover",
  ghost: "bg-transparent text-muted border-transparent enabled:hover:bg-hover",
  danger: "bg-transparent text-red border-line-strong enabled:hover:bg-hover",
  accent: "bg-accent text-white border-transparent",
}

export function Press({
  ref,
  kind = "quiet",
  size = "md",
  icon,
  children,
  onClick,
  disabled,
  title,
  label,
  className,
}: {
  readonly kind?: PressKind
  /** md = 28px, sm = 24px; touch = the phone's 36px (page 5 ppress). */
  readonly size?: "md" | "sm" | "touch"
  readonly icon?: IconName
  readonly children: ReactNode
  readonly onClick?: () => void
  readonly disabled?: boolean
  /** The reason, when disabled; otherwise a tooltip. */
  readonly title?: string
  /** The spoken name when the word alone is ambiguous ('Revoke Android phone'). */
  readonly label?: string
  readonly className?: string
  readonly ref?: Ref<HTMLButtonElement>
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      className={cx(
        "inline-flex cursor-pointer items-center gap-[6px] whitespace-nowrap border font-medium",
        size === "touch" ? "h-9 rounded-card px-[14px] text-[14px]" : "rounded-press text-ui",
        size === "md" ? "h-7 px-[10px]" : size === "sm" ? "h-6 px-2" : "",
        PRESS_LOOK[kind],
        DISABLED,
        FOCUS_RING,
        className,
      )}
      onClick={onClick}
      disabled={disabled}
      title={title}
    >
      {icon === undefined ? null : <Icon name={icon} size={14} />}
      {children}
    </button>
  )
}

export function IconButton({
  name,
  label,
  size = 16,
  box = 28,
  active,
  onClick,
  disabled,
  reason,
  title,
  className,
}: {
  readonly name: IconName
  /** The spoken name — aria-label and tooltip. */
  readonly label: string
  /** A tooltip richer than the name (‹'s destination · its key). */
  readonly title?: string
  readonly size?: number
  /** The square the button occupies, px. */
  readonly box?: number
  readonly active?: boolean
  readonly onClick?: (event: MouseEvent<HTMLButtonElement>) => void
  readonly disabled?: boolean
  /** Why it is disabled — the tooltip while it is (h1). */
  readonly reason?: string
  readonly className?: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={disabled && reason !== undefined ? reason : (title ?? label)}
      aria-pressed={active}
      /* An active ⋯ is the trigger of the popover that stands open. A
         second pointer-down belongs to that popover so its click can toggle
         it closed instead of outside-dismiss closing and reopening it. */
      data-menu-trigger={name === "dots" && active === true ? "" : undefined}
      className={cx(
        "inline-flex flex-none cursor-pointer items-center justify-center rounded-press border-0 p-0 text-muted",
        active ? "bg-selected" : "bg-transparent enabled:hover:bg-hover",
        DISABLED,
        FOCUS_RING,
        className,
      )}
      style={{ width: box, height: box }}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={name} size={size} />
    </button>
  )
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

/**
 * The smallest pieces: the state dot (one language everywhere), chips,
 * keys, presses and icon buttons. Utilities only, every value from page 2.
 *
 * Focus, hover, disabled (h1): hover = the hover token behind the control;
 * keyboard focus = a 2px accent ring outside it (:focus-visible only);
 * disabled = 40% opacity, no hover, the reason as a tooltip.
 */

import { useRef, type HTMLAttributes, type MouseEvent, type ReactNode, type Ref } from "react"

import { cx } from "./cx"
import { HeldBox, Loader, useWait } from "./loader"
import { Icon, type IconName } from "./icons"
import { Tip } from "./tip"

export const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-0"

/** Disabled: 40% opacity, no hover, the reason as a tooltip. */
const DISABLED = "disabled:cursor-default disabled:opacity-40"

/* ——— the state dot ——— */

/** A session's state — what sidebar rows, tabs, headers and cards wear. */
import type { LifeState } from "../../protocol/src/presentation"
export type { LifeState } from "../../protocol/src/presentation"

/** Every dot: the lifecycle plus `unread`, which only Inbox rows may wear
 *  (h1), and `idle`, which only a session-owned context's sidebar row
 *  wears while it holds no sessions. */
export type DotState = LifeState | "unread" | "idle"

/* h1, ledger 322: a dot says live, done and fine, yours next, needs you,
   trouble or new — working = green pulsing · settled = green still ·
   queued = green hollow, the one hollow left · needs you = amber · broken
   / failed / lost = red · unread = accent, Inbox rows only. Returned (a
   green ✓ before the word), resting, gone and idle keep the track and
   draw nothing; the word carries them. */
const SILENT = "border-transparent bg-transparent"

const DOT_LOOK: Readonly<Record<DotState, string>> = {
  working: "border-green bg-green animate-working",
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
  /** Ids, branches, machines and counts are mono; words are sans. */
  readonly mono?: boolean
  readonly children: ReactNode
  readonly className?: string
  /** The whole value, for a chip that truncates (a long branch). */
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

/* ——— presses ——— */

export type PressKind = "primary" | "quiet" | "ghost" | "danger" | "accent"

/** A press's box by size: md = 28px, sm = 24px; touch = the phone's 36px
 *  (page 5 ppress). A segmented choice's options are the same boxes. */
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
  accent: "bg-accent text-accent-foreground border-transparent",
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

/** A busy press's icon slot: the S leaf by the wait's phase (LoaderMotion's
 *  in-context card, Loaders rows 09/12/26/30 — a 20px box inside the 28px
 *  press), the icon otherwise. The S box is 6px wider than the icon's 14px
 *  slot; it wears 3px of negative margin each side so the word never moves
 *  when the leaf takes the icon's place, and the held box wears the same
 *  so nothing shifts when the leaf appears after the 300 ms delay. The
 *  press keeps its 28px height: the box is 20. */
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
  /** md = 28px, sm = 24px; touch = the phone's 36px (page 5 ppress). */
  readonly size?: "md" | "sm" | "touch" | "comfortable"
  readonly icon?: IconName
  /** The verb is running: the S leaf takes the icon's slot (its footprint
   *  is reserved from the first frame, so the word never shifts) and the
   *  press says `aria-busy`. Whether it is also disabled is the caller's
   *  truth, never the leaf's — pass `disabled` for that (UX-10, TDA-28). */
  readonly busy?: boolean
  readonly children: ReactNode
  readonly onClick?: () => void
  readonly disabled?: boolean
  /** The reason, when disabled; otherwise a tooltip. */
  readonly title?: string
  /** The spoken name when the word alone is ambiguous ('Revoke Android phone'). */
  readonly label?: string
  readonly describedBy?: string
  readonly className?: string
  readonly ref?: Ref<HTMLButtonElement>
}) {
  /* The wait's machinery mounts only once a press has been busy — most
     presses never are — and stays mounted after, so the leaf can settle. */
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

/**
 * One choice among a few — a page's filter (Needs you · All), a setting
 * (Light · Dark · System). The chosen option wears the selected wash and
 * the ink; the others are quiet words. No borders, no shadows, on any of
 * them (design audit 2026-09-05, TDA-40). A radio group for the keyboard
 * and the reader.
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  size = "sm",
  className,
}: {
  /** The group's spoken name ('Filter', 'Appearance'). */
  readonly label: string
  readonly value: T
  readonly options: ReadonlyArray<{ readonly value: T; readonly label: string }>
  readonly onChange: (value: T) => void
  /** sm = 24px presses; touch = the phone's 36px. */
  readonly size?: "sm" | "touch"
  readonly className?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cx("inline-flex items-center", size === "touch" ? "gap-[6px]" : "gap-1", className)} data-segmented="">
      {options.map((option, index) => {
        const chosen = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={chosen}
            tabIndex={chosen ? 0 : -1}
            className={cx(
              "inline-flex cursor-pointer items-center whitespace-nowrap border-0 font-medium",
              PRESS_SIZE[size],
              chosen ? "bg-selected text-ink" : "bg-transparent text-muted hover:bg-hover",
              FOCUS_RING,
            )}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => {
              const forward = event.key === "ArrowRight" || event.key === "ArrowDown"
              if (!forward && event.key !== "ArrowLeft" && event.key !== "ArrowUp") return
              event.preventDefault()
              /* A radio group's arrows move the choice AND the focus together
                 (WAI-ARIA radiogroup): Right and Down advance, Left and Up
                 retreat, each wrapping at the ends; the newly chosen option
                 is the one tabIndex 0 lands on, so Space or Enter next
                 confirms it, never the option the finger left. Tab still
                 leaves the group from wherever it stands. */
              const step = forward ? 1 : options.length - 1
              const to = (index + step) % options.length
              const next = options[to]
              if (next === undefined) return
              onChange(next.value)
              const radios = event.currentTarget.closest("[role='radiogroup']")?.querySelectorAll<HTMLElement>("[role='radio']")
              radios?.[to]?.focus()
            }}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

/** Faint for a glyph that stands at rest on every row (R8), red for one
 *  that destroys (R4: the trash on the Retained plate). */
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
  /** The spoken name — aria-label and tooltip. */
  readonly label: string
  /** A tooltip richer than the name (‹'s destination · its key). */
  readonly title?: string
  readonly size?: number
  /** The square the button occupies, px. */
  readonly box?: number
  readonly active?: boolean
  /** Faint for a glyph that stands at rest on every row (R8): there before
   *  the pointer arrives, muted once the row is under it. */
  readonly tone?: "muted" | "faint" | "danger"
  /** The leaf in the glyph's place while the press waits (the same wait a
   *  Press wears), so a glyph-only verb still says it is working. */
  readonly busy?: boolean
  readonly onClick?: (event: MouseEvent<HTMLButtonElement>) => void
  readonly disabled?: boolean
  /** Why it is disabled — the tooltip while it is (h1). */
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
      /* An active ⋯ is the trigger of the popover that stands open. A
         second pointer-down belongs to that popover so its click can toggle
         it closed instead of outside-dismiss closing and reopening it. */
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

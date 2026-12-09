import { Fragment, type MouseEvent, type ReactNode } from "react"

import { cx, Icon, type IconName } from "./icons"
import { Tip } from "./tip"

export const TYPED = { autoCapitalize: "off", autoCorrect: "off", spellCheck: false } as const

export const CARRY_SLOP = 8

export const ARROW_WAYS: Readonly<Record<string, { readonly x: number; readonly y: number }>> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }

export const arrowStep = (shift: boolean): number => (shift ? 40 : 8)

export const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-0"

export const FIELD_LINE_FOCUS = "outline-none focus-visible:border-accent"

export const COMMENT_FIELD = `w-full rounded-press border border-input-line bg-paper px-2 py-1 text-ui text-ink touch:min-h-11 touch:text-touch ${FIELD_LINE_FOCUS}`

export const BOX_FOCUS_RING = "has-[:is(input,textarea):focus-visible]:border-accent"

export const UNDERLINE_FOCUS_RING = "has-[:is(input,textarea):focus-visible]:border-accent has-[:is(input,textarea):focus-visible]:shadow-[inset_0_-1px_0_var(--color-accent)]"

export const FOCUS_RING_OFF_A_MARK = "group-focus-visible:outline-2 group-focus-visible:outline-accent group-focus-visible:outline-offset-2"

export const TERMINAL_FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-terminal-focus focus-visible:outline-offset-0"

const DISABLED = "disabled:cursor-default disabled:opacity-40"

export type DotState = "working" | "needs" | "resting"

const SILENT = "border-transparent bg-transparent"

const DOT_LOOK: Readonly<Record<DotState, string>> = {
  working: "border-green bg-green animate-working",
  needs: "border-waits bg-waits",
  resting: SILENT,
}

export const STATE_WORD: Readonly<Record<DotState, string>> = { working: "working", needs: "needs you", resting: "resting" }

export function StateDot({ state, size, className }: { readonly state: DotState; readonly size: number; readonly className: string }) {
  return (
    <span
      aria-hidden="true"
      data-state={state}
      data-silent={DOT_LOOK[state] === SILENT ? "" : undefined}
      className={cx("inline-block flex-none rounded-full border-[1.5px]", DOT_LOOK[state], className)}
      style={{ width: size, height: size }}
    />
  )
}

export function Kbd({ children }: { readonly children: ReactNode }) {
  return (
    <kbd className="inline-flex items-center whitespace-nowrap rounded-[4px] bg-chip text-chip-ink px-[5px] py-[3px] font-mono text-[10.5px] font-medium leading-none dark:opacity-85">
      {children}
    </kbd>
  )
}

export type PressKind = "primary" | "quiet" | "ghost" | "danger"

const PRESS_LOOK: Readonly<Record<PressKind, string>> = {
  primary: "bg-accent text-accent-foreground border-transparent",
  quiet: "bg-transparent text-ink border-line-strong enabled:hover:bg-hover",
  ghost: "bg-transparent text-muted border-transparent enabled:hover:bg-hover",
  danger: "bg-transparent text-red border-line-strong enabled:hover:bg-hover",
}

export const STANDING_OFF_RING = "focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"

const PRESS_FOCUS: Readonly<Record<PressKind, string>> = { primary: STANDING_OFF_RING, quiet: FOCUS_RING, ghost: FOCUS_RING, danger: FOCUS_RING }

export const pressClass = (kind: PressKind): string =>
  cx("press-feedback inline-flex cursor-pointer items-center gap-[6px] whitespace-nowrap border font-medium", "h-6 rounded-press px-2 text-ui touch:min-h-11 touch:px-3", PRESS_LOOK[kind], DISABLED, PRESS_FOCUS[kind])

export const labelledPress = (kind: PressKind): string => pressClass(kind).replace("whitespace-nowrap", "whitespace-normal break-words text-left").replace("h-6", "min-h-6 py-[3px]")

export const LABELLED_PRESS = labelledPress("quiet")

export function Press({ kind, icon, children, onClick }: { readonly kind: PressKind; readonly icon: IconName; readonly children: ReactNode; readonly onClick: () => void }) {
  return (
    <button type="button" className={pressClass(kind)} onClick={onClick}>
      <Icon name={icon} size={14} />
      {children}
    </button>
  )
}

export type NavLevel = "window" | "page"

const NAV_LEVEL: Readonly<Record<NavLevel, string>> = { window: "text-ink", page: "px-2 text-muted touch:px-3" }

export const NAV_GLYPH = 14

export const navRowClass = (level: NavLevel): string => cx("flex min-h-8 w-full min-w-0 cursor-pointer select-none items-center gap-x-2 rounded-row py-1 text-left text-ui aria-[current]:text-ink touch:min-h-11", NAV_LEVEL[level], FOCUS_RING)

export const navGround = (current: boolean): string => (current ? "bg-selected font-semibold" : "hover:bg-hover hover:text-ink")

export const iconButtonClass = (active: boolean, className: string): string =>
  cx(
    "inline-flex flex-none cursor-pointer items-center justify-center rounded-press border-0 p-0 text-muted touch:min-h-11 touch:min-w-11",
    active ? "bg-selected" : "bg-transparent enabled:hover:bg-hover",
    DISABLED,
    FOCUS_RING,
    className,
  )

export function IconButton({
  name,
  label,
  size,
  box,
  className,
  onClick,
}: {
  readonly name: IconName
  readonly label: string
  readonly size: number
  readonly box: number
  readonly className: string
  readonly onClick: (event: MouseEvent<HTMLButtonElement>) => void
}) {
  return (
    <Tip text={label}>
      <button type="button" aria-label={label} className={iconButtonClass(false, className)} style={{ width: box, height: box }} onClick={onClick}>
        <Icon name={name} size={size} />
      </button>
    </Tip>
  )
}

export const BREAKABLE_WORDS = "break-words"

const BREAK_AFTER = /(?<=[^\s/.\-:][/.\-:]+)(?![/.\-:\s])/

export function Breakable({ text }: { readonly text: string }) {
  const parts = text.split(BREAK_AFTER)
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? <wbr /> : null}
          {part}
        </Fragment>
      ))}
    </>
  )
}

export function EmptyState({ icon, children }: { readonly icon: IconName; readonly children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 py-10 text-muted" data-empty-state="" role="status">
      <span className="text-faint">
        <Icon name={icon} size={18} />
      </span>
      <div className="text-row-title">{children}</div>
    </div>
  )
}

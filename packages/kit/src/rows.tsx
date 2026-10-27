
import { useId, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { DropLine, Grip, type GripProps } from "./carry"
import { cx } from "./cx"
import { useTimers } from "./clock"
import { Icon, ProgramFace, type IconName, type ProgramIdentity } from "./icons"
import { useScreen } from "./screen"
import {
  Chip,
  type ChipTone,
  FOCUS_RING,
  IconButton,
  Press,
  STATE_WORD,
  StateDot,
  type DotState,
  type LifeState,
} from "./primitives"

const isQuiet = (state: DotState): boolean =>
  state === "resting" || state === "gone" || state === "idle"

const HOVER_VERBS =
  "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"

const keep = (event: { stopPropagation: () => void }) => event.stopPropagation()

/** The age's tone (PR design ruling 11): plain on most rows; on a row that
 *  waits on Brian, warm (amber) from 24h and hot (red) from 72h — the view
 *  judges the wait, the row wears it. */
export type AgeTone = "plain" | "warm" | "hot"

const AGE_TONE: Readonly<Record<AgeTone, string>> = {
  plain: "text-faint",
  warm: "text-amber",
  hot: "text-red",
}

const ageClass = (tone: AgeTone = "plain"): string => cx("font-mono text-fact tabular-nums", AGE_TONE[tone])

function PressTrack({
  lead,
  more,
  hovered,
  visible = false,
  children,
}: {
  readonly lead?: ReactNode
  readonly more?: ReactNode
  readonly hovered: boolean
  readonly visible?: boolean
  readonly children: ReactNode
}) {
  return (
    <span data-press="" className={cx("relative flex shrink-0 items-center", visible && "gap-2")} onClick={keep}>
      <span className={visible ? "flex items-center gap-2" : cx("absolute right-full top-1/2 mr-1 flex -translate-y-1/2 items-center gap-px", !hovered && HOVER_VERBS)}>
        {children}
      </span>
      {lead === undefined ? null : <span data-lead="">{lead}</span>}
      {more}
    </span>
  )
}

function Fold({
  open,
  onToggle,
  size = 12,
}: {
  readonly open?: boolean
  readonly onToggle?: () => void
  readonly size?: number
}) {
  return (
    <button
      type="button"
      aria-label={open ? "Fold" : "Unfold"}
      aria-expanded={open}
      className={cx(
        "flex cursor-pointer rounded-chip border-0 bg-transparent p-0 text-faint",
        FOCUS_RING,
      )}
      onClick={onToggle}
    >
      <Icon name={open ? "chevron_d" : "chevron_r"} size={size} />
    </button>
  )
}


/** A group header in a list (Live · Resting · Needs you · Today): chevron ·
 *  12px/500 sentence case · mono count; 28px; folds (h1, gen_s2.py plate). */
export function Plate({
  label,
  count,
  facts,
  open = true,
  onToggle,
  dropping,
  verbs,
  editing,
  className,
  ...carried
}: {
  readonly label: string
  readonly count?: number
  readonly facts?: readonly { readonly word: string; readonly count: number }[]
  readonly open?: boolean
  readonly onToggle?: () => void
  readonly dropping?: boolean
  readonly verbs?: ReactNode
  readonly editing?: {
    readonly value: string
    readonly onInput: (value: string) => void
    readonly onCommit: () => void
    readonly onCancel: () => void
  }
  readonly className?: string
  readonly onPointerEnter?: (event: PointerEvent<HTMLElement>) => void
  readonly "data-carry-zone"?: string
}) {
  const alone = verbs === undefined && editing === undefined
  const wash = dropping === true && "bg-accent-wash text-accent-text shadow-[inset_3px_0_0_var(--color-accent)]"
  const fold = (
    <button
      type="button"
      aria-expanded={open}
      className={cx(
        "flex h-7 min-w-0 cursor-pointer items-center gap-2 rounded-press border-0 bg-transparent px-[10px] py-0 text-left text-meta font-medium text-inherit hover:bg-hover",
        "phone:h-9 phone:rounded-none phone:px-4 phone:text-[12px] phone:font-semibold phone:uppercase phone:tracking-[0.04em]",
        alone && cx("mt-2 w-full text-muted phone:mt-[6px]", wash, className),
        FOCUS_RING,
      )}
      onClick={onToggle}
    >
      <span className={cx("text-faint", open && "phone:hidden")}>
        <Icon name={open ? "chevron_d" : "chevron_r"} size={12} />
      </span>
      {editing === undefined ? <span className="truncate">{label}</span> : null}
      {count === undefined ? null : (
        <span className="font-mono text-fact font-normal text-faint phone:text-[11px] phone:normal-case phone:tracking-normal">{count}</span>
      )}
      {facts === undefined || facts.length === 0 ? null : (
        <span data-plate-facts="" className="ml-[6px] truncate font-mono text-fact font-normal text-faint phone:hidden">
          {facts.map((fact, index) => (
            <span key={fact.word}>
              {index === 0 ? "" : " · "}
              {fact.word} <span className="text-muted">{fact.count}</span>
            </span>
          ))}
        </span>
      )}
    </button>
  )
  if (alone) return Object.keys(carried).length === 0 ? fold : <span {...carried}>{fold}</span>
  return (
    <div
      {...carried}
      className={cx(
        "group/plate mt-2 flex h-7 items-center gap-2 rounded-press text-left text-meta font-medium text-muted",
        "phone:mt-[6px] phone:h-9 phone:rounded-none",
        wash,
        className,
      )}
    >
      {fold}
      {editing === undefined ? null : (
        <input
          aria-label="Rename folder"
          autoFocus
          className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-meta font-medium text-ink outline-none"
          value={editing.value}
          onInput={(event) => editing.onInput((event.target as HTMLInputElement).value)}
          onKeyDownCapture={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              editing.onCommit()
            } else if (event.key === "Escape") {
              event.preventDefault()
              event.stopPropagation()
              editing.onCancel()
            }
          }}
          onBlur={editing.onCancel}
        />
      )}
      {verbs === undefined ? null : (
        <span className="ml-auto flex items-center gap-px pr-1 opacity-0 group-hover/plate:opacity-100 group-focus-within/plate:opacity-100 touch:opacity-100">
          {verbs}
        </span>
      )}
    </div>
  )
}


/** A chip on a row: the text alone, or the text with the whole value it
 *  stands for as its tooltip — a branch chip is the branch's tail (WK-04)
 *  and its title the branch itself. A chip with `onOpen` is a press that
 *  opens what it names, apart from the row. */
export type RowChip = string | { readonly text: string; readonly title?: string; readonly tone?: ChipTone; readonly onOpen?: () => void }

const chipText = (chip: RowChip): string => (typeof chip === "string" ? chip : chip.text)
const chipTitle = (chip: RowChip): string => (typeof chip === "string" ? chip : chip.title ?? chip.text)
const chipTone = (chip: RowChip): ChipTone => (typeof chip === "string" ? "neutral" : chip.tone ?? "neutral")
const chipOpen = (chip: RowChip): (() => void) | undefined => (typeof chip === "string" ? undefined : chip.onOpen)

function RowChipCell({ chip, className }: { readonly chip: RowChip; readonly className: string }) {
  const body = (
    <Chip tone={chipTone(chip)} className={className} title={chipTitle(chip)}>
      {chipText(chip)}
    </Chip>
  )
  const open = chipOpen(chip)
  if (open === undefined) return body
  return (
    <button
      type="button"
      className={cx("flex min-w-0 cursor-pointer rounded-chip", FOCUS_RING)}
      onClick={(event) => {
        event.stopPropagation()
        open()
      }}
    >
      {body}
    </button>
  )
}

export type InsideRow = RowProps & { readonly id: string }

export type RowProps = {
  readonly name: string
  readonly subtitle?: string
  readonly state: LifeState
  readonly word: string
  readonly age: string
  /** The age's colour: warm / hot when the row waits on Brian (ruling 11). */
  readonly ageTone?: AgeTone
  readonly chips?: readonly RowChip[]
  readonly hand?: string
  /** The whole of a hand line that prints a fragment (R7: the reason a
   *  clone is kept, as the controller said it). */
  readonly handTitle?: string
  /** The hand line's voice (R10): muted for the agent's status, ink when
   *  the line is its ask — the one line on the page put to Brian. */
  readonly handTone?: "muted" | "ink"
  /** A slot at the right end of line two (R10): the answer to an ask
   *  stands after the ask, never on line one — at 1000px the name has
   *  nothing left there. In flow, at rest, never under the hover verbs;
   *  its own presses keep their clicks from the row. */
  readonly handLead?: ReactNode
  /** Draws the hover state (the verbs shown) without a pointer. */
  readonly hovered?: boolean
  /** The row stands in a selection (WK-03): a shift-click or ⇧↓ / ⇧↑ range
   *  the view keeps; drawn as the selected wash, said as `data-selected`. */
  readonly selected?: boolean
  /** The row's ⋯ menu (or a popover of its own) is open: the row keeps the
   *  hover state and the ⋯ reads pressed (ledger 270). */
  readonly menuOpen?: boolean
  /** Background workers under this one, folded as indented child rows,
   *  each told apart by its own id — two may share a name. */
  readonly inside?: readonly InsideRow[]
  /** Whether the children show; the 'N inside' chip toggles it. */
  readonly open?: boolean
  readonly onToggle?: () => void
  readonly child?: boolean
  /** How deep the row stands: 0 at the top, 1 a child, each level one
   *  indent further — hierarchy is read by indentation. `child` alone
   *  reads as 1; rows inside a row stand one deeper than it. */
  readonly depth?: number
  /** More verbs for the hover slot, before ⋯ — the same verbs the ⋯ menu
   *  offers, so touch (no hover) loses nothing. */
  readonly verbs?: ReactNode
  /** The row's lead verb (review 2.7, PR design ruling 9): the act that is
   *  Brian's next press — Answer on an asking row, Clear on a lost
   *  delegation — drawn AT REST at the line's right end, its width reserved
   *  (ruling 10), with neither the hover wash nor the maintenance verbs;
   *  those overlay to its left on hover. Not `hovered` + `verbs`, which
   *  paints the wash and ✎ ⫿ ⋯ for good. The phone's row has no verb in the
   *  line (h7); its tap opens. */
  readonly lead?: ReactNode
  /** What stands at rest at the line's end beside the lead (R8): "more"
   *  draws the ⋯ in flow, faint until the row is under the pointer — the one
   *  verb the eye expects before the pointer arrives — while rename and open
   *  beside still arrive on hover to its left. Under the tablet width the
   *  line has no room to spare (Fable, 2026-09-13), so the ⋯ goes back into
   *  the hover cluster there. */
  readonly atRest?: "more"
  /** Visible utilities occupy layout space; management actions belong in onMore. */
  readonly actionLayout?: "hover" | "visible"
  /** A slot at the line's end before the age — the landing bar on a PR row;
   *  a worker row has none yet. Never covered by the hover verbs. */
  readonly trailing?: ReactNode
  /** The name cell as an inline rename (Enter saves, Esc cancels — h3). */
  readonly editing?: {
    readonly value: string
    readonly onInput: (value: string) => void
    readonly onCommit: () => void
    readonly onCancel: () => void
  }
  readonly onOpen?: () => void
  readonly onRename?: () => void
  readonly onOpenBeside?: () => void
  /** The ⋯: handed the press so a menu can anchor to it. On the phone the
   *  row has no ⋯ — a long press on the row is the same press (h7,
   *  ledger 268 a). */
  readonly onMore?: (event: MorePress) => void
  /** Right-click on the row (WK-03): the same menu the ⋯ opens, at the
   *  pointer — the view prevents the default so WebKit's own menu (Look Up ·
   *  Translate) never stands in for it. */
  readonly onContextMenu?: (event: MouseEvent<HTMLDivElement>) => void
  /** Keyboard focus arrives in the row or leaves it (WK-03) — focus-within,
   *  the same reach as the hover verbs: a focused ⋯ or rename field is still
   *  this row. A view hands the shell the row's session on the way in
   *  (`stage.focusRow`) so ⌘E / ⌫ act on it, and null on the way out. */
  readonly onFocus?: () => void
  readonly onBlur?: () => void
  /** The handle this row is carried by (kit `Grip`), in a 12px gutter the
   *  row keeps ahead of its dot. Absent = the row cannot be carried and no
   *  gutter is drawn (folders, decided). */
  readonly grip?: ReactNode
  /** This row is in the hand right now: it lifts off the page. */
  readonly lifted?: boolean
  /** A carried row would land above this one: the line is drawn over it. */
  readonly insertBefore?: boolean
  readonly onPointerEnter?: (event: PointerEvent<HTMLDivElement>) => void
  readonly onPointerMove?: (event: PointerEvent<HTMLDivElement>) => void
  /** The key this row answers to while something is being carried. */
  readonly "data-carry-key"?: string
}

export type MorePress = MouseEvent<HTMLButtonElement>

const ROW_INDENT_PX = 12
const ROW_INDENT_STEP_PX = 22
const ROW_ELBOW_PX = 16
const ROW_GRIP_INSET_PX = 20

const lineCenterPx = (visibleActions: boolean, twoLines: boolean, hasSubtitle: boolean): number => {
  if (visibleActions || hasSubtitle) return 20
  return twoLines ? 15 : 19
}

/** A worker row: dot · name · word · [N inside] · chips · hover verbs · age,
 *  and the hand line as its own second line when the row carries one. */
export function Row(props: RowProps) {
  return <RowAt {...props} inset={0} />
}

function RowAt({
  inset,
  name,
  subtitle,
  state,
  word,
  age,
  ageTone,
  chips = [],
  hand,
  handTitle,
  handTone = "muted",
  handLead,
  hovered: hoveredProp,
  selected,
  menuOpen,
  inside,
  open = true,
  onToggle,
  child: childProp,
  depth: depthProp,
  verbs,
  lead,
  atRest,
  actionLayout = "hover",
  trailing,
  editing,
  onOpen,
  onRename,
  onOpenBeside,
  onMore,
  onContextMenu,
  onFocus,
  onBlur,
  grip,
  lifted,
  insertBefore,
  onPointerEnter,
  onPointerMove,
  ...carried
}: RowProps & { readonly inset: number }) {
  const depth = depthProp ?? (childProp === true ? 1 : 0)
  const child = depth > 0
  const dotlessChild = child && isQuiet(state)
  const hovered = hoveredProp === true || menuOpen === true
  const screen = useScreen().kind
  const phone = screen === "phone"
  const visibleActions = actionLayout === "visible"
  const phoneLead = phone && lead !== undefined && lead !== null
  const phoneActionGroup = phoneLead && visibleActions
  const phoneColumns = phoneActionGroup
    ? grip === undefined
      ? dotlessChild ? "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_max-content]" : "grid-cols-[14px_minmax(0,1fr)_minmax(0,1fr)_max-content]"
      : dotlessChild ? "grid-cols-[12px_minmax(0,1fr)_minmax(0,1fr)_max-content]" : "grid-cols-[12px_14px_minmax(0,1fr)_minmax(0,1fr)_max-content]"
    : phoneLead
    ? grip === undefined
      ? dotlessChild ? "grid-cols-[minmax(0,1fr)_auto_44px]" : "grid-cols-[14px_minmax(0,1fr)_auto_44px]"
      : dotlessChild ? "grid-cols-[12px_minmax(0,1fr)_auto_44px]" : "grid-cols-[12px_14px_minmax(0,1fr)_auto_44px]"
    : grip === undefined
      ? dotlessChild
        ? visibleActions ? "grid-cols-[minmax(0,1fr)_auto_28px]" : "grid-cols-[minmax(0,1fr)_auto_14px]"
        : visibleActions ? "grid-cols-[14px_minmax(0,1fr)_auto_28px]" : "grid-cols-[14px_minmax(0,1fr)_auto_14px]"
      : dotlessChild
        ? visibleActions ? "grid-cols-[12px_minmax(0,1fr)_auto_28px]" : "grid-cols-[12px_minmax(0,1fr)_auto_14px]"
        : visibleActions ? "grid-cols-[12px_14px_minmax(0,1fr)_auto_28px]" : "grid-cols-[12px_14px_minmax(0,1fr)_auto_14px]"
  const moreAtRest = visibleActions || atRest === "more" && screen === "desktop"
  const more = (
    <IconButton
      name="dots"
      label="More"
      size={13}
      box={phoneActionGroup ? 44 : visibleActions ? 28 : 24}
      active={menuOpen === true}
      onClick={onMore}
      tone={moreAtRest && !hovered ? "faint" : "muted"}
    />
  )
  const press = useLongPress(phone && editing === undefined && onMore !== undefined ? (event) => onMore(event as unknown as MorePress) : undefined)
  const twoLines = !phone && hand !== undefined && hand.length > 0
  const center = lineCenterPx(visibleActions, twoLines, subtitle !== undefined)
  const isOpenFamily = open && inside !== undefined && inside.length > 0
  const childInset = grip === undefined ? inset : inset + ROW_GRIP_INSET_PX
  const nameCell = (
    <span
      className={cx(
        "flex min-w-0 items-center text-row-title",
        editing === undefined ? "shrink" : "flex-1",
        visibleActions && "@max-[640px]/row:basis-full",
        child ? "font-normal" : "font-medium",
        isQuiet(state) ? "text-muted" : "text-ink",
      )}
    >
      {editing === undefined ? (
        <span className="truncate" title={name}>{name}</span>
      ) : (
        <input
          aria-label="Rename"
          autoFocus
          className="min-w-0 flex-1 select-text border-0 bg-transparent p-0 font-sans text-row-title font-medium text-ink outline-none"
          value={editing.value}
          onInput={(event) => editing.onInput((event.target as HTMLInputElement).value)}
          onClick={keep}
          onKeyDownCapture={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              editing.onCommit()
            } else if (event.key === "Escape") {
              event.preventDefault()
              event.stopPropagation()
              editing.onCancel()
            }
          }}
          onBlur={editing.onCancel}
        />
      )}
    </span>
  )
  const wordCell = (
    <span className={cx("flex items-center gap-[6px] whitespace-nowrap text-meta text-muted", phoneActionGroup ? "min-w-0 overflow-hidden" : "shrink-0")}>
      {state === "returned" ? (
        <Icon name="check" size={12} stroke={2.2} className="text-green" />
      ) : null}
      {phoneActionGroup ? <span className="min-w-0 truncate">{word}</span> : word}
      {phone && age.length > 0 ? (
        <>
          <span className="text-faint">·</span>
          <span className={ageClass(ageTone)}>{age}</span>
        </>
      ) : null}
    </span>
  )
  const handCell = (): ReactNode => {
    const line = (
      <span
        data-hand=""
        title={handTitle}
        className={cx(
          "min-w-0 truncate text-ui leading-4",
          handLead === undefined ? dotlessChild && grip === undefined ? "col-[1/-1]" : "col-[2/-1]" : "flex-1",
          handTone === "ink" ? "text-ink" : "text-muted",
        )}
      >
        {hand}
      </span>
    )
    if (handLead === undefined) return line
    return (
      <span className={cx(dotlessChild && grip === undefined ? "col-[1/-1]" : "col-[2/-1]", "flex min-w-0 items-center gap-3")}>
        {line}
        <span data-hand-lead="" className="flex max-w-[40%] shrink-0 items-center" onClick={keep}>
          {handLead}
        </span>
      </span>
    )
  }
  const foldCell =
    inside !== undefined && inside.length > 0 ? (
      <button
        type="button"
        aria-expanded={open}
        className={cx(
          "inline-flex flex-none cursor-pointer items-center gap-1 whitespace-nowrap rounded-chip border-0 bg-transparent p-0 font-mono text-fact font-normal text-muted hover:bg-hover",
          FOCUS_RING,
        )}
        onClick={(event) => {
          keep(event)
          onToggle?.()
        }}
      >
        <Icon name={open ? "chevron_d" : "chevron_r"} size={11} />
        {inside.length} inside
      </button>
    ) : null
  return (
    <>
      {insertBefore === true ? <DropLine /> : null}
      <div
        {...press.handlers}
        {...carried}
        {...(onPointerEnter === undefined ? {} : { onPointerEnter })}
        {...(onPointerMove === undefined ? {} : { onPointerMove })}
        className={cx(
          "group relative grid select-none items-center gap-x-3 rounded-press border-b border-line pr-2 hover:bg-hover",
          lifted === true && "z-[var(--z-drag)] bg-surface shadow-pop",
          visibleActions && "@container/row",
          phone
            ? cx(subtitle === undefined && (phoneActionGroup ? "min-h-14" : "h-11"), "gap-x-2 rounded-none pr-3", phoneColumns)
            :








              grip === undefined
                ? dotlessChild ? "grid-cols-[minmax(0,1fr)_40px]" : "grid-cols-[14px_minmax(0,1fr)_40px]"
                : dotlessChild ? "grid-cols-[12px_minmax(0,1fr)_40px]" : "grid-cols-[12px_14px_minmax(0,1fr)_40px]",
          subtitle !== undefined ? "grid-rows-[minmax(28px,auto)] auto-rows-auto py-[6px]" : twoLines ? visibleActions ? "grid-rows-[minmax(28px,auto)_auto] py-[6px]" : "grid-rows-[22px_auto] py-1" : visibleActions ? "min-h-10 py-[6px]" : "h-[38px]",
          !child && (grip === undefined ? "pl-3" : "pl-2"),
          hovered && "bg-hover",
          selected === true && "bg-selected",
          onOpen !== undefined && editing === undefined && "cursor-pointer",
          onOpen !== undefined && editing === undefined && FOCUS_RING,
        )}
        {...(onOpen !== undefined && editing === undefined ? { role: "button", tabIndex: 0 } : {})}
        data-selected={selected === true ? "" : undefined}
        data-depth={depth}
        {...(child ? { style: { paddingLeft: inset + ROW_INDENT_PX + ROW_INDENT_STEP_PX * depth } } : {})}
        onContextMenu={onContextMenu}
        onClick={
          editing === undefined && onOpen !== undefined
            ? () => {
                if (press.opens()) onOpen()
              }
            : undefined
        }
        onKeyDown={(event) => {
          if (onOpen === undefined || editing !== undefined || event.target !== event.currentTarget) return
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault()
            onOpen()
          }
        }}
        onFocus={(event) => {
          if (onFocus === undefined) return
          const from = event.relatedTarget
          if (from instanceof Node && event.currentTarget.contains(from)) return
          onFocus()
        }}
        onBlur={(event) => {
          if (onBlur === undefined) return
          const to = event.relatedTarget
          if (to instanceof Node && event.currentTarget.contains(to)) return
          onBlur()
        }}
      >
        {child ? (
          <span
            aria-hidden="true"
            className="absolute top-0 w-[10px] rounded-bl-[6px] border-b-[1.5px] border-l-[1.5px] border-line-strong"
            style={{ left: inset + ROW_ELBOW_PX + ROW_INDENT_STEP_PX * (depth - 1), height: center }}
          />
        ) : null}
        {isOpenFamily ? (
          <span
            aria-hidden="true"
            data-trunk=""
            className="absolute -bottom-px border-l-[1.5px] border-line-strong"
            style={{ left: childInset + ROW_ELBOW_PX + ROW_INDENT_STEP_PX * depth, top: center + 6 }}
          />
        ) : null}
        {grip === undefined ? null : grip}
        {dotlessChild ? null : <StateDot state={state} />}
        {phone ? (
          <>
            {nameCell}
            {wordCell}
            { }
            <span className={cx("text-faint", phoneLead && "flex flex-none items-center justify-center [&>button]:min-h-11 [&>button]:min-w-11", phoneLead && !phoneActionGroup && "h-11 w-11")} onClick={keep}>
              {phoneLead ? lead : visibleActions && onMore !== undefined ? more : <Icon name="chevron_r" size={14} />}
              {phoneActionGroup && onMore !== undefined ? more : null}
            </span>
          </>
        ) : (
          <>
            <span className={cx("flex min-w-0 items-center gap-3", visibleActions && "@max-[640px]/row:flex-wrap @max-[640px]/row:gap-y-2")}>
              {nameCell}
              {wordCell}
              {foldCell}
              {chips.length > 0 ? (
                <span className="flex min-w-0 max-w-[40%] shrink-0 gap-1">
                  {chips.map((chip, index) => (
                    <RowChipCell key={chipText(chip)} chip={chip} className={index === 0 && chips.length > 1 ? "max-w-[12ch] shrink-0" : "min-w-0 max-w-full"} />
                  ))}
                </span>
              ) : null}
              {





}
              <span className="ml-auto flex shrink-0 items-center gap-3">
                <PressTrack lead={lead} more={moreAtRest && (!visibleActions || onMore !== undefined) ? more : undefined} hovered={hovered} visible={visibleActions}>
                  {verbs}
                  {!visibleActions ? <IconButton name="pencil" label="Rename" size={13} box={24} onClick={onRename} /> : null}
                  {!visibleActions || onOpenBeside !== undefined && screen === "desktop" ? <IconButton name="split" label="Open beside" size={13} box={visibleActions ? 28 : 24} onClick={onOpenBeside} /> : null}
                  {moreAtRest ? null : more}
                </PressTrack>
                {trailing}
              </span>
            </span>
            <span className={cx("text-right", ageClass(ageTone))}>{age}</span>
          </>
        )}
        {subtitle === undefined ? null : <span data-session-subtitle="" title={subtitle} className={cx("min-w-0 truncate text-meta leading-4 text-muted", grip === undefined ? dotlessChild ? "col-[1/-1]" : "col-[2/-1]" : dotlessChild ? "col-[2/-1]" : "col-[3/-1]")}>{subtitle}</span>}
        {twoLines ? handCell() : null}
      </div>
      {isOpenFamily ? (
        <div>
          {inside.map(({ id, ...row }) => (
            <div key={id} className="group/branch relative">
              <span
                aria-hidden="true"
                data-trunk=""
                className="absolute inset-y-0 border-l-[1.5px] border-line-strong group-last/branch:hidden"
                style={{ left: childInset + ROW_ELBOW_PX + ROW_INDENT_STEP_PX * depth }}
              />
              <RowAt {...row} depth={depth + 1} inset={childInset} />
            </div>
          ))}
        </div>
      ) : null}
    </>
  )
}

export type PrFact = {
  readonly text: ReactNode
  /** The word's tone (PR design ruling 7): red for work Brian owes, amber
   *  for a wait, green for a live lane or a ready PR, muted otherwise. */
  readonly tone?: "green" | "amber" | "red" | "muted"
}

const FACT_TONE: Readonly<Record<NonNullable<PrFact["tone"]>, string>> = {
  green: "text-green",
  amber: "text-amber",
  red: "text-red",
  muted: "text-muted",
}

/** A PR line, two lines (PR design ruling 6): `dot · #id · title · [fold]
 *  · … · trailing (the landing bar) · age` over `byline · facts · … · the
 *  press`. The age is a fixed 44px cell at the line's end, so it stands in
 *  one column on every row; the visible press reserves its width on line
 *  two and the hover verbs overlay to its left (ruling 10) — hover moves
 *  nothing. */
export function PrRow({
  number,
  numberContent,
  actions,
  actionLayout = "hover",
  title,
  age,
  ageTone,
  ageTitle,
  facts,
  byline,
  chip,
  state,
  trailing,
  lead,
  working,
  hovered: hoveredProp,
  menuOpen,
  verbs,
  onOpen,
}: {
  readonly number: number
  readonly numberContent?: ReactNode
  readonly actions?: ReactNode
  readonly actionLayout?: "hover" | "visible"
  readonly title: string
  readonly age: string
  readonly ageTone?: AgeTone
  readonly ageTitle?: string
  readonly facts: readonly PrFact[]
  readonly byline?: ReactNode
  readonly chip?: ReactNode
  readonly state?: LifeState
  readonly trailing?: ReactNode
  readonly lead?: ReactNode
  readonly working?: boolean
  readonly hovered?: boolean
  readonly menuOpen?: boolean
  readonly verbs?: ReactNode
  readonly onOpen?: () => void
}) {
  const hovered = hoveredProp === true || menuOpen === true
  return (
    <div
      className={cx(
        "group flex items-start gap-[10px] rounded-press border-l-2 py-[6px] pl-[10px] pr-2 hover:bg-hover",
        "phone:min-h-14 phone:rounded-none phone:pl-[14px] phone:pr-4",
        working ? "border-green" : "border-transparent",
        hovered && "bg-hover",
        actionLayout === "visible" && "py-[10px]",
      )}
      onClick={onOpen}
    >
      {state === undefined ? null : (
        <span className="flex h-5 items-center">
          <StateDot state={state} />
        </span>
      )}
      <span className="flex h-5 w-[42px] items-center font-mono text-fact text-faint phone:hidden" onClick={keep}>{numberContent ?? `#${number}`}</span>
      <div className="min-w-0 flex-1">
        <div className="flex h-5 min-w-0 items-center gap-2 phone:items-baseline">
          <span className="hidden font-mono text-fact text-faint phone:inline" onClick={keep}>{numberContent ?? `#${number}`}</span>
          <span className="truncate text-row-title font-medium text-ink phone:text-[14.5px]">{title}</span>
          {chip === undefined ? null : <span className="flex-none">{chip}</span>}
          {
}
          <span className="ml-auto flex shrink-0 items-center gap-3">
            {trailing}
            <span className={cx("w-11 text-right", ageClass(ageTone))} title={ageTitle}>{age}</span>
          </span>
        </div>
        {
}
        <div className={cx("flex min-h-6 min-w-0 flex-wrap items-center gap-2 text-meta phone:text-[12px]", actionLayout === "visible" && "mt-3")}>
          {byline}
          <span className="truncate">
          {facts.map((fact, index) => (
            <span key={index}>
              {index > 0 ? <span className="text-faint"> · </span> : null}
              <span className={fact.tone === undefined ? undefined : FACT_TONE[fact.tone]}>
                {fact.text}
              </span>
            </span>
          ))}
          </span>
          <span className={cx("ml-auto flex shrink-0 items-center", actionLayout !== "visible" && "phone:hidden")}>
            <PressTrack lead={lead} hovered={hovered} visible={actionLayout === "visible"}>
              {actionLayout === "visible" ? actions : verbs}
            </PressTrack>
          </span>
        </div>
      </div>
      <span className="hidden self-center text-faint phone:inline-flex">
        <Icon name="chevron_r" size={14} />
      </span>
    </div>
  )
}


/** A gate's tone on the landing bar (PR design idea 1): red = work for
 *  Brian, amber = waiting on someone, green = passed, none = not judged
 *  yet (hollow). */
export type StepTone = "bad" | "warn" | "ok" | "none"

/** The four gates, in landing order. The fourth is Merge — GitHub's word
 *  for the queue and auto merge (PR lane density, 2026-09-14). */
export const LANDING_STEPS = ["CI", "Review", "Rebase", "Merge"] as const

const STEP_FILL: Readonly<Record<StepTone, string>> = {
  bad: "bg-red",
  warn: "bg-amber",
  ok: "bg-green",
  none: "border border-line-strong bg-transparent",
}

const SEGMENT_WIDTH: Readonly<Record<"sm" | "lg" | "table", string>> = { sm: "w-[14px]", lg: "w-[22px]", table: "w-10" }

const STEP_WORD: Readonly<Record<StepTone, string>> = {
  bad: "needs work",
  warn: "waiting",
  ok: "passed",
  none: "not yet",
}

/** The landing bar (PR design idea 1): four segments — CI · Review ·
 *  Rebase · Merge — each in its gate's tone, on every row of Brian's (`sm`,
 *  14×4 with a 3px gap, so a red dash is a mark and not a hairline — R14),
 *  enlarged on the desk's Next card and the ⌘K fact card (`lg`, 22×4). Its
 *  label names the four gates and their states, so the bar reads without
 *  colour; each dash carries its own title (`Rebase · needs work`) so the
 *  pointer names the gate under it (R14); pass `title` to say the whole
 *  another way. */
export function LandingBar({
  steps,
  size = "sm",
  title,
  className,
}: {
  readonly steps: readonly StepTone[]
  readonly size?: "sm" | "lg" | "table"
  readonly title?: string
  readonly className?: string
}) {
  const tones = LANDING_STEPS.map((_, index) => steps[index] ?? "none")
  const label = title ?? LANDING_STEPS.map((step, index) => `${step} ${STEP_WORD[tones[index]!]}`).join(" · ")
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-landing={tones.join(" ")}
      className={cx("inline-flex shrink-0 items-center gap-[3px]", className)}
    >
      {tones.map((tone, index) => (
        <span
          key={LANDING_STEPS[index]}
          data-step={LANDING_STEPS[index]}
          data-tone={tone}
          title={`${LANDING_STEPS[index]} · ${STEP_WORD[tone]}`}
          className={cx("box-border h-1 rounded-[1px]", SEGMENT_WIDTH[size], STEP_FILL[tone])}
        />
      ))}
    </span>
  )
}

/** The table-size bar's header: each gate's name over its own 40px
 *  segment, in the bar's own mono voice — printed once per plate,
 *  right-aligned over the bar column, so the segments read as a table's
 *  cells (R14, redrawn: PR lane density). */
export function LandingLegend({ className }: { readonly className?: string }) {
  return (
    <span data-landing-legend="" className={cx("inline-flex gap-[3px]", className)}>
      {LANDING_STEPS.map((step) => (
        <span key={step} className="w-10 text-center font-mono text-[10px] text-faint">
          {step}
        </span>
      ))}
    </span>
  )
}

/** An empty PAGE or region (h8; design audit TDA-13): icon · one line ·
 *  the + verb, nothing else — the one voice every page's empty state
 *  shares (Archive, Machines, a station with no sessions). An empty
 *  transcript is not a page and keeps its quiet line. Not drawn — ledger. */
export function EmptyState({
  icon,
  children,
  verb,
}: {
  readonly icon: IconName
  readonly children: ReactNode
  readonly verb?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-2 py-10 text-muted" data-empty-state="" role="status">
      <Icon name={icon} size={18} className="text-faint" />
      <div className="text-row-title">{children}</div>
      {verb === undefined ? null : <div className="mt-1">{verb}</div>}
    </div>
  )
}


/** Section header: chevron · icon · name · machine · count · + · ⋯ (on
 *  hover / right-click, h2). */
export function SidebarSection({
  label,
  icon,
  count,
  machine,
  open = true,
  add = true,
  menuOpen,
  onToggle,
  onAdd,
  onOpen,
  onMore,
  onContextMenu,
  phone,
  cue,
  grip,
  needsYou,
}: {
  readonly label: string
  readonly icon: IconName
  readonly count: number
  readonly needsYou?: number
  readonly machine?: string
  readonly open?: boolean
  readonly add?: boolean
  readonly phone?: boolean
  readonly cue?: { readonly state: DotState; readonly word: string; readonly sentence?: string }
  readonly grip?: GripProps
  readonly menuOpen?: boolean
  readonly onToggle?: () => void
  readonly onAdd?: () => void
  readonly onOpen?: () => void
  readonly onMore?: (anchor: HTMLElement) => void
  readonly onContextMenu?: (event: MouseEvent<HTMLElement>) => void
}) {
  const descriptionId = useId()
  const countWords = `${count} listed ${count === 1 ? "item" : "items"}`
  const description = needsYou === undefined || needsYou === 0 ? countWords : `${countWords}. ${needsYou} need${needsYou === 1 ? "s" : ""} you`
  return (
    <div
      className={cx(
        "group relative flex items-center rounded-press font-semibold text-ink hover:bg-hover",
        phone ? "mt-[6px] h-11 gap-2 rounded-none pl-4 pr-3 text-[15px]" : "h-7 gap-[7px] px-2 text-ui",
      )}
      onContextMenu={onContextMenu}
    >
      <Fold open={open} onToggle={onToggle} size={phone ? 14 : 12} />
      <span className={cx("relative inline-flex flex-none items-center justify-center text-muted", phone ? "size-4" : "size-[14px]")}>
        <Icon
          name={icon}
          size={phone ? 16 : 14}
          className={cx(grip === undefined ? undefined : "group-hover:opacity-0 group-focus-within:opacity-0", grip?.held === true && "opacity-0")}
        />
        {grip === undefined ? null : <Grip {...grip} className="absolute inset-0 !h-full !w-full" />}
      </span>
      <button
        type="button"
        className={cx(
          "min-w-0 flex-1 cursor-pointer truncate rounded-chip border-0 bg-transparent p-0 text-left font-semibold text-ink",
          FOCUS_RING,
        )}
        aria-describedby={descriptionId}
        onClick={onOpen}
      >
        {label}
      </button>
      {machine === undefined ? null : (
        <span className="font-mono text-fact text-faint" data-machine="">{machine}</span>
      )}
      {cue === undefined ? null : (
        <span data-section-cue={cue.state} title={cue.sentence} className="inline-flex flex-none items-center">
          <StateDot state={cue.state} size={6} />
          <span className="sr-only">{cue.word}</span>
        </span>
      )}
      {needsYou === undefined || needsYou === 0 ? null : (
        <span
          data-section-needs-you={needsYou}
          title={`${needsYou} need${needsYou === 1 ? "s" : ""} you`}
          className={cx("inline-flex flex-none items-center gap-1 font-mono font-normal text-amber", phone ? "text-[12px]" : "text-fact")}
        >
          <StateDot state="needs" size={6} />
          {needsYou}
          <span className="sr-only">need you</span>
        </span>
      )}
      <span className={cx("font-mono font-normal text-faint", phone ? "text-[12px]" : "text-fact")} data-count="" title={countWords}>
        {count}
      </span>
      <span id={descriptionId} className="sr-only">{description}</span>
      {add ? (
        <button
          type="button"
          aria-label={`Add to ${label}`}
          className={cx(
            "flex cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-faint hover:bg-hover",
            phone ? "size-9 rounded-card text-muted" : "rounded-chip",
            FOCUS_RING,
          )}
          onClick={onAdd}
        >
          <Icon name="plus" size={phone ? 16 : 12} />
        </button>
      ) : null}
      {onMore === undefined ? null : (
        <button
          type="button"
          aria-label={`${label} menu`}
          aria-expanded={menuOpen}
          data-menu-trigger={menuOpen ? "" : undefined}
          className={cx(
            "absolute -right-2 top-2 cursor-pointer rounded-chip border-0 bg-transparent p-0 text-faint hover:bg-hover",
            menuOpen ? "flex" : "hidden group-hover:flex group-focus-within:flex",
            FOCUS_RING,
          )}
          onClick={(event) => onMore(event.currentTarget)}
        >
          <Icon name="dots" size={12} />
        </button>
      )}
    </div>
  )
}

const sidebarInset = (child: boolean | undefined, indent: boolean, phone: boolean): string => {
  if (phone) return child ? "pl-12 text-[14px]" : "pl-7 text-[15px]"
  if (child) return "pl-10 text-meta"
  return indent ? "pl-[26px] text-ui" : "pl-[10px] text-ui"
}

export const LONG_PRESS_MS = 450

function useLongPress(
  onLongPress: ((event: PointerEvent<HTMLElement>) => void) | undefined,
  also?: (event: PointerEvent<HTMLElement>) => void,
) {
  const timers = useTimers()
  const held = useRef<{ readonly timer: unknown; fired: boolean } | null>(null)
  const release = () => {
    if (held.current !== null) timers.clearTimeout(held.current.timer)
    held.current = null
  }
  return {
    opens: (): boolean => {
      if (held.current?.fired !== true) return true
      held.current = null
      return false
    },
    handlers: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        also?.(event)
        if (onLongPress === undefined) return
        release()
        const timer = timers.setTimeout(() => {
          if (held.current !== null) held.current.fired = true
          onLongPress(event)
        }, LONG_PRESS_MS)
        held.current = { timer, fired: false }
      },
      onPointerUp: () => {
        if (held.current !== null && !held.current.fired) release()
      },
      onPointerLeave: release,
      onPointerCancel: release,
    },
  }
}

/** Sidebar row: dot · name · (sheet glyph) · (fold) · age. A press opens
 *  (⌘ for a new tab — the shell reads the event); right-click = the
 *  session's ⋯; the pointer down begins a carry. */
export function SidebarRow({
  name,
  subtitle,
  state,
  age,
  title,
  selected,
  indent = true,
  child,
  glyph,
  folds,
  folded,
  onFold,
  onOpen,
  onKeep,
  onContextMenu,
  onPointerDown,
  onLongPress,
  phone,
}: {
  readonly name: string
  readonly subtitle?: string
  readonly state: DotState
  readonly age?: string
  readonly title?: string
  readonly selected?: boolean
  readonly indent?: boolean
  readonly child?: boolean
  readonly phone?: boolean
  readonly onLongPress?: (event: PointerEvent<HTMLElement>) => void
  readonly glyph?: "shapes" | "external"
  readonly folds?: boolean
  readonly folded?: boolean
  readonly onFold?: () => void
  readonly onOpen?: (event: MouseEvent<HTMLElement>) => void
  readonly onKeep?: () => void
  readonly onContextMenu?: (event: MouseEvent<HTMLElement>) => void
  readonly onPointerDown?: (event: PointerEvent<HTMLElement>) => void
}) {
  const press = useLongPress(onLongPress, onPointerDown)
  const dotlessChild = child === true && isQuiet(state)
  return (
    <div
      role="button"
      tabIndex={0}
      {...press.handlers}
      className={cx(
        "relative flex cursor-pointer select-none items-center rounded-press",
        phone ? cx(subtitle === undefined ? "h-11" : "min-h-[60px] py-2", "gap-[10px] rounded-none pr-4") : cx(subtitle === undefined ? "h-7" : "min-h-11 py-1", "gap-2 pr-2"),
        sidebarInset(child, indent, phone === true),
        selected ? "bg-selected" : "bg-transparent hover:bg-hover",
        isQuiet(state) ? "text-muted" : "text-ink",
        FOCUS_RING,
      )}
      aria-current={selected ? "true" : undefined}
      title={title}
      onClick={(event) => {
        if (press.opens()) onOpen?.(event)
      }}
      onDoubleClick={onKeep}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          onOpen?.(event as unknown as MouseEvent<HTMLElement>)
        }
      }}
      onContextMenu={onContextMenu}
    >
      {child ? (
        <span
          aria-hidden="true"
          className={cx(
            "absolute rounded-bl-[5px] border-b-[1.5px] border-l-[1.5px] border-line-strong",
            phone ? "left-[34px] -top-[2px] h-6 w-[10px] rounded-bl-[6px]" : "left-[30px] -top-[2px] h-4 w-2",
          )}
        />
      ) : null}
      {dotlessChild ? (
        <span aria-hidden="true" data-dot-space="" className="flex-none" style={{ width: phone ? 8 : 6 }} />
      ) : (
        <StateDot state={state} size={phone ? 8 : 6} />
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{name}</span>
        {subtitle === undefined ? null : <span data-session-subtitle="" title={subtitle} className="block truncate text-meta font-normal text-muted">{subtitle}</span>}
      </span>
      <span className="sr-only">{STATE_WORD[state]}</span>
      {glyph === undefined ? null : (
        <span className="text-faint">
          <Icon name={glyph} size={phone ? 12 : 11} />
        </span>
      )}
      {folds ? (
        <button
          type="button"
          aria-label={folded ? "Unfold" : "Fold"}
          aria-expanded={!folded}
          className={cx("-ml-1 flex cursor-pointer rounded-chip border-0 bg-transparent p-0 text-faint hover:bg-hover", FOCUS_RING)}
          onClick={(event) => {
            keep(event)
            onFold?.()
          }}
          onPointerDown={keep}
        >
          <Icon name={folded ? "chevron_r" : "chevron_d"} size={phone ? 13 : 11} />
        </button>
      ) : null}
      {age === undefined ? null : (
        <span className={cx("font-mono text-faint", phone ? "text-[12px]" : "text-[10.5px]")}>{age}</span>
      )}
      {phone ? (
        <span className="text-faint">
          <Icon name="chevron_r" size={14} />
        </span>
      ) : null}
    </div>
  )
}


export const isQuietWord = (state: LifeState): boolean => state === "working" || state === "settled"

export function StateChip({ state, children }: { readonly state: LifeState; readonly children: ReactNode }) {
  const look =
    state === "needs"
      ? "bg-amber-wash text-amber"
      : state === "broken"
        ? "bg-red-wash text-red"
        : isQuiet(state) || state === "returned"
          ? "bg-hover text-muted"
          : "bg-green-wash text-green"
  return (
    <span data-state-chip={state} className={cx("inline-flex h-[18px] flex-none items-center gap-[3px] whitespace-nowrap rounded-chip px-[6px] text-fact font-medium", look)}>
      {state === "returned" ? <Icon name="check" size={11} stroke={2.4} /> : null}
      {children}
    </span>
  )
}

function GripDots() {
  return (
    <span aria-hidden="true" className="inline-grid flex-none grid-cols-[3px_3px] gap-[2px] p-[2px]">
      {Array.from({ length: 6 }, (_, index) => (
        <span key={index} className="size-[3px] rounded-full bg-faint" />
      ))}
    </span>
  )
}

/**
 * The subagent card (Brian's ruling 3, G22b, G22c b): everything at rest —
 * the state CHIP · the goal · model and effort as mono chips · age · the
 * last line of what the child is doing (sans, never the hand, never an
 * extension fact); on hover the icon becomes a drag grip and Open beside ·
 * ⋯ appear. Nothing opens in place: the CLICK is the sidebar row's click
 * (open in the focused pane; ⌘-click a tab), the DRAG is a row's drag
 * (a pane edge splits with it). The accent ring while the child's pane is
 * open, as a linked card's.
 */
export function SubagentCard({
  name,
  subtitle,
  state,
  word,
  age,
  program,
  chips = [],
  last,
  ring,
  menu,
  onOpen,
  onOpenBeside,
  onMore,
  onPointerDown,
}: {
  readonly name: string
  readonly subtitle?: string
  readonly state: LifeState
  readonly word: string
  readonly age: string
  readonly program?: ProgramIdentity
  readonly chips?: readonly string[]
  readonly last?: string
  readonly ring?: boolean
  readonly menu?: ReactNode
  readonly onOpen?: (event: MouseEvent<HTMLElement>) => void
  readonly onOpenBeside?: () => void
  readonly onMore?: (anchor: HTMLElement) => void
  readonly onPointerDown?: (event: PointerEvent<HTMLElement>) => void
}) {
  const card = useRef<HTMLDivElement | null>(null)
  const [corner, setCorner] = useState<{ readonly top: number; readonly right: number } | null>(null)
  useLayoutEffect(() => {
    if (menu === undefined || card.current === null || typeof window === "undefined") { setCorner(null); return }
    const rect = card.current.getBoundingClientRect()
    setCorner({ top: rect.top + 34, right: window.innerWidth - rect.right + 12 })
  }, [menu])
  const hung = menu === undefined ? null : (
    <div className="fixed z-[var(--z-menu)]" style={corner ?? { visibility: "hidden" }} onClick={keep} onPointerDown={keep}>{menu}</div>
  )
  return (
    <div
      ref={card}
      role="button"
      tabIndex={0}
      data-subagent={name}
      data-state={state}
      className={cx(
        "group relative my-[6px] w-full max-w-full cursor-pointer select-none rounded-card border bg-surface px-3 pb-[10px] pt-2 text-left @container hover:bg-hover",
        menu !== undefined && "bg-hover",
        ring ? "border-accent shadow-[0_0_0_3px_var(--color-accent-wash)]" : "border-line",
        FOCUS_RING,
      )}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          onOpen?.(event as unknown as MouseEvent<HTMLElement>)
        }
      }}
      onPointerDown={onPointerDown}
    >
      {hung === null ? null : typeof document === "undefined" ? hung : createPortal(hung, document.body)}
      <div className="flex h-6 items-center gap-2">
        <span className="flex-none text-muted group-hover:hidden group-focus-within:hidden">
          <Icon name="users" size={13} />
        </span>
        <span className="hidden group-hover:inline-grid group-focus-within:inline-grid">
          <GripDots />
        </span>
        {

}
        {isQuietWord(state) ? (
          <span className="inline-flex h-[18px] flex-none items-center" title={word}>
            <StateDot state={state} />
            <span className="sr-only">{word}</span>
          </span>
        ) : (
          <StateChip state={state}>{word}</StateChip>
        )}
        <span className="min-w-0 flex-1 truncate text-row-title font-semibold text-ink" title={name}>
          {name}
        </span>
        <span className="font-mono text-fact text-faint">{age}</span>
        <span className={cx("ml-1 hidden flex-none gap-px group-hover:flex group-focus-within:flex", menu !== undefined && "flex")} onClick={keep} onPointerDown={keep}>
          <IconButton name="split" label="Open beside" size={13} box={24} onClick={onOpenBeside} />
          <IconButton
            name="dots"
            label="More"
            size={13}
            box={24}
            active={menu !== undefined}
            onClick={onMore === undefined ? undefined : (event) => onMore(event.currentTarget)}
          />
        </span>
      </div>
      {subtitle === undefined ? null : <div data-session-subtitle="" title={subtitle} className="mt-1 truncate pl-[21px] text-meta text-muted">{subtitle}</div>}
      {chips.length === 0 && program === undefined ? null : (
        <div className="mt-1 flex flex-wrap items-center gap-1 pl-[21px]" data-subagent-metadata="">
          {program === undefined ? null : <ProgramFace {...program} size={13} className="h-[18px] text-muted" />}
          {chips.map((chip) => <Chip key={chip}>{chip}</Chip>)}
        </div>
      )}
      {last === undefined || last.length === 0 ? null : (
        <div className="mt-1 truncate pl-[21px] text-ui text-muted group-hover:pl-[26px]" data-last="">
          {last}
        </div>
      )}
    </div>
  )
}

export type DeckGlance = {
  readonly state: LifeState
  readonly word: string
  readonly count: number
}

export function SubagentDeck({
  label = "Workers",
  count,
  states = [],
  open = true,
  trailing,
  onToggle,
  children,
}: {
  readonly label?: string
  readonly count: number
  readonly states?: readonly DeckGlance[]
  readonly open?: boolean
  readonly trailing?: ReactNode
  readonly onToggle?: () => void
  readonly children?: ReactNode
}) {
  return (
    <section className="@container" data-subagent-deck="">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={label}
          aria-expanded={open}
          className={cx(
            "flex min-h-7 min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 rounded-press border-0 bg-transparent px-[6px] py-[3px] text-left text-meta font-medium text-muted hover:bg-hover",
            FOCUS_RING,
          )}
          onClick={onToggle}
        >
          <span className="flex-none text-faint">
            <Icon name={open ? "chevron_d" : "chevron_r"} size={12} />
          </span>
          <span className="flex-none">{label}</span>
          <span className={cx("flex-none font-normal", ageClass())}>{count}</span>
          {open ? null : (
            <span className="flex min-w-0 flex-wrap items-center gap-1" data-deck-glance="">
              {states.map((group) => (
                <StateChip key={group.state} state={group.state}>
                  {group.count} {group.word}
                </StateChip>
              ))}
            </span>
          )}
        </button>
        {trailing == null ? null : (
          <div className="flex-none pr-[6px]" data-deck-trailing="">
            {trailing}
          </div>
        )}
      </div>
      {open ? (
        <div
          className="grid max-h-[40vh] grid-cols-[repeat(auto-fit,minmax(min(100%,360px),1fr))] gap-x-2 overflow-y-auto pb-1"
          data-deck-cards=""
        >
          {children}
        </div>
      ) : null}
    </section>
  )
}


export function LinkedCard({
  title,
  name,
  state,
  word,
  age,
  hand,
  ring,
  presence,
  width = 200,
  className,
  onOpen,
}: {
  readonly title: string
  readonly name?: string
  readonly state: LifeState
  readonly word: string
  readonly age: string
  readonly hand?: string
  readonly ring?: boolean
  readonly presence?: ReactNode
  readonly width?: number
  readonly className?: string
  readonly onOpen?: () => void
}) {
  const gone = state === "gone"
  const door = !gone && onOpen !== undefined
  const what = name ?? title
  return (
    <div
      role={door ? "link" : undefined}
      tabIndex={door ? 0 : undefined}
      aria-label={door ? `Open ${what}` : undefined}
      title={gone ? `${what} · gone` : undefined}
      data-gone={gone ? "" : undefined}
      className={cx(
        "relative rounded-card border-[1.5px] bg-surface px-[10px] py-2",
        ring
          ? "border-accent shadow-[0_0_0_3px_var(--color-accent-wash)]"
          : "border-ink",
        gone && "opacity-55",
        door && cx("cursor-pointer", FOCUS_RING),
        className,
      )}
      style={{ width }}
      onClick={door ? onOpen : undefined}
      onKeyDown={
        door
          ? (event) => {
              if (event.key !== "Enter" && event.key !== " ") return
              event.preventDefault()
              onOpen()
            }
          : undefined
      }
    >
      {presence === undefined ? null : (
        <span className="absolute -right-[6px] -top-[14px]">{presence}</span>
      )}
      <div className="text-ui font-semibold text-ink">{title}</div>
      {name === undefined ? null : <div className="text-meta text-muted">{name}</div>}
      <div className="mt-[3px] flex items-center gap-[6px] text-meta text-muted">
        <StateDot state={state} size={6} />
        {gone ? "gone" : word} · {age}
        <span className="flex-1" />
        {
}
        {gone ? null : (
          <span className="text-faint">
            <Icon name="external" size={11} />
          </span>
        )}
      </div>
      {hand === undefined ? null : (
        <div className="mt-1 truncate text-ui text-muted">{hand}</div>
      )}
    </div>
  )
}

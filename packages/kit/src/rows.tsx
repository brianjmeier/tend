/**
 * One row grammar — dot · name · word · chips · hover verbs · age, the hand
 * line under it — for lists, the sidebar, children, subagents, inbox rows
 * and board cards (h1). Values from gen_s2.py worker_row / sidebar / subagent,
 * gen_s2kit.py pr_row, gen_inbox.py inbox_row, gen_links.py linked_card.
 */

import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { DropLine, Grip, type GripProps } from "./carry"
import { cx } from "./cx"
import { Icon, type IconName } from "./icons"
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

/** Hover verbs: absent until the row is under the pointer or holds focus.
 *  On touch nothing hides behind hover — the same verbs live in the row's
 *  ⋯ menu (h1, h7), so they never print always-on. */
const HOVER_VERBS =
  "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"

/** The trailing verbs never open the row they sit on. */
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

/** A row's age: mono, tabular, in its tone. */
const ageClass = (tone: AgeTone = "plain"): string => cx("font-mono text-fact tabular-nums", AGE_TONE[tone])

/** A line's right end (PR design ruling 10): the lead press stands IN FLOW,
 *  its width reserved, so nothing to its right — the fixed age column — ever
 *  moves; the hover verbs overlay to its left, out of flow, and so widen
 *  nothing when they arrive. Hidden by opacity, not display: focus-within
 *  reaches them (WK-03) and the row's shape never changes. The ⋯ may stand
 *  in flow too, after the lead (R8): what stands at rest is the same at
 *  rest and under the pointer, so hover still moves nothing. */
function PressTrack({
  lead,
  more,
  hovered,
  visible = false,
  children,
}: {
  readonly lead?: ReactNode
  /** The ⋯ at rest (R8), after the lead. */
  readonly more?: ReactNode
  readonly hovered: boolean
  readonly visible?: boolean
  /** The hover verbs — the row's own, then the shell's. */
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

/** The chevron a section or a subagent folds by. */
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

/* ——— plates ——— */

/** A group header in a list (Live · Resting · Needs you · Today): chevron ·
 *  12px/500 sentence case · mono count; 28px; folds (h1, gen_s2.py plate,
 *  gen_inbox.py). */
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
  /** Sub-counts inline after the count (PR design ruling 4): Later's
   *  `waiting 1 · with their author 3 · drafts 3` — mono, the words faint
   *  and the numbers muted, one line whether the plate is open or folded. */
  readonly facts?: readonly { readonly word: string; readonly count: number }[]
  readonly open?: boolean
  readonly onToggle?: () => void
  /** A carried row would land in this group: it wears the accent edge until
   *  the hand lets go (folders, decided). */
  readonly dropping?: boolean
  /** The group's own verbs, in the trailing slot — drawn under the pointer.
   *  They stand BESIDE the fold, never inside it: a button in a button is
   *  no button at all. */
  readonly verbs?: ReactNode
  /** The label as an inline rename (Enter saves, Esc cancels) — the row's
   *  own rename, on a group. */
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
        /* At touch height (page 5 g-q1 lean; M3): 36px, 16px sides, 6px
           above, the label an uppercase 12/600 eyebrow, the chevron only
           while folded. */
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
  /* The plain plate is one press, the way it has always been. */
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

/* ——— list rows ——— */

/** A chip on a row: the text alone, or the text with the whole value it
 *  stands for as its tooltip — a branch chip is the branch's tail (WK-04)
 *  and its title the branch itself. */
export type RowChip = string | { readonly text: string; readonly title?: string; readonly tone?: ChipTone }

const chipText = (chip: RowChip): string => (typeof chip === "string" ? chip : chip.text)
const chipTitle = (chip: RowChip): string => (typeof chip === "string" ? chip : chip.title ?? chip.text)
const chipTone = (chip: RowChip): ChipTone => (typeof chip === "string" ? "neutral" : chip.tone ?? "neutral")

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
  /** Background workers under this one, folded as indented child rows. */
  readonly inside?: readonly RowProps[]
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

/** Where a row's ⋯ was pressed — the point a menu hangs at: the desktop's
 *  click on the ⋯, or the phone's long press on the row, handed as the same
 *  mouse-event shape so a view written for the click (`event.clientX`,
 *  `event.clientY`) keeps compiling and working unchanged. */
export type MorePress = MouseEvent<HTMLButtonElement>

/** A child row's left padding: the top row's 12px plus one step per level;
 *  the elbow's left edge follows the same step. */
const ROW_INDENT_PX = 12
const ROW_INDENT_STEP_PX = 22
const ROW_ELBOW_PX = 16

/** A worker row: dot · name · word · [N inside] · chips · hover verbs · age,
 *  and the hand line as its own second line when the row carries one. */
export function Row({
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
}: RowProps) {
  const depth = depthProp ?? (childProp === true ? 1 : 0)
  const child = depth > 0
  const hovered = hoveredProp === true || menuOpen === true
  /* The phone's row (h7, TDA-07, ledger 268 a) is four items in four
     tracks: dot · name · 'word · age' · chevron — no ⋯ in the line; the
     row's verbs are its long press. Read in JS, not `phone:hidden`: a
     hidden span is no grid item, so anything after it would slide into its
     track. */
  const screen = useScreen().kind
  const phone = screen === "phone"
  /* The ⋯ at rest (R8) is the desktop's: read in JS the same way, so under
     the tablet width the glyph is back in the hover cluster, not gone. */
  const visibleActions = actionLayout === "visible"
  const moreAtRest = visibleActions || atRest === "more" && screen === "desktop"
  const more = (
    <IconButton
      name="dots"
      label="More"
      size={13}
      box={visibleActions ? 28 : 24}
      active={menuOpen === true}
      onClick={onMore}
      tone={moreAtRest && !hovered ? "faint" : "muted"}
    />
  )
  /* The phone's long press is a pointer event on the row — a mouse event
     at runtime, handed to the view as the ⋯ click's shape. */
  const press = useLongPress(phone && editing === undefined && onMore !== undefined ? (event) => onMore(event as unknown as MorePress) : undefined)
  /* The hand is the row's second line (visual review 2.2): full width under
     the name, one line, its ellipsis only past the whole row. The phone's
     one line has no room for it (TDA-07). */
  const twoLines = !phone && hand !== undefined && hand.length > 0
  /* The name: the whole goal as its tooltip, so a truncated one reads
     without opening the desk (WK-03); or the rename field (h3). */
  const nameCell = (
    <span
      className={cx(
        "flex min-w-0 items-center text-row-title",
        /* The name takes the width it needs and yields first (visual review
           2.1): it shrinks before the word or the chips; the rename field
           alone takes the whole line. */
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
  /* The state word; on the phone 'settled · 2h' (TDA-07), the dot only
     when there is an age to follow it. */
  const wordCell = (
    <span className="flex shrink-0 items-center gap-[6px] whitespace-nowrap text-meta text-muted">
      {state === "returned" ? (
        <Icon name="check" size={12} stroke={2.2} className="text-green" />
      ) : null}
      {word}
      {phone && age.length > 0 ? (
        <>
          <span className="text-faint">·</span>
          <span className={ageClass(ageTone)}>{age}</span>
        </>
      ) : null}
    </span>
  )
  /* The agent's line in the UI voice — sans, muted — the same voice the
     subagent card prints its last line in; the hand face is retired
     (ledger g-q21). Ink when the line is the ask, and then its answer
     stands at the line's right end, the line yielding to it (R10). */
  const handCell = (): ReactNode => {
    const line = (
      <span
        data-hand=""
        title={handTitle}
        className={cx(
          "min-w-0 truncate text-ui leading-4",
          handLead === undefined ? "col-[2/-1]" : "flex-1",
          handTone === "ink" ? "text-ink" : "text-muted",
        )}
      >
        {hand}
      </span>
    )
    if (handLead === undefined) return line
    return (
      <span className="col-[2/-1] flex min-w-0 items-center gap-3">
        {line}
        <span data-hand-lead="" className="flex max-w-[40%] shrink-0 items-center" onClick={keep}>
          {handLead}
        </span>
      </span>
    )
  }
  /* The 'N inside' fold: after the word, before the chips (F1). */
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
          /* The row's words are not for selecting (WK-03): a right-click or
             a shift-click must not paint the word under the pointer — the
             rename field alone keeps its text selectable. */
          "group relative grid select-none items-center gap-x-3 rounded-press border-b border-line pr-2 hover:bg-hover",
          /* In the hand (folders, decided): off the page, and the row it
             left keeps its place — the page never jumps under a carry. */
          lifted === true && "z-[var(--z-drag)] bg-surface shadow-pop",
          visibleActions && "@container/row",
          phone
            ? cx(subtitle === undefined && "h-11", "gap-x-2 rounded-none pr-3", grip === undefined ? visibleActions ? "grid-cols-[14px_minmax(0,1fr)_auto_28px]" : "grid-cols-[14px_minmax(0,1fr)_auto_14px]" : visibleActions ? "grid-cols-[12px_14px_minmax(0,1fr)_auto_28px]" : "grid-cols-[12px_14px_minmax(0,1fr)_auto_14px]")
            : /* Three tracks on every row (visual review 2.1 / 2.3): dot ·
                 the line · age. The line is a flex run — name · word · fold
                 · chips, then the hover verbs at its right end — so the name
                 takes the width and truncates only when the run overflows.
                 The age is a FIXED 40px track at the right edge, tabular,
                 so it stands in one column across every plate; the verbs
                 are reserved room inside the line, never a track of their
                 own (`auto` per row is what broke the column) and never over
                 the age (DK-05). */
              /* A row that can be carried keeps a 12px gutter ahead of its
                 dot for the handle — empty until the pointer or the
                 keyboard is on the row. */
              grip === undefined ? "grid-cols-[14px_minmax(0,1fr)_40px]" : "grid-cols-[12px_14px_minmax(0,1fr)_40px]",
          /* One line: 38px. Two: the hand under the line in its own grid
             row, the row still compact (46px). */
          subtitle !== undefined ? "grid-rows-[minmax(28px,auto)] auto-rows-auto py-[6px]" : twoLines ? visibleActions ? "grid-rows-[minmax(28px,auto)_auto] py-[6px]" : "grid-rows-[22px_auto] py-1" : visibleActions ? "min-h-10 py-[6px]" : "h-[38px]",
          child ? "pl-[34px]" : grip === undefined ? "pl-3" : "pl-2",
          hovered && "bg-hover",
          selected === true && "bg-selected",
          onOpen !== undefined && editing === undefined && "cursor-pointer",
          onOpen !== undefined && editing === undefined && FOCUS_RING,
        )}
        /* A row that opens is a button for the keyboard too (codex #10):
           Enter / Space open it; its own verbs keep their keys. */
        {...(onOpen !== undefined && editing === undefined ? { role: "button", tabIndex: 0 } : {})}
        data-selected={selected === true ? "" : undefined}
        data-depth={depth}
        {...(depth > 1 ? { style: { paddingLeft: ROW_INDENT_PX + ROW_INDENT_STEP_PX * depth } } : {})}
        onContextMenu={onContextMenu}
        onClick={
          editing === undefined && onOpen !== undefined
            ? () => {
                /* The click after a long press is the press's tail. */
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
        /* Focus-within: a move between the row and its own verbs is no
           leave. Focus events bubble in React, so the row hears its
           children's. */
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
          /* The elbow ends at the first line's middle: a two-line row's
             line sits higher than a 38px row's centre. */
          <span
            aria-hidden="true"
            className={cx(
              "absolute -top-[6px] w-[10px] rounded-bl-[6px] border-b-[1.5px] border-l-[1.5px] border-line-strong",
              twoLines ? "h-[21px]" : "h-6",
            )}
            style={{ left: ROW_ELBOW_PX + ROW_INDENT_STEP_PX * (depth - 1) }}
          />
        ) : null}
        {grip === undefined ? null : grip}
        <StateDot state={state} />
        {phone ? (
          <>
            {nameCell}
            {wordCell}
            {/* The chevron says 'opens' (M2); the verbs are the long press. */}
            <span className="text-faint" onClick={keep}>
              {visibleActions && onMore !== undefined ? more : <Icon name="chevron_r" size={14} />}
            </span>
          </>
        ) : (
          <>
            <span className={cx("flex min-w-0 items-center gap-3", visibleActions && "@max-[640px]/row:flex-wrap @max-[640px]/row:gap-y-2")}>
              {nameCell}
              {wordCell}
              {foldCell}
              {chips.length > 0 ? (
                /* Chips keep to two fifths of the line so a long branch never
                   starves the name; the first chip (the repo) keeps its word
                   up to 12ch, the ones after it absorb the truncation
                   (ledger 270). */
                <span className="flex min-w-0 max-w-[40%] shrink-0 gap-1">
                  {chips.map((chip, index) => (
                    <Chip key={chipText(chip)} tone={chipTone(chip)} className={index === 0 ? "max-w-[12ch] shrink-0" : "min-w-0 max-w-full"} title={chipTitle(chip)}>
                      {chipText(chip)}
                    </Chip>
                  ))}
                </span>
              ) : null}
              {/* The line's right end: the lead press (reserved) and the ⋯
                  where it stands at rest (R8), the hover verbs — the row's
                  own, then rename · open beside (· ⋯) — overlaying to their
                  left, then the trailing slot; the age is the grid's own
                  fixed column after them, never borrowed (DK-05). A worker
                  row has no line two on every row, so its press rides line
                  one; a PR row's rides line two. */}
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
        {subtitle === undefined ? null : <span data-session-subtitle="" title={subtitle} className={cx("min-w-0 truncate text-meta leading-4 text-muted", grip === undefined ? "col-[2/-1]" : "col-[3/-1]")}>{subtitle}</span>}
        {twoLines ? handCell() : null}
      </div>
      {open ? inside?.map((row) => <Row key={row.name} {...row} depth={depth + 1} />) : null}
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
  /** Warm from 24h and hot from 72h on a row that waits on Brian (ruling 11). */
  readonly ageTone?: AgeTone
  /** The age cell's tooltip: how old the row's facts are while the read is
   *  stale (`facts 14m old`), so a resting board is honest without a fact
   *  on every line. */
  readonly ageTitle?: string
  readonly facts: readonly PrFact[]
  /** Authored identity or other leading metadata; the row does not interpret it. */
  readonly byline?: ReactNode
  /** The fold chip ('1 stacked' · 'N inside'): after the title, never in
   *  the truncating facts line, never under the hover verb (ledger 144 a). */
  readonly chip?: ReactNode
  /** The state dot before the id (ruling 6); none drawn when absent. */
  readonly state?: LifeState
  /** Line one's slot before the age: the landing bar on Brian's rows
   *  (ruling 12); market rows carry none. */
  readonly trailing?: ReactNode
  /** The visible press (ruling 9): Review · Re-review · Fix · Answer · Post ·
   *  Auto merge — present iff the row's next move is Brian's. Reserved on
   *  line two; the hover verbs overlay to its left. */
  readonly lead?: ReactNode
  /** A live Tend lane on it: the 2px green left rail. */
  readonly working?: boolean
  readonly hovered?: boolean
  /** A menu of the line's is open: the line keeps the hover state. */
  readonly menuOpen?: boolean
  /** The hover press (Watch · Unwatch · Stop fixing): in the hover cluster,
   *  after `verbs`. R3 folds it into `verbs`; kept so the view compiles. */
  /** More verbs for the hover slot (the ⋯ menu carries the same). */
  readonly verbs?: ReactNode
  readonly onOpen?: () => void
}) {
  const hovered = hoveredProp === true || menuOpen === true
  return (
    <div
      className={cx(
        "group flex items-start gap-[10px] rounded-press border-l-2 py-[6px] pl-[10px] pr-2 hover:bg-hover",
        /* The phone's PR line (page 3 M3): 56px, the chevron says 'opens'. */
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
          {/* The line's end: the trailing slot, then the age in a FIXED 44px
              cell — one column on every row (ruling 10). */}
          <span className="ml-auto flex shrink-0 items-center gap-3">
            {trailing}
            <span className={cx("w-11 text-right", ageClass(ageTone))} title={ageTitle}>{age}</span>
          </span>
        </div>
        {/* Line two keeps 24px whether or not a press stands on it, so rows
            with and without one are the same height. */}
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

/* ——— the landing bar ——— */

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
  /* Hollow: the strong line, so it stays visible on the dark paper
     (ruling 27). */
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
  /** One tone per gate, in landing order; a missing gate is `none`. */
  readonly steps: readonly StepTone[]
  /** sm = 14×4 on a two-line row; lg = 22×4 on the desk's Next card;
   *  table = 40×4 under a `LandingLegend`, each segment as wide as its
   *  name's cell (PR lane density). */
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
 *  shares (Inbox, Archive, Machines, a context with no sessions). An empty
 *  transcript is not a page and keeps its quiet line. Not drawn — ledger. */
export function EmptyState({
  icon,
  children,
  verb,
}: {
  readonly icon: IconName
  readonly children: ReactNode
  /** The + verb, when the shell offers one here. */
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

/* ——— the sidebar ——— */

/** Section header: chevron · icon · name · machine · count · + · ⋯ (on
 *  hover / right-click, h2); an 'outdated' chip while a version waits (h8). */
export function SidebarSection({
  label,
  icon,
  count,
  machine,
  open = true,
  add = true,
  pending,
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
  /** How many rows under this section need the person: the attention dot
   *  (amber) with the number beside the count, absent or zero draws
   *  nothing. */
  readonly needsYou?: number
  readonly machine?: string
  readonly open?: boolean
  /** Pull requests has no +: PRs come from GitHub. */
  readonly add?: boolean
  /** The phone's Home screen (page 3 M2): 44px, 15px, the + at 36px. */
  readonly phone?: boolean
  /** A version waiting to load. */
  readonly pending?: boolean
  /** The navigation cue (TDA-01): the context's failure, a 6px dot beside
   *  the count the way session rows wear theirs — visible before the page
   *  opens without a word shouting from the rail; the word for a reader,
   *  the sentence as the tooltip. */
  readonly cue?: { readonly state: DotState; readonly word: string; readonly sentence?: string }
  /** The carry handle, when this column lets a hand sort its stations
   *  (`useCarry`'s `grip`). It stands in the icon's slot — drawn on
   *  hover, on focus, and while the section is in the hand, with the
   *  icon fading under it — so sorting costs the header no width.
   *  Absent is a header that cannot be carried. */
  readonly grip?: GripProps
  readonly menuOpen?: boolean
  readonly onToggle?: () => void
  readonly onAdd?: () => void
  /** The name: opens the context's page. */
  readonly onOpen?: () => void
  /** The ⋯ at the right end (after +), on hover. */
  readonly onMore?: (anchor: HTMLElement) => void
  readonly onContextMenu?: (event: MouseEvent<HTMLElement>) => void
}) {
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
        onClick={onOpen}
      >
        {label}
      </button>
      {pending ? (
        <Chip tone="amber" mono={false}>
          outdated
        </Chip>
      ) : null}
      {/* The machine yields to the outdated chip (h8); the ⋯ still names it. */}
      {machine === undefined || pending ? null : (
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
      <span className={cx("font-mono font-normal text-faint", phone ? "text-[12px]" : "text-fact")} data-count="">
        {count}
      </span>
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
            /* Not drawn at rest: it floats over the row's right padding
               (after the +) while the row is hovered, focused or its menu
               is open, so machine · count · + never shift (ledger 43). */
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

/** Child rows sit under the fold; the rest are indented unless flush. */
const sidebarInset = (child: boolean | undefined, indent: boolean, phone: boolean): string => {
  if (phone) return child ? "pl-12 text-[14px]" : "pl-7 text-[15px]"
  if (child) return "pl-10 text-meta"
  return indent ? "pl-[26px] text-ui" : "pl-[10px] text-ui"
}

/** A long press (h7: the row's ⋯ on touch) — 450ms still under the finger. */
export const LONG_PRESS_MS = 450

/**
 * A row held under a finger opens its menu (h7). The click that follows a
 * long press is the press's tail, not an open — `opens()` says so, and the
 * caller guards its own onClick with it. `also` is the row's own pointer
 * down (the drag's), which still runs first.
 */
function useLongPress(
  onLongPress: ((event: PointerEvent<HTMLElement>) => void) | undefined,
  also?: (event: PointerEvent<HTMLElement>) => void,
) {
  const held = useRef<{ readonly timer: number; fired: boolean } | null>(null)
  const release = () => {
    if (held.current !== null) window.clearTimeout(held.current.timer)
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
        const timer = window.setTimeout(() => {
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
  onContextMenu,
  onPointerDown,
  onLongPress,
  phone,
}: {
  readonly name: string
  readonly subtitle?: string
  readonly state: DotState
  readonly age?: string
  /** The row's tooltip (the clocks). */
  readonly title?: string
  readonly selected?: boolean
  readonly indent?: boolean
  readonly child?: boolean
  /** The phone's Home row (page 3 M2): 44px, a chevron, a long-press. */
  readonly phone?: boolean
  /** Held under a finger: the row's menu (h7). */
  readonly onLongPress?: (event: PointerEvent<HTMLElement>) => void
  /** shapes when the session has a board; external while it is detached. */
  readonly glyph?: "shapes" | "external"
  /** The row folds children under it. */
  readonly folds?: boolean
  readonly folded?: boolean
  readonly onFold?: () => void
  readonly onOpen?: (event: MouseEvent<HTMLElement>) => void
  readonly onContextMenu?: (event: MouseEvent<HTMLElement>) => void
  readonly onPointerDown?: (event: PointerEvent<HTMLElement>) => void
}) {
  const press = useLongPress(onLongPress, onPointerDown)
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
      <StateDot state={state} size={phone ? 8 : 6} />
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

/* ——— a background worker's card in the transcript (page 5 G22b + G22c b) ——— */

/** The word on its 10% wash at the card's left edge — the glance test:
 *  green working · amber needs you · ✓ returned on the hover wash. */
/** The states a card says with its dot alone: working and settled — the
 *  word is on the session's own desk; every other state is a word to read. */
export const isQuietWord = (state: LifeState): boolean => state === "working" || state === "settled"

export function StateChip({ state, children }: { readonly state: LifeState; readonly children: ReactNode }) {
  const look =
    state === "needs"
      ? "bg-[color-mix(in_srgb,var(--color-amber)_10%,transparent)] text-amber"
      : state === "broken"
        ? "bg-[color-mix(in_srgb,var(--color-red)_10%,transparent)] text-red"
        : isQuiet(state) || state === "returned"
          ? "bg-hover text-muted"
          : "bg-[color-mix(in_srgb,var(--color-green)_10%,transparent)] text-green"
  return (
    <span data-state-chip={state} className={cx("inline-flex h-[18px] flex-none items-center gap-[3px] whitespace-nowrap rounded-chip px-[6px] text-fact font-medium", look)}>
      {state === "returned" ? <Icon name="check" size={11} stroke={2.4} /> : null}
      {children}
    </span>
  )
}

/** The drag grip that takes the icon's place under the pointer — the
 *  picture of a handle, not the kit's `Grip`: this card is carried by its
 *  own press, so the dots are decoration and answer to nothing. */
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
  /** model · effort, mono. */
  readonly chips?: readonly string[]
  /** The last line: the child's own words, the question's first line, the
   *  returned summary — one line, sans, muted. */
  readonly last?: string
  /** The child's pane is open. */
  readonly ring?: boolean
  /** The ⋯ menu, hung under the card's right end while open — on the body, so no scroll box clips it. */
  readonly menu?: ReactNode
  readonly onOpen?: (event: MouseEvent<HTMLElement>) => void
  readonly onOpenBeside?: () => void
  readonly onMore?: (anchor: HTMLElement) => void
  /** The pointer down that may become a carry. */
  readonly onPointerDown?: (event: PointerEvent<HTMLElement>) => void
}) {
  const card = useRef<HTMLDivElement | null>(null)
  /* The menu hangs under the card's right end but lives on the body, fixed
     at that corner: the card sits inside the deck's capped scroll box, and
     a menu drawn inside it would be clipped by the cap. The wrapper stays
     the card's React child, so a press in the menu is still kept from the
     card's open and its drag. */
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
        /* The card's own key, never a nested verb's (codex #9). */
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
        {/* A card at rest says dot · name: its word is said once, on its
            own desk (v4 §4). The words that ask something of the reader —
            needs you, failed — keep the chip. */}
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
      {chips.length === 0 ? null : (
        <div className="mt-1 flex flex-wrap gap-1 pl-[21px]" data-subagent-metadata="">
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

/**
 * The deck the subagent cards ride in (Brian 2026-09-11). Three facts about
 * a busy delegation: the cards belong AT THE BOTTOM — pinned over the
 * composer, out of the transcript's scroll, where a live trace or a queued
 * turn can never push them away; six of them must not cost a screen; and
 * they must not compete with the live leaf for the one strip above the
 * composer. So the deck FOLDS (the header keeps the glance: one state chip
 * per state, counted), it takes the leaf as its `lead` and the two SHARE
 * one row, and open it lays the cards out in as many columns as its OWN
 * width allows — a `@container`, so a narrow split pane stacks them and a
 * wide one sits them side by side, under a cap so the transcript above
 * always keeps its share.
 */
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
  /** The fold's glance: every state present, with how many wear it. */
  readonly states?: readonly DeckGlance[]
  readonly open?: boolean
  /** What shares the header's row at its RIGHT end — the session's live
   *  leaf ('Tending…'), which would otherwise want this strip for itself.
   *  Outside the fold's button: it is a status, not a control. */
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
            /* min-h, not h: at a phone's width the glance wraps to a second
               line, and a fixed 28px row would let the chips spill over the
               composer under it. */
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
            /* Folded, the states stay readable at a glance — never a bare
               'Workers 6' that hides a child asking for you. */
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
        /* The cap (40vh): the deck is pinned chrome now, so an open deck of
           ten children must never squeeze the conversation out. Past it the
           cards scroll inside the deck, exactly as they used to inside the
           transcript. */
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

/* ——— the inbox ——— */

export type InboxKind = "needs" | "pr" | "returned" | "mail" | "failed"

const INBOX_ICON: Readonly<Record<InboxKind, readonly [IconName, string]>> = {
  needs: ["users", "text-amber"],
  pr: ["git", "text-amber"],
  returned: ["check", "text-green"],
  mail: ["inbox", "text-accent"],
  failed: ["x", "text-red"],
}

export function InboxRow({
  kind,
  title,
  word,
  facts,
  what,
  source,
  age,
  unread = true,
  hovered: hoveredProp,
  menuOpen,
  verbs,
  onOpen,
  onRead,
  onOpenBeside,
  onRetry,
  onReply,
  onLongPress,
}: {
  readonly kind: InboxKind
  readonly title: string
  /** The kind word, the state vocabulary's ('needs you' · 'settled' ·
   *  'returned'): a fact between the title and the sentence. */
  readonly word?: string
  /** Quiet facts after the word ('read', 'unavailable'), never verbs. */
  readonly facts?: readonly string[]
  readonly what: string
  readonly source: string
  /** The item's age — when it arrived. */
  readonly age: string
  readonly unread?: boolean
  readonly hovered?: boolean
  /** The row's menu is open: it keeps the hover state (ledger 270). */
  readonly menuOpen?: boolean
  /** More verbs for the hover slot (the ⋯ menu carries the same). */
  readonly verbs?: ReactNode
  readonly onOpen?: () => void
  readonly onRead?: () => void
  readonly onOpenBeside?: () => void
  /** A failed launch's verb: Retry · mark read (h6). */
  readonly onRetry?: () => void
  /** An authored row's Reply (D-06): given only while the row carries one
   *  and is still open — the caller decides, the row only offers it. */
  readonly onReply?: () => void
  /** Held under a finger (h7): the row's verbs as a menu, at the point. */
  readonly onLongPress?: (at: { readonly x: number; readonly y: number }) => void
}) {
  const hovered = hoveredProp === true || menuOpen === true
  const [icon, tone] = INBOX_ICON[kind]
  const press = useLongPress(
    onLongPress === undefined ? undefined : (event) => onLongPress({ x: event.clientX, y: event.clientY }),
  )
  return (
    <div
      {...press.handlers}
      className={cx(
        "group flex h-12 items-center gap-3 rounded-press border-b border-line pl-3 pr-[10px] hover:bg-hover",
        /* The phone (page 5 G1): 56px, 16px sides, the chevron says 'opens';
           the verbs live on a long-press (g-q4 a). */
        "phone:h-auto phone:min-h-14 phone:gap-[10px] phone:rounded-none phone:py-[6px] phone:pl-[14px] phone:pr-4",
        hovered && "bg-hover",
      )}
      onClick={() => {
        if (press.opens()) onOpen?.()
      }}
    >
      <span
        aria-hidden="true"
        className={cx("size-[6px] flex-none rounded-full", unread ? "bg-accent" : "bg-transparent")}
      />
      <span className={cx("flex-none", unread ? tone : "text-muted")}>
        <Icon name={icon} size={15} className="phone:size-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <div
          className={cx(
            "flex items-baseline gap-2 text-row-title",
            unread ? "text-ink" : "text-muted",
          )}
        >
          {/* What gives way, in order: the sentence (it takes only what is
              left), then the word, and last the title — which keeps up to
              60% of the line before it truncates, so a long name never runs
              under the age (the phone). */}
          <span className={cx("min-w-0 max-w-[60%] flex-none truncate", unread ? "font-semibold" : "font-medium")} title={title}>{title}</span>
          {word === undefined ? null : (
            <span className="flex min-w-0 items-baseline gap-[5px] overflow-hidden whitespace-nowrap text-meta text-muted" data-word="">
              {word}
              {(facts ?? []).map((fact) => (
                <span key={fact} className="text-faint">
                  <span aria-hidden="true">· </span>
                  {fact}
                </span>
              ))}
            </span>
          )}
          <span className="min-w-0 flex-1 truncate text-muted">{what}</span>
        </div>
        <div className="truncate text-meta text-faint">{source}</div>
      </div>
      <span className={cx("flex items-center gap-1 phone:hidden", !hovered && HOVER_VERBS)} onClick={keep}>
        {verbs}
        {kind === "failed" ? (
          <Press kind="quiet" size="sm" onClick={onRetry}>
            Retry
          </Press>
        ) : null}
        {onReply === undefined ? null : (
          <Press kind="quiet" size="sm" onClick={onReply}>
            Reply
          </Press>
        )}
        <IconButton name="check" label="Mark read" size={14} box={26} onClick={onRead} />
        {kind === "failed" ? null : (
          <IconButton name="split" label="Open beside" size={14} box={26} onClick={onOpenBeside} />
        )}
      </span>
      <span className="font-mono text-fact text-faint phone:text-[12px]">{age}</span>
      <span className="hidden text-faint phone:inline-flex">
        <Icon name="chevron_r" size={14} />
      </span>
    </div>
  )
}

/* ——— a linked session on the sheet ——— */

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
  /** `gone` = no longer on the snapshot: greyed until unlinked. */
  readonly state: LifeState
  readonly word: string
  readonly age: string
  readonly hand?: string
  /** The linked session is open in the pane beside: an accent ring. */
  readonly ring?: boolean
  /** The agent's hand label riding on the card. */
  readonly presence?: ReactNode
  readonly width?: number
  readonly className?: string
  readonly onOpen?: () => void
}) {
  /* A gone link still says what it was (TDA-14): its title and name stand,
     the word is `gone`, and the card is no door (ledger 185 a) — no ↗, no
     click. A live card with an opener is a link, reachable by keyboard. */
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
        {/* A gone card is no door — its click only selects — so it wears no
            open glyph (ledger 185 a). */}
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

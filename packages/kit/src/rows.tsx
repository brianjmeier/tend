/**
 * One row grammar — dot · name · word · hand line · chips · age · hover
 * verbs — for lists, the sidebar, children, subagents, inbox rows and board
 * cards (h1). Values from gen_s2.py worker_row / sidebar / subagent,
 * gen_s2kit.py pr_row, gen_inbox.py inbox_row, gen_links.py linked_card.
 */

import { useRef, type MouseEvent, type PointerEvent, type ReactNode } from "react"

import { cx } from "./cx"
import { Icon, type IconName } from "./icons"
import { useScreen } from "./screen"
import {
  Chip,
  FOCUS_RING,
  IconButton,
  Press,
  STATE_WORD,
  StateDot,
  type DotState,
  type LifeState,
} from "./primitives"

const isQuiet = (state: LifeState): boolean =>
  state === "resting" || state === "gone"

/** Hover verbs: absent until the row is under the pointer or holds focus.
 *  On touch nothing hides behind hover — the same verbs live in the row's
 *  ⋯ menu (h1, h7), so they never print always-on. */
const HOVER_VERBS =
  "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"

/** The trailing verbs never open the row they sit on. */
const keep = (event: { stopPropagation: () => void }) => event.stopPropagation()

/** A row's age: mono, faint. */
const AGE = "font-mono text-fact text-faint"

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
  open = true,
  onToggle,
  className,
}: {
  readonly label: string
  readonly count?: number
  readonly open?: boolean
  readonly onToggle?: () => void
  readonly className?: string
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      className={cx(
        "mt-2 flex h-7 w-full cursor-pointer items-center gap-2 rounded-press border-0 bg-transparent px-[10px] py-0 text-left text-meta font-medium text-muted hover:bg-hover",
        /* At touch height (page 5 g-q1 lean; M3): 36px, 16px sides, 6px
           above, the label an uppercase 12/600 eyebrow, the chevron only
           while folded. */
        "phone:mt-[6px] phone:h-9 phone:rounded-none phone:px-4 phone:text-[12px] phone:font-semibold phone:uppercase phone:tracking-[0.04em]",
        FOCUS_RING,
        className,
      )}
      onClick={onToggle}
    >
      <span className={cx("text-faint", open && "phone:hidden")}>
        <Icon name={open ? "chevron_d" : "chevron_r"} size={12} />
      </span>
      {label}
      {count === undefined ? null : (
        <span className="font-mono text-fact font-normal text-faint phone:text-[11px] phone:normal-case phone:tracking-normal">{count}</span>
      )}
    </button>
  )
}

/* ——— list rows ——— */

/** A chip on a row: the text alone, or the text with the whole value it
 *  stands for as its tooltip — a branch chip is the branch's tail (WK-04)
 *  and its title the branch itself. */
export type RowChip = string | { readonly text: string; readonly title?: string }

const chipText = (chip: RowChip): string => (typeof chip === "string" ? chip : chip.text)
const chipTitle = (chip: RowChip): string => (typeof chip === "string" ? chip : chip.title ?? chip.text)

export type RowProps = {
  readonly name: string
  readonly state: LifeState
  readonly word: string
  readonly age: string
  readonly chips?: readonly RowChip[]
  readonly hand?: string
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
  /** More verbs for the hover slot, before ⋯ — the same verbs the ⋯ menu
   *  offers, so touch (no hover) loses nothing. */
  readonly verbs?: ReactNode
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
}

/** Where a row's ⋯ was pressed — the point a menu hangs at: the desktop's
 *  click on the ⋯, or the phone's long press on the row, handed as the same
 *  mouse-event shape so a view written for the click (`event.clientX`,
 *  `event.clientY`) keeps compiling and working unchanged. */
export type MorePress = MouseEvent<HTMLButtonElement>

/** A worker row: dot · name · word · hand line · chips · age · hover verbs. */
export function Row({
  name,
  state,
  word,
  age,
  chips = [],
  hand,
  hovered: hoveredProp,
  selected,
  menuOpen,
  inside,
  open = true,
  onToggle,
  child,
  verbs,
  editing,
  onOpen,
  onRename,
  onOpenBeside,
  onMore,
  onContextMenu,
  onFocus,
  onBlur,
}: RowProps) {
  const hovered = hoveredProp === true || menuOpen === true
  /* The phone's row (h7, TDA-07, ledger 268 a) is four items in four
     tracks: dot · name · 'word · age' · chevron — no ⋯ in the line; the
     row's verbs are its long press. Read in JS, not `phone:hidden`: a
     hidden span is no grid item, so anything after it would slide into its
     track. */
  const phone = useScreen().kind === "phone"
  /* The phone's long press is a pointer event on the row — a mouse event
     at runtime, handed to the view as the ⋯ click's shape. */
  const press = useLongPress(phone && editing === undefined && onMore !== undefined ? (event) => onMore(event as unknown as MorePress) : undefined)
  return (
    <>
      <div
        {...press.handlers}
        className={cx(
          /* The row's words are not for selecting (WK-03): a right-click or
             a shift-click must not paint the word under the pointer — the
             rename field alone keeps its text selectable. */
          "group relative grid h-[38px] select-none items-center gap-3 rounded-press border-b border-line pr-2 hover:bg-hover",
          phone
            ? "grid-cols-[14px_minmax(0,1fr)_auto_14px]"
            : /* ALIGNED columns (Brian, notes 3): dot · name · word · hand ·
                 chips · age · verbs stand in the same tracks on every row. The
                 branch track keeps a 150px floor and absorbs more of the spare
                 width; a long branch still truncates inside it with the full
                 value as title. The name and the hand share the rest (ledger
                 136 a). The trailing track is RESERVED, not borrowed (DK-05):
                 the shell's three glyphs are 24px each, and a row carrying a
                 verb of its own (Clear) widens that track out of the flexible
                 ones rather than spilling over the age beside it. */
              "grid-cols-[14px_minmax(120px,1fr)_110px_minmax(60px,1fr)_minmax(150px,2fr)_40px_minmax(74px,auto)]",
          /* Touch (h7): 44px rows, the long press stands in for the hover
             verbs and the ⋯. */
          "phone:h-11 phone:gap-2 phone:rounded-none phone:pr-3",
          child ? "pl-[34px]" : "pl-3",
          hovered && "bg-hover",
          selected === true && "bg-selected",
          onOpen !== undefined && editing === undefined && "cursor-pointer",
          onOpen !== undefined && editing === undefined && FOCUS_RING,
        )}
        /* A row that opens is a button for the keyboard too (codex #10):
           Enter / Space open it; its own verbs keep their keys. */
        {...(onOpen !== undefined && editing === undefined ? { role: "button", tabIndex: 0 } : {})}
        data-selected={selected === true ? "" : undefined}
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
          <span
            aria-hidden="true"
            className="absolute left-4 -top-[6px] h-6 w-[10px] rounded-bl-[6px] border-b-[1.5px] border-l-[1.5px] border-line-strong"
          />
        ) : null}
        <StateDot state={state} />
        <span
          className={cx(
            "flex min-w-0 items-center text-row-title",
            child ? "font-normal" : "font-medium",
            isQuiet(state) ? "text-muted" : "text-ink",
          )}
        >
          {editing === undefined ? (
            /* The whole name as the tooltip: a truncated goal reads without
               opening the desk (WK-03). */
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
          {inside !== undefined && inside.length > 0 ? (

            <button
              type="button"
              aria-expanded={open}
              className={cx(
                "ml-2 inline-flex flex-none cursor-pointer items-center gap-1 whitespace-nowrap rounded-chip border-0 bg-transparent p-0 font-mono text-fact font-normal text-muted hover:bg-hover",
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
          ) : null}
        </span>
        <span className="flex items-center gap-[6px] text-meta text-muted">
          {state === "returned" ? (
            <Icon name="check" size={12} stroke={2.2} className="text-green" />
          ) : null}
          {word}
          {/* The phone's one line: 'settled · 2h' (TDA-07), the dot only
              when there is an age to follow it. */}
          {phone && age.length > 0 ? (
            <>
              <span className="text-faint">·</span>
              <span className={AGE}>{age}</span>
            </>
          ) : null}
        </span>
        {phone ? null : (
          <>
            <span className="truncate font-hand text-hand text-muted">{hand}</span>
            <span className="flex min-w-0 gap-1">
              {/* The first chip (the repo) keeps its word up to 12ch; the ones
                  after it (the branch) absorb the truncation (ledger 270). */}
              {chips.map((chip, index) => (
                <Chip key={chipText(chip)} className={index === 0 ? "max-w-[12ch] shrink-0" : "min-w-0 max-w-full"} title={chipTitle(chip)}>
                  {chipText(chip)}
                </Chip>
              ))}
            </span>
            <span className={cx("text-right", AGE)}>{age}</span>
          </>
        )}
        {phone ? (
          /* The chevron says 'opens' (M2); the verbs are the long press. */
          <span className="text-faint">
            <Icon name="chevron_r" size={14} />
          </span>
        ) : (
          <span className={cx("flex justify-end gap-px", !hovered && HOVER_VERBS)} onClick={keep}>
            {verbs}
            <IconButton name="pencil" label="Rename" size={13} box={24} onClick={onRename} />
            <IconButton name="split" label="Open beside" size={13} box={24} onClick={onOpenBeside} />
            <IconButton name="dots" label="More" size={13} box={24} active={menuOpen === true} onClick={onMore} />
          </span>
        )}
      </div>
      {open ? inside?.map((row) => <Row key={row.name} {...row} child />) : null}
    </>
  )
}

export type PrFact = {
  readonly text: ReactNode
  /** Amber only when it is why the PR sits in Needs you; green for a live
   *  Tend verb; muted otherwise (h5). */
  readonly tone?: "green" | "amber" | "muted"
}

const FACT_TONE: Readonly<Record<NonNullable<PrFact["tone"]>, string>> = {
  green: "text-green",
  amber: "text-amber",
  muted: "text-muted",
}

/** A PR line: #id · title · ≤3 facts · verb on hover · age. */
export function PrRow({
  number,
  title,
  age,
  facts,
  byline,
  chip,
  working,
  hovered: hoveredProp,
  menuOpen,
  verb = "Watch",
  verbBusy,
  verbs,
  onOpen,
  onVerb,
}: {
  readonly number: number
  readonly title: string
  readonly age: string
  readonly facts: readonly PrFact[]
  /** Authored identity or other leading metadata; the row does not interpret it. */
  readonly byline?: ReactNode
  /** The fold chip ('1 stacked' · 'N inside'): after the title, never in
   *  the truncating facts line, never under the hover verb (ledger 144 a). */
  readonly chip?: ReactNode
  /** A live Tend lane on it: the 2px green left rail. */
  readonly working?: boolean
  readonly hovered?: boolean
  /** A menu of the line's is open: the line keeps the hover state. */
  readonly menuOpen?: boolean
  readonly verb?: string
  /** The verb is running: the quiet press carries the XS leaf (TDA-28). */
  readonly verbBusy?: boolean
  /** More verbs for the hover slot (the ⋯ menu carries the same). */
  readonly verbs?: ReactNode
  readonly onOpen?: () => void
  readonly onVerb?: () => void
}) {
  const hovered = hoveredProp === true || menuOpen === true
  return (
    <div
      className={cx(
        "group flex h-[42px] items-center gap-[10px] rounded-press border-l-2 pl-[10px] pr-2 hover:bg-hover",
        /* The phone's PR line (page 3 M3): 56px, the chevron says 'opens'. */
        "phone:h-auto phone:min-h-14 phone:rounded-none phone:py-[6px] phone:pl-[14px] phone:pr-4",
        working ? "border-green" : "border-transparent",
        hovered && "bg-hover",
      )}
      onClick={onOpen}
    >
      <span className="w-[42px] font-mono text-fact text-faint phone:hidden">{`#${number}`}</span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center phone:items-baseline phone:gap-2">
          <span className="hidden font-mono text-fact text-faint phone:inline">{`#${number}`}</span>
          <span className="truncate text-row-title font-medium text-ink phone:text-[14.5px]">{title}</span>
          {chip === undefined ? null : <span className="flex-none">{chip}</span>}
        </div>
        <div className="flex items-center gap-2 text-meta phone:text-[12px]">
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
        </div>
      </div>
      <span
        className={cx(
          "flex items-center gap-1 phone:hidden",
          hovered ? "" : "hidden group-hover:flex group-focus-within:flex",
        )}
        onClick={keep}
      >
        {verbs}
        <Press kind="quiet" size="sm" busy={verbBusy === true} onClick={onVerb}>
          {verb}
        </Press>
      </span>
      <span className="font-mono text-fact text-faint">{age}</span>
      <span className="hidden text-faint phone:inline-flex">
        <Icon name="chevron_r" size={14} />
      </span>
    </div>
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
}: {
  readonly label: string
  readonly icon: IconName
  readonly count: number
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
      <span className="text-muted">
        <Icon name={icon} size={phone ? 16 : 14} />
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
  readonly state: LifeState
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
        phone ? "h-11 gap-[10px] rounded-none pr-4" : "h-7 gap-2 pr-2",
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
      <span className="flex-1 truncate">{name}</span>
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

/** The drag grip that takes the icon's place under the pointer. */
function Grip() {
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
  /** The ⋯ menu, hung under the card's right end while open. */
  readonly menu?: ReactNode
  readonly onOpen?: (event: MouseEvent<HTMLElement>) => void
  readonly onOpenBeside?: () => void
  readonly onMore?: (anchor: HTMLElement) => void
  /** The pointer down that may become a carry. */
  readonly onPointerDown?: (event: PointerEvent<HTMLElement>) => void
}) {
  return (
    <div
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
      {menu === undefined ? null : <div className="absolute right-3 top-[34px] z-[3]" onClick={keep} onPointerDown={keep}>{menu}</div>}
      <div className="flex h-6 items-center gap-2">
        <span className="flex-none text-muted group-hover:hidden group-focus-within:hidden">
          <Icon name="users" size={13} />
        </span>
        <span className="hidden group-hover:inline-grid group-focus-within:inline-grid">
          <Grip />
        </span>
        <StateChip state={state}>{word}</StateChip>
        <span className="min-w-0 truncate text-row-title font-semibold text-ink" title={name}>
          {name}
        </span>
        {chips.length === 0 ? null : (
          <span className="inline-flex flex-none gap-1 @max-[400px]:hidden">
            {chips.map((chip) => (
              <Chip key={chip}>{chip}</Chip>
            ))}
          </span>
        )}
        <span className="flex-1" />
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
      {last === undefined || last.length === 0 ? null : (
        <div className="mt-1 truncate pl-[21px] text-ui text-muted group-hover:pl-[26px]" data-last="">
          {last}
        </div>
      )}
    </div>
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
        <div className="mt-1 truncate font-hand text-[14px] text-muted">{hand}</div>
      )}
    </div>
  )
}

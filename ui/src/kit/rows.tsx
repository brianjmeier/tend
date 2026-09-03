/**
 * One row grammar — dot · name · word · hand line · chips · age · hover
 * verbs — for lists, the sidebar, children, subagents, inbox rows and board
 * cards (h1). Values from gen_s2.py worker_row / sidebar / subagent,
 * gen_s2kit.py pr_row, gen_inbox.py inbox_row, gen_links.py linked_card.
 */

import { useState, type MouseEvent, type PointerEvent, type ReactNode } from "react"

import { cx } from "./cx"
import { Icon, type IconName } from "./icons"
import {
  Chip,
  FOCUS_RING,
  IconButton,
  Press,
  STATE_WORD,
  StateDot,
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

/** The chevron a section or a subagent folds by. */
function Fold({
  open,
  onToggle,
}: {
  readonly open?: boolean
  readonly onToggle?: () => void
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
      <Icon name={open ? "chevron_d" : "chevron_r"} size={12} />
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
        "mt-2 flex h-7 w-full cursor-pointer items-center gap-2 rounded-press border-0 bg-transparent px-[10px] text-left text-note font-medium text-muted hover:bg-hover",
        FOCUS_RING,
        className,
      )}
      onClick={onToggle}
    >
      <span className="text-faint">
        <Icon name={open ? "chevron_d" : "chevron_r"} size={12} />
      </span>
      {label}
      {count === undefined ? null : (
        <span className="font-mono text-fact font-normal text-faint">{count}</span>
      )}
    </button>
  )
}

/* ——— list rows ——— */

export type RowProps = {
  readonly name: string
  readonly state: LifeState
  readonly word: string
  readonly age: string
  readonly chips?: readonly string[]
  readonly hand?: string
  /** Draws the hover state (the verbs shown) without a pointer. */
  readonly hovered?: boolean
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
  /** The ⋯: handed the press so a menu can anchor to it. */
  readonly onMore?: (event: MouseEvent<HTMLButtonElement>) => void
}

/** A worker row: dot · name · word · hand line · chips · age · hover verbs. */
export function Row({
  name,
  state,
  word,
  age,
  chips = [],
  hand,
  hovered,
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
}: RowProps) {
  return (
    <>
      <div
        className={cx(
          /* FIXED columns (Brian, notes 3): dot · name · word · hand · chips
             · age · verbs never move between rows — the chips column and
             the verbs column are fixed widths whatever the row carries, and
             a long branch chip truncates inside its own width (the full
             value as its title). The name and the hand share the rest
             (ledger 136 a). */
          "group relative grid h-[38px] grid-cols-[14px_minmax(120px,1fr)_110px_minmax(60px,1fr)_150px_40px_74px] items-center gap-3 rounded-press border-b border-line pr-2 hover:bg-hover",
          child ? "pl-[34px]" : "pl-3",
          hovered && "bg-hover",
          onOpen !== undefined && editing === undefined && "cursor-pointer",
        )}
        onClick={editing === undefined ? onOpen : undefined}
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
            <span className="truncate">{name}</span>
          ) : (
            <input
              aria-label="Rename"
              autoFocus
              className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-row-title font-medium text-ink outline-none"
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
        <span className="flex items-center gap-[6px] text-note text-muted">
          {state === "returned" ? (
            <Icon name="check" size={12} stroke={2.2} className="text-green" />
          ) : null}
          {word}
        </span>
        <span className="truncate font-hand text-hand text-muted">{hand}</span>
        <span className="flex min-w-0 gap-1">
          {chips.map((chip) => (
            <Chip key={chip} className="min-w-0 max-w-full" title={chip}>
              {chip}
            </Chip>
          ))}
        </span>
        <span className="text-right font-mono text-fact text-faint">{age}</span>
        <span className={cx("flex justify-end gap-px", !hovered && HOVER_VERBS)} onClick={keep}>
          {verbs}
          <IconButton name="pencil" label="Rename" size={13} box={24} onClick={onRename} />
          <IconButton name="split" label="Open beside" size={13} box={24} onClick={onOpenBeside} />
          <IconButton name="dots" label="More" size={13} box={24} onClick={onMore} />
        </span>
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
  chip,
  working,
  hovered,
  verb = "Watch",
  verbs,
  onOpen,
  onVerb,
}: {
  readonly number: number
  readonly title: string
  readonly age: string
  readonly facts: readonly PrFact[]
  /** The fold chip ('1 stacked' · 'N inside'): after the title, never in
   *  the truncating facts line, never under the hover verb (ledger 144 a). */
  readonly chip?: ReactNode
  /** A live Tend lane on it: the 2px green left rail. */
  readonly working?: boolean
  readonly hovered?: boolean
  readonly verb?: string
  /** More verbs for the hover slot (the ⋯ menu carries the same). */
  readonly verbs?: ReactNode
  readonly onOpen?: () => void
  readonly onVerb?: () => void
}) {
  return (
    <div
      className={cx(
        "group flex h-[42px] items-center gap-[10px] rounded-press border-l-2 pl-[10px] pr-2 hover:bg-hover",
        working ? "border-green" : "border-transparent",
        hovered && "bg-hover",
      )}
      onClick={onOpen}
    >
      <span className="w-[42px] font-mono text-fact text-faint">{`#${number}`}</span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center">
          <span className="truncate text-row-title font-medium text-ink">{title}</span>
          {chip === undefined ? null : <span className="flex-none">{chip}</span>}
        </div>
        <div className="truncate text-meta">
          {facts.map((fact, index) => (
            <span key={index}>
              {index > 0 ? <span className="text-faint"> · </span> : null}
              <span className={fact.tone === undefined ? undefined : FACT_TONE[fact.tone]}>
                {fact.text}
              </span>
            </span>
          ))}
        </div>
      </div>
      <span
        className={cx(
          "flex items-center gap-1",
          hovered ? "" : "hidden group-hover:flex group-focus-within:flex",
        )}
        onClick={keep}
      >
        {verbs}
        <Press kind="quiet" size="sm" onClick={onVerb}>
          {verb}
        </Press>
      </span>
      <span className="font-mono text-fact text-faint">{age}</span>
    </div>
  )
}

/** An empty context (h8): icon · one line · the + verb, nothing else. Not
 *  drawn — ledger. */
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
    <div className="flex flex-col items-center gap-2 py-10 text-muted">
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
}: {
  readonly label: string
  readonly icon: IconName
  readonly count: number
  readonly machine?: string
  readonly open?: boolean
  /** Pull requests has no +: PRs come from GitHub. */
  readonly add?: boolean
  /** A version waiting to load. */
  readonly pending?: boolean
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
      className="group relative flex h-7 items-center gap-[7px] rounded-press px-2 text-ui font-semibold text-ink hover:bg-hover"
      onContextMenu={onContextMenu}
    >
      <Fold open={open} onToggle={onToggle} />
      <span className="text-muted">
        <Icon name={icon} size={14} />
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
        <span className="font-mono text-stamp text-faint">{machine}</span>
      )}
      <span className="font-mono text-fact font-normal text-faint" data-count="">
        {count}
      </span>
      {add ? (
        <button
          type="button"
          aria-label={`Add to ${label}`}
          className={cx(
            "flex cursor-pointer rounded-chip border-0 bg-transparent p-0 text-faint hover:bg-hover",
            FOCUS_RING,
          )}
          onClick={onAdd}
        >
          <Icon name="plus" size={12} />
        </button>
      ) : null}
      {onMore === undefined ? null : (
        <button
          type="button"
          aria-label={`${label} menu`}
          aria-expanded={menuOpen}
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
const sidebarInset = (child: boolean | undefined, indent: boolean): string => {
  if (child) return "pl-10 text-note"
  return indent ? "pl-[26px] text-ui" : "pl-[10px] text-ui"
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
}: {
  readonly name: string
  readonly state: LifeState
  readonly age?: string
  /** The row's tooltip (the clocks). */
  readonly title?: string
  readonly selected?: boolean
  readonly indent?: boolean
  readonly child?: boolean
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
  return (
    <div
      role="button"
      tabIndex={0}
      className={cx(
        "relative flex h-7 cursor-pointer select-none items-center gap-2 rounded-press pr-2",
        sidebarInset(child, indent),
        selected ? "bg-selected" : "bg-transparent hover:bg-hover",
        isQuiet(state) ? "text-muted" : "text-ink",
        FOCUS_RING,
      )}
      aria-current={selected ? "true" : undefined}
      title={title}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          onOpen?.(event as unknown as MouseEvent<HTMLElement>)
        }
      }}
      onContextMenu={onContextMenu}
      onPointerDown={onPointerDown}
    >
      {child ? (
        <span
          aria-hidden="true"
          className="absolute left-[30px] -top-[2px] h-4 w-2 rounded-bl-[5px] border-b-[1.5px] border-l-[1.5px] border-line-strong"
        />
      ) : null}
      <StateDot state={state} size={6} />
      <span className="flex-1 truncate">{name}</span>
      <span className="sr-only">{STATE_WORD[state]}</span>
      {glyph === undefined ? null : (
        <span className="text-faint">
          <Icon name={glyph} size={11} />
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
          <Icon name={folded ? "chevron_r" : "chevron_d"} size={11} />
        </button>
      ) : null}
      {age === undefined ? null : (
        <span className="font-mono text-[10.5px] text-faint">{age}</span>
      )}
    </div>
  )
}

/* ——— a background worker, printed where it was delegated ——— */

export function SubagentRow({
  name,
  state,
  word,
  age,
  hand,
  open,
  children,
  returned,
  onToggle,
  onOpenBeside,
  onMore,
  menu,
  onSteer,
}: {
  readonly name: string
  readonly state: LifeState
  readonly word: string
  readonly age: string
  readonly hand?: string
  readonly open?: boolean
  /** The child's last turns, shown while open. */
  readonly children?: ReactNode
  /** The returned summary: 'returned · <summary>'. */
  readonly returned?: string
  readonly onToggle?: () => void
  readonly onOpenBeside?: () => void
  readonly onMore?: (anchor: HTMLElement) => void
  /** The ⋯ menu, hung under the row's right end while open — folded or not. */
  readonly menu?: ReactNode
  /** The steer line's words, on Enter or the send mark; the line clears
   *  once they went (a refusal keeps them). */
  readonly onSteer?: (text: string) => Promise<void> | void
}) {
  const [steer, setSteer] = useState("")
  const submit = () => {
    const text = steer.trim()
    if (text.length === 0) return
    void Promise.resolve(onSteer?.(text)).then(
      () => setSteer(""),
      () => {},
    )
  }
  return (
    <div className="my-[6px]" data-subagent={name}>
      <div
        className={cx(
          /* A narrow column (a window's 280px chat, a phone): the name
             truncates, the hand line goes under 320px, the verbs stay in
             the row (ledger 182 a). */
          "@container relative flex h-[30px] items-center gap-2 rounded-press px-2 text-ui",
          open ? "bg-paper" : "bg-transparent",
        )}
      >
        {menu === undefined ? null : <div className="absolute right-2 top-full z-[3]">{menu}</div>}
        <Fold open={open} onToggle={onToggle} />
        <span className="flex-none text-muted">
          <Icon name="users" size={13} />
        </span>
        <span className="min-w-0 max-w-[45%] flex-none truncate font-semibold text-ink" title={name}>{name}</span>
        {/* dot · word — separate cells, so the row's 8px gap stands between
            them as drawn (gen_s2.py subagent). */}
        <StateDot state={state} size={6} />
        <span className="whitespace-nowrap text-muted">
          {state === "returned" ? (
            <Icon
              name="check"
              size={12}
              stroke={2.2}
              className="mr-1 inline-block align-[-2px] text-green"
            />
          ) : null}
          {word} · {age}
        </span>
        <span className="min-w-0 flex-1 truncate font-hand text-hand text-muted @max-[320px]:hidden">{hand}</span>
        <span className="flex flex-none gap-px">
          <IconButton name="split" label="Open beside" size={13} box={24} onClick={onOpenBeside} />
          <IconButton
            name="dots"
            label="More"
            size={13}
            box={24}
            onClick={onMore === undefined ? undefined : (event) => onMore(event.currentTarget)}
          />
        </span>
      </div>
      {open && children !== undefined ? (
        <div className="mb-[6px] ml-[14px] mt-[2px] border-l-2 border-line-strong pb-[6px] pl-3 pt-1">
          {children}
          {onSteer === undefined ? null : (
            <div className="mt-[6px] flex h-[30px] w-full max-w-[420px] items-center gap-1 rounded-[15px] border border-line-strong bg-card pl-[10px] pr-1">
              <input
                aria-label={`Steer ${name}`}
                className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-ui text-ink outline-none placeholder:text-faint"
                placeholder={`Steer ${name}…`}
                value={steer}
                onInput={(event) => setSteer((event.target as HTMLInputElement).value)}
                onKeyDownCapture={(event) => {
                  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
                  event.preventDefault()
                  submit()
                }}
              />
              <button
                type="button"
                aria-label={`Send to ${name}`}
                className={cx("inline-grid size-[22px] cursor-pointer place-items-center rounded-full border-0 bg-ink text-paper", FOCUS_RING)}
                onClick={submit}
              >
                <Icon name="send" size={11} />
              </button>
            </div>
          )}
        </div>
      ) : null}
      {returned === undefined ? null : (
        <div className="mb-[6px] ml-[34px] flex items-center gap-[6px] text-ui text-muted">
          <Icon name="check" size={12} stroke={2.2} className="text-green" />
          returned · {returned}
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
  what,
  source,
  age,
  unread = true,
  hovered,
  verbs,
  onOpen,
  onRead,
  onOpenBeside,
  onRetry,
}: {
  readonly kind: InboxKind
  readonly title: string
  readonly what: string
  readonly source: string
  /** The item's age — when it arrived. */
  readonly age: string
  readonly unread?: boolean
  readonly hovered?: boolean
  /** More verbs for the hover slot (the ⋯ menu carries the same). */
  readonly verbs?: ReactNode
  readonly onOpen?: () => void
  readonly onRead?: () => void
  readonly onOpenBeside?: () => void
  /** A failed launch's verb: Retry · mark read (h6). */
  readonly onRetry?: () => void
}) {
  const [icon, tone] = INBOX_ICON[kind]
  return (
    <div
      className={cx(
        "group flex h-12 items-center gap-3 rounded-press border-b border-line pl-3 pr-[10px] hover:bg-hover",
        hovered && "bg-hover",
      )}
      onClick={onOpen}
    >
      <span
        aria-hidden="true"
        className={cx("size-[6px] rounded-full", unread ? "bg-accent" : "bg-transparent")}
      />
      <span className={unread ? tone : "text-muted"}>
        <Icon name={icon} size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <div
          className={cx(
            "flex items-baseline gap-2 text-row-title",
            unread ? "text-ink" : "text-muted",
          )}
        >
          <span className={unread ? "font-semibold" : "font-medium"}>{title}</span>
          <span className="truncate text-muted">{what}</span>
        </div>
        <div className="text-meta text-faint">{source}</div>
      </div>
      <span className={cx("flex items-center gap-1", !hovered && HOVER_VERBS)} onClick={keep}>
        {verbs}
        {kind === "failed" ? (
          <Press kind="quiet" size="sm" onClick={onRetry}>
            Retry
          </Press>
        ) : null}
        <IconButton name="check" label="Mark read" size={14} box={26} onClick={onRead} />
        {kind === "failed" ? null : (
          <IconButton name="split" label="Open beside" size={14} box={26} onClick={onOpenBeside} />
        )}
      </span>
      <span className="font-mono text-fact text-faint">{age}</span>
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
  return (
    <div
      className={cx(
        "relative rounded-card border-[1.5px] bg-surface px-[10px] py-2",
        ring
          ? "border-accent shadow-[0_0_0_3px_var(--color-accent-wash)]"
          : "border-ink",
        state === "gone" && "opacity-55",
        className,
      )}
      style={{ width }}
      onClick={onOpen}
    >
      {presence === undefined ? null : (
        <span className="absolute -right-[6px] -top-[14px]">{presence}</span>
      )}
      <div className="text-ui font-semibold text-ink">{title}</div>
      {name === undefined ? null : <div className="text-meta text-muted">{name}</div>}
      <div className="mt-[3px] flex items-center gap-[6px] text-meta text-muted">
        <StateDot state={state} size={6} />
        {word} · {age}
        <span className="flex-1" />
        <span className="text-faint">
          <Icon name="external" size={11} />
        </span>
      </div>
      {hand === undefined ? null : (
        <div className="mt-1 truncate font-hand text-[14px] text-muted">{hand}</div>
      )}
    </div>
  )
}


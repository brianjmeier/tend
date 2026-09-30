/**
 * A pane's chrome: the tab strip (‹ › · icon · name · state dot · ×; + adds
 * a tab; split and ⋯ at the end), the session header (name · crumb line ·
 * state · board · ⋯) and the page header every page tab wears (title ·
 * subtitle · its verbs). Values from gen_s2.py pane_tab / pane /
 * session_head and page 5 G21 (the arrows); on the phone the header IS the
 * screen's bar (gen_mobile.py phone_bar: 48px, ‹ › at 44px, 15px title) —
 * the same component, a width rule (h7).
 */

import { Fragment, useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react"

import { cx } from "./cx"
import { Icon, type IconName } from "./icons"
import { Loader } from "./loader"
import { FOCUS_RING, IconButton, Press, STATE_WORD, StateDot, StateWord, type DotState, type LifeState } from "./primitives"
import { useDismiss } from "./use-dismiss"

export type TabKind =
  | "session"
  | "desk"
  | "station"
  | "prs"
  | "term"
  /** Home — the palette as a page (G19-C); the mark's icon. */
  | "home"
  | "archive"
  | "settings"
  /** A pane just split, holding nothing yet (h2: + opens ⌘K 'open here'). */
  | "empty"

const TAB_ICON: Readonly<Record<TabKind, IconName>> = {
  session: "leaf",
  desk: "git",
  station: "users",
  prs: "git",
  term: "terminal",
  home: "leaf",
  archive: "archive",
  settings: "settings",
  empty: "search",
}

/** ‹ › — the pane's trail (page 5 G21 A): what each lands on, or nothing
 *  at the trail's end (the press disables at 40%). */
export type PaneNav = {
  readonly back: string | null
  readonly forward: string | null
  readonly onBack: () => void
  readonly onForward: () => void
}

/** The one primitive: two presses, disabled at the ends, the destination
 *  as the tooltip; 24px in the strip, 44px in the phone's bar. */
export function NavArrows({ nav, box = 24, size = 14 }: { readonly nav: PaneNav; readonly box?: number; readonly size?: number }) {
  return (
    <span className="inline-flex gap-px" data-nav="">
      <IconButton
        name="chevron_l"
        label="Back"
        size={size}
        box={box}
        disabled={nav.back === null}
        reason="Back · ⌘["
        title={nav.back === null ? "Back · ⌘[" : `${nav.back} · ⌘[`}
        onClick={nav.onBack}
      />
      <IconButton
        name="chevron_r"
        label="Forward"
        size={size}
        box={box}
        disabled={nav.forward === null}
        reason="Forward · ⌘]"
        title={nav.forward === null ? "Forward · ⌘]" : `${nav.forward} · ⌘]`}
        onClick={nav.onForward}
      />
    </span>
  )
}

export function PaneTab({
  label,
  subtitle,
  kind,
  icon = TAB_ICON[kind],
  active,
  state,
  tabId,
  id,
  controls,
  closable = true,
  onSelect,
  onClose,
  onPointerDown,
  onContextMenu,
}: {
  readonly label: string
  readonly subtitle?: string
  readonly kind: TabKind
  /** The glyph over the kind's own — a station page wears its station's. */
  readonly icon?: IconName
  readonly active?: boolean
  readonly state?: LifeState
  /** The tab's id, for the strip's geometry and the tests. */
  readonly tabId?: string
  /** The tab's element id and the panel it controls (WAI-ARIA tabs). */
  readonly id?: string
  readonly controls?: string
  /** A window of its own holds one tab that cannot close. Otherwise every
   *  tab wears its × — the active tab always, an inactive one while it is
   *  under the pointer or holds focus (the rows' hover-verb idiom), and any
   *  tab on a middle-click. The drawn strip put × on the active tab alone
   *  (handoff h2); Brian's ruling 2026-09-11 overrides it: "being able to
   *  close a tab that's not opened". */
  readonly closable?: boolean
  readonly onSelect?: () => void
  readonly onClose?: () => void
  readonly onPointerDown?: (event: PointerEvent<HTMLElement>) => void
  readonly onContextMenu?: (event: MouseEvent<HTMLElement>) => void
}) {
  return (
    <div
      role="tab"
      id={id}
      aria-selected={active === true}
      aria-controls={controls}
      /* Roving: only the active tab is in the tab order; ←/→ move. */
      tabIndex={active ? 0 : -1}
      data-tab-id={tabId}
      data-workspace-tab-id={tabId}
      /* The label truncates at 260px; the whole of it is the tooltip. */
      title={subtitle === undefined ? label : `${label}\n${subtitle}`}
      className={cx(
        "group -mb-px flex max-w-[260px] cursor-pointer select-none items-center gap-[7px] whitespace-nowrap rounded-t-tab border px-[10px] text-ui font-medium",
        subtitle === undefined ? "h-8" : "h-12",
        active
          ? "border-line border-b-surface bg-surface text-ink"
          : "border-transparent bg-transparent text-muted hover:bg-hover",
        FOCUS_RING,
      )}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          onSelect?.()
        }
      }}
      onPointerDown={onPointerDown}
      onContextMenu={onContextMenu}
      onAuxClick={(event) => {
        if (event.button === 1) onClose?.()
      }}
    >
      <span className="text-muted">
        <Icon name={icon} size={13} />
      </span>
      <span className="min-w-0">
        <span className="block truncate">{label}</span>
        {subtitle === undefined ? null : <span data-tab-subtitle="" data-session-subtitle="" className="block truncate text-meta font-normal text-muted">{subtitle}</span>}
      </span>
      {state === undefined ? null : (
        <>
          <StateDot state={state} size={6} />
          <span className="sr-only">{STATE_WORD[state]}</span>
        </>
      )}
      {closable ? (
        <button
          type="button"
          aria-label={`Close ${label}`}
          className={cx(
            "ml-[2px] flex cursor-pointer rounded-chip border-0 bg-transparent p-0 text-faint hover:bg-hover",
            /* An inactive tab's × waits for the pointer or focus, so a strip
               of many tabs does not print a row of crosses. */
            active ? undefined : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
            FOCUS_RING,
          )}
          onClick={(event) => {
            event.stopPropagation()
            onClose?.()
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <Icon name="x" size={11} />
        </button>
      ) : null}
    </div>
  )
}

export function PaneTabs({
  children,
  leading,
  nav,
  onAdd,
  onSplit,
  onMore,
  moreOpen,
  onKeyDown,
  className,
}: {
  /** A shell navigation control anchored before the pane trail. */
  readonly leading?: ReactNode
  readonly children: ReactNode
  /** ‹ › before the first tab (G21 A). */
  readonly nav?: PaneNav
  readonly onAdd?: () => void
  readonly onSplit?: () => void
  readonly onMore?: (anchor: HTMLElement) => void
  readonly moreOpen?: boolean
  readonly onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void
  readonly className?: string
}) {
  return (
    <div
      role="tablist"
      data-pane-strip=""
      data-tauri-drag-region=""
      onKeyDown={onKeyDown}
      className={cx(
        "flex h-10 has-[[data-tab-subtitle]]:h-14 flex-none items-end border-b border-line bg-paper px-2 pt-2",
        className,
      )}
    >
      {leading === undefined ? null : <span className="mb-[3px] mr-1 inline-flex flex-none">{leading}</span>}
      {nav === undefined ? null : (
        <span className="mb-[3px] mr-1 inline-flex flex-none">
          <NavArrows nav={nav} />
        </span>
      )}
      {/* The tabs scroll sideways past the width (ledger 52); the 33px box
          with its 1px bottom padding keeps the active tab's -1px overlap of
          the strip's line inside the scroller. */}
      {/* The strip's empty room is the window's drag region (double-click
          zooms, Tauri's own rule); the tabs, +, split and ⋯ are children
          without the attribute, so they stay presses (Brian, notes 3). */}
      <div
        data-pane-tabs=""
        data-tauri-drag-region=""
        className="-mb-px flex h-[33px] has-[[data-tab-subtitle]]:h-[49px] min-w-0 flex-1 items-end gap-[2px] overflow-x-auto overflow-y-hidden pb-px [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {children}
        <IconButton name="plus" label="New tab" size={13} box={26} className="mb-[3px]" onClick={onAdd} />
      </div>
      <div className="mb-[3px] ml-[2px] flex flex-none gap-px">
        {onSplit === undefined ? null : <IconButton name="split" label="Split right" size={14} box={26} onClick={onSplit} />}
        <IconButton
          name="dots"
          label="Pane menu"
          size={14}
          box={26}
          active={moreOpen}
          onClick={onMore === undefined ? undefined : (event) => onMore(event.currentTarget)}
        />
      </div>
    </div>
  )
}

/** The bar's frame the session and page headers share: 50px on a pane, the
 *  phone's 48px screen bar under the status bar (gen_mobile.py phone_bar),
 *  ‹ › at its left when the phone carries the trail there. */
function HeaderFrame({
  phone,
  nav,
  inset,
  subtitle = false,
  children,
}: {
  readonly phone?: boolean
  readonly nav?: PaneNav
  /** The slide-over's handle sits in the left inset (T3). */
  readonly inset?: boolean
  readonly subtitle?: boolean
  readonly children: ReactNode
}) {
  return (
    <div
      className={cx(
        "relative flex flex-none items-center border-b border-line",
        phone
          ? cx(subtitle ? "h-[calc(68px+env(safe-area-inset-top))]" : "h-[calc(48px+env(safe-area-inset-top))]", "gap-1 bg-paper pl-1 pr-2 pt-[env(safe-area-inset-top)]")
          : cx(subtitle ? "h-[70px]" : "h-[50px]", "gap-[10px] pr-3", inset ? "pl-[52px]" : "pl-5"),
      )}
      data-tauri-drag-region=""
      data-page-header=""
    >
      {phone && nav !== undefined ? <NavArrows nav={nav} box={44} size={20} /> : null}
      {children}
    </div>
  )
}

/* ——— the header's state slot (design audit 2026-09-05, TDA-01; D-17) ——— */

export type HeaderStateAction = {
  /** The verb, named for the operation it really runs: Retry a fetch,
   *  Reload a station, Use default view. */
  readonly label: string
  readonly onPress: () => void
  /** The glyph beside the verb, when the verb wears one elsewhere too
   *  (Fix with an agent's sparkles). */
  readonly icon?: IconName
  /** The operation is running: the press says so and refuses a second
   *  press until it answers — but stays focusable, never disabled, so the
   *  answer lands under the person's hand (a disabled press drops focus
   *  to the body in a real browser). */
  readonly busy?: boolean
  readonly disabled?: boolean
  /** The reason, when disabled; otherwise a tooltip. */
  readonly title?: string
}

/** A failure is a state of the thing the header names, so it stands in the
 *  header's state slot — dot · word · the verb — the grammar sessions
 *  already use; never a red heading, never a strip under the header. */
export type HeaderStateProps = {
  readonly state: DotState
  /** The state's word: 'view crashed', 'build failed', 'daemon lost'. */
  readonly word: string
  /** The sentence behind the word: the word's tooltip, read to a screen
   *  reader while folded, and opened under the slot by pressing the word,
   *  so touch and the keyboard reach what hover shows. */
  readonly sentence?: string
  /** The state is in motion (reconnecting, provisioning): the XS leaf in
   *  the wind takes the dot's place, in amber; a status, not an alert. */
  readonly busy?: boolean
  /** The verbs that recover it. */
  readonly actions?: readonly HeaderStateAction[]
  /** A verb's refusal, spoken beside the verbs until the next attempt. */
  readonly refusal?: string
  /** The phone's bar: touch-height presses. */
  readonly phone?: boolean
  /** Where the focus goes when the slot leaves under the person's hand —
   *  a recovery clears the slot and the press they were holding with it.
   *  An element's id (the region's heading); absent, the title of the
   *  header the slot stood in. Never the body. */
  readonly homeId?: string
  readonly className?: string
}

const inkOf = (state: DotState): string =>
  state === "broken" || state === "lost" ? "text-red" : state === "needs" ? "text-amber" : "text-muted"

/** The opened sentence and a refusal: a small card under the slot's right
 *  end, the way the ⋯ menu hangs under the header. */
const DETAIL =
  "absolute right-0 top-full z-[3] mt-[6px] flex w-max max-w-[min(420px,calc(100vw-32px))] flex-col gap-1 whitespace-normal break-words rounded-card border border-line bg-surface px-3 py-2 text-left font-mono text-fact text-muted shadow-pop"

/** The phone's gutter: the card's left edge, whatever the slot's place in
 *  the bar — hung from the slot's right end it would run off the screen. */
const PHONE_GUTTER_PX = 16

export function HeaderState({
  state,
  word,
  sentence,
  busy = false,
  actions = [],
  refusal,
  phone,
  homeId,
  className,
}: HeaderStateProps) {
  const id = useId()
  const sentenceId = `${id}-sentence`
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLSpanElement | null>(null)
  /* The slot leaves with the recovery — and with the press the person
     held. The focus is handed to the slot's home before the DOM goes
     (a layout cleanup runs while the slot still stands), never dropped
     to the body: the next Tab goes on from where the slot was. */
  const home = useRef(homeId)
  home.current = homeId
  useLayoutEffect(
    () => () => {
      const slot = root.current
      if (slot === null || !slot.contains(document.activeElement)) return
      const named = home.current === undefined ? null : document.getElementById(home.current)
      const target = named ?? slot.closest("[data-page-header]")?.querySelector<HTMLElement>("[data-page-title]") ?? null
      if (target === null) return
      if (!target.hasAttribute("tabindex")) target.tabIndex = -1
      target.focus()
    },
    [],
  )
  const inside = useCallback(
    (target: EventTarget | null) => target instanceof Node && (root.current?.contains(target) ?? false),
    [],
  )
  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, inside, close)
  const shown = open || refusal !== undefined
  /* On the phone the card is pinned to the screen's gutter: measured off
     the slot when it opens, so its left edge stands at the gutter and its
     width is capped to the screen, wherever the slot stands in the bar. */
  const [pinnedLeft, setPinnedLeft] = useState<number | null>(null)
  useLayoutEffect(() => {
    if (!phone || !shown) {
      setPinnedLeft(null)
      return
    }
    const rect = root.current?.getBoundingClientRect()
    setPinnedLeft(PHONE_GUTTER_PX - (rect?.left ?? 0))
  }, [phone, shown])
  const mark = busy ? (
    <span aria-hidden="true" className="inline-flex flex-none" data-busy="">
      <Loader size="xs" quiet />
    </span>
  ) : (
    <StateDot state={state} />
  )
  const wordLook = cx("inline-flex items-center gap-[6px] whitespace-nowrap text-ui", inkOf(state))
  return (
    <span
      ref={root}
      role={busy ? "status" : "alert"}
      data-header-state={state}
      className={cx("relative inline-flex flex-none items-center gap-[10px]", className)}
    >
      {sentence === undefined ? (
        <span className={wordLook}>
          {mark}
          {word}
        </span>
      ) : (
        <button
          type="button"
          title={sentence}
          aria-expanded={open}
          aria-controls={sentenceId}
          onClick={() => setOpen((held) => !held)}
          className={cx(wordLook, "cursor-pointer rounded-chip border-0 bg-transparent p-0", FOCUS_RING)}
        >
          {mark}
          {word}
        </button>
      )}
      {actions.map((action) => (
        <Press
          key={action.label}
          kind="quiet"
          size={phone ? "touch" : "sm"}
          busy={action.busy ?? false}
          disabled={action.disabled === true}
          title={action.title}
          {...(action.icon === undefined ? {} : { icon: action.icon })}
          onClick={action.busy === true ? undefined : action.onPress}
        >
          {action.label}
        </Press>
      ))}
      {sentence === undefined && refusal === undefined ? null : (
        <span
          className={shown ? DETAIL : "contents"}
          data-header-state-popover={shown ? "" : undefined}
          style={pinnedLeft === null ? undefined : { left: pinnedLeft, right: "auto", maxWidth: `calc(100vw - ${2 * PHONE_GUTTER_PX}px)` }}
        >
          {sentence === undefined ? null : (
            <span id={sentenceId} data-header-state-detail={open ? "open" : "folded"} className={open ? undefined : "sr-only"}>
              {sentence}
            </span>
          )}
          {refusal === undefined ? null : (
            <span role="alert" data-header-state-refusal="" className="text-red">
              {refusal}
            </span>
          )}
        </span>
      )}
    </span>
  )
}

/** A page tab's header (h5/h6): title · subtitle · the state slot · the
 *  verbs at the right. */
export function PageHeader({
  title,
  titleSlot,
  sub,
  phone,
  nav,
  inset,
  state,
  children,
  className,
}: {
  readonly title: string
  /** An interactive title supplied by the page or desk; the printed title
   *  remains the page's plain identity. */
  readonly titleSlot?: ReactNode
  readonly sub?: string
  readonly phone?: boolean
  readonly nav?: PaneNav
  readonly inset?: boolean
  /** The state slot (TDA-01): a local failure or a state in motion, in
   *  the header that owns it, before the verbs. */
  readonly state?: HeaderStateProps
  /** The verbs, at the right. */
  readonly children?: ReactNode
  readonly className?: string
}) {
  return (
    <HeaderFrame phone={phone} nav={nav} inset={inset}>
      <div className={cx("min-w-0", phone && "flex-1 px-1", className)}>
        {/* The title is where a leaving state slot hands the focus (a
            programmatic stop only: it takes no Tab and draws no ring). */}
        <div data-page-title="" tabIndex={-1} className={cx("truncate font-semibold text-ink outline-none", phone ? "text-[15px]" : "text-pane-title")}>{titleSlot ?? title}</div>
        {sub === undefined || sub.length === 0 ? null : <div className="truncate text-meta text-muted">{sub}</div>}
      </div>
      {phone ? null : <span className="flex-1" data-tauri-drag-region="" />}
      {state === undefined ? null : <HeaderState {...state} phone={phone} />}
      {children}
    </HeaderFrame>
  )
}

/** One chip in the session header's crumb line for a ref the session
 *  carries: what to print, what to say on hover, which glyph, and where a
 *  press goes — in place, or beside when ⌘ is held. A chip with an `href`
 *  is a link (⌘-click, middle-click and copy-link work); its plain press
 *  still goes through `onJump` when the shell lends its door out. */
export type RefChip = {
  readonly label: string
  readonly title?: string
  readonly icon: IconName
  readonly href?: string
  readonly onJump?: (how: "replace" | "beside") => void
}

const REF_CHIP_LOOK =
  "inline-flex min-w-0 max-w-[180px] flex-none items-center gap-[5px] rounded-[5px] border-0 bg-accent-wash py-px pl-[5px] pr-[7px] text-[11px] font-normal leading-[1.4] text-accent-text"

const howOf = (event: MouseEvent<HTMLElement>): "replace" | "beside" => (event.metaKey || event.ctrlKey ? "beside" : "replace")

function RefChipMark({ chip }: { readonly chip: RefChip }) {
  const body = (
    <>
      <Icon name={chip.icon} size={11} />
      <span className="truncate">{chip.label}</span>
    </>
  )
  if (chip.href !== undefined) {
    return (
      <a
        data-ref-chip=""
        href={chip.href}
        target="_blank"
        rel="noreferrer"
        title={chip.title ?? chip.label}
        className={cx(REF_CHIP_LOOK, "hover:underline", FOCUS_RING)}
        onAuxClick={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation()
          if (chip.onJump === undefined) return
          event.preventDefault()
          chip.onJump(howOf(event))
        }}
      >
        {body}
      </a>
    )
  }
  return (
    <button
      type="button"
      data-ref-chip=""
      title={chip.title ?? chip.label}
      className={cx(REF_CHIP_LOOK, chip.onJump === undefined ? "cursor-default" : "cursor-pointer hover:underline", FOCUS_RING)}
      onClick={chip.onJump === undefined ? undefined : (event) => chip.onJump?.(howOf(event))}
    >
      {body}
    </button>
  )
}

export function SessionHeader({
  name,
  subtitle,
  meta,
  state,
  word,
  inside,
  detached,
  sheet = true,
  sheetOpen,
  link,
  parent,
  refs,
  phone,
  nav,
  inset,
  editing,
  menuOpen,
  menu,
  onRename,
  onRenameSubmit,
  onRenameCancel,
  onBoard,
  onMore,
}: {
  readonly name: string
  readonly subtitle?: string
  /** station · machine · repo/branch · model · age. */
  readonly meta: string
  readonly state: LifeState
  readonly word: string
  /** Background workers under this session: 'N inside'. */
  readonly inside?: number
  /** The sheet is out in its own window: the toggle wears the window glyph
   *  (gen_board.py view_switch 'window'). */
  readonly detached?: boolean
  /** A shell has no board: no sheet toggle (page 5 G7, g-q9). */
  readonly sheet?: boolean
  /** The sheet is open beside the chat: the toggle is pressed. */
  readonly sheetOpen?: boolean
  /** A board's box stands for this session (page 4): the chip in the crumb
   *  line — shapes glyph · board › box — jumps back to the shape. */
  readonly link?: { readonly board: string; readonly box: string; readonly title?: string; readonly onJump?: () => void }
  /** A child's parent (G22b): the jump-back chip in the crumb line. */
  readonly parent?: { readonly name: string; readonly onJump?: () => void }
  /** What the session is on: one chip per ref in the crumb line — the
   *  glyph of the desk it opens (or the door out), the id as its text,
   *  where it lives as its tooltip. ⌘ on the press asks for beside. */
  readonly refs?: readonly RefChip[]
  /** The phone's bar (h7): ‹ › · name + crumb · state · sheet · ⋯ at 44px. */
  readonly phone?: boolean
  readonly nav?: PaneNav
  readonly inset?: boolean
  /** The name is a field: Enter saves, Esc cancels (h3). */
  readonly editing?: boolean
  readonly menuOpen?: boolean
  /** The ⋯ menu, placed under the header's right end while open. */
  readonly menu?: ReactNode
  readonly onRename?: () => void
  readonly onRenameSubmit?: (name: string) => void
  readonly onRenameCancel?: () => void
  readonly onBoard?: () => void
  readonly onMore?: (anchor: HTMLElement) => void
}) {
  const box = phone ? 44 : 28
  return (
    <HeaderFrame phone={phone} nav={nav} inset={inset} subtitle={subtitle !== undefined}>
      <div className={cx("min-w-0", phone && "flex-1 px-1")}>
        {editing ? (
          <input
            aria-label="Session name"
            autoFocus
            defaultValue={name}
            className={cx(
              "block w-full border-0 bg-transparent p-0 font-sans font-semibold text-ink outline-none",
              phone ? "text-[15px]" : "min-w-[240px] text-pane-title",
            )}
            onKeyDownCapture={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                onRenameSubmit?.((event.target as HTMLInputElement).value.trim())
              } else if (event.key === "Escape") {
                event.preventDefault()
                event.stopPropagation()
                onRenameCancel?.()
              }
            }}
            onBlur={() => onRenameCancel?.()}
          />
        ) : (
          <button
            type="button"
            title="Rename · R"
            className={cx(
              "block max-w-full cursor-text truncate rounded-chip border-0 bg-transparent p-0 text-left font-semibold text-ink",
              phone ? "text-[15px]" : "text-pane-title",
              FOCUS_RING,
            )}
            onClick={onRename}
          >
            {name}
          </button>
        )}
        {subtitle === undefined ? null : <div data-session-subtitle="" title={subtitle} className="truncate text-meta text-muted">{subtitle}</div>}
        <div className="flex items-center gap-[6px] truncate text-meta text-muted">
          <span className="truncate">{meta}</span>
          {parent === undefined ? null : (
            <>
              <span className="text-faint">·</span>
              <button
                type="button"
                data-parent-chip=""
                title={parent.name}
                className={cx(
                  "inline-flex min-w-0 max-w-[180px] flex-none cursor-pointer items-center gap-[5px] rounded-[5px] border-0 bg-accent-wash py-px pl-[5px] pr-[7px] text-[11px] leading-[1.4] text-accent-text hover:underline",
                  FOCUS_RING,
                )}
                onClick={parent.onJump}
              >
                <Icon name="users" size={11} />
                <span className="truncate">{parent.name}</span>
              </button>
            </>
          )}
          {link === undefined ? null : (
            <>
              <span className="text-faint">·</span>
              <button
                type="button"
                data-link-chip=""
                title={link.title ?? `${link.board} › ${link.box}`}
                className={cx(
                  "inline-flex flex-none cursor-pointer items-center gap-1 rounded-[4px] border-0 bg-accent-wash px-[6px] text-[11px] leading-[1.4] text-accent-text hover:underline",
                  FOCUS_RING,
                )}
                onClick={link.onJump}
              >
                <Icon name="shapes" size={11} />
                {link.board} › {link.box}
              </button>
            </>
          )}
          {(refs ?? []).map((ref, index) => (
            <Fragment key={`${ref.label}-${index}`}>
              <span className="text-faint">·</span>
              <RefChipMark chip={ref} />
            </Fragment>
          ))}
        </div>
      </div>
      {inside === undefined || inside === 0 || phone ? null : (
        <span className="ml-2 inline-flex items-center gap-[6px] whitespace-nowrap font-mono text-fact text-muted">
          <Icon name="users" size={12} />
          {inside} inside
        </span>
      )}
      {phone ? null : <span className="flex-1" data-tauri-drag-region="" />}
      <StateWord state={state} className={cx(phone && "px-1")}>{word}</StateWord>
      {sheet ? (
        <span className="relative inline-flex">
          <IconButton name="shapes" label="Board · B" size={phone ? 20 : 16} box={box} active={sheetOpen === true || detached === true} onClick={onBoard} />
          {detached ? (
            <span
              aria-hidden="true"
              data-sheet-out=""
              className="absolute bottom-[3px] right-[3px] inline-grid size-3 place-items-center rounded-[3px] bg-surface text-muted"
            >
              <Icon name="external" size={9} />
            </span>
          ) : null}
        </span>
      ) : null}
      <IconButton
        name="dots"
        label="More"
        size={phone ? 20 : 15}
        box={box}
        active={menuOpen}
        onClick={onMore === undefined ? undefined : (event) => onMore(event.currentTarget)}
      />
      {menuOpen && menu !== undefined ? (
        <div className="absolute right-2 top-11 z-[3]">{menu}</div>
      ) : null}
    </HeaderFrame>
  )
}

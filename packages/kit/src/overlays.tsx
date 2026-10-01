/**
 * What floats: the ⋯ menu, the ⌘K palette, and the three undrawn pieces
 * built from h8 — banner (icon · sentence · Retry), toast (a refusal, 4s)
 * and confirm (Kill, Archive all resting, revoke a device). Values from
 * gen_s2kit.py menu / pal and gen_s2.py palette.
 */

import { createPortal } from "react-dom"
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react"

import { cx } from "./cx"
import { useTimers } from "./clock"
import { useOverlayFocus } from "./use-dismiss"
import { Icon, type IconName } from "./icons"
import { Loader } from "./loader"
import { FOCUS_RING, IconButton, Kbd, Press, StateDot, type DotState } from "./primitives"
import { reducedMotionIsRequested, subscribeReducedMotion, useScreen } from "./screen"

/* ——— menu ——— */

/** Where a menu's focus lands as it opens: its first enabled row. */
const MENU_ITEM = "[role='menuitem'], [role='menuitemcheckbox'], [role='menuitemradio']"

/** A rule between two groups of verbs (R9): 1px of line, 4px of air. Never
 *  a row — no role a key or the focus walk reaches, never highlighted. A
 *  menu draws entries; a list of verbs stays a list of verbs, and
 *  `menuGroups` is where the rules come from. */
export type MenuSeparator = { readonly separator: true }

export type MenuItem = {
  readonly label: string
  readonly kbd?: string
  /** A value beside the label as a mono fact (the context menu's 'Kimi K3',
   *  'dev-brian', 'outdated', '1', '⌘W' — gen_s2.py stations menu). */
  readonly fact?: string
  readonly danger?: boolean
  readonly disabled?: boolean
  /** The reason, when disabled. */
  readonly title?: string
  readonly onSelect?: () => void
  /** A switch row (page 5 G20): label · a 26×16 switch at the right; the
   *  click toggles in place and the menu STAYS OPEN. */
  readonly switch?: { readonly on: boolean; readonly onToggle: () => void }
  /** A choice row (G20): label · the current value · chevron → a submenu
   *  beside it (180px, card, the current option washed with a check);
   *  choosing keeps the menu open. */
  readonly choice?: {
    readonly value: string
    readonly options: readonly { readonly value: string; readonly label: string }[]
    readonly onChoose: (value: string) => void
  }
  /** A pick of several (the choice row's multi-select): label · how many
   *  are picked · chevron → a submenu of options that check and uncheck in
   *  place, then the verb row that takes every option picked — disabled
   *  while none is. Picking keeps the menu open; the verb closes it. */
  readonly picks?: MenuPicks
}

export type MenuPicks = {
  readonly options: readonly { readonly value: string; readonly label: string }[]
  /** The words on the row that takes the picks: `Start prep`. */
  readonly verb: string
  readonly onPick: (values: readonly string[]) => void
}

/** The picks a picks row holds while its menu stands: toggled in place, read in the options' order. */
export function usePicks(picks: MenuPicks) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const toggle = (value: string) =>
    setPicked((held) => {
      const next = new Set(held)
      if (next.has(value)) next.delete(value)
      else next.add(value)
      return next
    })
  const values = picks.options.map((option) => option.value).filter((value) => picked.has(value))
  return { picked, toggle, values, word: values.length === 0 ? "none" : `${values.length} picked` }
}

export type MenuEntry = MenuItem | MenuSeparator

export const isMenuSeparator = (entry: MenuEntry): entry is MenuSeparator => "separator" in entry

/** The groups a menu draws, a rule between each non-empty pair (R9). */
export const menuGroups = (...groups: readonly (readonly MenuItem[])[]): MenuEntry[] =>
  groups.filter((group) => group.length > 0).flatMap((group, index): MenuEntry[] => (index === 0 ? [...group] : [{ separator: true }, ...group]))

const MENU_ROW =
  "flex h-7 w-full items-center justify-between gap-4 rounded-row border-0 px-[10px] text-left text-ui cursor-pointer enabled:hover:bg-hover disabled:cursor-default disabled:opacity-40"

const SUBMENU_WIDTH = 180

/** The air a floating menu keeps from the window's edges. */
const VIEWPORT_AIR = 8

/**
 * Wherever the shell hung a floating box, it stays in view (ledger 270;
 * 285 #27–#28): past the right edge it slides left, past the bottom it
 * slides up — 8px of air. Measured before every paint, so a new place with
 * the same rows still clamps, and again when the window resizes under a
 * standing menu. The transform the shift draws is subtracted from the
 * measure, so the answer converges in one pass.
 */
function useInView(box: RefObject<HTMLElement | null>) {
  const [shift, setShift] = useState<{ readonly x: number; readonly y: number }>({ x: 0, y: 0 })
  const held = useRef(shift)
  held.current = shift
  const clamp = useCallback(() => {
    const element = box.current
    if (element === null || typeof window === "undefined") return
    const rect = element.getBoundingClientRect()
    const x = Math.min(0, window.innerWidth - VIEWPORT_AIR - (rect.right - held.current.x))
    const y = Math.min(0, window.innerHeight - VIEWPORT_AIR - (rect.bottom - held.current.y))
    setShift((was) => (was.x === x && was.y === y ? was : { x, y }))
  }, [box])
  useLayoutEffect(clamp)
  useEffect(() => {
    if (typeof window === "undefined") return
    window.addEventListener("resize", clamp)
    return () => window.removeEventListener("resize", clamp)
  }, [clamp])
  const shifted = shift.x !== 0 || shift.y !== 0
  return {
    style: shifted ? { transform: `translate(${shift.x}px, ${shift.y}px)` } : {},
    mark: shifted ? `${shift.x},${shift.y}` : undefined,
  }
}

/** The submenu's options — one open at a time, so it keeps its own clamp
 *  and its own keys. ↑↓ walk the options from the chosen one (wrapping),
 *  Esc closes only the submenu (a second Esc reaches the menu's dismiss);
 *  both heard first at the window, before any dismiss on the document
 *  (ledger 215 #3). */
function Submenu({
  label,
  side,
  value,
  options,
  onChoose,
  onClose,
}: {
  readonly label: string
  readonly side: "right" | "left"
  readonly value: string
  readonly options: NonNullable<MenuItem["choice"]>["options"]
  readonly onChoose: (value: string) => void
  readonly onClose: () => void
}) {
  const box = useRef<HTMLDivElement | null>(null)
  const inView = useInView(box)
  const optionButtons = () => [...(box.current?.querySelectorAll<HTMLElement>("[role='menuitemradio']") ?? [])]
  /* Focus lands on the chosen option, so the walk starts where the value is. */
  useEffect(() => {
    const buttons = optionButtons()
    const chosen = options.findIndex((option) => option.value === value)
    ;(buttons[Math.max(0, chosen)] ?? buttons[0])?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (typeof window === "undefined") return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
      const buttons = optionButtons()
      if (buttons.length === 0) return
      event.preventDefault()
      event.stopPropagation()
      const at = buttons.indexOf(document.activeElement as HTMLElement)
      const from = at === -1 ? options.findIndex((option) => option.value === value) : at
      const next = (from + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length
      buttons[next]?.focus()
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [onClose, options, value])
  return (
    <div
      ref={box}
      role="menu"
      aria-label={label}
      data-submenu={side}
      data-menu-shift={inView.mark}
      className={cx("absolute top-0 z-[4] rounded-menu bg-card p-1 shadow-pop", side === "right" ? "left-full ml-1" : "right-full mr-1")}
      style={{ width: SUBMENU_WIDTH, ...inView.style }}
    >
      {options.map((option) => {
        const chosen = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="menuitemradio"
            aria-checked={chosen}
            className={cx(MENU_ROW, "text-ink", chosen ? "bg-hover" : "bg-transparent", FOCUS_RING)}
            onClick={() => onChoose(option.value)}
          >
            <span>{option.label}</span>
            {chosen ? <Icon name="check" size={13} stroke={2.2} /> : null}
          </button>
        )
      })}
    </div>
  )
}

/** A picks row on the desktop menu: label · how many picked · chevron, and beside it the options that check in place and the verb that takes them. */
function PicksRow({ item, picks, highlighted, open, onOpen }: { readonly item: MenuItem; readonly picks: MenuPicks; readonly highlighted: boolean; readonly open: boolean; readonly onOpen: (open: boolean) => void }) {
  const { picked, toggle, values, word } = usePicks(picks)
  return (
    <div className="relative">
      <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open} disabled={item.disabled} title={item.title} className={cx(MENU_ROW, "text-ink", highlighted || open ? "bg-hover" : "bg-transparent", FOCUS_RING)} onClick={() => onOpen(!open)}>
        <span>{item.label}</span>
        <span className="inline-flex items-center gap-[6px]">
          <span className="font-mono text-fact text-faint">{word}</span>
          <span className="text-faint">
            <Icon name="chevron_r" size={12} />
          </span>
        </span>
      </button>
      {open ? (
        <div role="menu" aria-label={item.label} className="absolute left-full top-0 z-[4] ml-1 rounded-menu bg-card p-1 shadow-pop" style={{ width: SUBMENU_WIDTH }}>
          {picks.options.map((option) => {
            const isPicked = picked.has(option.value)
            return (
              <button key={option.value} type="button" role="menuitemcheckbox" aria-checked={isPicked} className={cx(MENU_ROW, "text-ink", isPicked ? "bg-hover" : "bg-transparent", FOCUS_RING)} onClick={() => toggle(option.value)}>
                <span>{option.label}</span>
                {isPicked ? <Icon name="check" size={13} stroke={2.2} /> : null}
              </button>
            )
          })}
          <MenuRule className="mx-[6px]" />
          <button type="button" role="menuitem" disabled={values.length === 0} className={cx(MENU_ROW, "text-ink", FOCUS_RING)} onClick={() => picks.onPick(values)}>
            <span>{picks.verb}</span>
            <Icon name="check" size={13} />
          </button>
        </div>
      ) : null}
    </div>
  )
}

/** G20's choice row: label · the current word · chevron, and its submenu
 *  beside the row — to the right, or to the LEFT when the menu sits at the
 *  window's right edge (the station ⋯ does) and the submenu would leave it. */
function ChoiceRow({
  item,
  choice,
  highlighted,
  open,
  onOpen,
}: {
  readonly item: MenuItem
  readonly choice: NonNullable<MenuItem["choice"]>
  readonly highlighted: boolean
  readonly open: boolean
  readonly onOpen: (open: boolean) => void
}) {
  const { value, options, onChoose } = choice
  const row = useRef<HTMLDivElement | null>(null)
  const [side, setSide] = useState<"right" | "left">("right")
  const current = options.find((option) => option.value === value)
  const toggle = () => {
    const rect = row.current?.getBoundingClientRect()
    const room = typeof window === "undefined" ? Number.POSITIVE_INFINITY : window.innerWidth
    setSide(rect !== undefined && rect.right + 4 + SUBMENU_WIDTH > room ? "left" : "right")
    onOpen(!open)
  }
  /* Esc hands focus back to the row it opened from. */
  const close = useCallback(() => {
    onOpen(false)
    row.current?.querySelector<HTMLElement>("[role='menuitem']")?.focus()
  }, [onOpen])
  return (
    <div ref={row} className="relative">
      <button
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={item.disabled}
        title={item.title}
        className={cx(MENU_ROW, "text-ink", highlighted || open ? "bg-hover" : "bg-transparent", FOCUS_RING)}
        onClick={toggle}
      >
        <span>{item.label}</span>
        <span className="inline-flex items-center gap-[6px]">
          <span className="font-mono text-fact text-faint">{current?.label ?? value}</span>
          <span className="text-faint">
            <Icon name="chevron_r" size={12} />
          </span>
        </span>
      </button>
      {open ? <Submenu label={item.label} side={side} value={value} options={options} onChoose={onChoose} onClose={close} /> : null}
    </div>
  )
}

/** The rule between two groups (R9). */
function MenuRule({ className }: { readonly className: string }) {
  return <div role="separator" aria-orientation="horizontal" className={cx("my-1 h-px bg-line", className)} />
}

/** G20's switch: accent track on, line-strong off, a 12px knob. */
export function MenuSwitch({ on }: { readonly on: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-switch={on ? "on" : "off"}
      className={cx("relative inline-block h-4 w-[26px] flex-none rounded-[8px]", on ? "bg-accent" : "bg-line-strong")}
    >
      <span
        className={cx(
          "absolute top-[2px] size-3 rounded-full bg-control-thumb shadow-thumb transition-[left] duration-[120ms] motion-reduce:transition-none",
          on ? "left-3" : "left-[2px]",
        )}
      />
    </span>
  )
}

/** The phone's switch (page 5 G5): 40×24, the same tokens. */
function SheetSwitch({ on }: { readonly on: boolean }) {
  return (
    <span aria-hidden="true" data-switch={on ? "on" : "off"} className={cx("relative inline-block h-6 w-10 flex-none rounded-[12px]", on ? "bg-accent" : "bg-line-strong")}>
      <span className={cx("absolute top-[2px] size-5 rounded-full bg-control-thumb shadow-thumb", on ? "left-[18px]" : "left-[2px]")} />
    </span>
  )
}

const SHEET_ROW = "flex h-12 w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-5 text-left text-[15px] enabled:active:bg-hover disabled:cursor-default disabled:opacity-40"

/** The phone's bottom sheet, bare (h7: on the phone every menu is one): a
 *  scrim, the handle, and the surface the rows stand in, speaking the
 *  overlay contract (use-dismiss) — focus in on its first row, Tab kept
 *  inside, focus back to what opened it. The scrim is outside whatever
 *  hangs the sheet, and `[data-menu-sheet]` is how a hanger tells a press
 *  on the sheet from one beside it. `MenuSheet` stands its rows in it; so
 *  does the program picker, whose rows are its own. */
export function SheetFrame({ label, autoFocus, children }: { readonly label?: string; readonly autoFocus: boolean; readonly children: ReactNode }) {
  const root = useRef<HTMLDivElement | null>(null)
  const onKeyDown = useOverlayFocus(root, { into: MENU_ITEM, enabled: autoFocus })
  return (
    <>
      <div data-scrim="" aria-hidden="true" className="fixed inset-0 z-[var(--z-menu)] bg-scrim" />
      <div
        ref={root}
        role="menu"
        aria-label={label}
        data-menu-sheet=""
        onKeyDown={onKeyDown}
        /* Never taller than the screen less a band of scrim: past that the
           rows scroll under the handle (ledger 285 #29). */
        className="fixed inset-x-0 bottom-0 z-[calc(var(--z-menu)+1)] max-h-[calc(100dvh-56px)] overflow-y-auto rounded-t-[16px] bg-surface pb-[calc(24px+env(safe-area-inset-bottom))] pt-[6px] shadow-pop"
      >
        <span aria-hidden="true" className="mx-auto mb-[6px] block h-1 w-9 rounded-[2px] bg-line-strong" />
        {children}
      </div>
    </>
  )
}

/** A picks row's options in the sheet: each checks in place, the verb takes every one picked. */
function SheetPicks({ label, picks, onDone }: { readonly label: string; readonly picks: MenuPicks; readonly onDone: () => void }) {
  const { picked, toggle, values } = usePicks(picks)
  return (
    <>
      <div className="flex h-10 items-center gap-2 px-5 text-[13px] text-muted">
        <span className="font-semibold text-ink">{label}</span>
      </div>
      {picks.options.map((option) => {
        const isPicked = picked.has(option.value)
        return (
          <button key={option.value} type="button" role="menuitemcheckbox" aria-checked={isPicked} className={cx(SHEET_ROW, "text-ink", isPicked && "bg-hover")} onClick={() => toggle(option.value)}>
            <span className="flex-1">{option.label}</span>
            {isPicked ? <Icon name="check" size={16} stroke={2.2} /> : null}
          </button>
        )
      })}
      <button type="button" role="menuitem" disabled={values.length === 0} className={cx(SHEET_ROW, "text-ink")} onClick={() => { picks.onPick(values); onDone() }}>
        <span className="flex-1">{picks.verb}</span>
        <Icon name="check" size={16} />
      </button>
    </>
  )
}

/** The same menu as a bottom SHEET on the phone (page 5 G5; h7 'the
 *  station ⋯ becomes a sheet-style menu'): the frame above, an optional
 *  header (icon · title · fact), 48px rows; a choice row opens its options
 *  in place. */
export function MenuSheet({ items, title, label, autoFocus }: { readonly items: readonly MenuEntry[]; readonly title?: MenuTitle; readonly label?: string; readonly autoFocus: boolean }) {
  const [choosing, setChoosing] = useState<MenuItem | null>(null)
  /* The one row whose options stand open, narrowed off the state so the
     options branch below never has to assert them back. */
  const chooser = choosing === null || choosing.choice === undefined ? null : { label: choosing.label, choice: choosing.choice }
  const picker = choosing === null || choosing.picks === undefined ? null : { label: choosing.label, picks: choosing.picks }
  return (
    <SheetFrame label={label ?? title?.label} autoFocus={autoFocus}>
        {picker !== null ? (
          <SheetPicks label={picker.label} picks={picker.picks} onDone={() => setChoosing(null)} />
        ) : chooser !== null ? (
          <>
            <div className="flex h-10 items-center gap-2 px-5 text-[13px] text-muted">
              <span className="font-semibold text-ink">{chooser.label}</span>
            </div>
            {chooser.choice.options.map((option) => {
              const chosen = option.value === chooser.choice.value
              return (
                <button
                  key={option.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={chosen}
                  className={cx(SHEET_ROW, "text-ink", chosen && "bg-hover")}
                  onClick={() => {
                    chooser.choice.onChoose(option.value)
                    setChoosing(null)
                  }}
                >
                  <span className="flex-1">{option.label}</span>
                  {chosen ? <Icon name="check" size={16} stroke={2.2} /> : null}
                </button>
              )
            })}
          </>
        ) : (
          <>
            {title === undefined ? null : (
              <div className="flex h-10 items-center gap-2 px-5 text-[13px] text-muted">
                {title.icon === undefined ? null : <Icon name={title.icon} size={15} />}
                <span className="font-semibold text-ink">{title.label}</span>
                {title.fact === undefined ? null : <span>· {title.fact}</span>}
              </div>
            )}
            {items.map((item, index) => {
              if (isMenuSeparator(item)) return <MenuRule key={index} className="mx-5" />
              if (item.switch !== undefined) {
                return (
                  <button key={item.label} type="button" role="menuitemcheckbox" aria-checked={item.switch.on} disabled={item.disabled} title={item.title} className={cx(SHEET_ROW, "text-ink")} onClick={item.switch.onToggle}>
                    <span className="flex-1">{item.label}</span>
                    <SheetSwitch on={item.switch.on} />
                  </button>
                )
              }
              if (item.picks !== undefined) {
                return (
                  <button key={item.label} type="button" role="menuitem" aria-haspopup="menu" disabled={item.disabled} title={item.title} className={cx(SHEET_ROW, "text-ink")} onClick={() => setChoosing(item)}>
                    <span className="flex-1">{item.label}</span>
                    <span className="text-faint">
                      <Icon name="chevron_r" size={14} />
                    </span>
                  </button>
                )
              }
              const choice = item.choice
              if (choice !== undefined) {
                const current = choice.options.find((option) => option.value === choice.value)
                return (
                  <button key={item.label} type="button" role="menuitem" aria-haspopup="menu" disabled={item.disabled} title={item.title} className={cx(SHEET_ROW, "text-ink")} onClick={() => setChoosing(item)}>
                    <span className="flex-1">{item.label}</span>
                    <span className="font-mono text-[12px] text-faint">{current?.label ?? choice.value}</span>
                    <span className="text-faint">
                      <Icon name="chevron_r" size={14} />
                    </span>
                  </button>
                )
              }
              return (
                <button key={item.label} type="button" role="menuitem" disabled={item.disabled} title={item.title} className={cx(SHEET_ROW, item.danger ? "text-red" : "text-ink")} onClick={item.onSelect}>
                  <span className="flex-1">{item.label}</span>
                  {item.fact === undefined ? null : <span className="font-mono text-[12px] text-faint">{item.fact}</span>}
                </button>
              )
            })}
          </>
        )}
    </SheetFrame>
  )
}

/** The sheet's header on the phone: what the menu is about. */
export type MenuTitle = { readonly icon?: IconName; readonly label: string; readonly fact?: string }

export function Menu({
  items,
  active,
  width = 200,
  title,
  label,
  autoFocus = true,
  className,
}: {
  readonly items: readonly MenuEntry[]
  /** The highlighted row (keyboard or pointer). */
  readonly active?: number
  readonly width?: number
  /** The phone's sheet header (icon · name · machine). */
  readonly title?: MenuTitle
  /** What the menu is about, for assistive tech — the sheet's title word
   *  when there is one; a menu with neither announces as a bare menu. */
  readonly label?: string
  /** The overlay contract (use-dismiss): the menu takes focus on its first
   *  row as it opens, keeps Tab inside, and hands focus back to whatever
   *  opened it when it closes. False draws a menu at rest (the design
   *  sheet) that neither takes nor returns focus. */
  readonly autoFocus?: boolean
  readonly className?: string
}) {
  /* The one open submenu, by its row's label. */
  const [openChoice, setOpenChoice] = useState<string | null>(null)
  /* On the phone every menu is a bottom sheet (h7) — the same rows. */
  const phone = useScreen().kind === "phone"
  /* Wherever the shell hung it, the menu stays in view (ledger 270). */
  const root = useRef<HTMLDivElement | null>(null)
  const inView = useInView(root)
  const onKeyDown = useOverlayFocus(root, { into: MENU_ITEM, enabled: autoFocus && !phone })
  /* A bottom sheet is `fixed`; inside a transformed ancestor (the strip's
     centred toolbar) `fixed` resolves against that box and the sheet paints
     under the strip — so the sheet leaves for the body (ledger 283). */
  if (phone) {
    const sheet = <MenuSheet items={items} title={title} label={label} autoFocus={autoFocus} />
    return typeof document === "undefined" ? sheet : createPortal(sheet, document.body)
  }
  return (
    <div
      ref={root}
      role="menu"
      aria-label={label ?? title?.label}
      onKeyDown={onKeyDown}
      className={cx("rounded-menu bg-surface p-1 shadow-pop", className)}
      style={{ width, ...inView.style }}
      data-menu-shift={inView.mark}
    >
      {items.map((item, index) => {
        if (isMenuSeparator(item)) return <MenuRule key={index} className="mx-[6px]" />
        if (item.switch !== undefined) {
          const { on, onToggle } = item.switch
          return (
            <button
              key={item.label}
              type="button"
              role="menuitemcheckbox"
              aria-checked={on}
              disabled={item.disabled}
              title={item.title}
              className={cx(MENU_ROW, "text-ink", index === active ? "bg-hover" : "bg-transparent", FOCUS_RING)}
              onClick={onToggle}
            >
              <span>{item.label}</span>
              <MenuSwitch on={on} />
            </button>
          )
        }
        if (item.picks !== undefined) {
          return (
            <PicksRow
              key={item.label}
              item={item}
              picks={item.picks}
              highlighted={index === active}
              open={openChoice === item.label}
              onOpen={(open) => setOpenChoice(open ? item.label : null)}
            />
          )
        }
        if (item.choice !== undefined) {
          return (
            <ChoiceRow
              key={item.label}
              item={item}
              choice={item.choice}
              highlighted={index === active}
              open={openChoice === item.label}
              onOpen={(open) => setOpenChoice(open ? item.label : null)}
            />
          )
        }
        return (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            title={item.title}
            className={cx(MENU_ROW, item.danger ? "text-red" : "text-ink", index === active ? "bg-hover" : "bg-transparent", FOCUS_RING)}
            onClick={item.onSelect}
          >
            <span>{item.label}</span>
            {item.kbd === undefined ? null : <Kbd>{item.kbd}</Kbd>}
            {item.fact === undefined ? null : <span className="font-mono text-fact text-faint">{item.fact}</span>}
          </button>
        )
      })}
    </div>
  )
}

/* ——— palette ——— */

export type PaletteRowProps = {
  /** The option's element id (aria-activedescendant on the field). */
  readonly id?: string
  readonly icon: IconName
  readonly label: string
  readonly sub?: string
  readonly kbd?: string
  readonly state?: DotState
  readonly selected?: boolean
  readonly checked?: boolean
  /** Dimmed, and a press does nothing (ledger 249). */
  readonly disabled?: boolean
  /** The shell's ⌘K rows are 36px with a 15px icon (page 1); the page-2
   *  sheet's 34px with 14; the phone's 52px with 18 and the sub under the
   *  label (page 3 M6). */
  readonly size?: "sheet" | "shell" | "phone"
  readonly onSelect?: () => void
  readonly onHover?: () => void
}

/** A press on a row leaves the field's focus where it is: a row whose select keeps the palette open (a checked choice) still answers Esc and the next typed letter. */
const keepFieldFocus = (event: MouseEvent<HTMLElement>) => event.preventDefault()

export function PaletteRow({ id, icon, label, sub, kbd, state, selected, checked, disabled, size = "sheet", onSelect, onHover }: PaletteRowProps) {
  if (size === "phone") {
    return (
      <div
        role="option"
        id={id}
        aria-selected={selected === true}
      aria-checked={checked}
      aria-label={checked === undefined ? undefined : [label, sub].filter(Boolean).join(" ")}
        aria-disabled={disabled || undefined}
        className={cx("flex h-[52px] cursor-pointer items-center gap-3 px-4", selected ? "bg-selected" : "bg-transparent", disabled && "cursor-default opacity-40")}
        onMouseDown={keepFieldFocus}
        onClick={disabled ? undefined : onSelect}
      >
        <span className="text-muted">
          <Icon name={icon} size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] text-ink">{label}</span>
          {sub === undefined ? null : <span className="block truncate text-meta text-faint">{sub}</span>}
        </span>
        {state === undefined ? null : <StateDot state={state} size={8} />}
        {checked === true ? <span aria-hidden="true">✓</span> : null}
      </div>
    )
  }
  return (
    <div
      role="option"
      id={id}
      aria-selected={selected === true}
      aria-checked={checked}
      aria-label={checked === undefined ? undefined : [label, sub].filter(Boolean).join(" ")}
      aria-disabled={disabled || undefined}
      className={cx(
        "flex cursor-pointer items-center gap-[10px] rounded-tab px-3",
        size === "shell" ? "h-9" : "h-[34px]",
        selected ? "bg-selected" : "bg-transparent hover:bg-hover",
        disabled && "cursor-default opacity-40",
      )}
      onMouseDown={keepFieldFocus}
      onClick={disabled ? undefined : onSelect}
      onPointerMove={onHover}
    >
      <span className="text-muted">
        <Icon name={icon} size={size === "shell" ? 15 : 14} />
      </span>
      {/* The label is the row's name and gives way last: a long sub (a
          path, a line of code) is what shortens, up to the label's own
          three quarters. */}
      <span className={cx("max-w-[75%] shrink-0 truncate text-ink", size === "shell" ? "text-[13.5px]" : "text-row-title")}>{label}</span>
      {state === undefined ? null : <StateDot state={state} size={6} />}
      {sub === undefined ? null : <span className="min-w-0 truncate text-meta text-faint">{sub}</span>}
      <span className="flex-1" />
      {checked === true ? <span aria-hidden="true" className="text-accent">✓</span> : null}
      {kbd === undefined ? null : <Kbd>{kbd}</Kbd>}
    </div>
  )
}

export type PaletteSection = {
  /** Actions / Sessions / Pull requests / Plans / Stations — shown only
   *  when the section has matches. */
  readonly label?: string
  readonly rows: readonly PaletteRowProps[]
}

export function Palette({
  query,
  title,
  placeholder = "Jump to…",
  onQuery,
  onKeyDown,
  sections,
  foot,
  preview,
  width = 520,
  size = "sheet",
  onCancel,
  className,
}: {
  readonly title?: string
  readonly placeholder?: string
  readonly query: string
  readonly onQuery?: (query: string) => void
  /** The field's keys, captured: ↑↓ ↵ ⌘↵ Esc are the shell's. */
  readonly onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
  readonly sections: readonly PaletteSection[]
  /** The key hints line under the rows. */
  readonly foot?: ReactNode
  /** Optional selected-result content; the kit knows no domain fields. */
  readonly preview?: ReactNode
  readonly width?: number
  /** shell = the ⌘K geometry on page 1 (48px head, 15px, 36px rows);
   *  phone = the full-screen search with Cancel (page 3 M6). */
  readonly size?: "sheet" | "shell" | "phone"
  /** The phone's Cancel. */
  readonly onCancel?: () => void
  readonly className?: string
}) {
  const filled = sections.filter((section) => section.rows.length > 0)
  const shell = size === "shell"
  const listId = useId()
  /* The overlay contract (use-dismiss): the field takes focus, Tab stays
     inside, focus returns to what opened ⌘K. The page-2 sheet's palette
     (size sheet) is drawn at rest and takes none. */
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, { into: "input", enabled: size !== "sheet" })
  const activeId = filled.flatMap((section) => section.rows).find((row) => row.selected)?.id
  if (size === "phone") {
    return (
      <div ref={root} role="dialog" aria-modal="true" aria-label={title ?? "Jump to"} className={cx("flex h-full flex-col bg-paper", className)} onKeyDown={trap}>
        <div className="flex h-[calc(56px+env(safe-area-inset-top))] flex-none items-center gap-2 pl-4 pr-3 pt-[env(safe-area-inset-top)]">
          <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-[10px] border border-line-strong bg-surface px-3 text-[15px] text-ink">
            <span className="text-muted">
              <Icon name="search" size={16} />
            </span>
            <input
              aria-label={title ?? "Jump to"}
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeId}
              autoFocus
              autoCorrect="off"
              autoCapitalize="off"
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-[15px] text-ink outline-none placeholder:text-faint"
              value={query}
              placeholder={placeholder}
              onInput={(event) => onQuery?.((event.target as HTMLInputElement).value)}
              onKeyDownCapture={onKeyDown}
            />
          </label>
          <button type="button" className={cx("h-10 cursor-pointer border-0 bg-transparent px-[6px] text-[15px] text-muted", FOCUS_RING)} onClick={onCancel}>
            Cancel
          </button>
        </div>
        {title === undefined ? null : <div className="px-4 pb-2 text-note font-semibold text-muted">{title}</div>}
        <div role="listbox" id={listId} className="min-h-0 flex-1 overflow-y-auto">
          {filled.length === 0 ? (
            <div className="px-4 py-3 text-[15px] text-muted">No matches</div>
          ) : (
            filled.map((section, index) => (
              <div key={section.label ?? index}>
                {section.label === undefined ? null : (
                  <div className={cx("px-4 pb-[2px] text-eyebrow uppercase tracking-[.04em] text-faint", index === 0 ? "pt-2" : "pt-3")}>{section.label}</div>
                )}
                {section.rows.map((row) => (
                  <PaletteRow key={row.id ?? `${row.label} ${row.sub ?? ""}`} {...row} size="phone" />
                ))}
              </div>
            ))
          )}
        </div>
        {preview}
      </div>
    )
  }
  return (
    <div
      ref={root}
      role="dialog"
      aria-modal={shell || undefined}
      aria-label={title ?? "Jump to"}
      className={cx("flex max-h-[calc(100dvh-140px)] flex-col overflow-hidden rounded-palette bg-surface shadow-pop", className)}
      style={{ width }}
      onKeyDown={trap}
    >
      {title === undefined ? null : <div className="border-b border-line px-4 py-2 text-note font-semibold text-muted">{title}</div>}
      <div
        className={cx(
          "flex flex-none items-center gap-[10px] border-b border-line text-ink",
          shell ? "h-12 px-4 text-[15px]" : "h-11 px-[14px] text-[14px]",
        )}
      >
        <span className="text-muted">
          <Icon name="search" size={shell ? 16 : 15} />
        </span>
        <input
          aria-label={title ?? "Jump to"}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          autoFocus={shell}
          /* A query, not prose (CK-05): the webview's autocorrect bubble and
             its capitalisation stay off, or "review" becomes "Review" and the
             matches change under the typist. The phone field above says the same. */
          autoCorrect="off"
          autoCapitalize="off"
          autoComplete="off"
          spellCheck={false}
          className={cx(
            "min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-ink outline-none placeholder:text-faint",
            shell ? "text-[15px]" : "text-[14px]",
          )}
          value={query}
          placeholder={placeholder}
          /* onInput fires where React's delegated onChange does not (the ui test-dom). */
          onInput={(event) => onQuery?.((event.target as HTMLInputElement).value)}
          onKeyDownCapture={onKeyDown}
        />
      </div>
      <div role="listbox" id={listId} className="min-h-0 max-h-[60vh] flex-1 overflow-y-auto p-[6px]">
        {filled.length === 0 ? (
          <div className="px-3 py-2 text-row-title text-muted">No matches</div>
        ) : (
          filled.map((section, index) => (
            <div key={section.label ?? index}>
              {section.label === undefined ? null : (
                <div className="px-3 pb-1 pt-[6px] text-eyebrow uppercase tracking-[.04em] text-faint">
                  {section.label}
                </div>
              )}
              {section.rows.map((row) => (
                <PaletteRow key={row.id ?? `${row.label} ${row.sub ?? ""}`} size={size} {...row} />
              ))}
            </div>
          ))
        )}
      </div>
      {preview}
      {foot === undefined ? null : (
        <div className="flex h-[34px] flex-none items-center gap-[14px] border-t border-line px-[14px] text-meta text-faint">
          {foot}
        </div>
      )}
    </div>
  )
}

/* ——— h8: one banner row at the top of the pane; never a red heading ——— */

export function Banner({
  tone = "warn",
  children,
  onRetry,
  detail,
  title,
  busy,
}: {
  readonly tone?: "warn" | "lost"
  readonly children: ReactNode
  readonly onRetry?: () => void
  /** The state is in motion (reconnecting, provisioning): the XS leaf is in
   *  the wind, in the word's amber; still once the state has stopped. */
  readonly busy?: boolean
  /** Folded detail — the compiler line, the two versions. */
  readonly detail?: ReactNode
  /** The sentence behind the word, as the row's tooltip (h1: the row
   *  prints data, never the explanation). */
  readonly title?: string
}) {
  return (
    <div
      role={tone === "lost" ? "alert" : "status"}
      title={title}
      className="border-b border-line bg-paper-deep px-3 py-[6px] text-ui text-ink"
    >
      <div className="flex min-h-6 items-center gap-[10px]">
        <span className={cx("inline-flex", tone === "lost" ? "text-red" : "text-amber")} data-busy={busy ? "" : undefined}>
          {tone === "lost" ? <Icon name="x" size={14} /> : <Loader size="xs" quiet phase={busy === true ? "waiting" : "still"} />}
        </span>
        <span className="flex-1">{children}</span>
        {onRetry === undefined ? null : (
          <Press kind="quiet" size="sm" onClick={onRetry}>
            Retry
          </Press>
        )}
      </div>
      {detail === undefined ? null : (
        <div className="mt-1 pl-6 font-mono text-fact text-muted">{detail}</div>
      )}
    </div>
  )
}

/* ——— h8: refusals from verbs = toast (4s) with the reason ——— */

/**
 * The pill: never wider than the window less 16px a side (UX-19), so a
 * long refusal — a revive's, in the program's own words — wraps onto as
 * many 20px lines as it needs and stays centred, the icon beside the first
 * line; a one-line toast is the same 32px pill as before. `w-max` sizes
 * the pill to its words up to the cap (a fixed box at `left-1/2` would
 * otherwise shrink to the half window it can see), and `wrap-anywhere`
 * breaks a token the window cannot hold (a path, an id).
 */
const TOAST_PILL =
  "flex w-max max-w-[calc(100%-32px)] min-h-8 items-start gap-[10px] rounded-card bg-surface px-3 py-[6px] text-ui leading-5 text-ink shadow-pop"

const TOAST_TONE = { error: "text-red", warning: "text-amber", info: "text-faint" } as const

export function Toast({
  children,
  tone = "error",
  rest = false,
}: {
  readonly children: ReactNode
  readonly tone?: "info" | "warning" | "error"
  /** Drawn in flow, at rest (the design sheet), instead of floating over
   *  the window's foot. */
  readonly rest?: boolean
}) {
  return (
    <div
      role="status"
      className={cx(
        TOAST_PILL,
        rest
          ? "relative"
          : "fixed bottom-4 left-1/2 z-[var(--z-drag)] -translate-x-1/2 phone:bottom-[calc(16px+env(safe-area-inset-bottom))]",
      )}
    >
      <span className={cx("flex h-5 flex-none items-center", TOAST_TONE[tone])}>
        <Icon name={tone === "error" ? "x" : "clock"} size={14} />
      </span>
      <span data-toast-words="" className="min-w-0 wrap-anywhere">
        {children}
      </span>
    </div>
  )
}

/* ——— a suggestion: bottom-right, one press with its glyph, gone by itself ——— */

/** The slide out (design-system.css `tend-suggestion-out`): the last slice
 *  of the stand, so the caller's ttl is the whole of it. */
export const SUGGESTION_LEAVE_MS = 160

/** Whether the viewer wants motion, heard live. */
const useMotion = (): boolean => !useSyncExternalStore(subscribeReducedMotion, reducedMotionIsRequested, () => false)

export function Suggestion({
  children,
  action,
  onDismiss,
  ttl = 8000,
  rest = false,
  staysOnPress = false,
  dismissLabel = "Dismiss",
}: {
  readonly children: ReactNode
  readonly action: { readonly label: string; readonly icon: IconName; readonly onPress: () => void }
  /** The card is gone: after its ttl, after the x, and after the press —
   *  the caller lets go of it here, never in `onPress`. */
  readonly onDismiss: () => void
  /** How long it stands unattended, ms; the pointer over it holds it, and
   *  the bar along its foot says how much of the stand is left. Null: it
   *  stands until pressed or dismissed, with no bar. */
  readonly ttl?: number | null
  /** Drawn in its container's flow instead of floating at the corner, so
   *  a caller can stack several. */
  readonly rest?: boolean
  /** The press runs and the card keeps standing: only the x lets it go. */
  readonly staysOnPress?: boolean
  /** The x's word, in its tooltip and to a screen reader. */
  readonly dismissLabel?: string
}) {
  const animated = useMotion()
  /* The stand and the slide out run on the kit's timers (clock.ts). */
  const timers = useTimers()
  const [isLeaving, setLeaving] = useState(false)
  const [isHovered, setHovered] = useState(false)
  /* Each time the pointer leaves, the stand starts over — a new drain. */
  const [stand, setStand] = useState(0)
  const dismiss = useRef(onDismiss)
  dismiss.current = onDismiss
  const leaving = useRef<unknown>(undefined)
  const leaveMs = animated ? SUGGESTION_LEAVE_MS : 0
  const drainMs = ttl === null ? null : Math.max(0, ttl - leaveMs)

  const leave = useCallback(() => {
    if (leaveMs === 0) { dismiss.current(); return }
    setLeaving(true)
    leaving.current = timers.setTimeout(() => dismiss.current(), leaveMs)
  }, [leaveMs, timers])
  useEffect(() => () => timers.clearTimeout(leaving.current), [timers])
  useEffect(() => {
    if (isHovered || isLeaving || drainMs === null) return
    const timer = timers.setTimeout(leave, drainMs)
    return () => timers.clearTimeout(timer)
  }, [isHovered, isLeaving, drainMs, leave, stand, timers])

  return (
    <div
      role="status"
      data-suggestion=""
      data-phase={isLeaving ? "leaving" : "standing"}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => { setHovered(false); setStand((count) => count + 1) }}
      className={cx(
        "inline-flex h-10 max-w-full items-center gap-3 overflow-hidden whitespace-nowrap rounded-card bg-surface pl-3 pr-1 text-ui text-ink shadow-pop motion-reduce:animate-none",
        rest ? "relative" : "fixed bottom-4 right-4 z-[var(--z-drag)] phone:bottom-[calc(16px+env(safe-area-inset-bottom))]",
        isLeaving ? "animate-suggestion-out" : "animate-suggestion-in",
      )}
    >
      <span className="min-w-0 truncate">{children}</span>
      <Press kind="primary" size="sm" icon={action.icon} onClick={() => { action.onPress(); if (!staysOnPress) leave() }}>
        {action.label}
      </Press>
      <IconButton name="x" label={dismissLabel} size={13} box={28} onClick={leave} />
      {/* The time left, along the foot: a hairline that drains over the
          stand and holds still under the pointer, paint only. */}
      {drainMs === null ? null : <span
        key={stand}
        aria-hidden="true"
        data-countdown={isHovered ? "paused" : "running"}
        style={{ animationDuration: `${drainMs}ms`, animationPlayState: isHovered ? "paused" : "running" }}
        className="pointer-events-none absolute bottom-0 left-0 h-[2px] w-full animate-suggestion-drain bg-accent"
      />}
    </div>
  )
}

/* ——— h8: Kill, Archive all resting, revoke a device ——— */

export function Confirm({
  title,
  children,
  verb,
  danger = true,
  onConfirm,
  onCancel,
}: {
  readonly title: string
  readonly children?: ReactNode
  readonly verb: string
  readonly danger?: boolean
  readonly onConfirm: () => void
  readonly onCancel: () => void
}) {
  /* The overlay contract (use-dismiss): focus lands on Cancel, Tab stays
     between the two presses, focus returns to the invoker; Esc cancels
     (h3: Esc closes a dialog first). */
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, { into: "button" })
  return (
    <div
      ref={root}
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
      onClick={onCancel}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          onCancel()
          return
        }
        trap(event)
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        className="w-[360px] rounded-palette bg-surface p-4 shadow-pop"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="text-pane-title font-semibold text-ink">{title}</div>
        {children === undefined ? null : (
          <div className="mt-1 text-ui text-muted">{children}</div>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Press kind="quiet" onClick={onCancel}>
            Cancel
          </Press>
          <Press kind={danger ? "danger" : "primary"} onClick={onConfirm}>
            {verb}
          </Press>
        </div>
      </div>
    </div>
  )
}

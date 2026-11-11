
import { createPortal } from "react-dom"
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react"

import { cx } from "./cx"
import { useTimers } from "./clock"
import { useOverlayFocus } from "./use-dismiss"
import { Icon, type IconName } from "./icons"
import { Loader } from "./loader"
import { FOCUS_RING, IconButton, Kbd, Press, StateDot, type DotState } from "./primitives"
import { useScreen, useWantsMotion } from "./screen"
import { TimeLeft } from "./time-left"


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

const VIEWPORT_AIR = 8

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
  useEffect(() => {
    const buttons = optionButtons()
    const chosen = options.findIndex((option) => option.value === value)
    ;(buttons[Math.max(0, chosen)] ?? buttons[0])?.focus()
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
            title={option.label}
            className={cx(MENU_ROW, "text-ink", chosen ? "bg-hover" : "bg-transparent", FOCUS_RING)}
            onClick={() => onChoose(option.value)}
          >
            <span className="min-w-0 flex-1 truncate">{option.label}</span>
            {chosen ? <Icon name="check" size={13} stroke={2.2} /> : null}
          </button>
        )
      })}
    </div>
  )
}

function PicksRow({ item, picks, highlighted, open, onOpen }: { readonly item: MenuItem; readonly picks: MenuPicks; readonly highlighted: boolean; readonly open: boolean; readonly onOpen: (open: boolean) => void }) {
  const { picked, toggle, values, word } = usePicks(picks)
  return (
    <div className="relative">
      <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open} disabled={item.disabled} title={item.title ?? item.label} className={cx(MENU_ROW, "text-ink", highlighted || open ? "bg-hover" : "bg-transparent", FOCUS_RING)} onClick={() => onOpen(!open)}>
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        <span className="inline-flex flex-none items-center gap-[6px]">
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
              <button key={option.value} type="button" role="menuitemcheckbox" aria-checked={isPicked} title={option.label} className={cx(MENU_ROW, "text-ink", isPicked ? "bg-hover" : "bg-transparent", FOCUS_RING)} onClick={() => toggle(option.value)}>
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {isPicked ? <Icon name="check" size={13} stroke={2.2} /> : null}
              </button>
            )
          })}
          <MenuRule className="mx-[6px]" />
          <button type="button" role="menuitem" disabled={values.length === 0} title={picks.verb} className={cx(MENU_ROW, "text-ink", FOCUS_RING)} onClick={() => picks.onPick(values)}>
            <span className="min-w-0 flex-1 truncate">{picks.verb}</span>
            <Icon name="check" size={13} />
          </button>
        </div>
      ) : null}
    </div>
  )
}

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
        title={item.title ?? item.label}
        className={cx(MENU_ROW, "text-ink", highlighted || open ? "bg-hover" : "bg-transparent", FOCUS_RING)}
        onClick={toggle}
      >
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        <span className="inline-flex flex-none items-center gap-[6px]">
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

function MenuRule({ className }: { readonly className: string }) {
  return <div role="separator" aria-orientation="horizontal" className={cx("my-1 h-px bg-line", className)} />
}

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

function SheetSwitch({ on }: { readonly on: boolean }) {
  return (
    <span aria-hidden="true" data-switch={on ? "on" : "off"} className={cx("relative inline-block h-6 w-10 flex-none rounded-[12px]", on ? "bg-accent" : "bg-line-strong")}>
      <span className={cx("absolute top-[2px] size-5 rounded-full bg-control-thumb shadow-thumb", on ? "left-[18px]" : "left-[2px]")} />
    </span>
  )
}

const SHEET_ROW = "flex h-12 w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-5 text-left text-[15px] enabled:active:bg-hover disabled:cursor-default disabled:opacity-40"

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
        className="fixed inset-x-0 bottom-0 z-[calc(var(--z-menu)+1)] max-h-[calc(100dvh-56px)] overflow-y-auto rounded-t-[16px] bg-surface pb-[calc(24px+env(safe-area-inset-bottom))] pt-[6px] shadow-pop"
      >
        <span aria-hidden="true" className="mx-auto mb-[6px] block h-1 w-9 rounded-[2px] bg-line-strong" />
        {children}
      </div>
    </>
  )
}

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
          <button key={option.value} type="button" role="menuitemcheckbox" aria-checked={isPicked} title={option.label} className={cx(SHEET_ROW, "text-ink", isPicked && "bg-hover")} onClick={() => toggle(option.value)}>
            <span className="min-w-0 flex-1 truncate">{option.label}</span>
            {isPicked ? <Icon name="check" size={16} stroke={2.2} /> : null}
          </button>
        )
      })}
      <button type="button" role="menuitem" disabled={values.length === 0} title={picks.verb} className={cx(SHEET_ROW, "text-ink")} onClick={() => { picks.onPick(values); onDone() }}>
        <span className="min-w-0 flex-1 truncate">{picks.verb}</span>
        <Icon name="check" size={16} />
      </button>
    </>
  )
}

export function MenuSheet({ items, title, label, autoFocus }: { readonly items: readonly MenuEntry[]; readonly title?: MenuTitle; readonly label?: string; readonly autoFocus: boolean }) {
  const [choosing, setChoosing] = useState<MenuItem | null>(null)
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
                  title={option.label}
                  className={cx(SHEET_ROW, "text-ink", chosen && "bg-hover")}
                  onClick={() => {
                    chooser.choice.onChoose(option.value)
                    setChoosing(null)
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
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
                  <button key={index} type="button" role="menuitemcheckbox" aria-checked={item.switch.on} disabled={item.disabled} title={item.title ?? item.label} className={cx(SHEET_ROW, "text-ink")} onClick={item.switch.onToggle}>
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    <SheetSwitch on={item.switch.on} />
                  </button>
                )
              }
              if (item.picks !== undefined) {
                return (
                  <button key={index} type="button" role="menuitem" aria-haspopup="menu" disabled={item.disabled} title={item.title ?? item.label} className={cx(SHEET_ROW, "text-ink")} onClick={() => setChoosing(item)}>
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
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
                  <button key={index} type="button" role="menuitem" aria-haspopup="menu" disabled={item.disabled} title={item.title ?? item.label} className={cx(SHEET_ROW, "text-ink")} onClick={() => setChoosing(item)}>
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    <span className="font-mono text-[12px] text-faint">{current?.label ?? choice.value}</span>
                    <span className="text-faint">
                      <Icon name="chevron_r" size={14} />
                    </span>
                  </button>
                )
              }
              return (
                <button key={index} type="button" role="menuitem" disabled={item.disabled} title={item.title ?? item.label} className={cx(SHEET_ROW, item.danger ? "text-red" : "text-ink")} onClick={item.onSelect}>
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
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
  readonly active?: number
  readonly width?: number
  readonly title?: MenuTitle
  readonly label?: string
  readonly autoFocus?: boolean
  readonly className?: string
}) {
  const [openChoice, setOpenChoice] = useState<number | null>(null)
  const phone = useScreen().kind === "phone"
  const root = useRef<HTMLDivElement | null>(null)
  const inView = useInView(root)
  const onKeyDown = useOverlayFocus(root, { into: MENU_ITEM, enabled: autoFocus && !phone })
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
              key={index}
              type="button"
              role="menuitemcheckbox"
              aria-checked={on}
              disabled={item.disabled}
              title={item.title ?? item.label}
              className={cx(MENU_ROW, "text-ink", index === active ? "bg-hover" : "bg-transparent", FOCUS_RING)}
              onClick={onToggle}
            >
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              <MenuSwitch on={on} />
            </button>
          )
        }
        if (item.picks !== undefined) {
          return (
            <PicksRow
              key={index}
              item={item}
              picks={item.picks}
              highlighted={index === active}
              open={openChoice === index}
              onOpen={(open) => setOpenChoice(open ? index : null)}
            />
          )
        }
        if (item.choice !== undefined) {
          return (
            <ChoiceRow
              key={index}
              item={item}
              choice={item.choice}
              highlighted={index === active}
              open={openChoice === index}
              onOpen={(open) => setOpenChoice(open ? index : null)}
            />
          )
        }
        return (
          <button
            key={index}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            title={item.title ?? item.label}
            className={cx(MENU_ROW, item.danger ? "text-red" : "text-ink", index === active ? "bg-hover" : "bg-transparent", FOCUS_RING)}
            onClick={item.onSelect}
          >
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.kbd === undefined ? null : <Kbd>{item.kbd}</Kbd>}
            {item.fact === undefined ? null : <span className="font-mono text-fact text-faint">{item.fact}</span>}
          </button>
        )
      })}
    </div>
  )
}


export type LabelPart = { readonly text: string; readonly matched: boolean }

const LabelText = ({ label, parts }: { readonly label: string; readonly parts: readonly LabelPart[] | undefined }) =>
  parts === undefined ? label : parts.map((part, index) => part.matched
    ? <strong key={index} className="font-semibold" style={{ display: "inline" }}>{part.text}</strong>
    : <Fragment key={index}>{part.text}</Fragment>)

export type PaletteRowProps = {
  /** The option's element id (aria-activedescendant on the field). */
  readonly id?: string
  readonly icon: IconName
  readonly label: string
  readonly labelParts?: readonly LabelPart[]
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

const keepFieldFocus = (event: MouseEvent<HTMLElement>) => event.preventDefault()

export function PaletteRow({ id, icon, label, labelParts, sub, kbd, state, selected, checked, disabled, size = "sheet", onSelect, onHover }: PaletteRowProps) {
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
          <span className="block truncate text-[15px] text-ink"><LabelText label={label} parts={labelParts} /></span>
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
      {

}
      <span className={cx("max-w-[75%] shrink-0 truncate text-ink", size === "shell" ? "text-[13.5px]" : "text-row-title")}><LabelText label={label} parts={labelParts} /></span>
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
  returnsFocus,
  className,
}: {
  readonly title?: string
  readonly placeholder?: string
  readonly query: string
  readonly onQuery?: (query: string) => void
  readonly onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
  readonly sections: readonly PaletteSection[]
  readonly foot?: ReactNode
  readonly preview?: ReactNode
  readonly width?: number
  readonly size?: "sheet" | "shell" | "phone"
  readonly onCancel?: () => void
  readonly returnsFocus?: () => boolean
  readonly className?: string
}) {
  const filled = sections.filter((section) => section.rows.length > 0)
  const shell = size === "shell"
  const listId = useId()
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, { into: "input", enabled: size !== "sheet", ...(returnsFocus === undefined ? {} : { returnsFocus }) })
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


export type BannerAction = { readonly label: string; readonly icon: IconName; readonly onPress: () => void }

export function Banner({
  tone = "warn",
  children,
  onRetry,
  action = onRetry === undefined ? undefined : { label: "Retry", icon: "refresh", onPress: onRetry },
  detail,
  title,
  busy,
}: {
  readonly tone?: "warn" | "lost"
  readonly children: ReactNode
  readonly onRetry?: () => void
  readonly action?: BannerAction
  readonly busy?: boolean
  readonly detail?: ReactNode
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
        {action === undefined ? null : (
          <Press kind="quiet" size="sm" icon={action.icon} onClick={action.onPress}>
            {action.label}
          </Press>
        )}
      </div>
      {detail === undefined ? null : (
        <div className="mt-1 pl-6 font-mono text-fact text-muted">{detail}</div>
      )}
    </div>
  )
}


const TOAST_PILL =
  "flex w-max overflow-hidden max-w-[calc(100%-32px)] min-h-8 items-start gap-[10px] rounded-card bg-surface px-3 py-[6px] text-ui leading-5 text-ink shadow-pop"

const TOAST_TONE = { error: "text-red", warning: "text-amber", info: "text-faint" } as const

export const TOAST_MS = 4_000

export function Toast({
  children,
  tone = "error",
  rest = false,
  standsMs,
  onPress,
}: {
  readonly children: ReactNode
  readonly tone?: "info" | "warning" | "error"
  readonly rest?: boolean
  readonly standsMs: number | null
  readonly onPress?: () => void
}) {
  const timers = useTimers()
  const [startedAt] = useState(() => timers.now())
  return (
    <div
      role="status"
      onClick={onPress}
      title={onPress === undefined ? undefined : "Close"}
      className={cx(
        TOAST_PILL,
        onPress === undefined ? undefined : "cursor-pointer",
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
      {standsMs === null ? null : <TimeLeft stand={{ startedAt, ms: standsMs }} isPaused={false} label="Time left" />}
    </div>
  )
}


export const SUGGESTION_LEAVE_MS = 160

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
  readonly onDismiss: () => void
  readonly ttl?: number | null
  readonly rest?: boolean
  readonly staysOnPress?: boolean
  readonly dismissLabel?: string
}) {
  const animated = useWantsMotion()
  const timers = useTimers()
  const [isLeaving, setLeaving] = useState(false)
  const [isHovered, setHovered] = useState(false)
  const [startedAt, setStartedAt] = useState(() => timers.now())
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
  }, [isHovered, isLeaving, drainMs, leave, startedAt, timers])

  return (
    <div
      role="status"
      data-suggestion=""
      data-phase={isLeaving ? "leaving" : "standing"}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => { setHovered(false); setStartedAt(timers.now()) }}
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
      {drainMs === null ? null : <TimeLeft stand={{ startedAt, ms: drainMs }} isPaused={isHovered} label="Time left" />}
    </div>
  )
}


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

import { Menu as BaseMenu } from "@base-ui/react/menu"
import { useMemo, useState } from "react"
import { createPortal } from "react-dom"

import { cx } from "./cx"
import { Icon, type IconName } from "./icons"
import { Loader } from "./loader"
import { isMenuSeparator, MenuSheet, MenuSwitch, usePicks, type MenuEntry, type MenuItem, type MenuPicks, type MenuTitle } from "./overlays"
import { iconButtonClass, Kbd, pressClass, type PressKind } from "./primitives"
import { useScreen } from "./screen"
import { nothingBesidesTheSheet, useDismiss } from "./use-dismiss"

const ITEM =
  "flex h-7 w-full items-center justify-between gap-4 rounded-row px-[10px] text-left text-ui cursor-pointer outline-none data-highlighted:bg-hover data-disabled:cursor-default data-disabled:opacity-40"

function PicksSubmenu({ item, picks }: { readonly item: MenuItem; readonly picks: MenuPicks }) {
  const { picked, toggle, values, word } = usePicks(picks)
  return (
    <BaseMenu.SubmenuRoot>
      <BaseMenu.SubmenuTrigger disabled={item.disabled} title={item.title ?? item.label} className={cx(ITEM, "text-ink")}>
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        <span className="flex-none font-mono text-fact text-faint">{word}</span>
        <Icon name="chevron_r" size={12} />
      </BaseMenu.SubmenuTrigger>
      <BaseMenu.Positioner side="right" align="start" sideOffset={4} className="z-[var(--z-menu)]">
        <BaseMenu.Popup aria-label={item.label} aria-labelledby={undefined} className="rounded-menu bg-card p-1 shadow-pop outline-none" style={{ width: 180 }}>
          {picks.options.map((option) => {
            const isPicked = picked.has(option.value)
            return (
              <BaseMenu.CheckboxItem key={option.value} checked={isPicked} onCheckedChange={() => toggle(option.value)} title={option.label} closeOnClick={false} className={cx(ITEM, "text-ink", isPicked ? "bg-hover" : "bg-transparent")}>
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {isPicked ? <Icon name="check" size={13} stroke={2.2} /> : null}
              </BaseMenu.CheckboxItem>
            )
          })}
          <BaseMenu.Separator className="mx-[6px] my-1 h-px bg-line" />
          <BaseMenu.Item disabled={values.length === 0} title={values.length === 0 ? "Pick at least one." : picks.verb} onClick={() => picks.onPick(values)} className={cx(ITEM, "text-ink")}>
            <span className="min-w-0 flex-1 truncate">{picks.verb}</span>
            <Icon name="check" size={13} />
          </BaseMenu.Item>
        </BaseMenu.Popup>
      </BaseMenu.Positioner>
    </BaseMenu.SubmenuRoot>
  )
}

function MenuRows({ items }: { readonly items: readonly MenuEntry[] }) {
  return (
    <>
      {items.map((item, index) => {
        if (isMenuSeparator(item)) {
          return <BaseMenu.Separator key={index} className="mx-[6px] my-1 h-px bg-line" />
        }
        if (item.switch !== undefined) {
          return (
            <BaseMenu.CheckboxItem
              key={index}
              checked={item.switch.on}
              onCheckedChange={item.switch.onToggle}
              closeOnClick={false}
              disabled={item.disabled}
              title={item.title ?? item.label}
              className={cx(ITEM, "text-ink")}
            >
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              <MenuSwitch on={item.switch.on} />
            </BaseMenu.CheckboxItem>
          )
        }
        if (item.picks !== undefined) return <PicksSubmenu key={index} item={item} picks={item.picks} />
        const choice = item.choice
        if (choice !== undefined) {
          const current = choice.options.find((option) => option.value === choice.value)
          const currentLabel = current === undefined ? choice.value : current.label
          return (
            <BaseMenu.SubmenuRoot key={index}>
              <BaseMenu.SubmenuTrigger disabled={item.disabled} title={item.title ?? item.label} className={cx(ITEM, "text-ink")}>
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <span className="flex-none font-mono text-fact text-faint">{currentLabel}</span>
                <Icon name="chevron_r" size={12} />
              </BaseMenu.SubmenuTrigger>
              <BaseMenu.Positioner side="right" align="start" sideOffset={4} className="z-[var(--z-menu)]">
                <BaseMenu.Popup
                  aria-label={item.label}
                  aria-labelledby={undefined}
                  className="rounded-menu bg-card p-1 shadow-pop outline-none"
                  style={{ width: 180 }}
                >
                  <BaseMenu.RadioGroup value={choice.value} onValueChange={(value: string) => choice.onChoose(value)}>
                    {choice.options.map((option) => {
                      const chosen = option.value === choice.value
                      return (
                        <BaseMenu.RadioItem
                          key={option.value}
                          value={option.value}
                          closeOnClick={false}
                          title={option.label}
                          className={cx(ITEM, "text-ink", chosen ? "bg-hover" : "bg-transparent")}
                        >
                          <span className="min-w-0 flex-1 truncate">{option.label}</span>
                          {chosen ? <Icon name="check" size={13} stroke={2.2} /> : null}
                        </BaseMenu.RadioItem>
                      )
                    })}
                  </BaseMenu.RadioGroup>
                </BaseMenu.Popup>
              </BaseMenu.Positioner>
            </BaseMenu.SubmenuRoot>
          )
        }
        return (
          <BaseMenu.Item
            key={index}
            disabled={item.disabled}
            title={item.title ?? item.label}
            onClick={item.onSelect}
            className={cx(ITEM, item.danger ? "text-red" : "text-ink")}
          >
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.kbd === undefined ? null : <Kbd>{item.kbd}</Kbd>}
            {item.fact === undefined ? null : <span className="font-mono text-fact text-faint">{item.fact}</span>}
          </BaseMenu.Item>
        )
      })}
    </>
  )
}

export function MenuButton({
  items,
  label,
  menuLabel,
  icon = "dots",
  size = 16,
  box = 28,
  tone = "muted",
  press,
  busy = false,
  disabled,
  width = 200,
  title,
  side = "bottom",
  align = "end",
  onOpenChange,
  className,
}: {
  readonly items: readonly MenuEntry[]
  readonly label: string
  readonly menuLabel?: string
  readonly icon?: IconName
  readonly size?: number
  readonly box?: number
  readonly tone?: "muted" | "faint" | "danger"
  readonly press?: { readonly word: string; readonly kind?: PressKind; readonly size?: "md" | "sm" | "touch" | "comfortable" }
  readonly busy?: boolean
  readonly disabled?: boolean
  readonly width?: number
  readonly title?: MenuTitle
  readonly side?: "top" | "bottom" | "left" | "right"
  readonly align?: "start" | "center" | "end"
  readonly onOpenChange?: (open: boolean) => void
  readonly className?: string
}) {
  const [open, setOpen] = useState(false)
  const tell = (next: boolean) => {
    setOpen(next)
    if (onOpenChange !== undefined) onOpenChange(next)
  }
  const phone = useScreen().kind === "phone"
  const popupLabel = menuLabel === undefined ? label : menuLabel
  const asPress = press !== undefined
  const pressKind = press === undefined || press.kind === undefined ? "ghost" : press.kind
  const pressSize = press === undefined || press.size === undefined ? "md" : press.size
  const glyph = busy ? <Loader size="sm" quiet label={label} /> : <Icon name={icon} size={asPress ? 14 : size} />
  const triggerProps = {
    type: "button" as const,
    "aria-label": label,
    title: label,
    "aria-busy": busy || undefined,
    disabled,
    className: asPress ? pressClass(pressKind, pressSize, className) : iconButtonClass(tone, open, className),
    style: asPress ? undefined : { width: box, height: box },
    children: press === undefined ? glyph : <>{glyph}{press.word}</>,
  }
  useDismiss(open && phone, nothingBesidesTheSheet, () => tell(false))
  if (phone) {
    const close = () => tell(false)
    const sheetItems = items.map((item): MenuEntry => {
      if (isMenuSeparator(item) || item.switch !== undefined || item.choice !== undefined) return item
      const picks = item.picks
      if (picks !== undefined) return { ...item, picks: { ...picks, onPick: (values) => { picks.onPick(values); close() } } }
      return { ...item, onSelect: () => { item.onSelect?.(); close() } }
    })
    return (
      <>
        <button {...triggerProps} data-menu-trigger={open ? "" : undefined} onClick={() => tell(!open)} />
        {open ? createPortal(<MenuSheet items={sheetItems} title={title} label={popupLabel} autoFocus />, document.body) : null}
      </>
    )
  }
  return (
    <BaseMenu.Root open={open} onOpenChange={tell} modal={false}>
      <BaseMenu.Trigger {...triggerProps} />
      <BaseMenu.Portal>
        <BaseMenu.Positioner
          side={side}
          align={align}
          sideOffset={0}
          collisionPadding={8}
          collisionAvoidance={{ side: "shift", align: "shift" }}
          className="z-[var(--z-menu)]"
        >
          <BaseMenu.Popup
            aria-label={popupLabel}
            aria-labelledby={undefined}
            className="rounded-menu bg-surface p-1 shadow-pop outline-none"
            style={{ width }}
          >
            <MenuRows items={items} />
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  )
}

export function ContextMenu({
  items,
  at,
  label,
  onClose,
  width = 200,
}: {
  readonly items: readonly MenuEntry[]
  readonly at: { readonly x: number; readonly y: number } | null
  readonly label: string
  readonly onClose: () => void
  readonly width?: number
}) {
  const x = at === null ? 0 : at.x
  const y = at === null ? 0 : at.y
  const anchor = useMemo(() => ({ getBoundingClientRect: () => new window.DOMRect(x, y, 0, 0) }), [x, y])
  if (at === null) return null
  return (
    <BaseMenu.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      modal={false}
    >
      <BaseMenu.Portal>
        <BaseMenu.Positioner
          anchor={anchor}
          positionMethod="fixed"
          side="bottom"
          align="start"
          collisionPadding={8}
          collisionAvoidance={{ side: "shift", align: "shift" }}
          className="z-[var(--z-menu)]"
        >
          <BaseMenu.Popup
            aria-label={label}
            className="rounded-menu bg-surface p-1 shadow-pop outline-none"
            style={{ width }}
          >
            <MenuRows items={items} />
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  )
}

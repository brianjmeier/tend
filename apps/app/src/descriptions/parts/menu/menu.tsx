import { Menu as BaseMenu } from "@base-ui/react/menu"
import { useTriggerAction } from "@openuidev/react-lang"
import { useState } from "react"
import type { z } from "zod/v4"

import { Menu } from "../../../../../../packages/kit/src/parts/menu/menu"
import { cx, Icon } from "../../../kit/icons"
import { ITEM, POPUP } from "../../../kit/menu"
import { Nothing, drawn } from "../drawing"
import { useInBox } from "../overlay/covering"
import { heldPresses, type HeldPress } from "./held-presses"

type Listed = { readonly name: string; readonly presses: readonly HeldPress[]; readonly onPress: (press: HeldPress) => void; readonly onClose: () => void }

function Word({ press }: { readonly press: HeldPress }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2.5">
      <span className="flex-none text-muted">
        <Icon name={press.glyph} size={14} />
      </span>
      <span className="min-w-0 flex-1 truncate">{press.word}</span>
    </span>
  )
}

function Heading({ name }: { readonly name: string }) {
  return (
    <div aria-hidden="true" className="px-[10px] pb-1 pt-1.5 text-eyebrow uppercase text-faint">
      {name}
    </div>
  )
}

const opened = (): Element | null => {
  const active = document.activeElement
  return active === document.body ? null : active
}

function WindowMenu({ name, presses, onPress, onClose }: Listed) {
  const [opener] = useState(opened)
  return (
    <BaseMenu.Root open modal={false} onOpenChange={(open) => {
        if (!open) onClose()
      }}>
      <BaseMenu.Portal>
        <BaseMenu.Positioner anchor={opener} side="bottom" align="start" sideOffset={4} collisionPadding={8} collisionAvoidance={{ side: "flip", align: "shift" }} className="z-[var(--z-menu)]">
          <BaseMenu.Popup aria-label={name} aria-labelledby={undefined} finalFocus={opener instanceof HTMLElement ? { current: opener } : true} className={cx(POPUP, "w-max min-w-[200px] max-w-[min(340px,calc(100vw-16px))] bg-surface")}>
            <Heading name={name} />
            {presses.map((press, index) => (
              <BaseMenu.Item key={index} title={press.word} closeOnClick={false} onClick={() => onPress(press)} className={cx(ITEM, "text-ink")}>
                <Word press={press} />
              </BaseMenu.Item>
            ))}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  )
}

function BoxMenu({ name, presses, onPress, onClose }: Listed) {
  return (
    <div
      role="menu"
      aria-label={name}
      className={cx(POPUP, "w-max min-w-[200px] max-w-full self-start bg-surface")}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.stopPropagation()
        onClose()
      }}
    >
      <Heading name={name} />
      {presses.map((press, index) => (
        <button key={index} type="button" role="menuitem" title={press.word} className={cx(ITEM, "text-ink hover:bg-hover focus-visible:bg-hover")} onClick={() => onPress(press)}>
          <Word press={press} />
        </button>
      ))}
    </div>
  )
}

function Listing({ name, closes, children }: z.infer<typeof Menu.props>) {
  const trigger = useTriggerAction()
  const inBox = useInBox()
  const presses = heldPresses(Menu.holds, children)
  const listed: Listed = { name, presses, onPress: (press) => void trigger(press.word, undefined, press.does), onClose: () => void trigger(name, undefined, closes) }
  if (presses.length === 0) return <Nothing />
  return inBox ? <BoxMenu {...listed} /> : <WindowMenu {...listed} />
}

export const DrawnMenu = drawn(Menu, ({ props }) => <Listing {...props} />)

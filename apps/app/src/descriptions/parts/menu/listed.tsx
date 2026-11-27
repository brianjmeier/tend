import { Menu as BaseMenu } from "@base-ui/react/menu"
import { Press } from "../../../../../../packages/kit/src/parts/press/press"
import { cx, Icon } from "../../../kit/icons"
import { ITEM, POPUP } from "../../../kit/menu"
import { useOpener } from "../../../kit/use-overlay-focus"
import type { PropsOf } from "../drawing"

export type HeldPress = PropsOf<typeof Press>

export type Listed = { readonly name: string; readonly presses: readonly HeldPress[]; readonly onPress: (press: HeldPress) => void; readonly onClose: () => void }

export function Word({ press }: { readonly press: HeldPress }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2.5">
      <span className="flex-none text-muted">
        <Icon name={press.glyph} size={14} />
      </span>
      <span className="min-w-0 flex-1 truncate">{press.word}</span>
    </span>
  )
}

export function Heading({ name }: { readonly name: string }) {
  return (
    <div aria-hidden="true" className="px-[10px] pb-1 pt-1.5 text-eyebrow uppercase text-faint">
      {name}
    </div>
  )
}

export function WindowMenu({ name, presses, onPress, onClose }: Listed) {
  const opener = useOpener()
  return (
    <BaseMenu.Root open modal={false} onOpenChange={(open) => {
        if (!open) onClose()
      }}>
      <BaseMenu.Portal>
        <BaseMenu.Positioner anchor={opener} side="bottom" align="start" sideOffset={4} collisionPadding={8} collisionAvoidance={{ side: "flip", align: "shift" }} className="z-[var(--z-menu)]">
          <BaseMenu.Popup aria-label={name} aria-labelledby={undefined} finalFocus={opener === null ? true : { current: opener }} className={cx(POPUP, "w-max min-w-[200px] max-w-[min(340px,calc(100vw-16px))] bg-surface")}>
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

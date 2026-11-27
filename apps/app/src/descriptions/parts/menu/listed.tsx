import { Menu as BaseMenu } from "@base-ui/react/menu"
import type { Glyph } from "../../../../../../packages/kit/src/parts/press/press"
import { cx, Icon } from "../../../kit/icons"
import { ITEM, POPUP } from "../../../kit/menu"
import { useOpener } from "../../../kit/use-overlay-focus"
import type { Acting } from "../drawing"
import { Sentence } from "../press/press"

export type Row = { readonly glyph: Glyph; readonly press: Acting }

export type Listed = { readonly name: string; readonly rows: readonly Row[]; readonly close: Acting }

export function Word({ row }: { readonly row: Row }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2.5">
      <span className="flex-none text-muted">
        <Icon name={row.glyph} size={14} />
      </span>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{row.press.word}</span>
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

export function WindowMenu({ name, rows, close }: Listed) {
  const opener = useOpener()
  return (
    <BaseMenu.Root open modal={false} onOpenChange={(open) => {
        if (!open) close.act()
      }}>
      <BaseMenu.Portal>
        <BaseMenu.Positioner anchor={opener} side="bottom" align="start" sideOffset={4} collisionPadding={8} collisionAvoidance={{ side: "flip", align: "shift" }} className="z-[var(--z-menu)]">
          <BaseMenu.Popup aria-label={name} aria-labelledby={undefined} finalFocus={opener === null ? true : { current: opener }} className={cx(POPUP, "w-max min-w-[200px] max-w-[min(340px,calc(100vw-16px))] bg-surface")}>
            <Heading name={name} />
            {rows.map((row, index) => (
              <Sentence key={index} told={row.press}>
                {(described) => (
                  <BaseMenu.Item aria-describedby={described} closeOnClick={false} onClick={row.press.act} className={cx(ITEM, "text-ink")}>
                    <Word row={row} />
                  </BaseMenu.Item>
                )}
              </Sentence>
            ))}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  )
}

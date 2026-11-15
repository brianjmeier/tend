import { cx, Icon } from "../kit/icons"
import { PressMenu, type MenuEntry } from "../kit/menu"
import { FOCUS_RING } from "../kit/primitives"

export type Ladders = { readonly kind: "reading" } | { readonly kind: "read"; readonly names: readonly string[] }

export type PinProps = {
  readonly pinned: string | null
  readonly ladders: Ladders
  readonly onPin: (ladder: string) => void
  readonly onUnpin: () => void
}

const itemsOf = (ladders: Ladders, onPin: (ladder: string) => void): readonly MenuEntry[] => {
  if (ladders.kind === "reading") return [{ kind: "note", label: "Reading the ladders…" }]
  if (ladders.names.length === 0) return [{ kind: "note", label: "No ladder fits this Tendy's role" }]
  return ladders.names.map((name) => ({ kind: "item", label: name, onSelect: () => onPin(name) }))
}

export function PinControl({ pinned, ladders, onPin, onUnpin }: PinProps) {
  return (
    <div className="flex shrink-0 items-center gap-2 text-meta" data-pin-control="">
      {pinned === null ? (
        <PressMenu items={itemsOf(ladders, onPin)} label="Pin to a ladder" menuLabel="Ladders" word="Pin" icon="pin" width={220} />
      ) : (
        <>
          <span className="text-muted" data-pinned={pinned}>
            Pinned to {pinned}
          </span>
          <button
            type="button"
            className={cx("inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-meta font-semibold text-ink decoration-[1.5px] underline-offset-[3px] hover:underline", FOCUS_RING)}
            onClick={onUnpin}
          >
            <Icon name="pin_off" size={12} />
            Unpin
          </button>
        </>
      )}
    </div>
  )
}

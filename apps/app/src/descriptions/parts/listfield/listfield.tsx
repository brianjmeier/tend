import { ListField } from "../../../../../../packages/kit/src/parts/listfield/listfield"
import { cx, Icon } from "../../../kit/icons"
import { PressMenu, type MenuItem } from "../../../kit/menu"
import { FOCUS_RING } from "../../../kit/primitives"
import { drawn } from "../drawing"
import { FieldRow, useField } from "../fields"

const ALL_IN = "Every one is in already."

export const DrawnListField = drawn(ListField, ({ props, set }) => {
  const told = set("does")
  const { held, write } = useField<readonly string[]>(told, props.values)
  const rest = props.offers.filter((offer) => !held.includes(offer))
  const items: readonly MenuItem[] = rest.length === 0 ? [{ kind: "note", label: ALL_IN }] : rest.map((offer) => ({ kind: "item", label: offer, onSelect: () => write([...held, offer]) }))
  return (
    <FieldRow told={told}>
      {held.map((one) => (
        <button
          key={one}
          type="button"
          aria-label={`Take out ${one}`}
          className={cx("inline-flex h-6 cursor-pointer items-center justify-center gap-1 rounded-chip border border-line bg-paper-deep pl-2 pr-1.5 text-ui text-ink hover:bg-hover touch:h-auto touch:min-h-11 touch:min-w-11 touch:px-3", FOCUS_RING)}
          onClick={() => write(held.filter((other) => other !== one))}
        >
          {one}
          <span className="text-muted">
            <Icon name="x" size={12} />
          </span>
        </button>
      ))}
      <PressMenu kind="ghost" label={`Add to ${props.name}`} menuLabel={props.name} word="Add one" glyph={<Icon name="plus" size={14} />} width={220} items={items} />
    </FieldRow>
  )
})

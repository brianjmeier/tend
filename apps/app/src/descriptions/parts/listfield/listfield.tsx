import { ListField } from "../../../../../../packages/kit/src/parts/listfield/listfield"
import { cx, Icon } from "../../../kit/icons"
import { PressMenu, type MenuItem } from "../../../kit/menu"
import { FOCUS_RING } from "../../../kit/primitives"
import { drawn, type PropsOf, type Setter } from "../drawing"
import { FieldRow, useHeld } from "../fields"

const ALL_IN = "Every one is in already."

function Listed({ name, values, offers, set: setting }: Omit<PropsOf<typeof ListField>, "does"> & { readonly set: Setter<typeof ListField.props> }) {
  const told = setting("does")
  const set = told.set
  const [held, setHeld] = useHeld<readonly string[]>(values)
  const write = (next: readonly string[]): void => {
    setHeld(next)
    set(next)
  }
  const rest = offers.filter((offer) => !held.includes(offer))
  const items: readonly MenuItem[] = rest.length === 0 ? [{ kind: "note", label: ALL_IN }] : rest.map((offer) => ({ kind: "item", label: offer, onSelect: () => write([...held, offer]) }))
  return (
    <FieldRow told={told}>
      {held.map((one) => (
        <button
          key={one}
          type="button"
          aria-label={`Take out ${one}`}
          className={cx("inline-flex h-6 cursor-pointer items-center gap-1 rounded-chip border border-line bg-paper-deep pl-2 pr-1.5 text-ui text-ink hover:bg-hover", FOCUS_RING)}
          onClick={() => write(held.filter((other) => other !== one))}
        >
          {one}
          <span className="text-muted">
            <Icon name="x" size={12} />
          </span>
        </button>
      ))}
      <PressMenu kind="ghost" label={`Add to ${name}`} menuLabel={name} word="Add one" glyph={<Icon name="plus" size={14} />} width={220} items={items} />
    </FieldRow>
  )
}

export const DrawnListField = drawn(ListField, ({ props, set }) => <Listed {...props} set={set} />)

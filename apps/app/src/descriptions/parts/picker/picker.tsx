import { Picker } from "../../../../../../packages/kit/src/parts/picker/picker"
import { Icon } from "../../../kit/icons"
import { PressMenu, type MenuItem } from "../../../kit/menu"
import { drawn, type PropsOf, type Setter } from "../drawing"
import { FieldRow, useHeld } from "../fields"

const CHOOSE_ONE = "Choose one"

function Picked({ name, value, options, set: setting }: Omit<PropsOf<typeof Picker>, "does"> & { readonly set: Setter<typeof Picker.props> }) {
  const told = setting("does")
  const set = told.set
  const [held, setHeld] = useHeld(value)
  const pick = (next: string): void => {
    setHeld(next)
    set(next)
  }
  const items = options.map((option): MenuItem => (option === held ? { kind: "glyph", label: option, icon: "check", onSelect: () => pick(option) } : { kind: "item", label: option, onSelect: () => pick(option) }))
  return (
    <FieldRow told={told}>
      <PressMenu kind="quiet" label={name} menuLabel={name} word={held === "" ? CHOOSE_ONE : held} glyph={<Icon name="chevron_d" size={14} />} width={220} items={items} />
    </FieldRow>
  )
}

export const DrawnPicker = drawn(Picker, ({ props, set }) => <Picked {...props} set={set} />)

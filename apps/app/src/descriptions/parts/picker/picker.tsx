import type { z } from "zod/v4"

import { Picker } from "../../../../../../packages/kit/src/parts/picker/picker"
import { PressMenu, type MenuItem } from "../../../kit/menu"
import { drawn } from "../drawing"
import { FieldRow, useHeld, useSet } from "../fields"

const CHOOSE_ONE = "Choose one"

function Picked({ name, value, options, does }: z.infer<typeof Picker.props>) {
  const set = useSet(name, does)
  const [held, setHeld] = useHeld(value)
  const pick = (next: string): void => {
    setHeld(next)
    set(next)
  }
  const items = options.map((option): MenuItem => (option === held ? { kind: "glyph", label: option, icon: "check", onSelect: () => pick(option) } : { kind: "item", label: option, onSelect: () => pick(option) }))
  return (
    <FieldRow name={name}>
      <PressMenu kind="quiet" label={name} menuLabel={name} word={held === "" ? CHOOSE_ONE : held} icon="chevron_d" width={220} items={items} />
    </FieldRow>
  )
}

export const DrawnPicker = drawn(Picker, ({ props }) => <Picked {...props} />)

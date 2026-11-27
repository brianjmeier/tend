import { NumberField } from "../../../../../../packages/kit/src/parts/numberfield/numberfield"
import { NumberField as Counted } from "../../../kit/number-field"
import { drawn, type PropsOf, type Setting } from "../drawing"
import { FieldRow, useHeld } from "../fields"

function Counting({ name, value, least, most, unit, does, set: setting }: PropsOf<typeof NumberField> & { readonly set: Setting }) {
  const set = setting(does)
  const [held, setHeld] = useHeld(value)
  return (
    <FieldRow name={name}>
      <Counted
        label={name}
        value={held}
        least={least}
        most={most}
        unit={unit}
        onCommit={(next) => {
          setHeld(next)
          set(next)
        }}
      />
    </FieldRow>
  )
}

export const DrawnNumberField = drawn(NumberField, ({ props, set }) => <Counting {...props} set={set} />)

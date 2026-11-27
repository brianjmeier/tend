import { NumberField } from "../../../../../../packages/kit/src/parts/numberfield/numberfield"
import { NumberField as Counted } from "../../../kit/number-field"
import { drawn, type PropsOf, type Setter } from "../drawing"
import { FieldRow, useHeld } from "../fields"

function Counting({ name, value, least, most, unit, set: setting }: Omit<PropsOf<typeof NumberField>, "does"> & { readonly set: Setter<typeof NumberField.props> }) {
  const told = setting("does")
  const set = told.set
  const [held, setHeld] = useHeld(value)
  return (
    <FieldRow name={told.word}>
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

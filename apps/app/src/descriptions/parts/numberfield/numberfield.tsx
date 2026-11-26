import type { z } from "zod/v4"

import { NumberField } from "../../../../../../packages/kit/src/parts/numberfield/numberfield"
import { NumberField as Counted } from "../../../kit/number-field"
import { drawn } from "../drawing"
import { FieldRow, useHeld, useSet } from "../fields"

function Counting({ name, value, least, most, unit, does }: z.infer<typeof NumberField.props>) {
  const set = useSet(name, does)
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

export const DrawnNumberField = drawn(NumberField, ({ props }) => <Counting {...props} />)

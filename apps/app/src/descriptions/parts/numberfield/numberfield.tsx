import { NumberField } from "../../../../../../packages/kit/src/parts/numberfield/numberfield"
import { NumberField as Counted } from "../../../kit/number-field"
import { drawn } from "../drawing"
import { FieldRow, useField } from "../fields"

export const DrawnNumberField = drawn(NumberField, ({ props, set }) => {
  const told = set("does")
  const { held, write } = useField(told, props.value)
  return (
    <FieldRow told={told}>
      <Counted key={props.value} label={props.name} value={held} least={props.least} most={props.most} unit={props.unit} onCommit={write} />
    </FieldRow>
  )
})

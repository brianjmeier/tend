import { LongText } from "../../../../../../packages/kit/src/parts/longtext/longtext"
import { LongText as Lines } from "../../../kit/long-text"
import { drawn } from "../drawing"
import { FieldRow, useField } from "../fields"

export const DrawnLongText = drawn(LongText, ({ props, set }) => {
  const told = set("does")
  const { held, write } = useField(told, props.value)
  return (
    <FieldRow told={told}>
      <Lines label={props.name} value={held} json={props.json} onSave={write} onCancel={() => {}} />
    </FieldRow>
  )
})

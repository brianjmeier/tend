import { TextField } from "../../../../../../packages/kit/src/parts/textfield/textfield"
import { FIELD } from "../../../kit/field"
import { cx } from "../../../kit/icons"
import { TYPED } from "../../../kit/primitives"
import { drawn } from "../drawing"
import { FieldRow, useField, useHeld } from "../fields"

export const DrawnTextField = drawn(TextField, ({ props, set }) => {
  const told = set("does")
  const [typed, setTyped] = useHeld(props.value)
  const { held: handed, write } = useField(told, props.value)
  const hand = (): void => {
    if (typed !== handed) write(typed)
  }
  return (
    <FieldRow told={told}>
      <input
        type="text"
        {...TYPED}
        aria-label={props.name}
        value={typed}
        className={cx(FIELD, "w-[220px] max-w-full")}
        onChange={(event) => setTyped(event.currentTarget.value)}
        onBlur={hand}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) hand()
        }}
      />
    </FieldRow>
  )
})

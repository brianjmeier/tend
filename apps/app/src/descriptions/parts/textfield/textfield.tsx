import { useState } from "react"
import { TextField } from "../../../../../../packages/kit/src/parts/textfield/textfield"
import { FIELD } from "../../../kit/field"
import { cx } from "../../../kit/icons"
import { TYPED } from "../../../kit/primitives"
import { drawn, type PropsOf, type Setter } from "../drawing"
import { FieldRow, useHeld } from "../fields"

function Typed({ name, value, set: setting }: Omit<PropsOf<typeof TextField>, "does"> & { readonly set: Setter<typeof TextField.props> }) {
  const told = setting("does")
  const set = told.set
  const [typed, setTyped] = useHeld(value)
  const [handed, setHanded] = useState(value)
  const hand = (): void => {
    if (typed === handed) return
    setHanded(typed)
    set(typed)
  }
  return (
    <FieldRow name={told.word}>
      <input
        type="text"
        {...TYPED}
        aria-label={name}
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
}

export const DrawnTextField = drawn(TextField, ({ props, set }) => <Typed {...props} set={set} />)

import { useState } from "react"
import { TextField } from "../../../../../../packages/kit/src/parts/textfield/textfield"
import { FIELD } from "../../../kit/field"
import { cx } from "../../../kit/icons"
import { TYPED } from "../../../kit/primitives"
import { drawn, type PropsOf, type Setting } from "../drawing"
import { FieldRow, useHeld } from "../fields"

function Typed({ name, value, does, set: setting }: PropsOf<typeof TextField> & { readonly set: Setting }) {
  const set = setting(does)
  const [typed, setTyped] = useHeld(value)
  const [handed, setHanded] = useState(value)
  const hand = (): void => {
    if (typed === handed) return
    setHanded(typed)
    set(typed)
  }
  return (
    <FieldRow name={name}>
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

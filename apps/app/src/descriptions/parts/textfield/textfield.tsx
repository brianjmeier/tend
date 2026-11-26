import { useState } from "react"
import type { z } from "zod/v4"

import { TextField } from "../../../../../../packages/kit/src/parts/textfield/textfield"
import { FIELD } from "../../../kit/field"
import { cx } from "../../../kit/icons"
import { TYPED } from "../../../kit/primitives"
import { drawn } from "../drawing"
import { FieldRow, useHeld, useSet } from "../fields"

function Typed({ name, value, does }: z.infer<typeof TextField.props>) {
  const set = useSet(name, does)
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

export const DrawnTextField = drawn(TextField, ({ props }) => <Typed {...props} />)

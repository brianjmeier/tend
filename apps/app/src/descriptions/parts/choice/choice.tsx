import type { z } from "zod/v4"

import { Choice } from "../../../../../../packages/kit/src/parts/choice/choice"
import { Segmented } from "../../../kit/segmented"
import { drawn } from "../drawing"
import { FieldRow, useHeld, useSet } from "../fields"

function Chosen({ name, value, options, does }: z.infer<typeof Choice.props>) {
  const set = useSet(name, does)
  const [held, setHeld] = useHeld(value)
  return (
    <FieldRow name={name}>
      <Segmented
        label={name}
        value={held}
        options={options.map((option) => ({ value: option, label: option }))}
        onChange={(next) => {
          setHeld(next)
          set(next)
        }}
      />
    </FieldRow>
  )
}

export const DrawnChoice = drawn(Choice, ({ props }) => <Chosen {...props} />)

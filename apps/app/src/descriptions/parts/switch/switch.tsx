import type { z } from "zod/v4"

import { Switch } from "../../../../../../packages/kit/src/parts/switch/switch"
import { Switch as Flip } from "../../../kit/switch"
import { drawn } from "../drawing"
import { FieldRow, useHeld, useSet } from "../fields"

function Flipped({ name, on, does }: z.infer<typeof Switch.props>) {
  const set = useSet(name, does)
  const [held, setHeld] = useHeld(on)
  return (
    <FieldRow name={name}>
      <Flip
        label={name}
        on={held}
        onFlip={(next) => {
          setHeld(next)
          set(next)
        }}
      />
    </FieldRow>
  )
}

export const DrawnSwitch = drawn(Switch, ({ props }) => <Flipped {...props} />)

import { Switch } from "../../../../../../packages/kit/src/parts/switch/switch"
import { Switch as Flip } from "../../../kit/switch"
import { drawn, type PropsOf, type Setting } from "../drawing"
import { FieldRow, useHeld } from "../fields"

function Flipped({ name, on, does, set: setting }: PropsOf<typeof Switch> & { readonly set: Setting }) {
  const set = setting(does)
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

export const DrawnSwitch = drawn(Switch, ({ props, set }) => <Flipped {...props} set={set} />)

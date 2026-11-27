import { Switch } from "../../../../../../packages/kit/src/parts/switch/switch"
import { Switch as Flip } from "../../../kit/switch"
import { drawn, type PropsOf, type Setter } from "../drawing"
import { FieldRow, useHeld } from "../fields"

function Flipped({ name, on, set: setting }: Omit<PropsOf<typeof Switch>, "does"> & { readonly set: Setter<typeof Switch.props> }) {
  const told = setting("does")
  const set = told.set
  const [held, setHeld] = useHeld(on)
  return (
    <FieldRow name={told.word}>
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

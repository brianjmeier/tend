import { Choice } from "../../../../../../packages/kit/src/parts/choice/choice"
import { Segmented } from "../../../kit/segmented"
import { drawn, type PropsOf, type Setter } from "../drawing"
import { FieldRow, useHeld } from "../fields"

function Chosen({ name, value, options, set: setting }: Omit<PropsOf<typeof Choice>, "does"> & { readonly set: Setter<typeof Choice.props> }) {
  const told = setting("does")
  const set = told.set
  const [held, setHeld] = useHeld(value)
  return (
    <FieldRow name={told.word}>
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

export const DrawnChoice = drawn(Choice, ({ props, set }) => <Chosen {...props} set={set} />)

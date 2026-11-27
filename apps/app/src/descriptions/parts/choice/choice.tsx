import { Choice } from "../../../../../../packages/kit/src/parts/choice/choice"
import { Segmented } from "../../../kit/segmented"
import { drawn, type PropsOf, type Setting } from "../drawing"
import { FieldRow, useHeld } from "../fields"

function Chosen({ name, value, options, does, set: setting }: PropsOf<typeof Choice> & { readonly set: Setting }) {
  const set = setting(does)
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

export const DrawnChoice = drawn(Choice, ({ props, set }) => <Chosen {...props} set={set} />)

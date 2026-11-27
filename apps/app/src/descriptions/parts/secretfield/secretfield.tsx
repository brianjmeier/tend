import { useState } from "react"
import { SecretField } from "../../../../../../packages/kit/src/parts/secretfield/secretfield"
import { Press } from "../../../kit/primitives"
import { SecretEntry } from "../../../kit/secret-entry"
import { drawn, type PropsOf, type Setter } from "../drawing"
import { FieldRow, useHeld } from "../fields"

function Hidden({ name, kept, set: setting }: Omit<PropsOf<typeof SecretField>, "does"> & { readonly set: Setter<typeof SecretField.props> }) {
  const told = setting("does")
  const set = told.set
  const [isKept, setKept] = useHeld(kept)
  const [typing, setTyping] = useState(false)
  if (typing)
    return (
      <FieldRow name={told.word}>
        <SecretEntry
          label={name}
          onSave={async (words) => {
            set(words)
            setKept(true)
            setTyping(false)
          }}
          onCancel={() => setTyping(false)}
        />
      </FieldRow>
    )
  return (
    <FieldRow name={told.word}>
      <span className="text-ui text-muted">{isKept ? "One is kept" : "None kept"}</span>
      <Press kind="quiet" icon={isKept ? "pencil" : "plus"} onClick={() => setTyping(true)}>
        {isKept ? "Replace" : "Add"}
      </Press>
    </FieldRow>
  )
}

export const DrawnSecretField = drawn(SecretField, ({ props, set }) => <Hidden {...props} set={set} />)

import { useState } from "react"
import type { z } from "zod/v4"

import { SecretField } from "../../../../../../packages/kit/src/parts/secretfield/secretfield"
import { Press } from "../../../kit/primitives"
import { SecretEntry } from "../../../kit/secret-entry"
import { drawn } from "../drawing"
import { FieldRow, useHeld, useSet } from "../fields"

function Hidden({ name, kept, does }: z.infer<typeof SecretField.props>) {
  const set = useSet(name, does)
  const [isKept, setKept] = useHeld(kept)
  const [typing, setTyping] = useState(false)
  if (typing)
    return (
      <FieldRow name={name}>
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
    <FieldRow name={name}>
      <span className="text-ui text-muted">{isKept ? "One is kept" : "None kept"}</span>
      <Press kind="quiet" icon={isKept ? "pencil" : "plus"} onClick={() => setTyping(true)}>
        {isKept ? "Replace" : "Add"}
      </Press>
    </FieldRow>
  )
}

export const DrawnSecretField = drawn(SecretField, ({ props }) => <Hidden {...props} />)

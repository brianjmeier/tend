import { useState } from "react"
import { SecretField } from "../../../../../../packages/kit/src/parts/secretfield/secretfield"
import { SecretEntry } from "../../../kit/secret-entry"
import { drawn } from "../drawing"
import { FieldRow, useSent } from "../fields"
import { PressButton } from "../press/press"

export const DrawnSecretField = drawn(SecretField, ({ props, set }) => {
  const told = set("does")
  const [isKept, setKept] = useSent(told.from, props.kept)
  const [typingOver, setTypingOver] = useState<boolean | null>(null)
  const close = (): void => setTypingOver(null)
  if (typingOver === props.kept)
    return (
      <FieldRow told={told}>
        <SecretEntry
          label={props.name}
          onSave={async (words) => {
            told.set(words)
            setKept(true)
            close()
          }}
          onCancel={close}
        />
      </FieldRow>
    )
  return (
    <FieldRow told={told}>
      <span className="text-ui text-muted">{isKept ? "One is kept" : "None kept"}</span>
      <PressButton look="ghost" glyph={isKept ? "pencil" : "plus"} word={isKept ? "Replace" : "Add"} onPress={() => setTypingOver(props.kept)} />
    </FieldRow>
  )
})

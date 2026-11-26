import { useState } from "react"
import type { z } from "zod/v4"

import { SecretField } from "../../../../../../packages/kit/src/parts/secretfield/secretfield"
import { cx } from "../../../kit/icons"
import { Press } from "../../../kit/primitives"
import { drawn } from "../drawing"
import { BOX, FieldRow, useHeld, useSet } from "../fields"

function Hidden({ name, kept, does }: z.infer<typeof SecretField.props>) {
  const set = useSet(name, does)
  const [isKept, setKept] = useHeld(kept)
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState("")
  const close = (): void => {
    setDraft("")
    setTyping(false)
  }
  const save = (): void => {
    if (draft.trim() === "") return
    set(draft.trim())
    setKept(true)
    close()
  }
  if (typing)
    return (
      <FieldRow name={name}>
        <input
          type="password"
          aria-label={`New ${name}`}
          autoComplete="off"
          autoFocus
          placeholder="Paste…"
          value={draft}
          className={cx(BOX, "font-mono text-fact placeholder:font-sans placeholder:text-ui placeholder:text-faint")}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) save()
            if (event.key === "Escape") close()
          }}
        />
        <Press kind="primary" icon="check" onClick={save}>
          Save
        </Press>
        <Press kind="ghost" icon="x" onClick={close}>
          Cancel
        </Press>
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

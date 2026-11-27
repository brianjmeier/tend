import { useState, type KeyboardEvent } from "react"
import { KeyField } from "../../../../../../packages/kit/src/parts/keyfield/keyfield"
import { Icon } from "../../../kit/icons"
import { Kbd } from "../../../kit/primitives"
import { drawn, type PropsOf, type Setting } from "../drawing"
import { pressLook } from "../press/press"
import { FieldRow, useHeld } from "../fields"

const ALONE = ["Meta", "Control", "Alt", "Shift", "Tab"]

const MARKS = [
  ["metaKey", "⌘"],
  ["ctrlKey", "⌃"],
  ["altKey", "⌥"],
  ["shiftKey", "⇧"],
] as const

const NAMED: Readonly<Record<string, string>> = { Escape: "Esc", " ": "Space", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" }

const keysOf = (event: KeyboardEvent): string | null => {
  if (ALONE.includes(event.key)) return null
  const held = MARKS.filter(([mark]) => event[mark]).map(([, sign]) => sign).join("")
  const key = NAMED[event.key] ?? (event.key.length === 1 ? event.key.toUpperCase() : event.key)
  return `${held}${key}`
}

function Keyed({ name, keys, does, set: setting }: PropsOf<typeof KeyField> & { readonly set: Setting }) {
  const set = setting(does)
  const [held, setHeld] = useHeld(keys)
  const [listening, setListening] = useState(false)
  if (listening)
    return (
      <FieldRow name={name}>
        <button
          type="button"
          autoFocus
          aria-label={`Press the keys for ${name}`}
          className={pressLook("primary")}
          onBlur={() => setListening(false)}
          onKeyDown={(event) => {
            const next = keysOf(event)
            if (next === null) return
            event.preventDefault()
            setListening(false)
            setHeld(next)
            set(next)
          }}
        >
          <Icon name="keyboard" size={14} />
          Press the keys…
        </button>
      </FieldRow>
    )
  return (
    <FieldRow name={name}>
      <Kbd>{held}</Kbd>
      <button type="button" aria-label={`Change ${name}`} className={pressLook("ghost")} onClick={() => setListening(true)}>
        <Icon name="keyboard" size={14} />
        Change
      </button>
    </FieldRow>
  )
}

export const DrawnKeyField = drawn(KeyField, ({ props, set }) => <Keyed {...props} set={set} />)

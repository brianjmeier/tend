import { NumberField as BaseNumberField } from "@base-ui/react/number-field"
import { useState } from "react"

import { cx, Icon } from "./icons"
import { BOX_FOCUS_RING, NAV_GLYPH } from "./primitives"
import { Tip } from "./tip"
import { glyphPressClass } from "./glyph-press"

export type NumberFieldProps = {
  readonly label: string
  readonly value: number
  readonly least: number
  readonly most: number
  readonly digits: number
  readonly unit: string | null
  readonly onCommit: (value: number) => void
}

export function NumberField({ label, value, least, most, digits, unit, onCommit }: NumberFieldProps) {
  const [draft, setDraft] = useState<number | null>(null)
  const committed = (next: number | null): void => {
    setDraft(null)
    if (next !== null && next !== value) onCommit(next)
  }
  return (
    <BaseNumberField.Root value={draft ?? value} min={least} max={most} step={1} onValueChange={setDraft} onValueCommitted={committed} className="inline-flex items-center gap-1">
      <BaseNumberField.Group className={cx("inline-flex h-7 touch:min-h-11 items-center rounded-press border border-line-strong bg-card px-1", BOX_FOCUS_RING)}>
        <Tip keys={null} text={`Less: ${label}`}>
          <BaseNumberField.Decrement aria-label={`Less: ${label}`} className={glyphPressClass("row")}>
            <Icon name="minus" size={NAV_GLYPH} />
          </BaseNumberField.Decrement>
        </Tip>
        <BaseNumberField.Input aria-label={label} size={Math.max(2, digits)} className={cx("w-auto touch:min-h-11 border-0 bg-transparent px-1 text-center font-mono text-ui text-ink outline-none")} />
        <Tip keys={null} text={`More: ${label}`}>
          <BaseNumberField.Increment aria-label={`More: ${label}`} className={glyphPressClass("row")}>
            <Icon name="plus" size={NAV_GLYPH} />
          </BaseNumberField.Increment>
        </Tip>
      </BaseNumberField.Group>
      {unit === null ? null : <span className="text-meta text-muted">{unit}</span>}
    </BaseNumberField.Root>
  )
}

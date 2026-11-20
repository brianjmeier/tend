import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"

import { cx } from "./icons"
import { FOCUS_RING } from "./primitives"

export type SegmentedOption<T extends string> = { readonly value: T; readonly label: string }

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  readonly label: string
  readonly value: T
  readonly options: readonly SegmentedOption<T>[]
  readonly onChange: (value: T) => void
}) {
  return (
    <RadioGroup value={value} onValueChange={(next) => onChange(next as T)} aria-label={label} data-segmented="" className="inline-flex items-center gap-1">
      {options.map((option) => (
        <Radio.Root
          key={option.value}
          value={option.value}
          className={cx(
            "inline-flex cursor-pointer items-center whitespace-nowrap border-0 font-medium",
            "h-6 rounded-press px-2 text-ui",
            "bg-transparent text-muted hover:bg-hover data-checked:bg-selected data-checked:text-ink",
            FOCUS_RING,
          )}
        >
          {option.label}
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}

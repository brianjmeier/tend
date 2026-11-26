import { useTriggerAction } from "@openuidev/react-lang"
import { useState, type ReactNode } from "react"
import type { z } from "zod/v4"

import type { Do } from "../../../../../packages/kit/src/do"
import type { Value } from "../description"
import { cx } from "../../kit/icons"
import { FOCUS_RING } from "../../kit/primitives"

type Does = z.infer<typeof Do.ref>

type Step = { readonly params: Readonly<Record<string, unknown>> }

export const BOX = cx("h-7 w-[220px] min-w-0 max-w-full rounded-press border border-line-strong bg-card px-2 font-sans text-ui text-ink outline-none", FOCUS_RING)

export const useSet = (name: string, does: Does): ((value: Value) => void) => {
  const trigger = useTriggerAction()
  return (value) => {
    const steps = (does as unknown as { readonly steps: readonly Step[] }).steps.map((step) => ({ ...step, params: { ...step.params, value } }))
    void trigger(name, undefined, { steps } as unknown as Does)
  }
}

export const useHeld = <V extends Value>(given: V): readonly [V, (next: V) => void] => {
  const [held, setHeld] = useState(given)
  const [was, setWas] = useState(given)
  const same = JSON.stringify(was) === JSON.stringify(given)
  if (!same) {
    setWas(given)
    setHeld(given)
  }
  return [same ? held : given, setHeld]
}

export function FieldRow({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  return (
    <div data-field="" className="@container/field min-w-0 border-b border-line py-2.5 last:border-b-0">
      <div className="flex min-w-0 flex-col items-start gap-1.5 @min-[420px]/field:flex-row @min-[420px]/field:items-center @min-[420px]/field:justify-between @min-[420px]/field:gap-5">
        <span className="min-w-0 break-words text-ui font-semibold text-ink">{name}</span>
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 @min-[420px]/field:justify-end">{children}</div>
      </div>
    </div>
  )
}

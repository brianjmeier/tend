import { useState, type ReactNode } from "react"

import type { Value } from "../../../../../packages/kit/src/index"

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

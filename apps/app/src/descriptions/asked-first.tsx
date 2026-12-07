import { useEffect, useRef, useState, type ReactNode } from "react"

import { Press } from "../kit/primitives"
import type { AskedChange, AsksFirst } from "../settings/readers"
import { Hides } from "./parts/overlay/covering"
import { Cover } from "./place"

export type CriticalPresses = "asks first" | "writes at once"

type Pending = { readonly change: AskedChange; readonly why: string; readonly settle: (go: boolean) => void }

const OWN_HIDING = { hidden: false, hide: () => {} }

const titleOf = (change: AskedChange): string => (change.to === null ? `Change ${change.label} in ${change.where}?` : `Change ${change.label} in ${change.where} to ${change.to}?`)

const sentence = (why: string): string => `${why.charAt(0).toUpperCase()}${why.slice(1)}.`

function Asking({ change, why, onAnswer }: { readonly change: AskedChange; readonly why: string; readonly onAnswer: (go: boolean) => void }) {
  const title = titleOf(change)
  return (
    <Hides.Provider value={OWN_HIDING}>
      <Cover name={title} role="alertdialog" into="[role=alertdialog]" surface="m-auto w-full max-w-[420px] gap-1.5 p-5" onClose={() => onAnswer(false)}>
        <h2 className="m-0 text-page-heading font-semibold text-ink">{title}</h2>
        <p className="m-0 text-ui text-muted">
          {sentence(why)}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Press kind="primary" icon="check" onClick={() => onAnswer(true)}>
            Change
          </Press>
          <Press kind="quiet" icon="x" onClick={() => onAnswer(false)}>
            Cancel
          </Press>
        </div>
      </Cover>
    </Hides.Provider>
  )
}

export const useAskedFirst = (critical: CriticalPresses): { readonly asks: AsksFirst; readonly asking: ReactNode } => {
  const rule = useRef(critical)
  rule.current = critical
  const held = useRef<Pending | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const answered = (go: boolean): void => {
    const was = held.current
    held.current = null
    setPending(null)
    was?.settle(go)
  }
  const [asks] = useState(() => {
    const made: AsksFirst = async (changeOf) => {
      if (rule.current === "writes at once") return true
      const change = await changeOf()
      const why = change.why
      if (why === null) return true
      return new Promise<boolean>((settle) => {
        held.current?.settle(false)
        const next = { change, why, settle }
        held.current = next
        setPending(next)
      })
    }
    return made
  })
  useEffect(() => () => held.current?.settle(false), [])
  return { asks, asking: pending === null ? null : <Asking change={pending.change} why={pending.why} onAnswer={answered} /> }
}

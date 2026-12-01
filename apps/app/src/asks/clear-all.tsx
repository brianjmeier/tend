import { useState, type ReactNode } from "react"

import type { Act, ClearAll } from "../../../../packages/view/src/index"
import { Confirm } from "../kit/confirm"
import { Press } from "../kit/primitives"

export type ClearSaid = "press" | "named"

export type ClearingAll = { readonly ask: () => void; readonly confirm: ReactNode }

export const useClearAll = (all: ClearAll | null, said: ClearSaid, onAct: (act: Act) => Promise<void> | void): ClearingAll => {
  const [asking, setAsking] = useState(false)
  const clear = (sure: ClearAll) => {
    setAsking(false)
    void Promise.allSettled(sure.acts.map((act) => Promise.resolve(onAct(act))))
  }
  const confirm =
    all === null || !asking ? null : (
      <Confirm title={all.title} verb={all[said]} icon="close_all" press="primary" onConfirm={() => clear(all)} onCancel={() => setAsking(false)}>
        {all.body}
      </Confirm>
    )
  return { ask: () => setAsking(true), confirm }
}

function ClearTogetherPress({ all, said, onAct }: { readonly all: ClearAll; readonly said: ClearSaid; readonly onAct: (act: Act) => Promise<void> | void }) {
  const clearing = useClearAll(all, said, onAct)
  return (
    <>
      <Press kind="quiet" icon="close_all" onClick={clearing.ask}>
        {all[said]}
      </Press>
      {clearing.confirm}
    </>
  )
}

export function ClearTogether({ alls, said, onAct }: { readonly alls: readonly ClearAll[]; readonly said: ClearSaid; readonly onAct: (act: Act) => Promise<void> | void }) {
  if (alls.length === 0) return null
  return (
    <div data-clear-together="" className="flex flex-wrap justify-end gap-1.5">
      {alls.map((all) => (
        <ClearTogetherPress key={all.named} all={all} said={said} onAct={onAct} />
      ))}
    </div>
  )
}

import { useState, type ReactNode } from "react"

import type { Act, ClearAll } from "../../../../packages/view/src/index"
import { Confirm } from "../kit/confirm"

export const CLEARED_WORDS = "They close without an answer: a call Safety refused stays refused, and a Tendy is told when you clear its own question."

export const clearAllWord = (all: ClearAll): string => `Clear all ${all.count}`

export type ClearingAll = { readonly ask: () => void; readonly confirm: ReactNode }

export const useClearAll = (all: ClearAll | null, onAct: (act: Act) => Promise<void> | void): ClearingAll => {
  const [asking, setAsking] = useState(false)
  const clear = (sure: ClearAll) => {
    setAsking(false)
    void Promise.allSettled(sure.acts.map((act) => Promise.resolve(onAct(act))))
  }
  const confirm =
    all === null || !asking ? null : (
      <Confirm title={`Clear these ${all.count} questions?`} verb={clearAllWord(all)} icon="close_all" press="primary" onConfirm={() => clear(all)} onCancel={() => setAsking(false)}>
        {CLEARED_WORDS}
      </Confirm>
    )
  return { ask: () => setAsking(true), confirm }
}

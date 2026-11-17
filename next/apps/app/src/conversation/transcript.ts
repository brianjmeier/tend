import { useCallback, useEffect, useRef, useState } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { Row, TendyId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { outcomeOf } from "../outcome"

export type Every = (ms: number, act: () => void) => () => void

export type Transcript =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly rows: readonly Row[] }
  | { readonly kind: "refused"; readonly why: string }

export type Following = { readonly transcript: Transcript; readonly again: () => void }

export const WORKING_EVERY_MS = 1_000

const workingIn = (data: Data, tendy: TendyId | null): boolean => data.tendies.some((one) => one.id === tendy && one.state.kind === "working")

export const useTranscript = (client: Client, tendy: TendyId | null, data: Data, every: Every): Following => {
  const [transcript, setTranscript] = useState<Transcript>({ kind: "reading" })
  const asked = useRef<TendyId | null>(tendy)
  asked.current = tendy

  const again = useCallback(() => {
    if (tendy === null) return
    void client.call("tendies.transcript", { tendy, at: null }).then((called) => {
      if (asked.current !== tendy) return
      const outcome = outcomeOf(called)
      setTranscript(outcome.kind === "answer" ? { kind: "read", rows: outcome.answer.rows } : { kind: "refused", why: outcome.why })
    })
  }, [client, tendy])

  useEffect(() => setTranscript({ kind: "reading" }), [tendy])

  useEffect(again, [again, data])

  const working = workingIn(data, tendy)
  useEffect(() => (working ? every(WORKING_EVERY_MS, again) : undefined), [working, every, again])

  return { transcript, again }
}

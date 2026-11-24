import { useCallback, useEffect, useRef, useState } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { TendyHosting, TendyId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { outcomeOf } from "../outcome"

export type Hosting = { readonly kind: "unasked" } | { readonly kind: "reading" } | { readonly kind: "read"; readonly hosting: TendyHosting } | { readonly kind: "refused" }

export type Hosted = { readonly hosting: Hosting; readonly again: () => void }

export const useHosting = (client: Client, tendy: TendyId, data: Data, reads: boolean): Hosted => {
  const [hosting, setHosting] = useState<Hosting>({ kind: reads ? "reading" : "unasked" })
  const asked = useRef<TendyId>(tendy)
  asked.current = tendy

  const again = useCallback(() => {
    if (!reads) return
    void client.call("tendies.hosting", { tendy }).then((called) => {
      if (asked.current !== tendy) return
      const outcome = outcomeOf(called)
      setHosting(outcome.kind === "answer" ? { kind: "read", hosting: outcome.answer } : { kind: "refused" })
    })
  }, [client, tendy, reads])

  useEffect(() => setHosting({ kind: reads ? "reading" : "unasked" }), [tendy, reads])

  useEffect(again, [again, data])

  return { hosting, again }
}

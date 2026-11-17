import { useCallback, useEffect, useRef, useState } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { TendyHosting, TendyId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { outcomeOf } from "../outcome"

export type Hosting = { readonly kind: "reading" } | { readonly kind: "read"; readonly hosting: TendyHosting } | { readonly kind: "refused" }

export type Hosted = { readonly hosting: Hosting; readonly again: () => void }

export const useHosting = (client: Client, tendy: TendyId, data: Data): Hosted => {
  const [hosting, setHosting] = useState<Hosting>({ kind: "reading" })
  const asked = useRef<TendyId>(tendy)
  asked.current = tendy

  const again = useCallback(() => {
    void client.call("tendies.hosting", { tendy }).then((called) => {
      if (asked.current !== tendy) return
      const outcome = outcomeOf(called)
      setHosting(outcome.kind === "answer" ? { kind: "read", hosting: outcome.answer } : { kind: "refused" })
    })
  }, [client, tendy])

  useEffect(() => setHosting({ kind: "reading" }), [tendy])

  useEffect(again, [again, data])

  return { hosting, again }
}

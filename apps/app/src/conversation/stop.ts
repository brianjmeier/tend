import { useEffect, useRef, useState } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { Returned, TendyId } from "../../../../packages/protocol/src/index"
import type { Stop } from "../composer/composer"
import { useTimers } from "../kit/timers"
import { outcomeOf } from "../outcome"

export const STOP_GRACE_MS = 5_000

type Pressing = { readonly kind: "none" } | { readonly kind: "asking" } | { readonly kind: "waiting" } | { readonly kind: "late" }

const STOP_OF: Readonly<Record<Pressing["kind"], Stop>> = {
  none: { kind: "none" },
  asking: { kind: "stopping" },
  waiting: { kind: "stopping" },
  late: { kind: "stillStopping" },
}

export type Stopper = { readonly stop: Stop; readonly press: () => void }

export const useStop = (client: Client, tendy: TendyId, working: boolean, onWithdrawn: (withdrawn: readonly Returned[]) => void, onRefused: (why: string) => void): Stopper => {
  const timers = useTimers()
  const [pressing, setPressing] = useState<Pressing>({ kind: "none" })
  const stillWorking = useRef(working)
  stillWorking.current = working

  useEffect(() => {
    if (!working) setPressing((now) => (now.kind === "asking" ? now : { kind: "none" }))
  }, [working])

  useEffect(() => {
    if (pressing.kind !== "waiting") return
    const late = timers.setTimeout(() => setPressing({ kind: "late" }), STOP_GRACE_MS)
    return () => timers.clearTimeout(late)
  }, [pressing.kind, timers])

  const press = () => {
    if (pressing.kind === "asking") return
    setPressing({ kind: "asking" })
    void client.call("tendies.stop", { tendy }).then((called) => {
      const outcome = outcomeOf(called)
      if (outcome.kind !== "answer") {
        setPressing({ kind: "none" })
        return onRefused(outcome.why)
      }
      const answer = outcome.answer
      if (answer.kind === "refused") {
        setPressing({ kind: "none" })
        return onRefused(answer.refusal.why)
      }
      if (answer.withdrawn.length > 0) onWithdrawn(answer.withdrawn)
      setPressing(answer.stopping && stillWorking.current ? { kind: "waiting" } : { kind: "none" })
    })
  }

  return { stop: STOP_OF[pressing.kind], press }
}

import { useEffect, useRef, useSyncExternalStore } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { Returned, TendyId } from "../../../../packages/protocol/src/index"
import { turnOpen } from "../../../../packages/view/src/asks"
import type { Data } from "../../../../packages/view/src/index"
import type { Stop } from "../composer/composer"
import { useTimers } from "../kit/timers"
import { outcomeOf } from "../outcome"

export const STOP_GRACE_MS = 5_000

export const waitsOnThePerson = (data: Data, tendy: TendyId): boolean => data.tendies.find((one) => one.id === tendy)?.state.kind === "waitingOnYou"

export type Pressing = "none" | "asking" | "waiting" | "late"

export const escStops = (stopTurns: boolean, data: Data, tendy: TendyId, pressing: Pressing): boolean => stopTurns && turnOpen(data, tendy) && !waitsOnThePerson(data, tendy) && pressing === "none"

const STOP_OF: Readonly<Record<Pressing, Stop>> = {
  none: { kind: "none" },
  asking: { kind: "stopping" },
  waiting: { kind: "stopping" },
  late: { kind: "stillStopping" },
}

export type Stopper = { readonly stop: Stop; readonly press: () => void }

export type Stops = { readonly now: (tendy: TendyId) => Pressing; readonly set: (tendy: TendyId, pressing: Pressing) => void; readonly watch: (changed: () => void) => () => void }

export const stopsOf = (): Stops => {
  const pressing = new Map<TendyId, Pressing>()
  const watchers = new Set<() => void>()
  const now = (tendy: TendyId): Pressing => pressing.get(tendy) ?? "none"
  return {
    now,
    set: (tendy, next) => {
      if (now(tendy) === next) return
      if (next === "none") pressing.delete(tendy)
      else pressing.set(tendy, next)
      watchers.forEach((changed) => changed())
    },
    watch: (changed) => {
      watchers.add(changed)
      return () => watchers.delete(changed)
    },
  }
}

export const useStop = (stops: Stops, client: Client, tendy: TendyId, working: boolean, onWithdrawn: (withdrawn: readonly Returned[]) => void, onRefused: (why: string) => void): Stopper => {
  const timers = useTimers()
  const pressing = useSyncExternalStore(stops.watch, () => stops.now(tendy))
  const stillWorking = useRef(working)
  stillWorking.current = working

  useEffect(() => {
    if (!working && stops.now(tendy) !== "asking") stops.set(tendy, "none")
  }, [working, stops, tendy])

  useEffect(() => {
    if (pressing !== "waiting") return
    const late = timers.setTimeout(() => stops.set(tendy, "late"), STOP_GRACE_MS)
    return () => timers.clearTimeout(late)
  }, [pressing, timers, stops, tendy])

  const press = () => {
    if (stops.now(tendy) !== "none") return
    stops.set(tendy, "asking")
    void client.call("tendies.stop", { tendy }).then((called) => {
      const outcome = outcomeOf(called)
      if (outcome.kind !== "answer") {
        stops.set(tendy, "none")
        return onRefused(outcome.why)
      }
      const answer = outcome.answer
      if (answer.kind === "refused") {
        stops.set(tendy, "none")
        return onRefused(answer.refusal.why)
      }
      if (answer.withdrawn.length > 0) onWithdrawn(answer.withdrawn)
      stops.set(tendy, answer.stopping && stillWorking.current ? "waiting" : "none")
    })
  }

  return { stop: STOP_OF[pressing], press }
}

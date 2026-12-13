import type { Served } from "../../../../packages/world/src/index"
import { HEALTH_PATH } from "../../../../packages/protocol/src/health"
import { healthFor, preSnoozeWire, PROVEN_ON, WIRE_0_1_76 } from "./wire-0-1-76"

export type PhoneWire = { served(path: string, served: Served): Served }

export const BEFORE_PUSH = "n6jqaehej3aug"

export const BEFORE_MEDIA = "enliaz2yywdp6"

const BEFORE_SNOOZES = ["cstacmnl6vuky", "5safrvgzu66na", "xpzxd3suzlxtm"] as const

export const PRIOR_MARKS = [...BEFORE_SNOOZES, BEFORE_PUSH, BEFORE_MEDIA] as const

export type PriorMark = (typeof PRIOR_MARKS)[number]

export const isPriorMark = (mark: string): mark is PriorMark => (PRIOR_MARKS as readonly string[]).includes(mark)

const priorOn = (mark: PriorMark): PhoneWire => {
  if (BEFORE_SNOOZES.some((earlier) => earlier === mark)) return preSnoozeWire(mark)
  const health = healthFor(mark)
  return { served: (path, served) => (path === HEALTH_PATH && served.status === 200 ? health(served) : served) }
}

export type PhoneWires = { prior(mark: PriorMark): PhoneWire; readonly asked: PhoneWire; readonly unasked: PhoneWire }

const THIS_WIRE: PhoneWire = { served: (_path, served) => served }

export const phoneWires = (current: string): PhoneWires => ({
  prior: (mark) => (current === PROVEN_ON ? priorOn(mark) : THIS_WIRE),
  asked: THIS_WIRE,
  unasked: current === PROVEN_ON ? WIRE_0_1_76 : THIS_WIRE,
})

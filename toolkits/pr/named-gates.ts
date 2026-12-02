import { stampOf } from "tend"

import type { NamedGate } from "./record"
import type { Names } from "./rules"

export const GATE_NAME_AT_MOST = 80

export const CHECK_AT_MOST = 200

export const gateWords = (gate: NamedGate): string => `${gate.name} (until its ${gate.check} check passes)`

export const gateInputRefusal = (name: string, check: string): string | null => {
  if (name === "" || [...name].length > GATE_NAME_AT_MOST) return `a gate takes a name of at most ${GATE_NAME_AT_MOST} characters`
  if (check === "" || [...check].length > CHECK_AT_MOST) return `a gate waits for a check named in at most ${CHECK_AT_MOST} characters`
  return null
}

export type GatesChanged = { readonly kind: "gates"; readonly gates: readonly NamedGate[] } | { readonly kind: "refused"; readonly why: string }

export const withGate = (gates: readonly NamedGate[], gate: NamedGate, person: boolean, number: number, names: Names): GatesChanged => {
  const standing = gates.find((held) => held.name === gate.name)
  if (standing !== undefined && !person && standing.by !== gate.by) {
    return { kind: "refused", why: `#${number}'s ${standing.name} gate was set by ${names(standing.by)}: only its setter replaces it, so set a gate under another name` }
  }
  return { kind: "gates", gates: [...gates.filter((held) => held.name !== gate.name), gate] }
}

export type Lifted = { readonly kind: "gates"; readonly gates: readonly NamedGate[] } | { readonly kind: "unknown"; readonly names: readonly string[] }

export const withoutGate = (gates: readonly NamedGate[], name: string): Lifted => {
  const rest = gates.filter((held) => held.name !== name)
  return rest.length === gates.length ? { kind: "unknown", names: gates.map((held) => held.name) } : { kind: "gates", gates: rest }
}

export const passedGates = (gates: readonly NamedGate[], passedChecks: readonly string[]): readonly NamedGate[] => gates.filter((gate) => passedChecks.includes(gate.check))

const sameGate = (one: NamedGate, other: NamedGate): boolean => one.name === other.name && one.check === other.check && one.by === other.by && one.at === other.at

export const withoutLifted = (now: readonly NamedGate[], lifted: readonly NamedGate[]): readonly NamedGate[] => now.filter((gate) => !lifted.some((one) => sameGate(one, gate)))

export const liftedFrom = (before: readonly NamedGate[], after: readonly NamedGate[]): readonly NamedGate[] => before.filter((gate) => !after.some((one) => sameGate(one, gate)))

export const gateRefusal = (number: number, gates: readonly NamedGate[]): string | null => {
  const first = gates[0]
  if (first === undefined) return null
  return `#${number} is gated by ${gateWords(first)}: it stays a draft with auto-merge off, and it does not merge, until then: it lifts by itself when that check passes at the head, and lifting it by hand is the person's`
}

export const liftedMail = (gate: NamedGate, number: number): string => `The ${gate.name} gate on #${number} lifted: its ${gate.check} check passed. Tend no longer keeps #${number} a draft for it.`

export const gatesView = (gates: readonly NamedGate[], names: Names) =>
  gates.map((gate) => ({ name: gate.name, until: `its ${gate.check} check passes at the head`, setBy: names(gate.by), at: stampOf(gate.at), releases: `its ${gate.check} check passing at the head, or the person lifting it by hand` }))

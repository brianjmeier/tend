import { decodeWith, machineFaultWords, type Decoder, type Hand, type Json, type MachineFault, type MachineReason, type Refusal } from "../../../../packages/protocol/src/index"
import { refusal } from "../../../../packages/tend/src/answers"
import type { Clock, MachineId } from "../../../../packages/world/src/index"
import type { Link } from "../link/index"

export type Sent<A> = { readonly kind: "answered"; readonly value: A } | { readonly kind: "refused"; readonly refusal: Refusal }

const reasonOf = (link: Link, why: string): MachineReason => {
  const state = link.state()
  if (state.kind === "signed-out") return { kind: "signedOut" }
  if (state.kind === "connected") return { kind: "refused", why }
  return { kind: "unreachable" }
}

export const endedRefusal = (name: string, machine: MachineId): Refusal => refusal("gone", `${name} has ended on ${machine}`)

const machineRefusal = (fault: MachineFault): Refusal => refusal({ kind: "machine", fault }, machineFaultWords(fault))

export const forwarded = async <A>(reached: Link | null, to: MachineId, name: string, input: Json, by: Hand, signal: AbortSignal, decoder: Decoder<A>, clock: Pick<Clock, "now">): Promise<Sent<A>> => {
  const began = clock.now()
  if (reached === null) return { kind: "refused", refusal: machineRefusal({ id: to, procedure: name, reason: { kind: "unreachable" }, waited: 0 }) }
  const sent = await reached.request(by, name, input, signal)
  if (sent.kind === "fault") return { kind: "refused", refusal: machineRefusal({ id: to, procedure: name, reason: reasonOf(reached, sent.fault.reason), waited: clock.now() - began }) }
  const read = decodeWith(decoder, sent.value)
  if (read.kind === "refused") return { kind: "refused", refusal: refusal("invalid", `${to} answered ${name} with something Home does not read: ${read.why}`) }
  return { kind: "answered", value: read.value }
}

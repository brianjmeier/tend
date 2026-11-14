import { at, empty, external, flag, fields, inner, json, list, tagged, text, unit, whole, words, expectRecord, struct, type At, type Codec, type Json } from "./decode"
import { AskId, CheckId, GardenId, RoleId, SessionId, TendyId } from "./ids"

declare const DONE: unique symbol

export type Done = Readonly<Record<string, Json>> & { readonly [DONE]: true }

export const done = (field: string, value: Json): Done => ({ [field]: value }) as Done

export const doneWith = (base: Done, field: string, value: Json): Done => ({ ...base, [field]: value }) as Done

export const doneCodec: Codec<Done> = {
  decode: (value, where, refuse) => {
    const record = expectRecord(value, where, refuse)
    if (Object.keys(record).length === 0) refuse(`${where}: a done answer must say what happened`)
    return json.decode(record, where, refuse) as Done
  },
  encode: (value) => value,
}

export type Hand =
  | { readonly kind: "person" }
  | { readonly kind: "session"; readonly session: SessionId }
  | { readonly kind: "tendy"; readonly tendy: TendyId }
  | { readonly kind: "tend" }
  | { readonly kind: "machine"; readonly machine: string }

export const hand = external<Hand>({
  person: unit,
  session: inner("session", SessionId),
  tendy: inner("tendy", TendyId),
  tend: unit,
  machine: inner("machine", text),
})

export type Waits =
  | { readonly kind: "ask"; readonly ask: AskId }
  | { readonly kind: "role" }
  | { readonly kind: "session" }
  | { readonly kind: "delivery" }
  | { readonly kind: "gate" }
  | { readonly kind: "automations" }
  | { readonly kind: "authored" }

export const waits = external<Waits>({
  ask: inner("ask", AskId),
  role: unit,
  session: unit,
  delivery: unit,
  gate: unit,
  automations: unit,
  authored: unit,
})

export type Condition = { readonly waitsFor: string; readonly on: Waits }

export const condition = struct<Condition>({ waitsFor: text, on: waits })

export type MachineReason =
  | { readonly kind: "signedOut" }
  | { readonly kind: "unreachable" }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "deadline" }

export const machineReason = tagged<MachineReason>("reason", {
  signedOut: empty,
  unreachable: empty,
  refused: struct({ why: text }),
  deadline: empty,
})

export type MachineFault = { readonly id: string; readonly procedure: string; readonly reason: MachineReason; readonly waited: number }

export const machineFault = struct<MachineFault>({ id: text, procedure: text, reason: machineReason, waited: whole })

export const machineFaultWords = ({ id, procedure, reason, waited }: MachineFault): string => {
  if (reason.kind === "signedOut") return `${id} is signed out, so ${procedure} did not reach it; sign in to ${id} again`
  if (reason.kind === "unreachable") return `the link to ${id} is down, so ${procedure} got no answer`
  if (reason.kind === "refused") return `${id} refused ${procedure}: ${reason.why}`
  return `${id} did not answer ${procedure} within ${Math.floor(waited / 1000)} s; it may have run`
}

export type RefusalKind =
  | { readonly kind: "unknown"; readonly closest: readonly string[] }
  | { readonly kind: "unreachable" }
  | { readonly kind: "gone" }
  | { readonly kind: "denied" }
  | { readonly kind: "invalid" }
  | { readonly kind: "machine"; readonly fault: MachineFault }

export const refusalKind = external<RefusalKind>({
  unknown: fields({ closest: list(text) }),
  unreachable: unit,
  gone: unit,
  denied: unit,
  invalid: unit,
  machine: inner("fault", machineFault),
})

export type Refusal = { readonly kind: RefusalKind; readonly why: string }

export const refusal = struct<Refusal>({ kind: refusalKind, why: text })

export type Answer =
  | { readonly kind: "done"; readonly done: Done }
  | { readonly kind: "queued"; readonly condition: Condition }
  | { readonly kind: "refused"; readonly refusal: Refusal }

export const answer = external<Answer>({
  done: inner("done", doneCodec),
  queued: inner("condition", condition),
  refused: inner("refusal", refusal),
})

const sharedStart = (name: string, other: string): number => {
  const longest = Math.min(name.length, other.length)
  const differs = [...Array(longest).keys()].find((index) => name[index] !== other[index])
  return differs === undefined ? longest : differs
}

export const closest = (name: string, live: Iterable<string>): string[] =>
  [...live]
    .map((other) => ({ other, shared: sharedStart(name, other) }))
    .sort((a, b) => b.shared - a.shared)
    .slice(0, 3)
    .map(({ other }) => other)

export type RefusedKind = "command" | "tool"

export type RefusalRecord = {
  readonly check: CheckId
  readonly session: SessionId
  readonly garden: GardenId
  readonly role: RoleId
  readonly kind: RefusedKind
  readonly subject: string
  readonly reason: string
  readonly at: At
  readonly dismissed: boolean
}

export const refusalRecord = struct<RefusalRecord>({
  check: CheckId,
  session: SessionId,
  garden: GardenId,
  role: RoleId,
  kind: words<RefusedKind>(["command", "tool"]),
  subject: text,
  reason: text,
  at,
  dismissed: flag,
})

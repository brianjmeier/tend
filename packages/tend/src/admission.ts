import { closest, type Json, type Refusal, type RoleId, type TendyId } from "../../protocol/src/index"
import { refusal } from "./answers"
import { toolkitOf, type CallName } from "./ids"
import {
  ambiguousTendy,
  getTendy,
  seenBy,
  tendiesNamed,
  tendyCaller,
  treeBelow,
  type Admission,
  type Admit,
  type Call,
  type Caller,
  type RoleBook,
  type Roster,
  type RosterEntry,
  type TendyRef,
  type ToolListing,
} from "./ports"

export type Reach = { readonly kind: "reached"; readonly entry: RosterEntry } | { readonly kind: "refused"; readonly refusal: Refusal }

const notOnRoster = (tendy: TendyId, roster: Roster): Refusal =>
  refusal({ kind: "unknown", closest: closest(tendy, roster.entries.map((entry) => entry.id)) }, `no Tendy ${tendy} is on the roster`)

const picked = (roles: RoleBook, role: RoleId): readonly CallName[] => roles.role(role)?.tools ?? []

const refusedWith = (why: Refusal): { readonly kind: "refused"; readonly refusal: Refusal } => ({ kind: "refused", refusal: why })

const admitted = (caller: Caller): Admission => ({ kind: "admitted", admitted: { caller } })

const byRole = (caller: Caller, role: RoleId, call: CallName, roles: RoleBook): Admission =>
  picked(roles, role).includes(call) ? admitted(caller) : refusedWith(refusal("denied", `${role} does not pick ${call}`))

export const admit = (call: Call, roster: Roster, roles: RoleBook): Admission => {
  const claimed = call.caller
  if (claimed.kind === "toolkit" || claimed.kind === "person") return admitted(claimed)
  if (claimed.kind === "supervisor") return toolkitOf(call.call) === claimed.toolkit ? admitted(claimed) : refusedWith(refusal("denied", `a supervisor of ${claimed.toolkit} calls only ${claimed.toolkit}'s own tools, and ${call.call} is not one`))
  const entry = getTendy(roster, claimed.who.tendy)
  if (entry === null) return refusedWith(notOnRoster(claimed.who.tendy, roster))
  return byRole(tendyCaller(entry), entry.role, call.call, roles)
}

export const listing = (caller: TendyId, roster: Roster, roles: RoleBook): ToolListing => {
  const entry = getTendy(roster, caller)
  const calls = entry === null ? [] : picked(roles, entry.role)
  return {
    tools: calls.flatMap((call) => {
      const input = roles.input(call)
      return input === null ? [] : [{ call, input }]
    }),
  }
}

export const reachTendy = (caller: TendyId, target: TendyRef, roster: Roster): Reach => {
  const own = getTendy(roster, caller)
  if (own === null) return refusedWith(notOnRoster(caller, roster))
  const reachable: Roster = { entries: [own, ...treeBelow(roster, caller).filter((entry) => entry.helping === null)] }
  const found = tendiesNamed(target, reachable.entries).flatMap((id) => reachable.entries.filter((entry) => entry.id === id))
  if (found.length === 1) return { kind: "reached", entry: found[0]! }
  const ambiguous = ambiguousTendy(reachable, target)
  if (ambiguous !== null) return refusedWith(refusal("invalid", ambiguous))
  if (tendiesNamed(target, seenBy(roster, { kind: "tendy", tendy: caller }).entries).length > 0) {
    return refusedWith(refusal("denied", `${target} is neither ${caller} nor a Tendy below it`))
  }
  return refusedWith(refusal({ kind: "unknown", closest: closest(target, reachable.entries.map((entry) => entry.name)) }, `no Tendy is called ${target}`))
}

export const admission = (roster: () => Roster, roles: () => RoleBook): Admit => ({
  admit: (call) => admit(call, roster(), roles()),
})

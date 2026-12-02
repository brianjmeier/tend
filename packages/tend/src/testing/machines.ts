import type { Answer, MachineEntry, MachineReach } from "../../../protocol/src/index"
import { done, refused } from "../answers"
import { reachWords } from "../machines"

export type Linked = { readonly kind: "answers"; readonly held: readonly string[] } | { readonly kind: "silent"; readonly reach: MachineReach }

export const linkedEntries = (here: string, links: ReadonlyMap<string, Linked>): readonly MachineEntry[] => [
  { kind: "here", machine: here },
  ...[...links].map(([machine, linked]): MachineEntry => (linked.kind === "answers" ? { kind: "connected", machine } : { kind: "notConnected", machine, lastConnected: null, reach: linked.reach, redials: true })),
]

export const linkedHeld = (links: ReadonlyMap<string, Linked>, machine: string, chosen: readonly string[]): Answer => {
  const linked = links.get(machine)
  if (linked === undefined) return refused("unreachable", `${machine} is not a machine the person linked`)
  return linked.kind === "answers" ? done("held", [...linked.held, ...chosen]) : refused("unreachable", reachWords(linked.reach))
}

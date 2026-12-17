import type { Answer, MachineEntry, MachineReach } from "../../../protocol/src/index"
import { done, refused } from "../answers"
import { reachWords } from "../machines"

// lacks names the calls a linked machine on an older Tend does not know, so it answers them as unknown tools.
export type Linked = { readonly kind: "answers"; readonly held: readonly string[]; readonly lacks?: readonly string[] } | { readonly kind: "silent"; readonly reach: MachineReach }

export const linkedEntries = (here: string, links: ReadonlyMap<string, Linked>): readonly MachineEntry[] => [
  { kind: "here", machine: here, newHome: { kind: "offered" }, unreached: null },
  ...[...links].map(([machine, linked]): MachineEntry => (linked.kind === "answers" ? { kind: "connected", machine } : { kind: "notConnected", machine, lastConnected: null, reach: linked.reach, redials: true })),
]

export const linkedHeld = (links: ReadonlyMap<string, Linked>, machine: string, chosen: readonly string[]): readonly string[] | string => {
  const linked = links.get(machine)
  if (linked === undefined) return `${machine} is not a machine the person linked`
  return linked.kind === "answers" ? [...linked.held, ...chosen] : reachWords(linked.reach)
}

export const heldAnswer = (held: readonly string[] | string): Answer => (typeof held === "string" ? refused("unreachable", held) : done("held", held))

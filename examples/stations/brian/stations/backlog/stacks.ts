// stacks.ts — the writes held for Brian, stacked per ticket (DAY-03 ruling 2, 2026-10-01): a session that holds a write, or an agent of the refinement prep, adds one; several wait on a ticket at once, each by its own id, until Brian posts or discards it. The spec lane's own held spec stays the lane's draft (memory.ts). Kept in memory and saved through `save` after each change. Imports memory (types).

import type { LaneName, Write } from "./memory"

/** A held write waiting on a ticket: its stack id, the write, the one-sentence why, and the lane whose session proposed it, when one did. */
export type Stacked = Write & { stackId: string; why: string; by?: LaneName }
export type StackInput = Write & { why: string; by?: LaneName }

const NONE: readonly Stacked[] = []

export type Stacks = {
  all: () => ReadonlyMap<string, readonly Stacked[]>
  of: (ticket: string) => readonly Stacked[]
  add: (ticket: string, write: StackInput) => Promise<Stacked>
  /** The proposal taken off its ticket; none when it is not there. */
  take: (ticket: string, id: string) => Promise<Stacked | undefined>
}

export type StacksSave = (stacks: Readonly<Record<string, readonly Stacked[]>>) => Promise<void>

const isStacked = (value: unknown): value is Stacked => typeof value === "object" && value !== null && typeof (value as Stacked).stackId === "string" && typeof (value as Stacked).kind === "string"

/** The stacks a saved file holds; anything that is not one reads as none. */
export const decodeStacks = (value: unknown): Record<string, Stacked[]> =>
  typeof value !== "object" || value === null ? {} : Object.fromEntries(Object.entries(value).map(([ticket, list]) => [ticket, Array.isArray(list) ? list.filter(isStacked) : []]).filter(([, list]) => list.length > 0))

export const stacksOf = (initial: Readonly<Record<string, readonly Stacked[]>> = {}, save: StacksSave = async () => {}, now: () => number = Date.now): Stacks => {
  const held = new Map<string, readonly Stacked[]>(Object.entries(initial))
  let made = 0
  const saved = () => save(Object.fromEntries(held))
  return {
    all: () => held,
    of: (ticket) => held.get(ticket) ?? NONE,
    add: async (ticket, write) => {
      made += 1
      const stacked: Stacked = { ...write, stackId: `p${now().toString(36)}${made}` }
      held.set(ticket, [...(held.get(ticket) ?? NONE), stacked])
      await saved()
      return stacked
    },
    take: async (ticket, id) => {
      const list = held.get(ticket) ?? NONE
      const taken = list.find((each) => each.stackId === id)
      if (taken === undefined) return undefined
      const left = list.filter((each) => each.stackId !== id)
      if (left.length === 0) held.delete(ticket)
      else held.set(ticket, left)
      await saved()
      return taken
    },
  }
}

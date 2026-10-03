
import type { LaneName, Write } from "./memory"

export type Stacked = Write & { stackId: string; why: string; by?: LaneName }
export type StackInput = Write & { why: string; by?: LaneName }

const NONE: readonly Stacked[] = []

export type Stacks = {
  all: () => ReadonlyMap<string, readonly Stacked[]>
  of: (ticket: string) => readonly Stacked[]
  add: (ticket: string, write: StackInput) => Promise<Stacked>
  take: (ticket: string, id: string) => Promise<Stacked | undefined>
}

export type StacksSave = (stacks: Readonly<Record<string, readonly Stacked[]>>) => Promise<void>

const isStacked = (value: unknown): value is Stacked => typeof value === "object" && value !== null && typeof (value as Stacked).stackId === "string" && typeof (value as Stacked).kind === "string"

export const decodeStacks = (value: unknown): Record<string, Stacked[]> =>
  typeof value !== "object" || value === null ? {} : Object.fromEntries(Object.entries(value).map(([ticket, list]) => [ticket, Array.isArray(list) ? list.filter(isStacked) : []]).filter(([, list]) => list.length > 0))

export const stacksOf = (initial: Readonly<Record<string, readonly Stacked[]>>, save: StacksSave, now: () => number): Stacks => {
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

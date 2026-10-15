import { isRecord } from "./lib/decode"

export type BuildSetter = "person" | "agent" | "filing"
export type Build = { ticket: string; since: number; by: BuildSetter }

export type Builds = {
  has: (ticket: string) => boolean
  all: () => readonly Build[]
  add: (ticket: string, by: BuildSetter) => Promise<void>
  remove: (tickets: readonly string[]) => Promise<void>
}

type BuildsSave = (builds: readonly Build[]) => Promise<void>

const SETTERS: readonly unknown[] = ["person", "agent", "filing"] satisfies BuildSetter[]
const isSetter = (value: unknown): value is BuildSetter => SETTERS.includes(value)

const buildOf = (value: unknown): Build[] => {
  if (!isRecord(value) || typeof value.ticket !== "string" || value.ticket === "") return []
  return [{ ticket: value.ticket, since: Number.isFinite(value.since) ? Number(value.since) : 0, by: isSetter(value.by) ? value.by : "filing" }]
}

export const decodeBuilds = (value: unknown): Build[] => (Array.isArray(value) ? value.flatMap(buildOf) : [])

export const buildsOf = (initial: readonly Build[], save: BuildsSave, now: () => number): Builds => {
  const held = new Map(initial.map((build) => [build.ticket, build]))
  const saved = () => save([...held.values()])
  return {
    has: (ticket) => held.has(ticket),
    all: () => [...held.values()],
    add: async (ticket, by) => {
      if (held.has(ticket)) return
      held.set(ticket, { ticket, since: now(), by })
      await saved()
    },
    remove: async (tickets) => {
      const removed = tickets.filter((ticket) => held.delete(ticket))
      if (removed.length === 0) return
      await saved()
    },
  }
}

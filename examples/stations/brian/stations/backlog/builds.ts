import { isRecord } from "./lib/decode"

export type Build = { ticket: string; since: number }

export type Builds = {
  has: (ticket: string) => boolean
  all: () => readonly Build[]
  add: (ticket: string) => Promise<void>
  remove: (tickets: readonly string[]) => Promise<void>
}

type BuildsSave = (builds: readonly Build[]) => Promise<void>

const isBuild = (value: unknown): value is Build =>
  isRecord(value) && typeof value.ticket === "string" && value.ticket !== "" && Number.isFinite(value.since)

export const decodeBuilds = (value: unknown): Build[] => (Array.isArray(value) ? value.filter(isBuild) : [])

export const buildsOf = (initial: readonly Build[], save: BuildsSave, now: () => number): Builds => {
  const held = new Map(initial.map((build) => [build.ticket, build]))
  const saved = () => save([...held.values()])
  return {
    has: (ticket) => held.has(ticket),
    all: () => [...held.values()],
    add: async (ticket) => {
      if (held.has(ticket)) return
      held.set(ticket, { ticket, since: now() })
      await saved()
    },
    remove: async (tickets) => {
      const removed = tickets.filter((ticket) => held.delete(ticket))
      if (removed.length === 0) return
      await saved()
    },
  }
}

export type Build = { ticket: string; since: number }

export type Builds = {
  has: (ticket: string) => boolean
  all: () => readonly Build[]
  add: (ticket: string) => Promise<void>
  remove: (ticket: string) => Promise<void>
}

type BuildsSave = (builds: readonly Build[]) => Promise<void>

const isBuild = (value: unknown): value is Build =>
  typeof value === "object" && value !== null && typeof (value as Build).ticket === "string" && (value as Build).ticket !== "" && Number.isFinite((value as Build).since)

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
    remove: async (ticket) => {
      if (!held.delete(ticket)) return
      await saved()
    },
  }
}

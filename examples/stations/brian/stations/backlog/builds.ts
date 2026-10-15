
export type Builds = {
  has: (ticket: string) => boolean
  add: (ticket: string) => Promise<void>
}

type BuildsSave = (tickets: readonly string[]) => Promise<void>

export const decodeBuilds = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry !== "") : []

export const buildsOf = (initial: readonly string[], save: BuildsSave): Builds => {
  const held = new Set(initial)
  return {
    has: (ticket) => held.has(ticket),
    add: async (ticket) => {
      if (held.has(ticket)) return
      held.add(ticket)
      await save([...held])
    },
  }
}

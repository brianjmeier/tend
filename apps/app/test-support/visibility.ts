import type { Seen, Visibility } from "../src/transcript/visibility"

export type FakeVisibility = Visibility & {
  readonly hide: () => void
  readonly show: () => void
  readonly watched: () => number
}

export const fakeVisibility = (): FakeVisibility => {
  const watchers = new Set<(seen: Seen) => void>()
  const now: { seen: Seen } = { seen: "shown" }
  const told = (seen: Seen): void => {
    now.seen = seen
    watchers.forEach((changed) => changed(seen))
  }
  return {
    watch: (changed) => {
      watchers.add(changed)
      changed(now.seen)
      return () => watchers.delete(changed)
    },
    hide: () => told("hidden"),
    show: () => told("shown"),
    watched: () => watchers.size,
  }
}

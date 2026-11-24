import type { Seen, Visibility } from "../src/transcript/visibility"

export type FakeVisibility = Visibility & {
  readonly hide: () => void
  readonly show: () => void
  readonly watched: () => number
}

export const fakeVisibility = (): FakeVisibility => {
  const watchers = new Set<(seen: Seen) => void>()
  return {
    watch: (changed) => {
      watchers.add(changed)
      return () => watchers.delete(changed)
    },
    hide: () => watchers.forEach((changed) => changed("hidden")),
    show: () => watchers.forEach((changed) => changed("shown")),
    watched: () => watchers.size,
  }
}

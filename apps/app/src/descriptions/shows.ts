import type { RegionId, TendyId } from "../../../../packages/protocol/src/index"

export type Wish = { readonly tendy: TendyId; readonly region: RegionId }

export type Shows = {
  readonly want: (wish: Wish) => void
  readonly wanted: (tendy: TendyId) => RegionId | null
  readonly drop: (tendy: TendyId) => void
  readonly watch: (changed: () => void) => () => void
}

export const showsOf = (): Shows => {
  const held: { wish: Wish | null } = { wish: null }
  const watchers = new Set<() => void>()
  const told = (): void => watchers.forEach((changed) => changed())
  return {
    want: (wish) => {
      held.wish = wish
      told()
    },
    wanted: (tendy) => (held.wish !== null && held.wish.tendy === tendy ? held.wish.region : null),
    drop: (tendy) => {
      if (held.wish === null || held.wish.tendy !== tendy) return
      held.wish = null
      told()
    },
    watch: (changed) => {
      watchers.add(changed)
      return () => watchers.delete(changed)
    },
  }
}

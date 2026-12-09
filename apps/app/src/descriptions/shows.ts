import type { BoardView, TendyId } from "../../../../packages/protocol/src/index"
import type { Ask } from "./acts"

export type Wish = { readonly tendy: TendyId; readonly view: BoardView }

export type Shows = {
  readonly want: (wish: Wish) => void
  readonly later: (wish: Wish) => void
  readonly wanted: (tendy: TendyId) => BoardView | null
  readonly drop: (tendy: TendyId) => void
  readonly keepOnly: (shown: readonly TendyId[]) => void
  readonly watch: (changed: () => void) => () => void
}

export const showsOf = (): Shows => {
  const held = new Map<TendyId, BoardView>()
  const waiting = new Map<TendyId, BoardView>()
  const watchers = new Set<() => void>()
  const inView = { tendies: [] as readonly TendyId[] }
  const told = (): void => watchers.forEach((changed) => changed())
  const want = (wish: Wish): void => {
    held.set(wish.tendy, wish.view)
    told()
  }
  return {
    want,
    later: (wish) => {
      if (inView.tendies.includes(wish.tendy)) return want(wish)
      waiting.set(wish.tendy, wish.view)
    },
    wanted: (tendy) => held.get(tendy) ?? null,
    drop: (tendy) => {
      if (held.delete(tendy)) told()
    },
    keepOnly: (shown) => {
      inView.tendies = shown
      const gone = [...held.keys()].filter((tendy) => !shown.includes(tendy))
      gone.forEach((tendy) => held.delete(tendy))
      const come = [...waiting].filter(([tendy]) => shown.includes(tendy))
      come.forEach(([tendy, view]) => {
        waiting.delete(tendy)
        held.set(tendy, view)
      })
      if (gone.length > 0 || come.length > 0) told()
    },
    watch: (changed) => {
      watchers.add(changed)
      return () => watchers.delete(changed)
    },
  }
}

export const askView = (shows: Shows, ask: Ask, wish: Wish): void => {
  shows.want(wish)
  void ask({ kind: "viewBoard", garden: wish.tendy, view: wish.view })
}

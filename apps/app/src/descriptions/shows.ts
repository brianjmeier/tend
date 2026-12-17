import type { CallId, BoardView, TendyId } from "../../../../packages/protocol/src/index"
import type { Ask } from "./acts"

export type Wish = { readonly tendy: TendyId; readonly view: BoardView }

type RequestedView = BoardView | { readonly kind: "question"; readonly ask: CallId }

export type Shows = {
  readonly want: (wish: { readonly tendy: TendyId; readonly view: RequestedView }) => void
  readonly wanted: (tendy: TendyId) => RequestedView | null
  readonly drop: (tendy: TendyId) => void
  readonly keepOnly: (shown: readonly TendyId[]) => void
  readonly watch: (changed: () => void) => () => void
}

export const showsOf = (): Shows => {
  const held = new Map<TendyId, RequestedView>()
  const watchers = new Set<() => void>()
  const told = (): void => watchers.forEach((changed) => changed())
  return {
    want: (wish) => {
      held.set(wish.tendy, wish.view)
      told()
    },
    wanted: (tendy) => held.get(tendy) ?? null,
    drop: (tendy) => {
      if (held.delete(tendy)) told()
    },
    keepOnly: (shown) => {
      const gone = [...held.keys()].filter((tendy) => !shown.includes(tendy))
      gone.forEach((tendy) => held.delete(tendy))
      if (gone.length > 0) told()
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

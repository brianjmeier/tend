/**
 * The selection: which of an ordered set of keys the hand has picked, and
 * the one gesture vocabulary every pickable list in Tend shares — a plain
 * press makes the key the selection, ⌘ toggles it in, ⇧ takes the run from
 * the anchor. Pure: a state and an order go in, a state comes out. The
 * hook in tend/ui (`useSelection`) is this reducer with React state behind
 * it; the board's shape selection is the same idea kept on the daemon.
 */

export type SelectionGesture = {
  /** ⌘/ctrl held: toggle this one key, keep the rest. */
  readonly extend?: boolean
  /** ⇧ held: every key from the anchor to this one, in order. */
  readonly range?: boolean
}

export type SelectionState = {
  readonly keys: ReadonlySet<string>
  /** Where the last plain or extending pick landed — what a range runs from. */
  readonly anchor: string | null
}

export const EMPTY_SELECTION: SelectionState = { keys: new Set(), anchor: null }

/** A press on `key`: plain replaces, extend toggles, range spans. A key
 *  outside the order is not pickable and leaves the state as it was. */
export const pickKey = (
  state: SelectionState,
  order: readonly string[],
  key: string,
  gesture: SelectionGesture = {},
): SelectionState => {
  const at = order.indexOf(key)
  if (at < 0) return state
  if (gesture.range === true) {
    const from = state.anchor === null ? at : order.indexOf(state.anchor)
    const start = from < 0 ? at : Math.min(from, at)
    const end = from < 0 ? at : Math.max(from, at)
    const run = order.slice(start, end + 1)
    const keys = gesture.extend === true ? new Set([...state.keys, ...run]) : new Set(run)
    return { keys, anchor: state.anchor ?? key }
  }
  if (gesture.extend === true) {
    const keys = new Set(state.keys)
    if (keys.has(key)) keys.delete(key)
    else keys.add(key)
    return { keys, anchor: key }
  }
  return { keys: new Set([key]), anchor: key }
}

export const selectAll = (order: readonly string[]): SelectionState => ({
  keys: new Set(order),
  anchor: order[0] ?? null,
})

/** Keys that left the order leave the selection; the anchor follows. */
export const pruneSelection = (
  state: SelectionState,
  order: readonly string[],
): SelectionState => {
  const held = new Set(order)
  const keys = [...state.keys].filter((key) => held.has(key))
  const anchor = state.anchor !== null && held.has(state.anchor) ? state.anchor : null
  if (keys.length === state.keys.size && anchor === state.anchor) return state
  return { keys: new Set(keys), anchor }
}

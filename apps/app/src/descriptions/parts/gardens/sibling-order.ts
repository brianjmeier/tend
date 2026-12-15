import { useLayoutEffect, useReducer, useRef, useState, type RefObject } from "react"

import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { placementOf } from "../../../../../../packages/view/src/fill"
import type { Tendy, TendyRowView } from "../../../../../../packages/view/src/index"
import { useTimers } from "../../../kit/timers"
import type { Folds } from "../../listing"
import { treeLines, type ListedLine, type SiblingOrder } from "../../region-kinds/lines"

const MINUTE = 60_000

type TreeRoot = RefObject<HTMLDivElement | null>
type Calls = ReadonlyMap<TendyId, ReadonlySet<TendyId>>

const useSidebarInteraction = (root: TreeRoot) => {
  const [pointed, point] = useState(true)
  const destination = useRef<Element | null>(null)
  const [, recheck] = useReducer((n: number) => n + 1, 0)
  useLayoutEffect(() => {
    const side = root.current?.closest("nav") ?? root.current
    if (side === null) return
    const enter = () => point(true)
    const leave = () => point(false)
    // During an internal transfer activeElement can be the body until the new control takes focus.
    const leaving = ({ relatedTarget }: FocusEvent) => {
      destination.current = relatedTarget instanceof Element && side.contains(relatedTarget) ? relatedTarget : null
      if (destination.current === null) recheck()
    }
    const arrived = () => {
      destination.current = null
    }
    point(side.matches(":hover"))
    side.addEventListener("pointerenter", enter)
    side.addEventListener("pointerleave", leave)
    side.addEventListener("blur", leaving, true)
    side.addEventListener("focus", arrived, true)
    return () => {
      side.removeEventListener("pointerenter", enter)
      side.removeEventListener("pointerleave", leave)
      side.removeEventListener("blur", leaving, true)
      side.removeEventListener("focus", arrived, true)
    }
  }, [root])
  return { pointed, destination, recheck }
}

const positions = (root: HTMLElement) => new Map([...root.querySelectorAll<HTMLElement>("[data-garden]")].map((row) => [row, row.getBoundingClientRect().top]))

const glide = (root: HTMLElement, before: ReadonlyMap<HTMLElement, number>) => {
  if (root.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  for (const [row, top] of positions(root)) {
    const dy = (before.get(row) ?? top) - top
    if (dy !== 0) row.animate?.([{ transform: `translateY(${dy}px)` }, { transform: "translateY(0)" }], { duration: 200, easing: "ease-out" })
  }
}

const floated = (ids: readonly TendyId[], up: ReadonlySet<TendyId> | undefined, pinned: ReadonlySet<TendyId>): readonly TendyId[] => {
  if (!up?.size) return ids
  const free = ids.filter((id) => !pinned.has(id))
  free.sort((a, b) => Number(up.has(b)) - Number(up.has(a)))
  let next = 0
  return ids.map((id) => (pinned.has(id) ? id : free[next++]!))
}

const arranged = (siblings: readonly ListedLine[], up: ReadonlySet<TendyId> | undefined, pinned: ReadonlySet<TendyId>) => {
  if (!up?.size) return siblings
  const lines = new Map(siblings.map((line) => [line.row.id, line]))
  const ids = [...lines.keys()]
  const here = (id: TendyId) => lines.get(id)!.row.machine === null
  const local = floated(ids.filter(here), up, pinned)
  if (local.length === ids.length) return local.map((id) => lines.get(id)!)
  // Other machines can float a caller here, but they cannot occupy one of our saved slots.
  const remotePins = new Set(ids.filter((id) => !here(id) && pinned.has(id)))
  let next = 0
  return floated(ids, up, remotePins).map((id) => lines.get(here(id) ? local[next++]! : id)!)
}

export const useSidebarLines = (root: TreeRoot, gardens: readonly TendyRowView[], folds: Folds, tendies: readonly Tendy[], calling: ReadonlySet<TendyId>, held: boolean) => {
  const timers = useTimers()
  const { pointed, destination, recheck } = useSidebarInteraction(root)
  const [raised, setRaised] = useState<Calls>(new Map())
  const next = useRef(0)
  const first = useRef<ReadonlyMap<HTMLElement, number> | null>(null)
  const pinned = new Set(tendies.filter((one) => one.sidebar.pinned).map((one) => one.id))
  const byNeed = new Set(tendies.filter((one) => one.sidebar.order === "needs").map((one) => one.id))
  const wanted = new Map<TendyId, ReadonlySet<TendyId>>()
  const place = (row: TendyRowView) => placementOf(row.moves.beside, row.id, (ids) => floated(ids, raised.get(row.moves.parent), pinned))
  let changed = false
  const order: SiblingOrder = (siblings) => {
    if (siblings.length < 2) return siblings
    const parent = siblings[0]!.row.moves.parent
    if (byNeed.has(parent)) {
      const callers = new Set<TendyId>()
      for (const { row, hides } of siblings) {
        if (!pinned.has(row.id) && (calling.has(row.id) || hides.some((one) => calling.has(one.id)))) callers.add(row.id)
      }
      if (callers.size) wanted.set(parent, callers)
    }
    const shown = arranged(siblings, raised.get(parent), pinned)
    changed ||= arranged(siblings, wanted.get(parent), pinned).some((line, at) => line !== shown[at])
    if (!raised.has(parent)) return shown
    return shown.map((line) => {
      const { row } = line
      const { up, down } = place(row)
      return { ...line, row: { ...row, moves: { ...row.moves, up, down } } }
    })
  }
  const lines = treeLines(gardens, 1, folds, calling, order)
  useLayoutEffect(() => {
    const tree = root.current
    if (tree === null) return
    if (first.current !== null) {
      glide(tree, first.current)
      first.current = null
    }
    if (!changed || pointed || held) return
    const remaining = next.current - timers.now()
    if (remaining > 0) {
      const timer = timers.setTimeout(recheck, remaining)
      return () => timers.clearTimeout(timer)
    }
    // A removed row may never blur. A portalled menu leaves only its trigger inside the sidebar.
    const side = tree.closest("nav") ?? tree
    if (side.contains(side.ownerDocument.activeElement) || side.contains(destination.current)) return
    if (side.querySelector("[data-menu-active], [data-popup-open]")) {
      const menus = new MutationObserver(() => recheck())
      menus.observe(side, { subtree: true, attributeFilter: ["data-menu-active", "data-popup-open"] })
      return () => menus.disconnect()
    }
    first.current = positions(tree)
    next.current = timers.now() + MINUTE
    setRaised(wanted)
  })
  return { lines, place }
}

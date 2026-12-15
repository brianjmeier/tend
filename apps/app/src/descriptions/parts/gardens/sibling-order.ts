import { useLayoutEffect, useRef, useState, type RefObject } from "react"

import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { stepsAt } from "../../../../../../packages/view/src/fill"
import type { Tendy, TendyRowView } from "../../../../../../packages/view/src/index"
import { useTimers } from "../../../kit/timers"
import type { Folds } from "../../listing"
import { treeLines, type ListedLine, type SiblingOrder } from "../../region-kinds/lines"

const MINUTE = 60_000

type TreeRoot = RefObject<HTMLDivElement | null>

const useBusy = (root: TreeRoot): boolean => {
  const [pointed, point] = useState(true)
  const [focused, focus] = useState(false)
  useLayoutEffect(() => {
    const side = root.current?.closest("nav") ?? root.current
    if (side === null) return
    const enter = () => point(true)
    const leave = () => point(false)
    const inside = () => focus(true)
    const outside = (event: FocusEvent) => focus(event.relatedTarget instanceof Node && side.contains(event.relatedTarget))
    point(side.matches(":hover"))
    focus(side.contains(side.ownerDocument.activeElement))
    side.addEventListener("pointerenter", enter)
    side.addEventListener("pointerleave", leave)
    side.addEventListener("focusin", inside)
    side.addEventListener("focusout", outside)
    return () => {
      side.removeEventListener("pointerenter", enter)
      side.removeEventListener("pointerleave", leave)
      side.removeEventListener("focusin", inside)
      side.removeEventListener("focusout", outside)
    }
  }, [root])
  return pointed || focused
}

const positions = (root: HTMLElement) => new Map([...root.querySelectorAll<HTMLElement>("[data-garden]")].map((row) => [row, row.getBoundingClientRect().top]))

const glide = (root: HTMLElement, before: ReadonlyMap<HTMLElement, number>) => {
  if (root.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  for (const [row, top] of positions(root)) {
    const dy = (before.get(row) ?? top) - top
    if (dy !== 0) row.animate?.([{ transform: `translateY(${dy}px)` }, { transform: "translateY(0)" }], { duration: 200, easing: "ease-out" })
  }
}

const floated = (siblings: readonly ListedLine[], up: ReadonlySet<TendyId>, pinned: ReadonlySet<TendyId>) => {
  const free = siblings.filter(({ row }) => !pinned.has(row.id))
  free.sort((a, b) => Number(up.has(b.row.id)) - Number(up.has(a.row.id)))
  let next = 0
  return siblings.map((line) => (pinned.has(line.row.id) ? line : free[next++]!))
}

const menuAt = (line: ListedLine, at: number): ListedLine => {
  const { row } = line
  if (!row.moves.beside.length) return line
  return { ...line, row: { ...row, moves: { ...row.moves, ...stepsAt(row.moves.beside, row.id, at) } } }
}

export const useSidebarLines = (root: TreeRoot, gardens: readonly TendyRowView[], folds: Folds, tendies: readonly Tendy[], calling: ReadonlySet<TendyId>, held: boolean): readonly ListedLine[] => {
  const timers = useTimers()
  const busy = useBusy(root)
  const [up, setUp] = useState<ReadonlySet<TendyId>>(new Set())
  const next = useRef(0)
  const first = useRef<ReadonlyMap<HTMLElement, number> | null>(null)
  const pinned = new Set(tendies.filter((one) => one.sidebar.pinned).map((one) => one.id))
  const byNeed = new Set(tendies.filter((one) => one.sidebar.order === "needs").map((one) => one.id))
  const wanted = new Set<TendyId>()
  let changed = false
  const order: SiblingOrder = (siblings) => {
    if (siblings.length < 2 || (byNeed.size === 0 && up.size === 0)) return siblings
    if (byNeed.has(siblings[0]!.row.moves.parent)) {
      for (const { row, hides } of siblings) {
        if (calling.has(row.id) || hides.some((one) => calling.has(one.id))) wanted.add(row.id)
      }
    }
    const shown = floated(siblings, up, pinned)
    changed ||= floated(siblings, wanted, pinned).some((line, at) => line !== shown[at])
    return shown.map(menuAt)
  }
  const lines = treeLines(gardens, 1, folds, calling, order)
  useLayoutEffect(() => {
    const tree = root.current
    if (tree === null) return
    if (first.current !== null) {
      glide(tree, first.current)
      first.current = null
    }
    if (!changed || busy || held) return
    const place = () => {
      first.current = positions(tree)
      next.current = timers.now() + MINUTE
      setUp(wanted)
    }
    const remaining = next.current - timers.now()
    if (remaining <= 0) return place()
    const timer = timers.setTimeout(place, remaining)
    return () => timers.clearTimeout(timer)
  })
  return lines
}

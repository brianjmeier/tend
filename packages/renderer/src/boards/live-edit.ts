
import { isLineKind, type BoardPoint, type BoardShape } from "../../../boards/src/board-geometry"

type Line = Extract<BoardShape, { kind: "arrow" | "line" }>
type Arrow = Extract<BoardShape, { kind: "arrow" }>

export type ArrowRouter = (arrow: Line, shapes: readonly BoardShape[]) => BoardPoint[] | undefined

export type FrameRequest = (callback: () => void) => () => void

export const animationFrame: FrameRequest = (callback) => {
  const handle = requestAnimationFrame(() => callback())
  return () => cancelAnimationFrame(handle)
}

export type LiveBoard = { readonly shapes: readonly BoardShape[]; readonly touched: ReadonlySet<string> }

const anchoredTo = (line: Line, ids: ReadonlySet<string>): boolean =>
  (typeof line.from === "string" && ids.has(line.from)) || (typeof line.to === "string" && ids.has(line.to))

const attachedRoutes = (shapes: readonly BoardShape[], moving: readonly BoardShape[]): Arrow[] => {
  const held = new Set(moving.map((shape) => shape.id))
  const auto = (shape: BoardShape): shape is Arrow => shape.kind === "arrow" && shape.route === "auto"
  return [
    ...shapes.filter((shape): shape is Arrow => auto(shape) && !held.has(shape.id) && anchoredTo(shape, held)),
    ...moving.filter((shape): shape is Arrow => auto(shape) && shape.points === undefined),
  ]
}

const routedAs = (arrow: Arrow, points: BoardPoint[] | undefined): Arrow => {
  const { points: _standing, ...rest } = arrow
  return points === undefined || points.length === 0 ? rest : { ...rest, points }
}

export const liveBoardOf = (
  shapes: readonly BoardShape[],
  held: readonly BoardShape[],
  routes: ReadonlyMap<string, BoardPoint[] | undefined>,
): LiveBoard => {
  if (held.length === 0) return { shapes, touched: new Set() }
  const byId = new Map(held.map((shape) => [shape.id, shape]))
  const touched = new Set(byId.keys())
  for (let grew = true; grew; ) {
    grew = false
    for (const shape of shapes) {
      if (touched.has(shape.id) || !isLineKind(shape.kind) || !anchoredTo(shape as Line, touched)) continue
      touched.add(shape.id)
      grew = true
    }
  }
  const next = shapes.map((shape): BoardShape => {
    const standing = byId.get(shape.id) ?? shape
    return routes.has(standing.id) && standing.kind === "arrow" ? routedAs(standing, routes.get(standing.id)) : standing
  })
  return { shapes: next, touched }
}

export type FrameRouter = {
  readonly routes: (shapes: readonly BoardShape[], held: readonly BoardShape[]) => ReadonlyMap<string, BoardPoint[] | undefined>
  readonly reset: () => void
  readonly dispose: () => void
}

const NO_ROUTES: ReadonlyMap<string, BoardPoint[] | undefined> = new Map()

const sameValue = (a: unknown, b: unknown, depth: number): boolean => {
  if (a === b) return true
  if (depth === 0 || typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    return a.every((value, at) => sameValue(value, b[at], depth - 1))
  }
  if (Array.isArray(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], depth - 1))
}

const sameHeld = (a: readonly BoardShape[], b: readonly BoardShape[]): boolean =>
  a.length === b.length && a.every((shape, at) => sameValue(shape, b[at], 3))

export const frameRouter = ({ route, frame, onStale }: { readonly route: ArrowRouter; readonly frame: FrameRequest; readonly onStale: () => void }): FrameRouter => {
  let held: { moving: readonly BoardShape[]; base: readonly BoardShape[]; routes: ReadonlyMap<string, BoardPoint[] | undefined> } | undefined
  let cancel: (() => void) | undefined
  let due = false
  const routeAll = (arrows: readonly Arrow[], shapes: readonly BoardShape[], moving: readonly BoardShape[]): Map<string, BoardPoint[] | undefined> => {
    const live = new Map(moving.map((shape) => [shape.id, shape]))
    const standing = shapes.map((shape) => live.get(shape.id) ?? shape)
    const index = new Map(standing.map((shape, at) => [shape.id, at]))
    const routes = new Map<string, BoardPoint[] | undefined>()
    for (const arrow of arrows) {
      const points = route(arrow, standing)
      routes.set(arrow.id, points)
      standing[index.get(arrow.id)!] = routedAs(arrow, points)
    }
    return routes
  }
  const tick = () => {
    cancel = undefined
    due = true
    try {
      onStale()
    } finally {
      due = false
    }
  }
  return {
    routes: (shapes, moving) => {
      if (moving.length === 0) return NO_ROUTES
      if (held !== undefined && held.base === shapes && sameHeld(held.moving, moving)) return held.routes
      const arrows = attachedRoutes(shapes, moving)
      if (arrows.length === 0) return NO_ROUTES
      if (!due) {
        cancel ??= frame(tick)
        return held?.routes ?? NO_ROUTES
      }
      due = false
      const routes = routeAll(arrows, shapes, moving)
      held = { moving, base: shapes, routes }
      return routes
    },
    reset: () => {
      held = undefined
      cancel?.()
      cancel = undefined
    },
    dispose: () => {
      cancel?.()
      cancel = undefined
    },
  }
}

/**
 * A move, a resize or a group scale as the board stands mid-gesture (BD-06).
 *
 * The shapes the hand holds are drawn as themselves at the live geometry,
 * never as a dashed copy; every line anchored to them resolves against that
 * geometry; and an auto-routed arrow attached to them is re-routed — at most
 * once per animation frame, and no other arrow at all. The release still
 * sends the one patch the pen makes of the gesture; this module only says
 * what the sheet shows until then.
 */

import { isLineKind, type BoardPoint, type BoardShape } from "../../../boards/src/board-geometry"

type Line = Extract<BoardShape, { kind: "arrow" | "line" }>
type Arrow = Extract<BoardShape, { kind: "arrow" }>

/** Routes one arrow among the shapes as they stand: `routeArrow`. */
export type ArrowRouter = (arrow: Line, shapes: readonly BoardShape[]) => BoardPoint[] | undefined

/** Asks for one animation frame; answers a cancel. */
export type FrameRequest = (callback: () => void) => () => void

export const animationFrame: FrameRequest = (callback) => {
  const handle = requestAnimationFrame(() => callback())
  return () => cancelAnimationFrame(handle)
}

/** The board mid-gesture: the shapes in stack order with the held ones at
 *  their live geometry and their lines re-resolved, and the ids whose
 *  drawing changed — the held shapes and every line anchored to one, or to
 *  such a line. */
export type LiveBoard = { readonly shapes: readonly BoardShape[]; readonly touched: ReadonlySet<string> }

const anchoredTo = (line: Line, ids: ReadonlySet<string>): boolean =>
  (typeof line.from === "string" && ids.has(line.from)) || (typeof line.to === "string" && ids.has(line.to))

/** The auto-routed arrows a live gesture re-routes: those with an end on a
 *  held shape, never one the hand holds with its route (its points travel
 *  with it); and a held one that comes without a route — an arrow whose
 *  end is being re-pointed (BD-08) — routed for where it now goes. */
const attachedRoutes = (shapes: readonly BoardShape[], moving: readonly BoardShape[]): Arrow[] => {
  const held = new Set(moving.map((shape) => shape.id))
  const auto = (shape: BoardShape): shape is Arrow => shape.kind === "arrow" && shape.route === "auto"
  return [
    ...shapes.filter((shape): shape is Arrow => auto(shape) && !held.has(shape.id) && anchoredTo(shape, held)),
    ...moving.filter((shape): shape is Arrow => auto(shape) && shape.points === undefined),
  ]
}

/* An arrow given a route: no points when the router found none. */
const routedAs = (arrow: Arrow, points: BoardPoint[] | undefined): Arrow => {
  const { points: _standing, ...rest } = arrow
  return points === undefined || points.length === 0 ? rest : { ...rest, points }
}

/** The shapes with the held ones replaced by their live selves, and the
 *  attached routed arrows given the routes `routes` hands back by id. */
export const liveBoardOf = (
  shapes: readonly BoardShape[],
  held: readonly BoardShape[],
  routes: ReadonlyMap<string, BoardPoint[] | undefined>,
): LiveBoard => {
  if (held.length === 0) return { shapes, touched: new Set() }
  const byId = new Map(held.map((shape) => [shape.id, shape]))
  const touched = new Set(byId.keys())
  /* A line at a line resolves through its midpoint, so a line anchored to a
     touched line is touched too; the loop stops when a pass adds nothing. */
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

/**
 * Routes a live gesture's attached arrows at most once per animation frame.
 *
 * A render mid-gesture never routes: it answers the routes the last frame
 * made and, when the held shapes stand anywhere else, asks for a frame. The
 * frame's callback asks for a paint (`onStale`), and that paint — before the
 * frame is drawn — routes the latest geometry, once. Moves between two
 * frames are one routing, of the last of them; a frame with nothing new
 * routes nothing, and the same geometry is never routed twice.
 */
export type FrameRouter = {
  /** The routes for the board with the held shapes where they stand now. */
  readonly routes: (shapes: readonly BoardShape[], held: readonly BoardShape[]) => ReadonlyMap<string, BoardPoint[] | undefined>
  /** The gesture is over: forget its routes and the frame it waited on. */
  readonly reset: () => void
  readonly dispose: () => void
}

const NO_ROUTES: ReadonlyMap<string, BoardPoint[] | undefined> = new Map()

/* Two values the same, one level into arrays and plain objects: a point
   list, an anchor. A string is compared as a value, so an html page's
   document costs nothing while it is the one the gesture started with. */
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

/** Whether two renders' held shapes stand the same: no serialising. */
const sameHeld = (a: readonly BoardShape[], b: readonly BoardShape[]): boolean =>
  a.length === b.length && a.every((shape, at) => sameValue(shape, b[at], 3))

export const frameRouter = ({ route, frame, onStale }: { readonly route: ArrowRouter; readonly frame: FrameRequest; readonly onStale: () => void }): FrameRouter => {
  let held: { moving: readonly BoardShape[]; base: readonly BoardShape[]; routes: ReadonlyMap<string, BoardPoint[] | undefined> } | undefined
  let cancel: (() => void) | undefined
  /* True only inside the paint a frame asked for, until it has routed. */
  let due = false
  const routeAll = (arrows: readonly Arrow[], shapes: readonly BoardShape[], moving: readonly BoardShape[]): Map<string, BoardPoint[] | undefined> => {
    /* In stack order, each routed among the shapes as routed so far, the
       way the daemon routes a board. */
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

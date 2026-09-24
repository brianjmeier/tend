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
 *  held shape, never one the hand holds itself (its points travel with it). */
export const attachedRoutes = (shapes: readonly BoardShape[], held: ReadonlySet<string>): Arrow[] =>
  shapes.filter((shape): shape is Arrow => shape.kind === "arrow" && shape.route === "auto" && !held.has(shape.id) && anchoredTo(shape, held))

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
    const live = byId.get(shape.id)
    if (live !== undefined) return live
    if (!routes.has(shape.id) || shape.kind !== "arrow") return shape
    const points = routes.get(shape.id)
    const { points: _standing, ...rest } = shape
    return points === undefined || points.length === 0 ? rest : { ...rest, points }
  })
  return { shapes: next, touched }
}

/**
 * Routes a live gesture's attached arrows at most once per animation frame.
 *
 * The first geometry of a frame is routed at once, so a frame with one
 * pointermove paints its routes in that move. A later geometry in the same
 * frame is answered with the routes the frame already has, and the frame's
 * callback asks for a paint (`onStale`) that routes the latest one before
 * the frame is drawn. The same geometry asked again is never routed again.
 */
export type FrameRouter = {
  /** The routes for the board with the held shapes where they stand now. */
  readonly routes: (shapes: readonly BoardShape[], held: readonly BoardShape[]) => ReadonlyMap<string, BoardPoint[] | undefined>
  /** The gesture is over: forget its routes. */
  readonly reset: () => void
  readonly dispose: () => void
}

const NO_ROUTES: ReadonlyMap<string, BoardPoint[] | undefined> = new Map()

export const frameRouter = ({ route, frame, onStale }: { readonly route: ArrowRouter; readonly frame: FrameRequest; readonly onStale: () => void }): FrameRouter => {
  let held: { key: string; base: readonly BoardShape[]; routes: ReadonlyMap<string, BoardPoint[] | undefined> } | undefined
  let cancel: (() => void) | undefined
  let stale = false
  const routeAll = (shapes: readonly BoardShape[], moving: readonly BoardShape[]): Map<string, BoardPoint[] | undefined> => {
    const arrows = attachedRoutes(shapes, new Set(moving.map((shape) => shape.id)))
    if (arrows.length === 0) return new Map()
    /* In stack order, each routed among the shapes as routed so far, the
       way the daemon routes a board. */
    const standing = [...liveBoardOf(shapes, moving, NO_ROUTES).shapes]
    const index = new Map(standing.map((shape, at) => [shape.id, at]))
    const routes = new Map<string, BoardPoint[] | undefined>()
    for (const arrow of arrows) {
      const points = route(arrow, standing)
      routes.set(arrow.id, points)
      const at = index.get(arrow.id)!
      const { points: _standing, ...rest } = arrow
      standing[at] = points === undefined || points.length === 0 ? rest : { ...rest, points }
    }
    return routes
  }
  return {
    routes: (shapes, moving) => {
      if (moving.length === 0) return NO_ROUTES
      const key = JSON.stringify(moving)
      if (held !== undefined && held.key === key && held.base === shapes) return held.routes
      if (cancel !== undefined) {
        stale = true
        return held?.routes ?? NO_ROUTES
      }
      const routes = routeAll(shapes, moving)
      held = { key, base: shapes, routes }
      if (routes.size === 0) return routes
      cancel = frame(() => {
        cancel = undefined
        if (!stale) return
        stale = false
        onStale()
      })
      return routes
    },
    reset: () => {
      held = undefined
      stale = false
    },
    dispose: () => {
      cancel?.()
      cancel = undefined
    },
  }
}

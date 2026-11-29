import type { Place } from "../../../shell/tabs"
import type { Size } from "../../../kit/measure"
import { readKept } from "../../../composer/stash"
import type { TendyId } from "../../../../../../packages/protocol/src/index"
import type { Box } from "../../../transcript/scroll"

export const ZOOM_MIN = 0.1
export const ZOOM_MAX = 10
export const ZOOM_PER_100PX = 1.2
export const WHEEL_LINE_PX = 16
const MARGIN_PX = 24
export const KEPT_IN_VIEW_PX = 48
const FIT_ZOOM_MAX = 1

export type Camera = { readonly x: number; readonly y: number; readonly scale: number }
export type Kept = { readonly across: number; readonly down: number; readonly zoom: number }
export type Point = { readonly x: number; readonly y: number }
export type WheelDelta = { readonly deltaX: number; readonly deltaY: number; readonly deltaMode: number }

export const cameraKey = (tendy: TendyId): string => `tend.canvas.camera.${tendy}`

const clamp = (low: number, high: number, value: number): number => Math.min(high, Math.max(low, value))

const zoomed = (scale: number): number => clamp(ZOOM_MIN, ZOOM_MAX, scale)

const unitOf = (mode: number, page: number): number => {
  if (mode === 1) return WHEEL_LINE_PX
  if (mode === 2) return page
  return 1
}

export const wheelPixels = (wheel: WheelDelta, page: number): Point => {
  const unit = unitOf(wheel.deltaMode, page)
  return { x: wheel.deltaX * unit, y: wheel.deltaY * unit }
}

export const scaledAbout = (camera: Camera, scale: number, at: Point): Camera => {
  const ratio = scale / camera.scale
  return { scale, x: at.x - (at.x - camera.x) * ratio, y: at.y - (at.y - camera.y) * ratio }
}

export const wheelCamera = (camera: Camera, wheel: { readonly deltaX: number; readonly deltaY: number; readonly zoom: boolean; readonly at: Point }): Camera => {
  if (!wheel.zoom) return { ...camera, x: camera.x - wheel.deltaX, y: camera.y - wheel.deltaY }
  return scaledAbout(camera, zoomed(camera.scale * Math.pow(ZOOM_PER_100PX, -wheel.deltaY / 100)), wheel.at)
}

export const pinchCamera = (from: { readonly camera: Camera; readonly a: Point; readonly b: Point }, a: Point, b: Point): Camera => {
  const d0 = Math.hypot(from.b.x - from.a.x, from.b.y - from.a.y)
  const d = Math.hypot(b.x - a.x, b.y - a.y)
  const scale = d0 === 0 ? from.camera.scale : zoomed((from.camera.scale * d) / d0)
  const mid0 = { x: (from.a.x + from.b.x) / 2, y: (from.a.y + from.b.y) / 2 }
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  const under = { x: (mid0.x - from.camera.x) / from.camera.scale, y: (mid0.y - from.camera.y) / from.camera.scale }
  return { scale, x: mid.x - under.x * scale, y: mid.y - under.y * scale }
}

export const centreOf = (pane: Size): Point => ({ x: pane.width / 2, y: pane.height / 2 })

const fitAcross = (extent: Size, pane: Size): number => (extent.width > 0 ? (pane.width - MARGIN_PX * 2) / extent.width : FIT_ZOOM_MAX)

const fitDown = (extent: Size, pane: Size): number => (extent.height > 0 ? (pane.height - MARGIN_PX * 2) / extent.height : FIT_ZOOM_MAX)

export const fitCamera = (extent: Size, pane: Size): Camera => {
  const scale = zoomed(Math.min(FIT_ZOOM_MAX, fitAcross(extent, pane), fitDown(extent, pane)))
  const centre = centreOf(pane)
  return { scale, x: centre.x - (extent.width * scale) / 2, y: centre.y - (extent.height * scale) / 2 }
}

export const firstCamera = (extent: Size, pane: Size): Camera => ({ scale: zoomed(Math.min(FIT_ZOOM_MAX, fitAcross(extent, pane))), x: MARGIN_PX, y: MARGIN_PX })

const whole = (length: number): number => Math.max(1, length)

const fitsWidth = (extent: Size, pane: Size): number => whole(pane.width) / whole(extent.width)

export const keptOf = (camera: Camera, extent: Size, pane: Size): Kept => {
  const centre = centreOf(pane)
  return {
    across: (centre.x - camera.x) / camera.scale / whole(extent.width),
    down: (centre.y - camera.y) / camera.scale / whole(extent.height),
    zoom: camera.scale / fitsWidth(extent, pane),
  }
}

export const cameraOf = (kept: Kept, extent: Size, pane: Size): Camera => {
  const scale = zoomed(kept.zoom * fitsWidth(extent, pane))
  const centre = centreOf(pane)
  return { scale, x: centre.x - kept.across * whole(extent.width) * scale, y: centre.y - kept.down * whole(extent.height) * scale }
}

const overlaps = (from: number, length: number, start: number, span: number): boolean => from < start + span && from + length > start

export const showsAny = (camera: Camera, extent: Size, pane: Size): boolean =>
  overlaps(camera.x, extent.width * camera.scale, 0, pane.width) && overlaps(camera.y, extent.height * camera.scale, 0, pane.height)

const keptOn = (at: number, start: number, length: number, from: number, span: number): number => {
  const least = Math.min(KEPT_IN_VIEW_PX, length)
  return clamp(from + least - length, from + span - least, at + start) - start
}

const keptBy = (camera: Camera, held: Box, open: Box): Camera => ({
  scale: camera.scale,
  x: keptOn(camera.x, held.x * camera.scale, held.width * camera.scale, open.x, open.width),
  y: keptOn(camera.y, held.y * camera.scale, held.height * camera.scale, open.y, open.height),
})

const movedBy = (one: Camera, other: Camera): number => Math.hypot(one.x - other.x, one.y - other.y)

export const bounded = (camera: Camera, extent: Size, held: readonly Box[], open: Box): Camera => {
  const cards = held.filter((box) => box.width > 0 && box.height > 0)
  const kept = (cards.length === 0 ? [{ x: 0, y: 0, ...extent }] : cards).map((box) => keptBy(camera, box, open))
  return kept.reduce((best, one) => (movedBy(one, camera) < movedBy(best, camera) ? one : best))
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)

export const readCamera = (place: Place): Kept | null => {
  const kept = readKept(place)
  if (typeof kept !== "object" || kept === null || Array.isArray(kept)) return null
  const { across, down, zoom } = kept as Record<string, unknown>
  if (!finite(across) || !finite(down) || !finite(zoom) || zoom <= 0) return null
  return { across, down, zoom }
}

const empty = (extent: Size): boolean => extent.width <= 0 || extent.height <= 0

export const regrown = (kept: Kept, from: Size, to: Size): Kept => {
  if (empty(from) || empty(to)) return kept
  return { across: (kept.across * from.width) / to.width, down: (kept.down * from.height) / to.height, zoom: (kept.zoom * to.width) / from.width }
}

export const measuredKept = (kept: Kept | null, moved: boolean, from: Size, to: Size, pane: Size): Kept | null => {
  if (kept === null || empty(to)) return kept
  if (empty(from)) return showsAny(cameraOf(kept, to, pane), to, pane) ? kept : null
  if (!moved || (from.width === to.width && from.height === to.height)) return kept
  return regrown(kept, from, to)
}

export const cameraTransformOf = (camera: Camera): string => `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`

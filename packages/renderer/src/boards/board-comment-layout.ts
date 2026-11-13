
import {
  carryPoint,
  type BoardCommentAuthor,
  type BoardCommentBox,
  type BoardCommentElement,
  type BoardCommentTarget,
} from "../../../boards/src/board-comments"
import type { BoardPoint, BoardShape } from "../../../boards/src/board-geometry"
import { boardShapeBox } from "../../../boards/src/board-layout"

export type Box = BoardCommentBox

export const PIN_PX = 24
export const PIN_COLLIDE_PX = 18
export const PIN_STEP_PX = 22

export const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high)

export const boxOf = (shape: BoardShape | undefined): Box | undefined =>
  shape === undefined ? undefined : boardShapeBox(shape)

export type Located = Box & { text?: string }

const firmSelector = (selector: string): boolean => /^#[\w-]+$/.test(selector.trim())

export const elementDrifted = (element: BoardCommentElement, found: Located): boolean =>
  !firmSelector(element.selector) && element.text.length > 0 && found.text !== undefined && found.text !== element.text

export const pinAnchor = (
  target: BoardCommentTarget,
  now: BoardShape | undefined,
  locate?: (selector: string) => Located | undefined,
): { at: BoardPoint; removed: boolean; stale: boolean } => {
  if (now === undefined) return { at: target.at, removed: true, stale: false }
  const box = boxOf(now)
  let stale = false
  if (box !== undefined && target.element !== undefined && locate !== undefined) {
    const found = locate(target.element.selector)
    if (found !== undefined && !elementDrifted(target.element, found)) {
      const then = target.box
      const measured = target.element.box
      const point =
        then === undefined
          ? { x: found.x, y: found.y }
          : measured === undefined
            ? { x: clamp(target.at.x - then.x, found.x, found.x + found.w), y: clamp(target.at.y - then.y, found.y, found.y + found.h) }
            : { x: found.x + clamp(target.at.x - then.x - measured.x, 0, found.w), y: found.y + clamp(target.at.y - then.y - measured.y, 0, found.h) }
      return { at: { x: box.x + clamp(point.x, 0, box.w), y: box.y + clamp(point.y, 0, box.h) }, removed: false, stale: false }
    }
    stale = found !== undefined
  }
  return { at: carryPoint(target.at, target.box, box), removed: false, stale }
}

export const PIN_STEP_TOUCH_PX = 44

export const spreadPins = <Pin extends { left: number; top: number }>(pins: readonly Pin[], step = PIN_STEP_PX): Pin[] => {
  const placed: { left: number; top: number }[] = []
  const collide = Math.max(PIN_COLLIDE_PX, step - (PIN_STEP_PX - PIN_COLLIDE_PX))
  return pins.map((pin) => {
    let left = pin.left
    let steps = 0
    for (;;) {
      const hit = placed.find((other) => Math.abs(other.left - left) < collide && Math.abs(other.top - pin.top) < collide)
      if (hit === undefined || steps >= 200) break
      left = hit.left + step
      steps += 1
    }
    placed.push({ left, top: pin.top })
    return left === pin.left ? pin : { ...pin, left }
  })
}

type Edges = { left: number; right: number; top: number; bottom: number }

const overlaps = (place: { left: number; top: number }, size: { width: number; height: number }, edges: Edges): boolean =>
  place.left < edges.right && place.left + size.width > edges.left && place.top < edges.bottom && place.top + size.height > edges.top

const reach = (point: { left: number; top: number }, place: { left: number; top: number }, size: { width: number; height: number }): number =>
  Math.hypot(
    Math.max(place.left - point.left, 0, point.left - place.left - size.width),
    Math.max(place.top - point.top, 0, point.top - place.top - size.height),
  )

export const placeBeside = (
  anchor: { left: number; top: number },
  size: { width: number; height: number },
  room: { width: number; height: number },
  avoid?: Edges,
  gap = 12,
  margin = 8,
): { left: number; top: number } => {
  const level = clamp(anchor.top - PIN_PX, margin, Math.max(margin, room.height - size.height - margin))
  const right = { left: anchor.left + PIN_PX + gap, top: level }
  if (right.left + size.width <= room.width - margin && (avoid === undefined || !overlaps(right, size, avoid))) return right
  const fallback = { left: clamp(anchor.left - gap - size.width, margin, Math.max(margin, room.width - size.width - margin)), top: level }
  if (avoid === undefined) return fallback
  const across = clamp(anchor.left + PIN_PX - size.width, margin, Math.max(margin, room.width - size.width - margin))
  const candidates = [
    { left: avoid.left - gap - size.width, top: level },
    { left: avoid.right + gap, top: level },
    { left: across, top: avoid.top - gap - size.height },
    { left: across, top: avoid.bottom + gap },
  ].filter((place) => place.left >= margin && place.left + size.width <= room.width - margin && place.top >= margin && place.top + size.height <= room.height - margin)
  let best: { left: number; top: number } | undefined
  for (const place of candidates) {
    if (best === undefined || reach(anchor, place, size) < reach(anchor, best, size)) best = place
  }
  return best ?? fallback
}

export const targetLabel = (target: BoardCommentTarget, now: BoardShape | undefined): string => {
  if (target.element !== undefined) return target.element.text.length > 0 ? target.element.text : target.element.selector
  if (now === undefined) return `${target.shape} · removed`
  const text = "text" in now ? now.text?.trim() ?? "" : ""
  return text.length > 0 ? text.split("\n")[0] ?? text : now.id
}

export const targetDetail = (target: BoardCommentTarget, now: BoardShape | undefined): string =>
  target.element !== undefined ? target.element.selector : now === undefined ? target.shape : `${now.id} · ${now.kind}`

export const ageWord = (iso: string, now: number): string => {
  const at = Date.parse(iso)
  if (Number.isNaN(at)) return ""
  const seconds = Math.max(0, Math.round((now - at) / 1000))
  if (seconds < 60) return "just now"
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}

export const authorWord = (
  author: BoardCommentAuthor,
  names: { session: (id: string) => string; station: (id: string) => string },
): string => (author === "user" ? "you" : "session" in author ? names.session(author.session) : names.station(author.station))

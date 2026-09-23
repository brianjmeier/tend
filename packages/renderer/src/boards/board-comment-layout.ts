/**
 * Where a comment stands on the sheet — pure arithmetic over what the
 * board holds, so a pin is placed at any zoom, on a shape that has moved
 * or grown since the comment was made, on an element the page has since
 * scrolled, or on a shape that is gone — and a selector that now finds
 * another element is told apart from the one it was made on.
 *
 * A pin is screen-space chrome (a constant size at every zoom) and is
 * never stored: the board keeps the point the person pressed, the shape's
 * box at that moment and, for an HTML page, the element's selector. This
 * module turns those into a place on the board now (`pinAnchor`), fans
 * out pins that would land on one another (`spreadPins`), and lays the
 * composer beside its anchor without ever leaving the sheet (`placeBeside`).
 */

import type { BoardCommentAuthor, BoardCommentElement, BoardCommentTarget } from "../../../boards/src/board-comments"
import type { BoardPoint, BoardShape } from "../../../boards/src/board-geometry"
import { boardShapeBounds } from "../../../boards/src/board-layout"

export type Box = { x: number; y: number; w: number; h: number }

/** A pin's diameter on screen. */
export const PIN_PX = 24
/** Pins whose corners land closer than this collide … */
export const PIN_COLLIDE_PX = 18
/** … and the later one steps this far to the right, again and again. */
export const PIN_STEP_PX = 22

const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high)

/** A shape's box on the board now, when it has one. */
export const boxOf = (shape: BoardShape | undefined): Box | undefined => {
  if (shape === undefined) return undefined
  const bounds = boardShapeBounds(shape)
  return bounds === undefined ? undefined : { x: bounds.x0, y: bounds.y0, w: bounds.x1 - bounds.x0, h: bounds.y1 - bounds.y0 }
}

/** What a document answers for a selector: the element's box in the
 *  document's px, and the words it shows now. */
export type Located = Box & { text?: string }

/** A selector that names its element outright — an id — finds the same
 *  element however its words changed (the agent rewrote the heading it was
 *  asked to). A positional path (`… > p:nth-of-type(2)`) finds whatever
 *  stands there now, so its words are checked against the words then. */
const firmSelector = (selector: string): boolean => /^#[\w-]+$/.test(selector.trim())

/** Whether what the selector finds now is another element than the one the
 *  comment was made on: a positional selector whose words changed. */
export const elementDrifted = (element: BoardCommentElement, found: Located): boolean =>
  !firmSelector(element.selector) && element.text.length > 0 && found.text !== undefined && found.text !== element.text

/** Where a comment's pin stands on the board now.
 *
 *  - An element inside an HTML page the document can still find: the
 *    point the person pressed, kept at the same place inside the element
 *    (the offset from the element's box then, or the pressed point clamped
 *    to the element when no box was measured), and inside the page's box —
 *    an element scrolled out of view pins to the edge it left through.
 *  - A selector that now finds a different element (`elementDrifted`), or
 *    none: the pressed point, mapped through the shape's box — and `stale`
 *    when it found another, so the pin can say so.
 *  - A shape with a box then and now: the same relative place inside it,
 *    so a moved or resized shape carries its pins along.
 *  - Anything else (an arrow, a line, a path, a shape since removed): the
 *    point the person pressed. */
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
  const then = target.box
  if (box !== undefined && then !== undefined && then.w > 0 && then.h > 0) {
    const u = (target.at.x - then.x) / then.w
    const v = (target.at.y - then.y) / then.h
    return { at: { x: box.x + u * box.w, y: box.y + v * box.h }, removed: false, stale }
  }
  return { at: target.at, removed: false, stale }
}

/** Under a finger every pin has a 44px hit zone: a cluster steps by that
 *  much, so no pin's zone covers its neighbour. */
export const PIN_STEP_TOUCH_PX = 44

/** Pins that would land on one another fan out to the right, in order:
 *  a colliding pin steps to one pin's width past the pin it hit (`step`),
 *  so a cluster reads as a neat row. */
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

/** How far a point is from a box: nothing when inside it. */
const reach = (point: { left: number; top: number }, place: { left: number; top: number }, size: { width: number; height: number }): number =>
  Math.hypot(
    Math.max(place.left - point.left, 0, point.left - place.left - size.width),
    Math.max(place.top - point.top, 0, point.top - place.top - size.height),
  )

/** The composer beside its anchor: to the right of the pin when that lays
 *  it over nothing it is about (`avoid`: the element's box on the sheet,
 *  or the shape's); else the nearest of the places around what it is
 *  about — to its left, to its right, above it, below it — that the sheet
 *  has room for, so a pin inside an element never has its composer laid
 *  over the element, a pin in a wide heading has its composer just under
 *  the heading rather than far off to the left, and a tall thread on a
 *  box in the middle of the sheet stands beside the box; failing all, to
 *  the left of the pin. Never off the sheet in either axis. */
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
  /* Above or below what it is about, the composer's right edge on the pin's. */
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

/** The words a comment's target reads as: the element's quoted words, or
 *  the shape's own text, or its id — and `removed` once the shape is gone. */
export const targetLabel = (target: BoardCommentTarget, now: BoardShape | undefined): string => {
  if (target.element !== undefined) return target.element.text.length > 0 ? target.element.text : target.element.selector
  if (now === undefined) return `${target.shape} · removed`
  const text = "text" in now ? now.text?.trim() ?? "" : ""
  return text.length > 0 ? text.split("\n")[0] ?? text : now.id
}

/** The finer name under a target's words: the element's selector, or the
 *  shape's id and kind. */
export const targetDetail = (target: BoardCommentTarget, now: BoardShape | undefined): string =>
  target.element !== undefined ? target.element.selector : now === undefined ? target.shape : `${now.id} · ${now.kind}`

/** How long ago, in the sheet's short voice. */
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

/** A comment's or a reply's author in the sheet's voice. */
export const authorWord = (
  author: BoardCommentAuthor,
  names: { session: (id: string) => string; context: (id: string) => string },
): string => (author === "user" ? "you" : "session" in author ? names.session(author.session) : names.context(author.context))

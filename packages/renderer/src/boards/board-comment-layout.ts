/**
 * Where a comment stands on the sheet — pure arithmetic over what the
 * board holds, so a pin is placed at any zoom, on a shape that has moved
 * or grown since the comment was made, on an element the page has since
 * scrolled, or on a shape that is gone.
 *
 * A pin is screen-space chrome (a constant size at every zoom) and is
 * never stored: the board keeps the point the person pressed, the shape's
 * box at that moment and, for an HTML page, the element's selector. This
 * module turns those into a place on the board now (`pinAnchor`), fans
 * out pins that would land on one another (`spreadPins`), and lays the
 * composer beside its anchor without ever leaving the sheet (`placeBeside`).
 */

import type { BoardCommentAuthor, BoardCommentTarget } from "../../../boards/src/board-comments"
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

/** Where a comment's pin stands on the board now.
 *
 *  - An element inside an HTML page the document can still find: the
 *    element's top-right corner, kept inside the page's box (an element
 *    scrolled out of view pins to the edge it left through).
 *  - A shape with a box then and now: the same relative place inside it,
 *    so a moved or resized shape carries its pins along.
 *  - Anything else (an arrow, a line, a path, a shape since removed): the
 *    point the person pressed. */
export const pinAnchor = (
  target: BoardCommentTarget,
  now: BoardShape | undefined,
  locate?: (selector: string) => Box | undefined,
): { at: BoardPoint; removed: boolean } => {
  if (now === undefined) return { at: target.at, removed: true }
  const box = boxOf(now)
  if (box !== undefined && target.element !== undefined && locate !== undefined) {
    const found = locate(target.element.selector)
    if (found !== undefined) {
      return { at: { x: box.x + clamp(found.x + found.w, 0, box.w), y: box.y + clamp(found.y, 0, box.h) }, removed: false }
    }
  }
  const then = target.box
  if (box !== undefined && then !== undefined && then.w > 0 && then.h > 0) {
    const u = (target.at.x - then.x) / then.w
    const v = (target.at.y - then.y) / then.h
    return { at: { x: box.x + u * box.w, y: box.y + v * box.h }, removed: false }
  }
  return { at: target.at, removed: false }
}

/** Pins that would land on one another fan out to the right, in order:
 *  a colliding pin steps to one pin's width past the pin it hit, so a
 *  cluster reads as a neat row. */
export const spreadPins = <Pin extends { left: number; top: number }>(pins: readonly Pin[]): Pin[] => {
  const placed: { left: number; top: number }[] = []
  return pins.map((pin) => {
    let left = pin.left
    let steps = 0
    for (;;) {
      const hit = placed.find((other) => Math.abs(other.left - left) < PIN_COLLIDE_PX && Math.abs(other.top - pin.top) < PIN_COLLIDE_PX)
      if (hit === undefined || steps >= 200) break
      left = hit.left + PIN_STEP_PX
      steps += 1
    }
    placed.push({ left, top: pin.top })
    return left === pin.left ? pin : { ...pin, left }
  })
}

/** The composer beside its anchor: to the right of the pin; when the
 *  right has no room, to the left of what the comment is about (`avoid`,
 *  the shape's box on the sheet), then above it, then below it — so a pin
 *  at an element's corner never has its composer laid over the element
 *  while the sheet has room anywhere around it; failing all, to the left
 *  of the pin. Never off the sheet in either axis. */
export const placeBeside = (
  anchor: { left: number; top: number },
  size: { width: number; height: number },
  room: { width: number; height: number },
  avoid?: { left: number; right: number; top: number; bottom: number },
  gap = 12,
  margin = 8,
): { left: number; top: number } => {
  const level = clamp(anchor.top - PIN_PX, margin, Math.max(margin, room.height - size.height - margin))
  const right = anchor.left + PIN_PX + gap
  if (right + size.width <= room.width - margin) return { left: right, top: level }
  const fallback = { left: clamp(anchor.left - gap - size.width, margin, Math.max(margin, room.width - size.width - margin)), top: level }
  if (avoid === undefined) return fallback
  const besideLeft = avoid.left - gap - size.width
  if (besideLeft >= margin) return { left: besideLeft, top: level }
  /* Above or below what it is about, its right edge on the pin's. */
  const across = clamp(anchor.left + PIN_PX - size.width, margin, Math.max(margin, room.width - size.width - margin))
  const above = avoid.top - gap - size.height
  if (above >= margin) return { left: across, top: above }
  const below = avoid.bottom + gap
  if (below + size.height <= room.height - margin) return { left: across, top: below }
  return fallback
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

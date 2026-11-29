import { clamp } from "../kit/measure"
import type { Box } from "../transcript/scroll"

const GAP_PX = 12
export const MARGIN_PX = 8

type Place = { readonly left: number; readonly top: number }

type Room = { readonly width: number; readonly height: number }

const steppedAside = (left: number, top: number, placed: readonly Place[], step: number): number => {
  const hit = placed.find((other) => Math.abs(other.left - left) < step && Math.abs(other.top - top) < step)
  return hit === undefined ? left : steppedAside(hit.left + step, top, placed, step)
}

export const nearestPin = <Pin extends Place>(pins: readonly Pin[], at: Place, half: number): Pin | null =>
  pins.reduce<Pin | null>((was, pin) => {
    const away = Math.hypot(pin.left + half - at.left, pin.top - half - at.top)
    return was === null || away < Math.hypot(was.left + half - at.left, was.top - half - at.top) ? pin : was
  }, null)

export const spreadPins = <Pin extends Place>(pins: readonly Pin[], step: number): Pin[] => {
  const placed: Place[] = []
  return pins.map((pin) => {
    const left = steppedAside(pin.left, pin.top, placed, step)
    placed.push({ left, top: pin.top })
    return left === pin.left ? pin : { ...pin, left }
  })
}

const within = (start: number, length: number, room: number): number => clamp(start, MARGIN_PX, Math.max(MARGIN_PX, room - length - MARGIN_PX))

const fits = (start: number, length: number, room: number): boolean => start >= MARGIN_PX && start + length <= room - MARGIN_PX

const crosses = (place: Place, size: Room, box: Box): boolean => place.left < box.x + box.width && box.x < place.left + size.width && place.top < box.y + box.height && box.y < place.top + size.height

export const placeBeside = (anchor: Place, pin: number, size: Room, room: Room, kept: readonly Box[]): Place => {
  const top = within(anchor.top - pin, size.height, room.height)
  const across = within(anchor.left, size.width, room.width)
  const clear: readonly Box[] = [{ x: anchor.left, y: anchor.top - pin, width: pin, height: pin }, ...kept]
  const beside: readonly Place[] = [
    { left: anchor.left + pin + GAP_PX, top },
    { left: anchor.left - GAP_PX - size.width, top },
  ]
  const over: readonly Place[] = [
    { left: across, top: anchor.top + GAP_PX },
    { left: across, top: anchor.top - pin - GAP_PX - size.height },
  ]
  const tried = [...beside.filter((side) => fits(side.left, size.width, room.width)), ...over.filter((side) => fits(side.top, size.height, room.height))]
  return tried.find((side) => !clear.some((box) => crosses(side, size, box))) ?? { left: across, top }
}

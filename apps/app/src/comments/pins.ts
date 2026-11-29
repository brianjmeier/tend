export const PIN_PX = 24
export const PIN_COLLIDE_PX = 18
export const PIN_STEP_PX = 22
export const PIN_STEP_TOUCH_PX = 44

const GAP_PX = 12
const MARGIN_PX = 8
const MOST_STEPS = 200

type Place = { readonly left: number; readonly top: number }

type Room = { readonly width: number; readonly height: number }

export const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high)

const steppedAside = (left: number, top: number, placed: readonly Place[], step: number, collide: number, steps: number): number => {
  const hit = placed.find((other) => Math.abs(other.left - left) < collide && Math.abs(other.top - top) < collide)
  return hit === undefined || steps >= MOST_STEPS ? left : steppedAside(hit.left + step, top, placed, step, collide, steps + 1)
}

export const spreadPins = <Pin extends Place>(pins: readonly Pin[], step: number): Pin[] => {
  const placed: Place[] = []
  const collide = Math.max(PIN_COLLIDE_PX, step - (PIN_STEP_PX - PIN_COLLIDE_PX))
  return pins.map((pin) => {
    const left = steppedAside(pin.left, pin.top, placed, step, collide, 0)
    placed.push({ left, top: pin.top })
    return left === pin.left ? pin : { ...pin, left }
  })
}

export const placeBeside = (anchor: Place, size: Room, room: Room): Place => {
  const top = clamp(anchor.top - PIN_PX, MARGIN_PX, Math.max(MARGIN_PX, room.height - size.height - MARGIN_PX))
  const right = anchor.left + PIN_PX + GAP_PX
  if (right + size.width <= room.width - MARGIN_PX) return { left: right, top }
  return { left: clamp(anchor.left - GAP_PX - size.width, MARGIN_PX, Math.max(MARGIN_PX, room.width - size.width - MARGIN_PX)), top }
}

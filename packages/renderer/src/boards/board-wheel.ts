export const ZOOM_PER_100PX = 1.2

export const WHEEL_LINE_PX = 16

export type WheelDelta = { readonly deltaX: number; readonly deltaY: number; readonly deltaMode: number }

const unitOf = (mode: number, page: number): number => {
  if (mode === 1) return WHEEL_LINE_PX
  if (mode === 2) return page
  return 1
}

export const wheelPixels = (wheel: WheelDelta, page: number): { readonly x: number; readonly y: number } => {
  const unit = unitOf(wheel.deltaMode, page)
  return { x: wheel.deltaX * unit, y: wheel.deltaY * unit }
}

export const pinchWheelDeltaY = (ratio: number): number => (-100 * Math.log(ratio)) / Math.log(ZOOM_PER_100PX)

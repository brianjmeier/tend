
export type ScreenBox = { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

export const shownBox = (
  camera: { readonly x: number; readonly y: number; readonly scale: number },
  viewport: { readonly width: number; readonly height: number },
): ScreenBox => ({
  x: (0 - camera.x) / camera.scale,
  y: (0 - camera.y) / camera.scale,
  w: viewport.width / camera.scale,
  h: viewport.height / camera.scale,
})

export const boxesTouch = (a: ScreenBox, b: ScreenBox): boolean =>
  a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h

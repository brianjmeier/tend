/**
 * What the camera shows (BD-53): the board's rectangle inside the sheet's
 * viewport, and whether a shape's box touches it. A Mermaid shape off
 * screen asks for no drawing, so a board whose only diagram lies outside
 * the camera never loads Mermaid (Brian, 2026-09-23). Pure, so a test
 * reads it plainly and the canvas asks it once per render.
 */

export type ScreenBox = { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

/** The board rectangle a camera shows in a viewport of that size: the
 *  sheet's `viewBox`. The camera's offset is in screen px, so the origin
 *  is its negation over the scale. */
export const shownBox = (
  camera: { readonly x: number; readonly y: number; readonly scale: number },
  viewport: { readonly width: number; readonly height: number },
): ScreenBox => ({
  x: (0 - camera.x) / camera.scale,
  y: (0 - camera.y) / camera.scale,
  w: viewport.width / camera.scale,
  h: viewport.height / camera.scale,
})

/** The two boxes share any area or an edge. */
export const boxesTouch = (a: ScreenBox, b: ScreenBox): boolean =>
  a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h

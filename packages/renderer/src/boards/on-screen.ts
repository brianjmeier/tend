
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

export type PageShowing = "live" | "stand-in" | "hidden"

export const PAGE_LIVE_SCALE = 0.35
export const PAGES_LIVE_AT_ANY_SCALE = 4
export const PAGE_MARGIN_PX = 240

export const pageShowings = (
  pages: readonly (ScreenBox & { readonly id: string })[],
  camera: { readonly x: number; readonly y: number; readonly scale: number },
  viewport: { readonly width: number; readonly height: number },
): ReadonlyMap<string, PageShowing> => {
  const shown = shownBox({ x: camera.x + PAGE_MARGIN_PX, y: camera.y + PAGE_MARGIN_PX, scale: camera.scale }, { width: viewport.width + 2 * PAGE_MARGIN_PX, height: viewport.height + 2 * PAGE_MARGIN_PX })
  const near = new Set(pages.filter((page) => boxesTouch(page, shown)).map((page) => page.id))
  const nearShowing: PageShowing = camera.scale >= PAGE_LIVE_SCALE || near.size <= PAGES_LIVE_AT_ANY_SCALE ? "live" : "stand-in"
  return new Map(pages.map((page) => [page.id, near.has(page.id) ? nearShowing : "hidden"]))
}

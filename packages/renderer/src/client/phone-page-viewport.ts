/** The system bars and display cutout around the page, in CSS pixels. */
export type SystemBarInsets = {
  readonly top: number
  readonly right: number
  readonly bottom: number
  readonly left: number
}

/** Where the bars stand now; null where the shell does not say. */
export type ReadSystemBars = () => SystemBarInsets | null

const SIDES = ["top", "right", "bottom", "left"] as const

/** Android's WebView reports only the display cutout through
 *  `env(safe-area-inset-*)`, so a landscape page drawn edge to edge sits
 *  under the status bar and the gesture handle. The generated activity
 *  publishes the bars as `TendSystemBars.insets()`; any other host has none. */
export const androidSystemBars = (view: Window): ReadSystemBars => () => {
  const bridge: unknown = Reflect.get(view, "TendSystemBars")
  if (typeof bridge !== "object" || bridge === null) return null
  const insets: unknown = Reflect.get(bridge, "insets")
  if (typeof insets !== "function") return null
  const said: unknown = JSON.parse(String(insets.call(bridge)))
  if (typeof said !== "object" || said === null) return null
  const sides = SIDES.map((side) => Reflect.get(said, side))
  if (!sides.every((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0)) return null
  const [top, right, bottom, left] = sides
  return { top: top!, right: right!, bottom: bottom!, left: left! }
}

/** Keep layout width stable while the visual viewport leaves room for the keyboard.
 * Board gestures stay on their own SVG; the surrounding page never magnifies. */
export const installPhonePageViewport = (
  root: HTMLElement,
  page: Document,
  viewport: VisualViewport | undefined,
  readSystemBars: ReadSystemBars,
): (() => void) => {
  const view = page.defaultView
  let frame: number | undefined
  const revealInput = (): void => {
    frame = undefined
    const input = page.activeElement
    if (input === null || !root.contains(input) || !input.matches("input, textarea, [contenteditable=true]")) return
    const bounds = input.getBoundingClientRect()
    const visible = root.getBoundingClientRect()
    // A very short landscape viewport cannot fit both chrome and an editor.
    // Scroll only this page container; never pan the browser or transcript.
    if (bounds.bottom > visible.bottom) root.scrollTop += Math.ceil(bounds.bottom - visible.bottom)
    else if (bounds.top < visible.top) root.scrollTop -= Math.ceil(visible.top - bounds.top)
  }
  const scheduleReveal = (): void => {
    if (frame !== undefined) view?.cancelAnimationFrame(frame)
    frame = view?.requestAnimationFrame(revealInput)
  }
  const holdScale = (event: Event): void => event.preventDefault()
  const holdSystemBars = (): void => {
    const bars = readSystemBars()
    for (const side of SIDES) {
      if (bars === null) root.style.removeProperty(`--system-inset-${side}`)
      else root.style.setProperty(`--system-inset-${side}`, `${bars[side]}px`)
    }
  }
  const holdViewport = (): void => {
    root.style.setProperty("--phone-layout-width", `${page.documentElement.clientWidth}px`)
    holdSystemBars()
    if (viewport !== undefined) {
      root.style.setProperty("--phone-layout-height", `${viewport.height}px`)
      root.style.setProperty("--phone-layout-top", `${viewport.offsetTop}px`)
      // Below this, preserve enough layout for the chrome and editor and let
      // the root scroll, instead of collapsing the conversation to zero height.
      root.style.setProperty("--phone-layout-min-height", "240px")
    }
    scheduleReveal()
  }
  const gestureOptions: AddEventListenerOptions = { passive: false }

  page.addEventListener("gesturestart", holdScale, gestureOptions)
  page.addEventListener("gesturechange", holdScale, gestureOptions)
  page.addEventListener("gestureend", holdScale, gestureOptions)
  page.addEventListener("focusin", scheduleReveal)
  viewport?.addEventListener("resize", holdViewport)
  viewport?.addEventListener("scroll", holdViewport)
  page.defaultView?.addEventListener("resize", holdViewport)
  holdViewport()

  return () => {
    page.removeEventListener("gesturestart", holdScale, gestureOptions)
    page.removeEventListener("gesturechange", holdScale, gestureOptions)
    page.removeEventListener("gestureend", holdScale, gestureOptions)
    page.removeEventListener("focusin", scheduleReveal)
    if (frame !== undefined) view?.cancelAnimationFrame(frame)
    viewport?.removeEventListener("resize", holdViewport)
    viewport?.removeEventListener("scroll", holdViewport)
    page.defaultView?.removeEventListener("resize", holdViewport)
    root.style.removeProperty("--phone-layout-width")
    root.style.removeProperty("--phone-layout-height")
    root.style.removeProperty("--phone-layout-top")
    root.style.removeProperty("--phone-layout-min-height")
    for (const side of SIDES) root.style.removeProperty(`--system-inset-${side}`)
  }
}

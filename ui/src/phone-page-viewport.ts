/** Keeps the installed phone page on the layout viewport. Board gestures
 * stay on their own touch-none SVG; the page around them never magnifies. */
export const installPhonePageViewport = (
  root: HTMLElement,
  page: Document = document,
  viewport: VisualViewport | undefined = window.visualViewport ?? undefined,
): (() => void) => {
  const holdScale = (event: Event): void => event.preventDefault()
  const holdWidth = (): void => {
    root.style.setProperty("--phone-layout-width", `${page.documentElement.clientWidth}px`)
  }
  const gestureOptions: AddEventListenerOptions = { passive: false }

  page.addEventListener("gesturestart", holdScale, gestureOptions)
  page.addEventListener("gesturechange", holdScale, gestureOptions)
  page.addEventListener("gestureend", holdScale, gestureOptions)
  viewport?.addEventListener("resize", holdWidth)
  holdWidth()

  return () => {
    page.removeEventListener("gesturestart", holdScale, gestureOptions)
    page.removeEventListener("gesturechange", holdScale, gestureOptions)
    page.removeEventListener("gestureend", holdScale, gestureOptions)
    viewport?.removeEventListener("resize", holdWidth)
    root.style.removeProperty("--phone-layout-width")
  }
}

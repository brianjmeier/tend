/** Keep layout width stable while the visual viewport leaves room for the keyboard.
 * Board gestures stay on their own SVG; the surrounding page never magnifies. */
export const installPhonePageViewport = (
  root: HTMLElement,
  page: Document = document,
  viewport: VisualViewport | undefined = window.visualViewport ?? undefined,
): (() => void) => {
  const holdScale = (event: Event): void => event.preventDefault()
  const holdViewport = (): void => {
    root.style.setProperty("--phone-layout-width", `${page.documentElement.clientWidth}px`)
    if (viewport !== undefined) {
      root.style.setProperty("--phone-layout-height", `${viewport.height}px`)
      root.style.setProperty("--phone-layout-top", `${viewport.offsetTop}px`)
    }
  }
  const gestureOptions: AddEventListenerOptions = { passive: false }

  page.addEventListener("gesturestart", holdScale, gestureOptions)
  page.addEventListener("gesturechange", holdScale, gestureOptions)
  page.addEventListener("gestureend", holdScale, gestureOptions)
  viewport?.addEventListener("resize", holdViewport)
  viewport?.addEventListener("scroll", holdViewport)
  page.defaultView?.addEventListener("resize", holdViewport)
  holdViewport()

  return () => {
    page.removeEventListener("gesturestart", holdScale, gestureOptions)
    page.removeEventListener("gesturechange", holdScale, gestureOptions)
    page.removeEventListener("gestureend", holdScale, gestureOptions)
    viewport?.removeEventListener("resize", holdViewport)
    viewport?.removeEventListener("scroll", holdViewport)
    page.defaultView?.removeEventListener("resize", holdViewport)
    root.style.removeProperty("--phone-layout-width")
    root.style.removeProperty("--phone-layout-height")
    root.style.removeProperty("--phone-layout-top")
  }
}

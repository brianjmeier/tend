export const following = (onMove: (event: PointerEvent) => void, onLand: (event: PointerEvent) => void, onCancel: () => void): void => {
  const stop = (): void => {
    window.removeEventListener("pointermove", onMove)
    window.removeEventListener("pointerup", land)
    window.removeEventListener("pointercancel", cancel)
  }
  const land = (landed: PointerEvent): void => {
    stop()
    onLand(landed)
  }
  const cancel = (): void => {
    stop()
    onCancel()
  }
  window.addEventListener("pointermove", onMove)
  window.addEventListener("pointerup", land)
  window.addEventListener("pointercancel", cancel)
}

export type MovedBy = "keys" | "pointer"

export const movedByIn = (view: Window, root: HTMLElement): (() => void) => {
  const by = (moved: MovedBy) => (): void => {
    root.dataset.movedBy = moved
  }
  const keys = by("keys")
  const pointer = by("pointer")
  view.addEventListener("keydown", keys, true)
  view.addEventListener("pointerdown", pointer, true)
  return () => {
    view.removeEventListener("keydown", keys, true)
    view.removeEventListener("pointerdown", pointer, true)
  }
}

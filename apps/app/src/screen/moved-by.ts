export type MovedBy = "keys" | "pointer";

export const movedByIn = (view: Window, root: HTMLElement): (() => void) => {
  const by = (moved: MovedBy) => (): void => {
    if (root.dataset.movedBy !== moved) root.dataset.movedBy = moved;
  };
  const keys = by("keys");
  const pointer = by("pointer");
  view.addEventListener("keydown", keys, true);
  view.addEventListener("pointerdown", pointer, true);
  view.addEventListener("pointermove", pointer, true);
  return () => {
    view.removeEventListener("keydown", keys, true);
    view.removeEventListener("pointerdown", pointer, true);
    view.removeEventListener("pointermove", pointer, true);
  };
};

import type { Direction, Size } from "./layout";

export const SMALLEST = 0.85;

export const ACROSS_FROM = 576;

export type Fit = {
  readonly direction: Direction | "column";
  readonly scale: number;
  readonly scrolls: boolean;
};

export const fitted = (
  room: number,
  across: Size,
  down: Size,
  column: Size,
): Fit => {
  if (room >= ACROSS_FROM && across.width * SMALLEST <= room)
    return {
      direction: "across",
      scale: Math.min(1, room / across.width),
      scrolls: false,
    };
  if (down.width * SMALLEST <= room)
    return {
      direction: "down",
      scale: Math.min(1, room / down.width),
      scrolls: false,
    };
  if (column.width * SMALLEST > room)
    return { direction: "column", scale: 1, scrolls: true };
  return {
    direction: "column",
    scale: Math.min(1, room / column.width),
    scrolls: false,
  };
};

const shownAt = (pane: Size, drawing: Size): number =>
  Math.min(1, pane.width / drawing.width, pane.height / drawing.height);

export const LEAN = 1.2;

export const shaped = (pane: Size, across: Size, down: Size): Fit => {
  const lean = pane.width >= pane.height ? LEAN : 1;
  return {
    direction:
      shownAt(pane, down) > shownAt(pane, across) * lean ? "down" : "across",
    scale: 1,
    scrolls: false,
  };
};

import type { Seen } from "./seen";

export type Direction = "up" | "down" | "left" | "right";

const NOTCH = 120;
const MOST_NOTCHES = 50;
const SCREEN = 0.8;

const lengthOf = ({ size }: Seen, direction: Direction): number =>
  direction === "up" || direction === "down" ? size.height : size.width;

export const screenIn = (seen: Seen, direction: Direction): number =>
  Math.min(
    MOST_NOTCHES,
    Math.max(1, Math.round((lengthOf(seen, direction) * SCREEN) / NOTCH)),
  );

const MEASURED = /✅ Scrolled \w+ about (\d+) pt\b/;

export const scrollWords = (
  seen: Seen,
  direction: Direction,
  driver: string,
): string => {
  const points = MEASURED.exec(driver)?.[1];
  if (points === undefined)
    return "Scroll sent. Tend cannot tell how far it went, or whether it did: compare the picture with the one before.";
  const tenths = Math.round((Number(points) / lengthOf(seen, direction)) * 10);
  return tenths === 0
    ? `Scrolled ${direction} by a little.`
    : `Scrolled ${direction} by about ${tenths / 10} of the window.`;
};

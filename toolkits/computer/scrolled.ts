import type { Seen } from "./seen";

export type Direction = "up" | "down" | "left" | "right";

/** One turn of the wheel, as the driver sends it. */
const NOTCH = 120;
const MOST_NOTCHES = 50;
/** So much of a screen that what stood at one edge still shows at the other. */
const SCREEN = 0.8;

const lengthOf = ({ size }: Seen, direction: Direction): number =>
  direction === "up" || direction === "down" ? size.height : size.width;

/** How many turns move a window by about a screen. */
export const screenIn = (seen: Seen, direction: Direction): number =>
  Math.min(
    MOST_NOTCHES,
    Math.max(1, Math.round((lengthOf(seen, direction) * SCREEN) / NOTCH)),
  );

/** The driver measures it in some apps, and says so only in words. */
const MEASURED = /✅ Scrolled \w+ about (\d+) pt\b/;

/** How far a scroll went, which only the driver can tell: what else changes in a window looks the same from here. */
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

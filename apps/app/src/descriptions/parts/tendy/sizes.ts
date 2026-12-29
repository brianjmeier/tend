import { INSET_PX } from "../../../kit/inset";
import type { Size } from "../../../kit/measure";
import type { TendyId } from "../../../../../../packages/protocol/src/index";
import type { Shown } from "../../seats";

export type Kept = {
  readonly open: boolean;
  readonly width: number;
  readonly height: number;
};

export type Grip = "corner" | "top" | "side";

export type Mode = "turns" | "split" | "side";

export type Step = {
  readonly to: Kept;
  readonly words: string;
  readonly grows: boolean;
};

export const TENDY_PX = 48;

export const GAP_PX = 8;

/** What a Tendy at rest takes of the foot of its pane. */
export const STRIP_PX = INSET_PX + TENDY_PX + GAP_PX;

const COMPOSER_PX = 400;

const LAST_EXCHANGE_PX = 256;

const SIDE_ROOM_WIDTH = 600;

const SIDE_ROOM_HEIGHT = 360;

const SPLIT_ROOM_HEIGHT = 500;

const LEAST_STEP_PX = 24;

const EVEN = 0.001;

export const CLOSED: Kept = { open: false, width: 1 / 3, height: 1 };

const BIGGER = "Make it bigger";

const SMALLER = "Make it smaller";

export const readingOf = (kept: Kept): Kept => ({
  open: true,
  width: kept.width,
  height: kept.height < EVEN ? CLOSED.height : kept.height,
});

export const bubbleKey = (tendy: TendyId): string => `tend.bubble.${tendy}`;

const clamp = (value: number): number => Math.min(1, Math.max(0, value));

export const roomOf = (pane: Size): Size => ({
  width: Math.max(0, pane.width - 2 * INSET_PX),
  height: Math.max(0, pane.height - INSET_PX - STRIP_PX),
});

export const modeOf = (pane: Size): Mode => {
  const room = roomOf(pane);
  if (
    room.width >= SIDE_ROOM_WIDTH &&
    (pane.height === 0 || room.height >= SIDE_ROOM_HEIGHT)
  )
    return "side";
  if (room.height >= SPLIT_ROOM_HEIGHT) return "split";
  return "turns";
};

export const noRoomBeside = (pane: Size): boolean => modeOf(pane) !== "side";

export const coversPane = (kept: Kept, pane: Size): boolean =>
  kept.open &&
  kept.height >= 1 - EVEN &&
  (noRoomBeside(pane) || pixelsOf(kept, pane).width >= roomOf(pane).width - 1);

export const shownIn = (size: Kept, settled: Kept, pane: Size): Shown => ({
  asks: coversPane(settled, pane) ? "shown" : "left to the garden",
  transcript: size.height < EVEN ? "hidden" : "shown",
});

type Share = { readonly width: number; readonly height: number };

const stepsIn = (pane: Size): readonly Share[] => {
  const room = roomOf(pane);
  const mode = modeOf(pane);
  if (mode === "turns")
    return [
      { width: 1, height: 0 },
      { width: 1, height: 1 },
    ];
  if (mode === "split")
    return [
      { width: 1, height: 0 },
      { width: 1, height: shareOf(pane.height / 2, room.height) },
      { width: 1, height: 1 },
    ];
  const composer = clamp(COMPOSER_PX / room.width);
  const reading = clamp(Math.max(COMPOSER_PX, room.width / 3) / room.width);
  return [
    { width: composer, height: 0 },
    {
      width: composer,
      height: Math.max(0.4, shareOf(LAST_EXCHANGE_PX, room.height)),
    },
    { width: reading, height: 1 },
    { width: Math.max(reading, 2 / 3), height: 1 },
    { width: 1, height: 1 },
  ];
};

const holds = (step: Share, kept: Share): boolean =>
  step.width >= kept.width - EVEN && step.height >= kept.height - EVEN;

const apart = (step: Share, kept: Share, room: Size): boolean =>
  Math.max(
    Math.abs(step.width - kept.width) * room.width,
    Math.abs(step.height - kept.height) * room.height,
  ) >= LEAST_STEP_PX;

const shownOf = (kept: Kept, pane: Size): Share => ({
  width: shareOf(pixelsOf(kept, pane).width, roomOf(pane).width),
  height: kept.height,
});

export const smallestOf = (kept: Kept, pane: Size): Kept => ({
  ...kept,
  ...stepsIn(pane)[0]!,
});

export const aboveSmallest = (kept: Kept): boolean =>
  kept.open && kept.height >= EVEN;

export const stepOf = (kept: Kept, pane: Size): Step => {
  const all = stepsIn(pane);
  const at = shownOf(kept, pane);
  const room = roomOf(pane);
  const next = all.find((step) => holds(step, at) && apart(step, at, room));
  if (next === undefined)
    return { to: smallestOf(kept, pane), words: SMALLER, grows: false };
  return { to: { ...kept, ...next }, words: BIGGER, grows: true };
};

export const smallerOf = (kept: Kept, pane: Size): Kept | null => {
  if (!kept.open) return null;
  const at = shownOf(kept, pane);
  const room = roomOf(pane);
  const below = stepsIn(pane).filter(
    (step) => holds(at, step) && apart(step, at, room),
  );
  const next = below.at(-1);
  return next === undefined ? null : { ...kept, ...next };
};

export const besideOf = (kept: Kept, pane: Size): number =>
  kept.open && !noRoomBeside(pane) && !coversPane(kept, pane)
    ? pixelsOf(kept, pane).width + INSET_PX
    : 0;

export const bubbleStyleOf = (
  kept: Kept,
  pane: Size,
): {
  readonly width: number;
  readonly height: number | undefined;
  readonly maxHeight: number;
} => {
  const size = pixelsOf(kept, pane);
  return {
    width: size.width,
    height: kept.height < EVEN ? undefined : size.height,
    maxHeight: roomOf(pane).height,
  };
};

export const pixelsOf = (kept: Kept, pane: Size): Size => {
  const room = roomOf(pane);
  const width = noRoomBeside(pane)
    ? room.width
    : Math.min(room.width, Math.max(COMPOSER_PX, kept.width * room.width));
  return {
    width: Math.round(width),
    height: Math.round(kept.height * room.height),
  };
};

const shareOf = (pixels: number, room: number): number =>
  room === 0 ? 0 : clamp(pixels / room);

export type Gripped = { readonly from: Kept; readonly least: number };

export const grippedAt = (
  kept: Kept,
  pane: Size,
  shown: number,
  transcript: number,
): Gripped => {
  const room = roomOf(pane).height;
  return {
    from: kept.height < EVEN ? { ...kept, height: shareOf(shown, room) } : kept,
    least: shareOf(shown - transcript, room),
  };
};

export const draggedTo = (
  { from, least }: Gripped,
  pane: Size,
  by: { readonly x: number; readonly y: number },
  grip: Grip,
): Kept => {
  const room = roomOf(pane);
  const width =
    grip === "top"
      ? from.width
      : shareOf(from.width * room.width - by.x, room.width);
  const height = shareOf(from.height * room.height - by.y, room.height);
  if (grip === "side") return { open: from.open, width, height: from.height };
  return { open: from.open, width, height: height > least ? height : 0 };
};

export const settledAt = (size: Kept, pane: Size): Kept => {
  const short = (1 - size.height) * roomOf(pane).height;
  return noRoomBeside(pane) && short < LEAST_STEP_PX
    ? { ...size, height: 1 }
    : size;
};

const NOTICE_PX = 96;

/** Whether a notice stands above the bubble: it holds no talk to stand over, or leaves enough room. */
export const noticeAbove = (size: Kept, pane: Size): boolean =>
  size.open &&
  (!aboveSmallest(size) ||
    roomOf(pane).height - pixelsOf(size, pane).height >= NOTICE_PX);

export const pulledHeightOf = (size: Kept, pane: Size): string | undefined =>
  size.height < EVEN
    ? undefined
    : `calc(100% - ${Math.round((1 - size.height) * roomOf(pane).height)}px)`;

const isShare = (value: unknown): value is number =>
  typeof value === "number" && value >= 0 && value <= 1;

export const keptBubbleOf = (value: unknown): Kept | null => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const { open, width, height } = value as Record<string, unknown>;
  if (typeof open !== "boolean" || !isShare(width) || !isShare(height))
    return null;
  return { open, width, height };
};

export const firstBubbleIn = (pane: Size): Kept =>
  noRoomBeside(pane) ? CLOSED : readingOf(CLOSED);

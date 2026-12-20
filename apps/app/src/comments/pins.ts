import { clamp } from "../kit/measure";
import type { Box } from "../transcript/scroll";

const GAP_PX = 12;
export const MARGIN_PX = 8;

type Place = { readonly left: number; readonly top: number };

type Room = { readonly width: number; readonly height: number };

const steppedAside = (
  left: number,
  top: number,
  placed: readonly Place[],
  step: number,
): number => {
  const hit = placed.find(
    (other) =>
      Math.abs(other.left - left) < step && Math.abs(other.top - top) < step,
  );
  return hit === undefined
    ? left
    : steppedAside(hit.left + step, top, placed, step);
};

export const nearestPin = <Pin extends Place>(
  pins: readonly Pin[],
  at: Place,
  half: number,
): Pin | null =>
  pins.reduce<Pin | null>((was, pin) => {
    const away = Math.hypot(pin.left + half - at.left, pin.top - half - at.top);
    return was === null ||
      away < Math.hypot(was.left + half - at.left, was.top - half - at.top)
      ? pin
      : was;
  }, null);

export const spreadPins = <Pin extends Place>(
  pins: readonly Pin[],
  step: number,
): Pin[] => {
  const placed: Place[] = [];
  return pins.map((pin) => {
    const left = steppedAside(pin.left, pin.top, placed, step);
    placed.push({ left, top: pin.top });
    return left === pin.left ? pin : { ...pin, left };
  });
};

const within = (start: number, length: number, room: number): number =>
  clamp(start, MARGIN_PX, Math.max(MARGIN_PX, room - length - MARGIN_PX));

const fits = (start: number, length: number, room: number): boolean =>
  start >= MARGIN_PX && start + length <= room - MARGIN_PX;

const coverOf = (place: Place, size: Room, box: Box): number =>
  Math.max(
    0,
    Math.min(place.left + size.width, box.x + box.width) -
      Math.max(place.left, box.x),
  ) *
  Math.max(
    0,
    Math.min(place.top + size.height, box.y + box.height) -
      Math.max(place.top, box.y),
  );

const pinnedAt = (anchor: Place, pin: number): Box => ({
  x: anchor.left,
  y: anchor.top - pin,
  width: pin,
  height: pin,
});

const sidesOf = (
  anchor: Place,
  pin: number,
  size: Room,
  room: Room,
): { readonly beside: readonly Place[]; readonly over: readonly Place[] } => {
  const top = within(anchor.top - pin, size.height, room.height);
  const across = within(anchor.left, size.width, room.width);
  return {
    beside: [
      { left: anchor.left + pin + GAP_PX, top },
      { left: anchor.left - GAP_PX - size.width, top },
    ],
    over: [
      { left: across, top: anchor.top + GAP_PX },
      { left: across, top: anchor.top - pin - GAP_PX - size.height },
    ],
  };
};

const reach = (anchor: Place, place: Place, size: Room): number =>
  Math.hypot(
    Math.max(
      place.left - anchor.left,
      0,
      anchor.left - place.left - size.width,
    ),
    Math.max(place.top - anchor.top, 0, anchor.top - place.top - size.height),
  );

const aroundOf = (
  anchor: Place,
  pin: number,
  size: Room,
  room: Room,
  about: Box,
): readonly Place[] => {
  const top = within(anchor.top - pin, size.height, room.height);
  const across = within(anchor.left + pin - size.width, size.width, room.width);
  return [
    { left: about.x - GAP_PX - size.width, top },
    { left: about.x + about.width + GAP_PX, top },
    { left: across, top: about.y - GAP_PX - size.height },
    { left: across, top: about.y + about.height + GAP_PX },
  ];
};

export const freeBeside = (
  anchor: Place,
  pin: number,
  size: Room,
  room: Room,
  kept: readonly Box[],
  about: Box | null,
): Place | null => {
  const { beside, over } = sidesOf(anchor, pin, size, room);
  const clear: readonly Box[] =
    about === null
      ? [pinnedAt(anchor, pin), ...kept]
      : [pinnedAt(anchor, pin), about, ...kept];
  const isClear = (side: Place): boolean =>
    clear.every((box) => coverOf(side, size, box) === 0);
  const tried = [
    ...beside.filter((side) => fits(side.left, size.width, room.width)),
    ...over.filter((side) => fits(side.top, size.height, room.height)),
  ];
  const around =
    about === null
      ? []
      : aroundOf(anchor, pin, size, room, about).filter(
          (side) =>
            fits(side.left, size.width, room.width) &&
            fits(side.top, size.height, room.height) &&
            isClear(side),
        );
  const nearest = around.reduce<Place | null>(
    (best, side) =>
      best === null || reach(anchor, side, size) < reach(anchor, best, size)
        ? side
        : best,
    null,
  );
  return tried.find(isClear) ?? nearest;
};

export const placeClear = (
  card: Box,
  bar: Box,
  size: Room,
  room: Room,
  from: number,
): Place => {
  const across = within(card.x, size.width, room.width);
  const top = Math.max(bar.y + bar.height + GAP_PX, from);
  const tried: readonly Place[] = [
    { left: bar.x + bar.width - size.width, top },
    { left: card.x + card.width + GAP_PX, top },
    { left: card.x - GAP_PX - size.width, top },
    { left: across, top: card.y + card.height + GAP_PX },
    { left: across, top: card.y - GAP_PX - size.height },
  ];
  const free = tried.find(
    (side) =>
      fits(side.left, size.width, room.width) &&
      fits(side.top, size.height, room.height) &&
      coverOf(side, size, card) === 0 &&
      coverOf(side, size, bar) === 0,
  );
  const held = tried.map((side) => ({
    left: within(side.left, size.width, room.width),
    top: within(side.top, size.height, room.height),
  }));
  return (
    free ??
    held.reduce((least, side) =>
      coverOf(side, size, card) < coverOf(least, size, card) ? side : least,
    )
  );
};

export const placeBeside = (
  anchor: Place,
  pin: number,
  size: Room,
  room: Room,
  kept: readonly Box[],
  about: Box | null,
): Place => {
  const { beside, over } = sidesOf(anchor, pin, size, room);
  const pinned = pinnedAt(anchor, pin);
  const held = [...beside, ...over].map((side) => ({
    left: within(side.left, size.width, room.width),
    top: within(side.top, size.height, room.height),
  }));
  return (
    freeBeside(anchor, pin, size, room, kept, about) ??
    held.reduce((least, side) =>
      coverOf(side, size, pinned) < coverOf(least, size, pinned) ? side : least,
    )
  );
};

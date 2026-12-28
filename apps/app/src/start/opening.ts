import type { Palette } from "../../../../packages/view/src/index";
import type { Clock } from "../../../../packages/world/src/index";
import type { Entrances } from "../descriptions/arriving";
import {
  downTo,
  hungAt,
  loweredTo,
  ropeAt,
  swayingAt,
  upFrom,
  type Leg,
  type Rope,
} from "../face/rappel";
import { ROOT, SPRITE } from "../face/rider";
import { readKept, writeKept } from "../composer/stash";
import { clamp, type Size } from "../kit/measure";
import type { Point } from "../kit/pointer-drag";
import type { Place } from "../shell/tabs";
import type { Box } from "../transcript/scroll";

/** What a window waits for: as the page has it, and as Tendy says it. */
export type Waits = { readonly words: string; readonly says: string };

export type Screen =
  | { readonly kind: "waiting"; readonly waits: Waits }
  | { readonly kind: "notice" }
  | { readonly kind: "garden" };

export type Corner = {
  readonly palette: Palette;
  readonly box: () => Box;
};

export type Room = () => Size;

export type Tendy =
  | { readonly kind: "away" }
  | { readonly kind: "rope"; readonly leg: Leg; readonly since: number }
  | { readonly kind: "stands"; readonly box: Box; readonly leaves: boolean };

export type Cover =
  | { readonly kind: "off" }
  | { readonly kind: "on" }
  | { readonly kind: "lifts"; readonly at: number };

export type Shown =
  | { readonly kind: "over" }
  /** Nothing is drawn any more, and the press that ended it is still kept from the page. */
  | { readonly kind: "shielding" }
  | {
      readonly kind: "opening";
      readonly tendy: Tendy;
      readonly palette: Palette;
      readonly corner: Corner | null;
      readonly cover: Cover;
      readonly says: string | null;
    };

type Open = Extract<Shown, { readonly kind: "opening" }>;

export type OpeningPorts = {
  readonly clock: Pick<Clock, "monotonic" | "setTimeout" | "clearTimeout">;
  readonly still: () => boolean;
  readonly entrances: Entrances;
  readonly stood: Place;
  readonly drawn: (palette: Palette) => Promise<void>;
  readonly steady: (then: () => void) => void;
};

export type Opening = {
  readonly now: () => Shown;
  readonly watch: (changed: () => void) => () => void;
  readonly opens: (room: Room) => void;
  readonly shows: (screen: Screen) => () => void;
  readonly stands: (corner: Corner) => () => void;
  readonly holds: (corner: Corner) => boolean;
  readonly hurry: () => void;
  readonly press: () => void;
  readonly lift: () => void;
  readonly release: () => void;
  readonly resized: () => void;
};

export const WAITS_HERE: Waits = {
  words: "Waiting for Tend on this machine to answer.",
  says: "I'm waiting for this machine to answer",
};
export const WAITS_THERE: Waits = {
  words: "Waiting for the computer to answer.",
  says: "I'm waiting for the computer to answer",
};

export const DRAWN_LIMIT_MS = 1_000;
export const PATIENCE_MS = 3_000;
// Tendy is on its way down for as long as it keeps quiet.
const LOWERS_MS = PATIENCE_MS;
export const REVEAL_MS = 280;
// With Tendy already in its corner, only a short fade remains.
export const STANDING_REVEAL_MS = 100;
const CLIMBS_MS = 260;
const RETREATS_MS = 500;
const FINDS_MS = 150;
// A click comes this soon after the finger lifts, or not at all.
const CLICKS_MS = 400;
const LOWERS_TO = 0.6;
// Above the words of a page that tells what went wrong.
const NOTICES_AT = 0.3;
const ABOVE_PX = SPRITE.height;
const KNOT_ASIDE = SPRITE.width * 0.36;

const OVER: Shown = { kind: "over" };
const SHIELDING: Shown = { kind: "shielding" };

type Stood = {
  readonly right: number;
  readonly bottom: number;
  readonly palette: Palette;
};

// Where the corner is on every screen without its own insets.
const FIRST_STOOD: Stood = {
  right: 23.75,
  bottom: 22,
  palette: "home",
};

const isPalette = (value: unknown): value is Palette =>
  value === "home" || (typeof value === "string" && /^role-[1-6]$/.test(value));

const stoodOf = (value: unknown): Stood => {
  if (typeof value !== "object" || value === null) return FIRST_STOOD;
  const { right, bottom, palette } = value as Record<string, unknown>;
  return typeof right === "number" &&
    typeof bottom === "number" &&
    isPalette(palette)
    ? { right, bottom, palette }
    : FIRST_STOOD;
};

const boxFor = (stood: Stood, room: Size): Box => ({
  x: room.width - stood.right - SPRITE.width,
  y: room.height - stood.bottom - SPRITE.height,
  ...SPRITE,
});

const rootOf = (box: Box): Point => ({
  x: box.x + box.width * ROOT.x,
  y: box.y + box.height * ROOT.y,
});

const near = (one: Box, two: Box): boolean =>
  Math.abs(one.x - two.x) < 1 && Math.abs(one.y - two.y) < 1;

const landsIn = (from: Rope, knot: Point, to: Point): number =>
  clamp(180 + (Math.hypot(to.x - knot.x, to.y) - from.length) * 0.45, 280, 520);

export const openingOn = (ports: OpeningPorts): Opening => {
  const { clock, still, entrances, stood, drawn, steady } = ports;
  const watchers = new Set<() => void>();
  const screens = new Set<Screen>();
  const corners = new Set<Corner>();
  const timers = new Set<unknown>();
  const last = stoodOf(readKept(stood));
  let roomNow: Room | null = null;
  let sized: Size | null = null;
  let target: Box | null = null;
  let begun = false;
  let leaving = false;
  let hangsAt = LOWERS_TO;
  let lowering = false;
  let patient = false;
  let pressed = false;
  let clicking: unknown = null;
  let shown: Shown = {
    kind: "opening",
    tendy: { kind: "away" },
    palette: last.palette,
    corner: null,
    cover: { kind: "off" },
    says: null,
  };

  const changes = (change: Partial<Open>): void => {
    if (shown.kind !== "opening") return;
    shown = { ...shown, ...change };
    watchers.forEach((changed) => changed());
  };
  const after = (ms: number, act: () => void): void => {
    const timer = clock.setTimeout(() => {
      timers.delete(timer);
      if (shown.kind === "opening") act();
    }, ms);
    timers.add(timer);
  };
  const over = (): void => {
    if (shown.kind !== "opening") return;
    timers.forEach((timer) => clock.clearTimeout(timer));
    timers.clear();
    shown = pressed ? SHIELDING : OVER;
    watchers.forEach((changed) => changed());
  };
  const release = (): void => {
    pressed = false;
    if (clicking !== null) clock.clearTimeout(clicking);
    clicking = null;
    if (shown.kind !== "shielding") return;
    shown = OVER;
    watchers.forEach((changed) => changed());
  };
  const screen = (): Screen | null =>
    [...screens].find((one) => one.kind === "garden") ??
    [...screens][0] ??
    null;

  const knotIn = (room: Size): Point => ({
    x: rootOf(boxFor(last, room)).x - KNOT_ASIDE,
    y: 0,
  });
  const rides = (leg: Leg): void =>
    changes({ tendy: { kind: "rope", leg, since: clock.monotonic() } });
  const hangs = (): void => {
    lowering = false;
    if (roomNow === null) return;
    const room = roomNow();
    rides(swayingAt(knotIn(room), room.height * hangsAt));
  };
  const rideFrom = (leg: Leg, since: number): void => {
    changes({ tendy: { kind: "rope", leg, since } });
    after(since + leg.ms - clock.monotonic(), () => {
      if (leaving || shown.kind !== "opening") return;
      if (shown.tendy.kind === "rope" && shown.tendy.leg === leg) hangs();
    });
  };
  const lowers = (room: Size, since: number): void => {
    const hang = room.height * hangsAt;
    rideFrom(loweredTo(knotIn(room), ABOVE_PX, hang, LOWERS_MS), since);
    lowering = true;
  };
  const retreats = (): void => {
    if (hangsAt === NOTICES_AT) return;
    hangsAt = NOTICES_AT;
    if (roomNow === null || shown.kind !== "opening") return;
    if (shown.tendy.kind !== "rope") return;
    const { leg, since } = shown.tendy;
    const from = ropeAt(leg, clock.monotonic() - since);
    const length = roomNow().height * NOTICES_AT;
    lowering = false;
    rideFrom(hungAt(leg.knot, from, length, RETREATS_MS), clock.monotonic());
  };
  const nearest = (room: Size): Corner | null => {
    let found: Corner | null = null;
    let least = Infinity;
    for (const corner of corners) {
      const box = corner.box();
      const far = Math.hypot(room.width - box.x, room.height - box.y);
      if (box.width > 0 && far < least) [found, least] = [corner, far];
    }
    return found;
  };
  const ends = (takes: number): void => {
    changes({ cover: { kind: "lifts", at: clock.monotonic() }, says: null });
    after(takes, over);
  };
  const goes = (): void => {
    leaving = true;
    if (shown.kind !== "opening") return;
    if (shown.tendy.kind === "rope") {
      const { leg, since } = shown.tendy;
      const from = ropeAt(leg, clock.monotonic() - since);
      rides(upFrom(leg.knot, from, ABOVE_PX, CLIMBS_MS));
    } else if (shown.tendy.kind === "stands")
      changes({ tendy: { ...shown.tendy, leaves: true } });
    ends(shown.tendy.kind === "stands" ? STANDING_REVEAL_MS : REVEAL_MS);
  };
  const lands = (corner: Corner): void => {
    leaving = true;
    changes({ corner });
    steady(() => {
      if (shown.kind !== "opening" || roomNow === null) return;
      if (shown.corner !== corner) return;
      const box = corner.box();
      const room = roomNow();
      target = box;
      writeKept(stood, {
        right: room.width - box.x - box.width,
        bottom: room.height - box.y - box.height,
        palette: corner.palette,
      } satisfies Stood);
      if (shown.tendy.kind !== "rope") {
        if (shown.tendy.kind === "stands")
          changes({
            tendy: { ...shown.tendy, leaves: !near(shown.tendy.box, box) },
          });
        return ends(
          shown.tendy.kind === "stands" ? STANDING_REVEAL_MS : REVEAL_MS,
        );
      }
      const { leg, since } = shown.tendy;
      const from = ropeAt(leg, clock.monotonic() - since);
      const spot = rootOf(box);
      const ms = landsIn(from, leg.knot, spot);
      rides(downTo(leg.knot, from, spot, ms));
      ends(ms + REVEAL_MS);
    });
  };
  const waits = ({ says }: Waits): void => {
    changes({ says: patient ? says : null, cover: { kind: "off" } });
  };
  // The corner Tendy is on its way to can be drawn anew, or go.
  const moved = (): boolean => {
    if (shown.kind !== "opening" || roomNow === null) return false;
    if (shown.corner === null || corners.has(shown.corner)) return false;
    if (target === null) {
      leaving = false;
      changes({ corner: null });
      return true;
    }
    const next = nearest(roomNow());
    if (next === null) over();
    else {
      changes({ corner: next });
      steady(() => {
        if (shown.kind !== "opening" || shown.corner !== next) return;
        if (target !== null && !near(next.box(), target)) over();
      });
    }
    return false;
  };
  const looks = (): void => {
    if (shown.kind !== "opening" || roomNow === null) return;
    if (leaving && !moved()) return;
    const now = screen();
    if (now?.kind === "waiting") return waits(now.waits);
    if (now?.kind === "notice") {
      changes({ says: null, cover: { kind: "off" } });
      return retreats();
    }
    changes({ says: null, cover: { kind: "on" } });
    if (!begun) return after(FINDS_MS, () => (begun ? undefined : over()));
    if (now === null) return goes();
    const corner = nearest(roomNow());
    if (corner !== null) return lands(corner);
    after(FINDS_MS, () => {
      if (!leaving && screen()?.kind === "garden") goes();
    });
  };
  let looking = false;
  const look = (): void => {
    if (looking) return;
    looking = true;
    queueMicrotask(() => {
      looking = false;
      looks();
    });
  };
  const joins =
    <One>(all: Set<One>) =>
    (one: One): (() => void) => {
      all.add(one);
      look();
      return () => {
        all.delete(one);
        look();
      };
    };

  const begins = (full: boolean): void => {
    if (shown.kind !== "opening" || roomNow === null) return;
    begun = true;
    const room = roomNow();
    if (full) {
      lowers(room, clock.monotonic());
    } else
      changes({
        tendy: { kind: "stands", box: boxFor(last, room), leaves: false },
      });
    looks();
  };

  return {
    now: () => shown,
    watch: (changed) => {
      watchers.add(changed);
      return () => void watchers.delete(changed);
    },
    opens: (room) => {
      const first = roomNow === null;
      roomNow = room;
      sized = room();
      if (!first) return;
      after(PATIENCE_MS, () => {
        patient = true;
        looks();
      });
      look();
      after(DRAWN_LIMIT_MS, () => {
        if (!begun) over();
      });
      const planned = entrances.next("pointer", still());
      void Promise.all([
        entrances.confirmed(planned),
        drawn(last.palette),
      ]).then(([entrance]) => begins(entrance === "rappel"), over);
    },
    shows: joins(screens),
    stands: joins(corners),
    holds: (corner) =>
      shown.kind === "opening" &&
      shown.tendy.kind === "rope" &&
      shown.corner === corner,
    hurry: () => {
      if (leaving) over();
    },
    press: () => {
      pressed = true;
      if (leaving) over();
    },
    lift: () => {
      if (pressed) clicking ??= clock.setTimeout(release, CLICKS_MS);
    },
    release,
    resized: () => {
      if (shown.kind !== "opening" || roomNow === null) return;
      const was = sized;
      const room = roomNow();
      sized = room;
      if (leaving) {
        const { corner } = shown;
        if (corner === null || target === null || !corners.has(corner)) return;
        if (!near(corner.box(), target)) over();
        return;
      }
      if (was?.width === room.width && was.height === room.height) return;
      if (shown.tendy.kind === "rope" && lowering)
        lowers(room, shown.tendy.since);
      else if (shown.tendy.kind === "rope") hangs();
      else if (shown.tendy.kind === "stands")
        changes({
          tendy: { ...shown.tendy, box: boxFor(last, room) },
        });
    },
  };
};

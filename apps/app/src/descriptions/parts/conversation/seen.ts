import { useEffect, useRef, useState } from "react";

import type {
  Json,
  TendyId,
} from "../../../../../../packages/protocol/src/index";
import { askerWords } from "../../../../../../packages/view/src/asks";
import type { Data } from "../../../../../../packages/view/src/index";
import type { Size } from "../../../kit/measure";
import { useTimers } from "../../../kit/timers";
import { becomes, type Stored } from "../../../stored/stored";
import type { Box } from "../../../transcript/scroll";
import type { Seen, Visibility } from "../../../transcript/visibility";
import { seenKey } from "../../seen-key";
import { RING_OUT_PX } from "../../selection";
import { CANVAS_IN_PX, type Camera } from "./camera";

export type Edge = "up" | "right" | "down" | "left";

export type Card = { readonly region: string; readonly box: Box };

export type Pointer = {
  readonly edge: Edge;
  readonly count: number;
  readonly cards: number;
  readonly nearest: Card;
};

type Kept = Readonly<Record<string, string>>;

type Heard =
  | { readonly kind: "unanswered" }
  | { readonly kind: "answered"; readonly seen: Kept | null };

const clampTo = (value: number, least: number, most: number): number =>
  Math.min(Math.max(value, least), Math.max(least, most));

const SEEN_AFTER_MS = 1_000;

const LEAST_SCALE = 0.5;

const BROUGHT_MARGIN_PX = 44;

const OUTLINE_PX = 4;

const EDGES: readonly Edge[] = ["up", "right", "down", "left"];

const WHERE: Readonly<Record<Edge, string>> = {
  up: "above",
  right: "to the right",
  down: "below",
  left: "to the left",
};

export const NO_BOX: Box = { x: 0, y: 0, width: 0, height: 0 };

const markOf = (at: string | null, revision: number | null): string =>
  revision === null ? (at ?? "") : `${at ?? ""}#${revision}`;

const isLater = (one: string, other: string): boolean => {
  const [at = "", revision = "0"] = one.split("#");
  const [otherAt = "", otherRevision = "0"] = other.split("#");
  return at === otherAt
    ? Number(revision) > Number(otherRevision)
    : at > otherAt;
};

export const marksIn = (
  data: Data,
  tendy: TendyId,
  regions: ReadonlySet<string>,
): ReadonlyMap<string, string> =>
  new Map(
    data.drawn
      .filter((one) => one.by === tendy && regions.has(one.region))
      .map((one) => {
        const view = one.view;
        const page =
          view.kind === "page"
            ? data.pages.find(
                (held) => held.tendy === view.tendy && held.page === view.page,
              )
            : undefined;
        return [
          one.region,
          markOf(one.at, page === undefined ? null : page.revision),
        ] as const;
      }),
  );

const areaOf = (box: Box): number =>
  Math.max(0, box.width) * Math.max(0, box.height);

const overlapOf = (one: Box, other: Box): Box => {
  const x = Math.max(one.x, other.x);
  const y = Math.max(one.y, other.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(one.x + one.width, other.x + other.width) - x),
    height: Math.max(
      0,
      Math.min(one.y + one.height, other.y + other.height) - y,
    ),
  };
};

export const whollyOut = (card: Box, open: Box): boolean =>
  areaOf(card) > 0 && areaOf(overlapOf(card, open)) === 0;

const paneBoxOf = (pane: Size): Box => ({ x: 0, y: 0, ...pane });

export const onScreen = (box: Box, camera: Camera): Box => ({
  x: camera.x + box.x * camera.scale,
  y: camera.y + box.y * camera.scale,
  width: box.width * camera.scale,
  height: box.height * camera.scale,
});

export const openPartOf = (pane: Size, covered: Box): Box => {
  const whole = paneBoxOf(pane);
  const under = overlapOf(whole, covered);
  if (areaOf(under) === 0) return whole;
  const around: readonly Box[] = [
    { x: 0, y: 0, width: under.x, height: pane.height },
    {
      x: under.x + under.width,
      y: 0,
      width: pane.width - under.x - under.width,
      height: pane.height,
    },
    { x: 0, y: 0, width: pane.width, height: under.y },
    {
      x: 0,
      y: under.y + under.height,
      width: pane.width,
      height: pane.height - under.y - under.height,
    },
  ];
  return around.reduce((best, one) =>
    areaOf(one) > areaOf(best) ? one : best,
  );
};

const halfShown = (card: Box, pane: Size, covered: Box): boolean => {
  const inPane = overlapOf(card, paneBoxOf(pane));
  const shown = areaOf(inPane) - areaOf(overlapOf(inPane, covered));
  const open = openPartOf(pane, covered);
  const least =
    Math.min(card.width, open.width) * Math.min(card.height, open.height);
  return least > 0 && shown * 2 >= least;
};

export const readableFloor = (opening: number): number =>
  Math.min(LEAST_SCALE, opening);

export const inView = (
  card: Box,
  pane: Size,
  covered: Box,
  scale: number,
  opening: number,
): boolean => scale >= readableFloor(opening) && halfShown(card, pane, covered);

export const clearOf = (
  open: Box,
  foot: readonly Box[],
  head: readonly Box[],
): Box => {
  const crossing = (box: Box): boolean => areaOf(overlapOf(box, open)) > 0;
  const over = foot.filter((box) => crossing(box) && box.y < open.y);
  const bottom = foot
    .filter((box) => crossing(box) && box.y >= open.y)
    .reduce((least, box) => Math.min(least, box.y), open.y + open.height);
  const top = [...head.filter(crossing), ...over].reduce(
    (most, box) => Math.max(most, box.y + box.height),
    open.y,
  );
  return { ...open, y: top, height: Math.max(0, bottom - top) };
};

const beyondOf = (
  card: Box,
  open: Box,
): { readonly edge: Edge; readonly by: number } | null => {
  const across = card.x + card.width / 2;
  const down = card.y + card.height / 2;
  const all = [
    { edge: "up" as const, by: open.y - down },
    { edge: "right" as const, by: across - (open.x + open.width) },
    { edge: "down" as const, by: down - (open.y + open.height) },
    { edge: "left" as const, by: open.x - across },
  ];
  const far = all.reduce((best, one) => (one.by > best.by ? one : best));
  return far.by > 0 ? far : null;
};

export const compassOf = (
  cards: readonly Card[],
  countOf: (card: Card) => number,
  camera: Camera,
  pane: Size,
  covered: Box,
  open: Box,
): readonly Pointer[] => {
  const out = cards.flatMap((card) => {
    const shown = onScreen(card.box, camera);
    const beyond = halfShown(shown, pane, covered)
      ? null
      : beyondOf(shown, open);
    return beyond === null ? [] : [{ ...beyond, card }];
  });
  return EDGES.flatMap((edge) => {
    const there = out.filter((one) => one.edge === edge);
    if (there.length === 0) return [];
    const nearest = there.reduce((best, one) =>
      one.by < best.by ? one : best,
    );
    return [
      {
        edge,
        count: there.reduce((sum, one) => sum + countOf(one.card), 0),
        cards: there.length,
        nearest: nearest.card,
      },
    ];
  });
};

export const compassWords = (pointer: Pointer): string =>
  pointer.count === 1
    ? `A changed drawing ${WHERE[pointer.edge]}: go to it`
    : `${pointer.count} changed drawings ${WHERE[pointer.edge]}: go to the nearest`;

export const askWords = (pointer: Pointer, asker: string): string =>
  pointer.count === 1
    ? `${askerWords(asker, "answer")}: go to the question`
    : `${pointer.count} questions ${WHERE[pointer.edge]} wait on you: go to the ${pointer.cards === 1 ? "questions" : "nearest"}`;

const sameCards = (before: readonly Card[], after: readonly Card[]): boolean =>
  before.length === after.length &&
  after.every((card) => before.some((one) => one.region === card.region));

const within = (inner: Box, outer: Box): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

const meets = (one: Box, other: Box): boolean =>
  areaOf(overlapOf(one, other)) > 0;

export const ringAround = (card: Box, scale: number): Box => {
  const out = RING_OUT_PX * scale;
  return {
    x: card.x - out,
    y: card.y - out,
    width: card.width + 2 * out,
    height: card.height + 2 * out,
  };
};

const barCorner = (
  ring: Box,
  bar: Size,
  open: Box,
): { readonly x: number; readonly y: number } => ({
  x: clampTo(
    ring.x + ring.width - bar.width,
    open.x,
    open.x + open.width - bar.width,
  ),
  y: clampTo(ring.y, open.y, open.y + open.height - bar.height),
});

const barSpots = (
  ring: Box,
  bar: Size,
  open: Box,
  gap: number,
): readonly Box[] => {
  const corner = barCorner(ring, bar, open);
  return [
    { x: ring.x + ring.width + gap, y: corner.y },
    { x: ring.x - gap - bar.width, y: corner.y },
    { x: corner.x, y: ring.y - gap - bar.height },
    { x: corner.x, y: ring.y + ring.height + gap },
  ]
    .map((spot) => ({ ...spot, ...bar }))
    .filter((spot) => within(spot, open) && !meets(spot, ring));
};

const clearSpot = (
  ring: Box,
  bar: Size,
  open: Box,
  cards: readonly Box[],
  gap: number,
): Box | null =>
  barSpots(ring, bar, open, gap).find(
    (one) => !cards.some((card) => meets(card, one)),
  ) ?? null;

export const barBeside = (
  ring: Box,
  bar: Size,
  open: Box,
  cards: readonly Box[],
  gap: number,
): { readonly left: number; readonly top: number } => {
  const spot =
    clearSpot(ring, bar, open, cards, gap) ?? barCorner(ring, bar, open);
  return { left: spot.x, top: spot.y };
};

export const liftForBar = (
  ring: Box,
  bar: Size,
  open: Box,
  cards: readonly Box[],
  gap: number,
): number => {
  const lift = open.y + gap + bar.height - ring.y;
  if (
    clearSpot(ring, bar, open, cards, gap) !== null ||
    ring.height + gap + bar.height > open.height ||
    lift <= 0
  )
    return 0;
  const lifted = clearSpot(
    { ...ring, y: ring.y + lift },
    bar,
    open,
    cards.map((card) => ({ ...card, y: card.y + lift })),
    gap,
  );
  return lifted === null ? 0 : lift;
};

export const slidClear = (
  chip: Box,
  edge: Edge,
  covers: readonly Box[],
  open: Box,
  gap: number,
): Box | null => {
  const clear = (one: Box): boolean =>
    covers.every((cover) => !meets(one, cover));
  if (clear(chip)) return null;
  const along = covers.flatMap((cover) =>
    edge === "up" || edge === "down"
      ? [
          { ...chip, x: cover.x + cover.width + gap },
          { ...chip, x: cover.x - gap - chip.width },
        ]
      : [
          { ...chip, y: cover.y + cover.height + gap },
          { ...chip, y: cover.y - gap - chip.height },
        ],
  );
  const away = (one: Box): number =>
    Math.abs(one.x - chip.x) + Math.abs(one.y - chip.y);
  return along
    .filter((one) => within(one, open) && clear(one))
    .reduce<Box | null>(
      (best, one) => (best === null || away(one) < away(best) ? one : best),
      null,
    );
};

/** The camera that keeps what is read at its height as cards come and go above it. */
export const keptStill = (
  before: readonly Card[],
  after: readonly Card[],
  camera: Camera,
  pane: Size,
  covered: Box | null,
): Camera => {
  if (sameCards(before, after)) return camera;
  const reading = before.find(({ box }) =>
    halfShown(onScreen(box, camera), pane, covered ?? NO_BOX),
  );
  if (reading && !after.some((card) => card.region === reading.region)) {
    const top = onScreen(reading.box, camera).y;
    return top < 0 && after.some(({ box }) => box.y >= reading.box.y)
      ? { ...camera, y: CANVAS_IN_PX - reading.box.y * camera.scale }
      : camera;
  }
  const moved = after.flatMap((card) => {
    const was = before.find((one) => one.region === card.region);
    return was === undefined ? [] : [{ was: was.box, now: card.box }];
  });
  const anchor =
    covered === null
      ? (moved.find(
          (one) =>
            areaOf(overlapOf(onScreen(one.was, camera), paneBoxOf(pane))) > 0,
        ) ?? moved[0])
      : moved.find((one) =>
          halfShown(onScreen(one.was, camera), pane, covered),
        );
  if (anchor === undefined) return camera;
  return {
    ...camera,
    y: camera.y - (anchor.now.y - anchor.was.y) * camera.scale,
  };
};

const shortestShift = (
  start: number,
  length: number,
  from: number,
  room: number,
): number => {
  const margin = Math.max(
    OUTLINE_PX,
    Math.min(BROUGHT_MARGIN_PX, (room - length) / 2),
  );
  if (length > room - 2 * margin) return from + margin - start;
  const lowest = Math.min(from + margin, from + room - margin - length);
  const highest = Math.max(from + margin, from + room - margin - length);
  return Math.min(Math.max(start, lowest), highest) - start;
};

const wholly = (shown: Box, open: Box): boolean =>
  shown.x >= open.x &&
  shown.y >= open.y &&
  shown.x + shown.width <= open.x + open.width &&
  shown.y + shown.height <= open.y + open.height;

const fitsAlong = (length: number, room: number): boolean =>
  length <= room - 2 * OUTLINE_PX;

export const crowdedBy = (
  box: Box,
  scale: number,
  open: Box,
  bare: Box,
): boolean => {
  const width = box.width * scale;
  const height = box.height * scale;
  return (
    (!fitsAlong(width, open.width) && fitsAlong(width, bare.width)) ||
    (!fitsAlong(height, open.height) && fitsAlong(height, bare.height))
  );
};

export const readDownTo = (
  note: Box,
  question: Box,
  scale: number,
  open: Box,
): Box => {
  const bottom = question.y + question.height;
  const top = Math.max(
    note.y,
    bottom - (open.height - 2 * BROUGHT_MARGIN_PX) / scale,
  );
  const left = Math.min(note.x, question.x);
  return {
    x: left,
    y: top,
    width: Math.max(note.x + note.width, question.x + question.width) - left,
    height: bottom - top,
  };
};

// A wide reply may still fit above Answer. Prefer the focused control on each
// axis where the pair doesn't fit.
const together = (target: Box, focus: Box, open: Box): Box => {
  const x = Math.min(target.x, focus.x);
  const y = Math.min(target.y, focus.y);
  const width = Math.max(target.x + target.width, focus.x + focus.width) - x;
  const height = Math.max(target.y + target.height, focus.y + focus.height) - y;
  const across = fitsAlong(width, open.width);
  const down = fitsAlong(height, open.height);
  return {
    x: across ? x : focus.x,
    y: down ? y : focus.y,
    width: across ? width : focus.width,
    height: down ? height : focus.height,
  };
};

export const broughtIn = (
  box: Box,
  camera: Camera,
  open: Box,
  keep?: Box,
): Camera => {
  const target = onScreen(box, camera);
  const shown =
    keep === undefined
      ? target
      : together(target, onScreen(keep, camera), open);
  if (
    wholly(shown, {
      x: open.x + OUTLINE_PX,
      y: open.y + OUTLINE_PX,
      width: open.width - 2 * OUTLINE_PX,
      height: open.height - 2 * OUTLINE_PX,
    })
  )
    return camera;
  return {
    ...camera,
    x: camera.x + shortestShift(shown.x, shown.width, open.x, open.width),
    y: camera.y + shortestShift(shown.y, shown.height, open.y, open.height),
  };
};

const keptOf = (value: Json | null): Kept | null => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  return Object.values(value).every((one) => typeof one === "string")
    ? (value as Kept)
    : null;
};

export const unseenOf = (
  heard: Heard,
  marks: ReadonlyMap<string, string>,
): ReadonlySet<string> => {
  if (heard.kind === "unanswered" || heard.seen === null) return new Set();
  const seen = heard.seen;
  return new Set(
    [...marks]
      .filter(([region, mark]) => seen[region] !== mark)
      .map(([region]) => region),
  );
};

// A garden with nothing kept starts with every drawing it shows as seen.
const seenAfter = (
  value: Json | null,
  shown: Kept,
  marks: ReadonlyMap<string, string>,
  looked: Kept,
  heard: Kept,
): Kept => {
  const before = keptOf(value) ?? shown;
  // Only a mark another window has moved on since this one heard it is left as it is.
  const fresh = Object.entries(looked).filter(
    ([region, mark]) =>
      before[region] === heard[region] || !isLater(before[region] ?? "", mark),
  );
  return Object.fromEntries(
    [...Object.entries(before), ...fresh].filter(([region]) =>
      marks.has(region),
    ),
  );
};

export const useSeenMarks = (
  stored: Stored,
  tendy: TendyId,
  marks: ReadonlyMap<string, string>,
) => {
  const key = seenKey(tendy);
  const [heard, setHeard] = useState<Heard>({ kind: "unanswered" });
  const now = useRef(marks);
  now.current = marks;
  const recorded = useRef(false);
  const [here] = useState(() => ({ gone: new AbortController() }));
  useEffect(() => {
    here.gone = new AbortController();
    return () => here.gone.abort();
  }, [here, stored, key]);
  const record = (looked: Kept): void => {
    const before = heard.kind === "answered" ? (heard.seen ?? {}) : {};
    const shown = Object.fromEntries(now.current);
    void stored.change(
      key,
      (value) => becomes(seenAfter(value, shown, now.current, looked, before)),
      here.gone.signal,
    );
  };
  useEffect(
    () =>
      stored.follow(key, (read) => {
        if (read.kind !== "read") return;
        setHeard({ kind: "answered", seen: keptOf(read.value) });
      }),
    [stored, key],
  );
  useEffect(() => {
    if (heard.kind !== "answered" || heard.seen !== null || recorded.current)
      return;
    recorded.current = true;
    record({});
  }, [heard, marks, stored, key]);
  const see = (regions: readonly string[]): void =>
    record(
      Object.fromEntries(
        regions.flatMap((region) => {
          const mark = marks.get(region);
          return mark === undefined ? [] : [[region, mark] as const];
        }),
      ),
    );
  return { unseen: unseenOf(heard, marks), see };
};

export const useShown = (visibility: Visibility): Seen => {
  const [seen, setSeen] = useState<Seen>("shown");
  useEffect(() => visibility.watch(setSeen), [visibility]);
  return seen;
};

export const useSeenAfter = (
  looked: readonly (readonly [string, string])[],
  see: (regions: readonly string[]) => void,
): void => {
  const timers = useTimers();
  const running = useRef(new Map<string, unknown>());
  const told = useRef(see);
  told.current = see;
  const keys = looked.map(([region, mark]) => JSON.stringify([region, mark]));
  const watched = JSON.stringify(keys);
  useEffect(() => {
    const now = new Set(keys);
    const held = running.current;
    const gone = [...held].filter(([key]) => !now.has(key));
    gone.forEach(([key]) => held.delete(key));
    const left = new Set(held.values());
    new Set(
      gone.map(([, timer]) => timer).filter((timer) => !left.has(timer)),
    ).forEach((timer) => timers.clearTimeout(timer));
    const fresh = keys.filter((key) => !held.has(key));
    if (fresh.length === 0) return;
    const timer: unknown = timers.setTimeout(
      () =>
        told.current(
          [...held]
            .filter(([, one]) => one === timer)
            .map(([key]) => (JSON.parse(key) as [string, string])[0]),
        ),
      SEEN_AFTER_MS,
    );
    fresh.forEach((key) => held.set(key, timer));
  }, [watched, timers]);
  useEffect(() => {
    const held = running.current;
    return () => {
      held.forEach((timer) => timers.clearTimeout(timer));
      held.clear();
    };
  }, [timers]);
};

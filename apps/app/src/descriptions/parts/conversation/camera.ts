import type { Place } from "../../../shell/tabs";
import { clamp, type Size } from "../../../kit/measure";
import { readKept } from "../../../composer/stash";
import {
  ZOOM_PERCENT,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import type { Box } from "../../../transcript/scroll";

export const ZOOM_MIN = ZOOM_PERCENT.least / 100;
export const ZOOM_MAX = ZOOM_PERCENT.most / 100;
export const ZOOM_PER_100PX = 1.2;
export const WHEEL_LINE_PX = 16;
export const CANVAS_IN_PX = 24;
const FIT_ZOOM_MAX = 1;

export type Camera = {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
};
export type KeptZoom = number | "fitted";

export type Kept = {
  readonly across: number;
  readonly down: number;
  readonly zoom: KeptZoom;
  readonly width: number;
};
export type Point = { readonly x: number; readonly y: number };
export type WheelDelta = {
  readonly deltaX: number;
  readonly deltaY: number;
  readonly deltaMode: number;
};

export const ZOOM_SIZES = [
  25, 33, 50, 67, 75, 100, 125, 150, 200, 300,
] as const;

const LADDER: readonly number[] = ZOOM_SIZES.filter(
  (percent) => percent / 100 >= ZOOM_MIN && percent / 100 <= ZOOM_MAX,
);

export type ZoomWay = "in" | "out";

export type ZoomStep =
  | { readonly kind: "to"; readonly percent: number }
  | { readonly kind: "end"; readonly percent: number };

export const percentOf = (camera: Camera): number =>
  Math.round(camera.scale * 100);

const beyond = (shown: number, way: ZoomWay): number | undefined =>
  way === "in"
    ? LADDER.find((percent) => percent > shown)
    : [...LADDER].reverse().find((percent) => percent < shown);

export const zoomStepOf = (camera: Camera, way: ZoomWay): ZoomStep => {
  const next = beyond(percentOf(camera), way);
  if (next !== undefined) return { kind: "to", percent: next };
  return { kind: "end", percent: way === "in" ? LADDER.at(-1)! : LADDER[0]! };
};

export const cameraKey = (tendy: TendyId): string =>
  `tend.canvas.camera.${tendy}`;

export const zoomed = (scale: number): number =>
  clamp(scale, ZOOM_MIN, ZOOM_MAX);

const unitOf = (mode: number, page: number): number => {
  if (mode === 1) return WHEEL_LINE_PX;
  if (mode === 2) return page;
  return 1;
};

export const wheelPixels = (wheel: WheelDelta, page: number): Point => {
  const unit = unitOf(wheel.deltaMode, page);
  return { x: wheel.deltaX * unit, y: wheel.deltaY * unit };
};

export const scaledAbout = (
  camera: Camera,
  scale: number,
  at: Point,
): Camera => {
  const ratio = scale / camera.scale;
  return {
    scale,
    x: at.x - (at.x - camera.x) * ratio,
    y: at.y - (at.y - camera.y) * ratio,
  };
};

export const wheelCamera = (
  camera: Camera,
  wheel: {
    readonly deltaX: number;
    readonly deltaY: number;
    readonly zoom: boolean;
    readonly at: Point;
  },
): Camera => {
  if (!wheel.zoom)
    return {
      ...camera,
      x: camera.x - wheel.deltaX,
      y: camera.y - wheel.deltaY,
    };
  return scaledAbout(
    camera,
    zoomed(camera.scale * Math.pow(ZOOM_PER_100PX, -wheel.deltaY / 100)),
    wheel.at,
  );
};

export const pinchCamera = (
  from: { readonly camera: Camera; readonly a: Point; readonly b: Point },
  a: Point,
  b: Point,
): Camera => {
  const d0 = Math.hypot(from.b.x - from.a.x, from.b.y - from.a.y);
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const scale =
    d0 === 0 ? from.camera.scale : zoomed((from.camera.scale * d) / d0);
  const mid0 = { x: (from.a.x + from.b.x) / 2, y: (from.a.y + from.b.y) / 2 };
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const under = {
    x: (mid0.x - from.camera.x) / from.camera.scale,
    y: (mid0.y - from.camera.y) / from.camera.scale,
  };
  return { scale, x: mid.x - under.x * scale, y: mid.y - under.y * scale };
};

export const centreOf = (pane: Size): Point => ({
  x: pane.width / 2,
  y: pane.height / 2,
});

const fitAcross = (extent: Size, pane: Size): number =>
  extent.width > 0
    ? (pane.width - CANVAS_IN_PX * 2) / extent.width
    : FIT_ZOOM_MAX;

export const COLUMN_PX = 720;

export const readingOf = (column: number): number =>
  Math.min(COLUMN_PX, column);

// The box around everything on the board, and the parts it is made of: the space between two of them holds nothing.
export type Reach = Box & { readonly parts: readonly Box[] };

export const reachOf = (world: Size, cards: readonly Box[]): Reach => {
  const column = { x: 0, y: 0, ...world };
  const drawn = [column, ...cards].filter(
    (part) => part.width > 0 && part.height > 0,
  );
  const parts = drawn.length === 0 ? [column] : drawn;
  const x = Math.min(...parts.map((part) => part.x));
  const y = Math.min(...parts.map((part) => part.y));
  return {
    x,
    y,
    width: Math.max(...parts.map((part) => part.x + part.width)) - x,
    height: Math.max(...parts.map((part) => part.y + part.height)) - y,
    parts,
  };
};

/** Where a length starts to stand in the middle of its room, never closer than the canvas's inset. */
export const insetOf = (room: number, length: number): number =>
  Math.max(CANVAS_IN_PX, Math.round((room - length) / 2));

const topAt = (box: Box, scale: number, pane: Size): Camera => ({
  scale,
  x: insetOf(pane.width, box.width * scale) - box.x * scale,
  y: CANVAS_IN_PX - box.y * scale,
});

// Where the smallest zoom would open on empty ground, the board opens on its first part.
export const firstCamera = (reach: Reach, pane: Size): Camera => {
  const scale = clamp(fitAcross(reach, pane), LADDER[0]! / 100, FIT_ZOOM_MAX);
  const camera = topAt(reach, scale, pane);
  return showsAny(camera, reach, pane)
    ? camera
    : topAt(reach.parts[0] ?? reach, scale, pane);
};

export const columnOf = (room: number): number =>
  Math.max(0, room - 2 * CANVAS_IN_PX);

const whole = (length: number): number => Math.max(1, length);

const fitsColumn = (width: number): number =>
  Math.min(1, whole(width) / COLUMN_PX);

// At the fit's own zoom a view is kept as how far it was panned from the fit, so it stays centred in any room.
const startOf = (zoom: KeptZoom, fit: Camera): Point =>
  zoom === "fitted" ? fit : { x: CANVAS_IN_PX, y: CANVAS_IN_PX };

export const isAtFit = (kept: Kept): boolean =>
  kept.zoom === "fitted" && kept.across === 0 && kept.down === 0;

/** Whether what the board holds stands in the middle of its room, give or take the canvas's inset. */
export const isCentred = (camera: Camera, reach: Box, room: number): boolean =>
  Math.abs(camera.x + (reach.x + reach.width / 2) * camera.scale - room / 2) <=
  CANVAS_IN_PX;

/** The same view as its room changes width: the middle of the column keeps its place across the room. */
export const recentred = (camera: Camera, from: number, to: number): Camera => {
  const middleIn = (room: number): number => readingOf(columnOf(room)) / 2;
  return from === to
    ? camera
    : {
        ...camera,
        x:
          camera.x +
          (to - from) / 2 -
          (middleIn(to) - middleIn(from)) * camera.scale,
      };
};

export const keptOf = (camera: Camera, pane: Size, fit: Camera): Kept => {
  const zoom = camera.scale === fit.scale ? "fitted" : camera.scale;
  const start = startOf(zoom, fit);
  return {
    across: (start.x - camera.x) / camera.scale / COLUMN_PX,
    down: (start.y - camera.y) / camera.scale / COLUMN_PX,
    zoom,
    width: pane.width,
  };
};

export const cameraOf = (kept: Kept, pane: Size, fit: Camera): Camera => {
  const scale =
    kept.zoom === "fitted"
      ? fit.scale
      : zoomed(
          kept.zoom *
            Math.min(1, fitsColumn(pane.width) / fitsColumn(kept.width)),
        );
  const start = startOf(kept.zoom, fit);
  return {
    scale,
    x: start.x - kept.across * COLUMN_PX * scale,
    y: start.y - kept.down * COLUMN_PX * scale,
  };
};

const overlaps = (
  from: number,
  length: number,
  start: number,
  span: number,
): boolean => from < start + span && from + length > start;

export const showsAny = (camera: Camera, reach: Reach, pane: Size): boolean =>
  reach.parts.some(
    (part) =>
      overlaps(
        camera.x + part.x * camera.scale,
        part.width * camera.scale,
        0,
        pane.width,
      ) &&
      overlaps(
        camera.y + part.y * camera.scale,
        part.height * camera.scale,
        0,
        pane.height,
      ),
  );

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export const readCamera = (place: Place): Kept | null => {
  const kept = readKept(place);
  if (typeof kept !== "object" || kept === null || Array.isArray(kept))
    return null;
  const { across, down, zoom, width } = kept as Record<string, unknown>;
  if (
    !finite(across) ||
    !finite(down) ||
    !(zoom === "fit" || zoom === "fitted" || (finite(zoom) && zoom > 0)) ||
    !finite(width)
  )
    return null;
  if (zoom !== "fit") return { across, down, zoom, width };
  // Tend 0.0.x kept a fitted view from the left edge, so only one never panned sideways can be read as it was.
  const panned = Math.abs(across) * COLUMN_PX > CANVAS_IN_PX || down < 0;
  return panned ? null : { across, down, zoom: "fitted", width };
};

export const cameraTransformOf = (camera: Camera): string =>
  `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`;

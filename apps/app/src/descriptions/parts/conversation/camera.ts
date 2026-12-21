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
export const KEPT_IN_VIEW_PX = 48;
const FIT_ZOOM_MAX = 1;

export type Camera = {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
};
export type KeptZoom = number | "fit";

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

export const reachOf = (world: Size, cards: readonly Box[]): Size => ({
  width: Math.max(world.width, ...cards.map((card) => card.x + card.width)),
  height: Math.max(world.height, ...cards.map((card) => card.y + card.height)),
});

export const firstCamera = (extent: Size, pane: Size): Camera => ({
  scale: clamp(fitAcross(extent, pane), LADDER[0]! / 100, FIT_ZOOM_MAX),
  x: CANVAS_IN_PX,
  y: CANVAS_IN_PX,
});

export const COLUMN_PX = 720;

export const columnOf = (pane: Size, beside: number): number =>
  Math.max(0, pane.width - beside - 2 * CANVAS_IN_PX);

const whole = (length: number): number => Math.max(1, length);

const fitsColumn = (width: number): number =>
  Math.min(1, whole(width) / COLUMN_PX);

export const keptOf = (camera: Camera, pane: Size, fit: Camera): Kept => ({
  across: (CANVAS_IN_PX - camera.x) / camera.scale / COLUMN_PX,
  down: (CANVAS_IN_PX - camera.y) / camera.scale / COLUMN_PX,
  zoom: camera.scale === fit.scale ? "fit" : camera.scale,
  width: pane.width,
});

export const cameraOf = (kept: Kept, pane: Size, fit: Camera): Camera => {
  const scale =
    kept.zoom === "fit"
      ? fit.scale
      : zoomed(
          kept.zoom *
            Math.min(1, fitsColumn(pane.width) / fitsColumn(kept.width)),
        );
  return {
    scale,
    x: CANVAS_IN_PX - kept.across * COLUMN_PX * scale,
    y: CANVAS_IN_PX - kept.down * COLUMN_PX * scale,
  };
};

const overlaps = (
  from: number,
  length: number,
  start: number,
  span: number,
): boolean => from < start + span && from + length > start;

export const showsAny = (camera: Camera, extent: Size, pane: Size): boolean =>
  overlaps(camera.x, extent.width * camera.scale, 0, pane.width) &&
  overlaps(camera.y, extent.height * camera.scale, 0, pane.height);

const keptOn = (
  at: number,
  start: number,
  length: number,
  from: number,
  span: number,
): number => {
  const least = Math.min(KEPT_IN_VIEW_PX, length);
  return clamp(at + start, from + least - length, from + span - least) - start;
};

const keptBy = (camera: Camera, held: Box, open: Box): Camera => ({
  scale: camera.scale,
  x: keptOn(
    camera.x,
    held.x * camera.scale,
    held.width * camera.scale,
    open.x,
    open.width,
  ),
  y: keptOn(
    camera.y,
    held.y * camera.scale,
    held.height * camera.scale,
    open.y,
    open.height,
  ),
});

const movedBy = (one: Camera, other: Camera): number =>
  Math.hypot(one.x - other.x, one.y - other.y);

export const bounded = (
  camera: Camera,
  extent: Size,
  held: readonly Box[],
  open: Box,
): Camera => {
  const cards = held.filter((box) => box.width > 0 && box.height > 0);
  const kept = (cards.length === 0 ? [{ x: 0, y: 0, ...extent }] : cards).map(
    (box) => keptBy(camera, box, open),
  );
  return kept.reduce((best, one) =>
    movedBy(one, camera) < movedBy(best, camera) ? one : best,
  );
};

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
    !(zoom === "fit" || (finite(zoom) && zoom > 0)) ||
    !finite(width)
  )
    return null;
  return { across, down, zoom, width };
};

export const cameraTransformOf = (camera: Camera): string =>
  `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`;

import type { Point } from "../kit/pointer-drag";
import { roomFor, type Edge, type PaneId } from "./layout";

export type Rect = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};

export type PaneGeometry = {
  readonly pane: PaneId;
  readonly rect: Rect;
  readonly strip: Rect;
  readonly tabs: readonly { readonly key: string; readonly rect: Rect }[];
};

export type DropTarget =
  | {
      readonly kind: "edge";
      readonly pane: PaneId;
      readonly edge: Edge;
      readonly rect: Rect;
    }
  | { readonly kind: "into"; readonly pane: PaneId; readonly rect: Rect }
  | {
      readonly kind: "tab";
      readonly pane: PaneId;
      readonly before: string | null;
      readonly line: Rect;
    };

const inside = (point: Point, rect: Rect): boolean =>
  point.x >= rect.left &&
  point.x < rect.left + rect.width &&
  point.y >= rect.top &&
  point.y < rect.top + rect.height;

export const edgeThreshold = (rect: Rect): number =>
  Math.min(80, Math.max(24, Math.min(rect.width, rect.height) * 0.22));

const tabLineX = (pane: PaneGeometry, before: string | null): number => {
  const at =
    before === null ? -1 : pane.tabs.findIndex((tab) => tab.key === before);
  if (at > 0)
    return Math.round(
      (pane.tabs[at - 1]!.rect.left +
        pane.tabs[at - 1]!.rect.width +
        pane.tabs[at]!.rect.left) /
        2,
    );
  if (at === 0) return pane.tabs[0]!.rect.left - 1;
  const last = pane.tabs.at(-1);
  return last === undefined
    ? pane.strip.left + 14
    : last.rect.left + last.rect.width + 1;
};

const tabLine = (pane: PaneGeometry, before: string | null): Rect => ({
  left: tabLineX(pane, before) - 1,
  top: pane.strip.top + 4,
  width: 2,
  height: Math.max(16, pane.strip.height - 8),
});

export const dropTargetAt = (
  point: Point,
  panes: readonly PaneGeometry[],
  dragged: { readonly key: string; readonly from: PaneId | null },
): DropTarget | null => {
  const pane = panes.find((candidate) => inside(point, candidate.rect));
  if (pane === undefined) return null;
  const { rect } = pane;
  if (inside(point, pane.strip)) {
    const before = pane.tabs.find(
      (tab) =>
        tab.key !== dragged.key && point.x < tab.rect.left + tab.rect.width / 2,
    );
    const key = before === undefined ? null : before.key;
    return {
      kind: "tab",
      pane: pane.pane,
      before: key,
      line: tabLine(pane, key),
    };
  }
  const nearest = [
    { edge: "left" as const, distance: point.x - rect.left },
    { edge: "right" as const, distance: rect.left + rect.width - point.x },
    { edge: "top" as const, distance: point.y - rect.top },
    { edge: "bottom" as const, distance: rect.top + rect.height - point.y },
  ].sort((a, b) => a.distance - b.distance)[0]!;
  const onlyTab =
    dragged.from === pane.pane &&
    pane.tabs.length === 1 &&
    pane.tabs[0]!.key === dragged.key;
  if (
    nearest.distance <= edgeThreshold(rect) &&
    !onlyTab &&
    roomFor(nearest.edge, { width: rect.width, height: rect.height })
  ) {
    return { kind: "edge", pane: pane.pane, edge: nearest.edge, rect };
  }
  return { kind: "into", pane: pane.pane, rect };
};

export type Washed = Exclude<DropTarget, { readonly kind: "tab" }>;

export const washRectOf = (target: Washed): Rect => {
  const { left, top, width, height } = target.rect;
  if (target.kind === "into") return target.rect;
  const across = target.edge === "left" || target.edge === "right";
  return {
    left: target.edge === "right" ? left + width / 2 : left,
    top: target.edge === "bottom" ? top + height / 2 : top,
    width: across ? width / 2 : width,
    height: across ? height : height / 2,
  };
};

const SPLIT_WORDS: Readonly<Record<Edge, string>> = {
  left: "Split left",
  right: "Split right",
  top: "Split up",
  bottom: "Split down",
};

export const dropWords = (target: Washed): string =>
  target.kind === "edge" ? SPLIT_WORDS[target.edge] : "Open here";

export const sameDropTarget = (
  a: DropTarget | null,
  b: DropTarget | null,
): boolean => {
  if (a === null || b === null) return a === b;
  if (a.pane !== b.pane) return false;
  if (a.kind === "edge") return b.kind === "edge" && a.edge === b.edge;
  if (a.kind === "tab") return b.kind === "tab" && a.before === b.before;
  return b.kind === "into";
};

export const droppedOutside = (
  point: Point,
  viewport: { readonly width: number; readonly height: number },
): boolean =>
  point.x < 0 ||
  point.y < 0 ||
  point.x > viewport.width ||
  point.y > viewport.height;

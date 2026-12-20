import type { Subject } from "../../../../packages/protocol/src/index";
import { usePointerDrag, type Point, type Pressed } from "../kit/pointer-drag";
import {
  dropTargetAt,
  droppedOutside,
  sameDropTarget,
  type DropTarget,
  type PaneGeometry,
  type Rect,
} from "./drag-target";
import type { PaneId } from "./layout";

export type Dragged = {
  readonly tab: Subject;
  readonly key: string;
  readonly label: string;
  readonly from: PaneId | null;
};

export type DragDrop = {
  readonly dragged: Dragged;
  readonly target: DropTarget | null;
  readonly outside: boolean;
};

export type Ghost = {
  readonly label: string;
  readonly kind: Subject["kind"];
  readonly at: Point;
};

const rectOf = (element: Element): Rect => {
  const box = element.getBoundingClientRect();
  return { left: box.left, top: box.top, width: box.width, height: box.height };
};

const NO_RECT: Rect = { left: 0, top: 0, width: 0, height: 0 };

export const measurePanes = (root: ParentNode): readonly PaneGeometry[] =>
  [...root.querySelectorAll<HTMLElement>("[data-pane]")].map((pane) => {
    const strip = pane.querySelector<HTMLElement>("[data-pane-strip]");
    const tabs = [
      ...(strip?.querySelectorAll<HTMLElement>("[data-tab-id]") ?? []),
    ].map((tab) => ({ key: tab.dataset.tabId ?? "", rect: rectOf(tab) }));
    return {
      pane: Number(pane.dataset.pane),
      rect: rectOf(pane),
      strip: strip === null ? NO_RECT : rectOf(strip),
      tabs,
    };
  });

export type PaneDrag = {
  readonly begin: (event: Pressed, dragged: Dragged, holder: Element) => void;
  readonly ghost: Ghost | null;
  readonly target: DropTarget | null;
  readonly swallowsClick: () => boolean;
};

export const usePaneDrag = (
  root: { readonly current: HTMLElement | null },
  onDrop: (drop: DragDrop) => void,
): PaneDrag => {
  const drag = usePointerDrag<Dragged, DropTarget>({
    targetAt: (at, dragged) =>
      dropTargetAt(
        at,
        root.current === null ? [] : measurePanes(root.current),
        { key: dragged.key, from: dragged.from },
      ),
    same: sameDropTarget,
    onDrop: (dragged, target, at) => {
      const outside = droppedOutside(at, {
        width: window.innerWidth,
        height: window.innerHeight,
      });
      onDrop({ dragged, target: outside ? null : target, outside });
    },
  });
  return {
    begin: drag.begin,
    ghost:
      drag.held === null
        ? null
        : {
            label: drag.held.dragged.label,
            kind: drag.held.dragged.tab.kind,
            at: drag.held.at,
          },
    target: drag.target,
    swallowsClick: drag.swallowsClick,
  };
};

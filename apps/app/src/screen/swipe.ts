import {
  useEffectEvent,
  useLayoutEffect,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { capture } from "../kit/pointer";
import { useScroll } from "../transcript/scroll";

const EDGE_PX = 24;
const EDGE_SLOP = 6;
const TURN_SLOP = 10;
const STEEPER_THAN = 1.3;
const EDGE_FLICK_LEAST = 48;
const GOES_AT = 0.28;
const FLICK_PX_PER_MS = 0.45;
const SCROLLS_ACROSS =
  "[data-scroll-x], [data-wide], pre, table, textarea, input, [data-grip], .overflow-x-auto";

type Down = {
  readonly pointer: number;
  readonly edge: boolean;
  readonly x: number;
  readonly y: number;
  readonly at: number;
  dragging: boolean;
};

type Dragged =
  | { readonly kind: "still" }
  | { readonly kind: "held"; readonly by: number }
  | { readonly kind: "off" };
export type Turning = {
  readonly kind: "turn";
  readonly by: number;
  readonly to: -1 | 1;
};
export const DRAG_EDGE =
  "before:pointer-events-none before:absolute before:inset-y-0 before:right-full before:w-px before:bg-line";

const STILL: Dragged = { kind: "still" };

export const draggedTo = (dragged: Dragged): CSSProperties => {
  if (dragged.kind === "still") return {};
  return dragged.kind === "off"
    ? { transform: "translateX(100%)" }
    : { transform: `translateX(${dragged.by}px)`, transitionProperty: "none" };
};

/** Follow the screen's DOM, not the React tree: Find's results are portalled in, and a page's picker is portalled out. */
export const useSwipe = (
  screen: RefObject<HTMLElement | null> | null,
  onBack: () => void,
  pages: {
    readonly can: (to: -1 | 1) => boolean;
    readonly turn: (to: -1 | 1) => void;
  } | null,
) => {
  const scroll = useScroll();
  const [motion, move] = useState<Dragged | Turning>(STILL);
  const off = motion.kind === "off";
  const back = useEffectEvent(onBack);
  const can = useEffectEvent((to: -1 | 1) => pages?.can(to) === true);
  const turn = useEffectEvent((to: -1 | 1) => pages?.turn(to));
  const turns = pages !== null;
  useLayoutEffect(() => {
    const element = screen?.current;
    if (!element) {
      move(STILL);
      return;
    }
    if (off) {
      let current = true;
      const left = () => {
        if (!current) return;
        back();
        move(STILL);
      };
      const moving = element.getAnimations?.() ?? [];
      if (moving.length === 0) left();
      else
        void Promise.allSettled(moving.map((one) => one.finished)).then(left);
      return () => {
        current = false;
      };
    }
    let down: Down | null = null;
    const start = (event: PointerEvent) => {
      const edge = event.clientX <= EDGE_PX;
      if (
        (!edge && !turns) ||
        event.pointerType === "mouse" ||
        !event.isPrimary ||
        (event.target instanceof Element &&
          event.target.closest(SCROLLS_ACROSS))
      )
        return;
      down = {
        pointer: event.pointerId,
        edge,
        x: event.clientX,
        y: event.clientY,
        at: event.timeStamp,
        dragging: false,
      };
    };
    const cancel = (event: PointerEvent) => {
      if (event.pointerId !== down?.pointer) return;
      down = null;
      move(STILL);
    };
    const drag = (event: PointerEvent) => {
      if (!down || event.pointerId !== down.pointer) return;
      const across = event.clientX - down.x;
      if (!down.dragging) {
        const along = Math.abs(event.clientY - down.y);
        if (along > TURN_SLOP && along * STEEPER_THAN > Math.abs(across))
          return cancel(event);
        if (Math.abs(across) < (down.edge ? EDGE_SLOP : TURN_SLOP)) return;
        down.dragging = true;
        capture(element, event.pointerId);
      }
      if (down.edge) return move({ kind: "held", by: Math.max(0, across) });
      const to = across < 0 ? 1 : -1;
      move({ kind: "turn", to, by: can(to) ? across : across / 4 });
    };
    const end = (event: PointerEvent) => {
      if (!down || event.pointerId !== down.pointer) return;
      const { x, at, edge, dragging } = down;
      down = null;
      const across = event.clientX - x;
      const distance = edge ? across : Math.abs(across);
      const speed = distance / Math.max(1, event.timeStamp - at);
      const goes =
        dragging &&
        (distance > scroll.size(element).width * GOES_AT ||
          (speed > FLICK_PX_PER_MS && (!edge || distance > EDGE_FLICK_LEAST)));
      move(edge && goes ? { kind: "off" } : STILL);
      const to = across < 0 ? 1 : -1;
      if (!edge && goes && can(to)) turn(to);
    };
    element.addEventListener("pointerdown", start, true);
    element.addEventListener("pointermove", drag, true);
    element.addEventListener("pointerup", end, true);
    element.addEventListener("pointercancel", cancel, true);
    return () => {
      element.removeEventListener("pointerdown", start, true);
      element.removeEventListener("pointermove", drag, true);
      element.removeEventListener("pointerup", end, true);
      element.removeEventListener("pointercancel", cancel, true);
    };
  }, [screen, turns, off, scroll]);
  return {
    dragged: motion.kind === "turn" ? STILL : motion,
    turning: motion.kind === "turn" ? motion : null,
  };
};

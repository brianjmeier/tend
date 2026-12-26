import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";

const EDGE_PX = 24;

const STARTS_AFTER_PX = 6;

const GOES_AT = 0.28;

const FLICK_PX_PER_MS = 0.45;

const FLICK_LEAST_PX = 48;

type Down = {
  readonly pointer: number;
  readonly x: number;
  readonly at: number;
  dragging: boolean;
};

export type Dragged =
  | { readonly kind: "still" }
  | { readonly kind: "held"; readonly by: number }
  | { readonly kind: "off" };

const STILL: Dragged = { kind: "still" };

/** Where a dragged screen stands. In the hand it moves with the finger at once, and lets its own movement carry it otherwise. */
export const draggedTo = (dragged: Dragged): CSSProperties => {
  if (dragged.kind === "still") return {};
  return dragged.kind === "off"
    ? { transform: "translateX(100%)" }
    : { transform: `translateX(${dragged.by}px)`, transitionProperty: "none" };
};

/** A drag from the left edge pulls a screen off the one under it. It follows the finger, and settles once, when the finger lifts. */
export const useEdgeBack = ({
  screen,
  width,
  onBack,
}: {
  readonly screen: RefObject<HTMLElement | null>;
  readonly width: () => number;
  readonly onBack: () => void;
}) => {
  const down = useRef<Down | null>(null);
  const [dragged, setDragged] = useState<Dragged>(STILL);
  const gone = useRef(onBack);
  gone.current = onBack;
  useLayoutEffect(() => {
    if (dragged.kind !== "off") return;
    let current = true;
    const left = (): void => {
      if (!current) return;
      gone.current();
      setDragged(STILL);
    };
    const moving = screen.current?.getAnimations?.() ?? [];
    if (moving.length === 0) left();
    else void Promise.allSettled(moving.map((one) => one.finished)).then(left);
    return () => {
      current = false;
    };
  }, [dragged.kind]);
  const over = (): void => {
    down.current = null;
    setDragged(STILL);
  };
  const handlers = {
    onPointerDownCapture: (event: ReactPointerEvent<HTMLElement>): void => {
      const from = event.clientX;
      if (
        event.pointerType === "mouse" ||
        !event.isPrimary ||
        from > EDGE_PX ||
        dragged.kind !== "still"
      )
        return;
      event.stopPropagation();
      down.current = {
        pointer: event.pointerId,
        x: from,
        at: event.timeStamp,
        dragging: false,
      };
    },
    onPointerMoveCapture: (event: ReactPointerEvent<HTMLElement>): void => {
      const held = down.current;
      if (held === null || held.pointer !== event.pointerId) return;
      event.stopPropagation();
      const by = event.clientX - held.x;
      if (!held.dragging) {
        if (Math.abs(by) < STARTS_AFTER_PX) return;
        held.dragging = true;
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }
      setDragged({ kind: "held", by: Math.max(0, by) });
    },
    onPointerUpCapture: (event: ReactPointerEvent<HTMLElement>): void => {
      const held = down.current;
      if (held === null || held.pointer !== event.pointerId) return;
      event.stopPropagation();
      const by = event.clientX - held.x;
      const speed = by / Math.max(1, event.timeStamp - held.at);
      const goes =
        held.dragging &&
        (by > width() * GOES_AT ||
          (by > FLICK_LEAST_PX && speed > FLICK_PX_PER_MS));
      down.current = null;
      setDragged(goes ? { kind: "off" } : STILL);
    },
    onPointerCancelCapture: over,
  };
  return { dragged, handlers };
};

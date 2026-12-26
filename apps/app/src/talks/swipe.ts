import {
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

const TURNS_AFTER_PX = 10;

const STEEPER_THAN = 1.3;

const GOES_AT = 0.28;

const FLICK_PX_PER_MS = 0.45;

const SCROLLS_ACROSS =
  "[data-scroll-x], [data-wide], pre, table, textarea, input, [data-grip]";

export type Turning = { readonly by: number; readonly to: -1 | 1 };

type Down = {
  readonly pointer: number;
  readonly x: number;
  readonly y: number;
  readonly at: number;
  turning: boolean;
};

/** A sideways drag over a page: the pages follow the finger, and it is settled once, when the finger lifts. */
export const useSwipe = ({
  width,
  can,
  onTurn,
}: {
  readonly width: () => number;
  readonly can: (to: -1 | 1) => boolean;
  readonly onTurn: (to: -1 | 1) => void;
}) => {
  const down = useRef<Down | null>(null);
  const [turning, setTurning] = useState<Turning | null>(null);
  const over = (): void => {
    down.current = null;
    setTurning(null);
  };
  return {
    turning,
    handlers: {
      onPointerDown: (event: ReactPointerEvent<HTMLElement>): void => {
        if (
          event.pointerType === "mouse" ||
          !event.isPrimary ||
          (event.target instanceof Element &&
            event.target.closest(SCROLLS_ACROSS) !== null)
        )
          return;
        down.current = {
          pointer: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          at: event.timeStamp,
          turning: false,
        };
      },
      onPointerMove: (event: ReactPointerEvent<HTMLElement>): void => {
        const held = down.current;
        if (held === null || held.pointer !== event.pointerId) return;
        const across = event.clientX - held.x;
        const along = Math.abs(event.clientY - held.y);
        if (!held.turning) {
          if (along > TURNS_AFTER_PX && along * STEEPER_THAN > Math.abs(across))
            return over();
          if (Math.abs(across) < TURNS_AFTER_PX) return;
          held.turning = true;
          event.currentTarget.setPointerCapture?.(event.pointerId);
        }
        const to = across < 0 ? 1 : -1;
        setTurning({ by: can(to) ? across : across / 4, to });
      },
      onPointerUp: (event: ReactPointerEvent<HTMLElement>): void => {
        const held = down.current;
        if (held === null || held.pointer !== event.pointerId) return;
        const across = event.clientX - held.x;
        const speed = across / Math.max(1, event.timeStamp - held.at);
        const to = across < 0 ? 1 : -1;
        const goes =
          held.turning &&
          can(to) &&
          (Math.abs(across) > width() * GOES_AT ||
            Math.abs(speed) > FLICK_PX_PER_MS);
        over();
        if (goes) onTurn(to);
      },
      onPointerCancel: over,
    },
  };
};

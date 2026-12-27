import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as PressEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import {
  onWords,
  type On,
  type Thread,
} from "../../../../packages/protocol/src/index";
import { cx } from "../kit/icons";
import type { Size } from "../kit/measure";
import { FOCUS_RING_OFF_A_MARK } from "../kit/primitives";
import { focusablesIn, focusKept } from "../kit/use-overlay-focus";
import { Tip } from "../kit/tip";
import { useCardSeat } from "../descriptions/card";
import {
  useCanvasCamera,
  useCanvasScale,
  useCanvasSeat,
} from "../descriptions/selection";
import { useScroll, useSizeOf } from "../transcript/scroll";
import { BoardCommentsContext, BoxedContext } from "./context";
import { Dimmed } from "./dots";
import { FrameSelection } from "./frame-selection";
import { shareOf, wordsAt, wordsBoxAt } from "./frame-words";
import { MARGIN_PX, nearestPin, placeBeside, spreadPins } from "./pins";

export type SpotOn = Extract<On, { readonly kind: "spot" }>;

export type Numbered = {
  readonly on: SpotOn;
  readonly number: number;
  readonly thread: Thread | null;
};

export const pinName = (number: number): string => `Comment ${number}`;

export type Marks = {
  readonly aiming: boolean;
  readonly pins: readonly Numbered[];
  readonly open: string | null;
  readonly box: ReactNode;
  readonly onAim: (on: SpotOn) => void;
  readonly onWhole: () => void;
  readonly onLeave: () => void;
  readonly onPin: (key: string) => void;
  readonly onClose: () => void;
};

export const MarksContext = createContext<Marks | null>(null);

export const spotKeyOf = (on: SpotOn): string => `${on.x}% ${on.y}%`;

const tabbedAfter = (
  all: readonly HTMLElement[],
  pin: HTMLElement,
  box: readonly HTMLElement[],
): readonly HTMLElement[] => {
  const rest = all.filter((one) => !box.includes(one));
  const at = rest.indexOf(pin);
  const header = (element: HTMLElement): boolean =>
    element.closest("[data-thread-actions]") !== null;
  const replyFirst = [
    ...box.filter((one) => !header(one)),
    ...box.filter(header),
  ];
  return at === -1
    ? all
    : [...rest.slice(0, at + 1), ...replyFirst, ...rest.slice(at + 1)];
};

const PIN_SIZES =
  "[--pin-seen:24px] [--pin-press:var(--pin-seen)] touch:[--pin-press:44px]";

const PIN_PRESS =
  "group absolute z-[1] flex outline-none size-[calc(var(--pin-press)*var(--pin-grow))] -translate-y-full cursor-pointer items-center justify-center rounded-full ml-[calc((var(--pin-seen)-var(--pin-press))/2*var(--pin-grow))] mt-[calc((var(--pin-press)-var(--pin-seen))/2*var(--pin-grow))]";

const PIN_SEEN =
  "pointer-events-none flex size-[calc(var(--pin-seen)*var(--pin-grow))] items-center justify-center rounded-full rounded-bl-none bg-accent font-mono text-[length:calc(var(--text-fact)*var(--pin-grow))] text-accent-foreground shadow-card";

function SpotBox({
  at,
  pin,
  opener,
  drawing,
  room,
  onClose,
  children,
}: {
  readonly at: { readonly left: number; readonly top: number };
  readonly pin: number;
  readonly opener: string;
  readonly drawing: HTMLElement;
  readonly room: Size;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  useCanvasCamera();
  const scroll = useScroll();
  const seat = useCanvasSeat();
  const card = useCardSeat();
  const [own, setOwn] = useState<HTMLDivElement | null>(null);
  const [held, setHeld] = useState<HTMLDivElement | null>(null);
  const size = {
    width: useSizeOf(own, scroll.size).width,
    height: useSizeOf(held, scroll.size).height,
  };
  const about = wordsBoxAt(
    drawing.querySelector("iframe"),
    drawing,
    { x: at.left, y: at.top },
    scroll,
  );
  const style =
    seat === null || seat.layer === null
      ? null
      : seat.besideOf(
          drawing,
          at,
          pin,
          size,
          card === null ? null : card.bar,
          about,
        );
  const roomy = size.height > 0;
  useLayoutEffect(() => {
    if (style === null) seat?.makeRoom(scroll.box(drawing, drawing));
  }, []);
  useLayoutEffect(() => {
    if (!roomy) return;
    if (seat !== null) seat.makeRoom(size);
    else if (own !== null) {
      const page = own.closest<HTMLElement>("[data-board-page]");
      const taller =
        page !== null && scroll.size(own).height > scroll.size(page).height;
      scroll.reveal(own, taller ? "jump" : "nearest");
    }
  }, [roomy]);
  useEffect(() => {
    if (own === null) return;
    const tabbed = (event: KeyboardEvent): void => {
      const pinned = drawing.querySelector<HTMLElement>(
        `[data-spot-pin="${CSS.escape(opener)}"]`,
      );
      const active = document.activeElement;
      if (
        event.key !== "Tab" ||
        event.defaultPrevented ||
        pinned === null ||
        !(active instanceof HTMLElement)
      )
        return;
      const all = focusablesIn(document.body);
      const order = tabbedAfter(all, pinned, focusablesIn(own));
      const step = event.shiftKey ? -1 : 1;
      const next = order[order.indexOf(active) + step];
      if (
        !order.includes(active) ||
        next === undefined ||
        next === all[all.indexOf(active) + step]
      )
        return;
      event.preventDefault();
      next.focus();
    };
    window.addEventListener("keydown", tabbed);
    return () => window.removeEventListener("keydown", tabbed);
  }, [own, drawing, opener]);
  const drawn = (
    <div
      ref={setOwn}
      data-spot-box=""
      className="flex max-h-full min-h-0 w-80 max-w-[min(100%,calc(100vw-32px))] flex-col overflow-y-auto rounded-card border border-line bg-paper px-2 floating-quiet shadow-card"
    >
      <div ref={setHeld} data-spot-held="" className="flex flex-none flex-col">
        <BoxedContext.Provider value={true}>{children}</BoxedContext.Provider>
      </div>
    </div>
  );
  if (seat === null) {
    const bar =
      drawing
        .closest<HTMLElement>("[data-card]")
        ?.querySelector<HTMLElement>("[data-card-bar]") ?? null;
    const placed = placeBeside(
      at,
      pin,
      size,
      room,
      bar === null ? [] : [scroll.box(bar, drawing)],
      about,
    );
    return (
      <div
        className="absolute z-[2] flex w-max flex-col"
        style={{
          ...placed,
          maxWidth: Math.max(0, room.width - 2 * MARGIN_PX),
          // Measure at full width before choosing a side. A temporary
          // scrollbar below the pin can wrap replies that fit above it.
          maxHeight: roomy
            ? Math.max(0, room.height - placed.top - MARGIN_PX)
            : undefined,
        }}
      >
        {drawn}
      </div>
    );
  }
  if (style === null || seat.layer === null) return null;
  return createPortal(
    <>
      {seat.sheet === null ? null : <Dimmed onTap={onClose} />}
      <div className="pointer-events-auto absolute flex flex-col" style={style}>
        {drawn}
      </div>
    </>,
    seat.layer,
  );
}

function ClearLayer({
  marks,
  drawing,
}: {
  readonly marks: Marks;
  readonly drawing: HTMLElement;
}) {
  const scroll = useScroll();
  const seat = useCanvasSeat();
  useLayoutEffect(() => (seat === null ? undefined : seat.ask(drawing)), []);
  const layer = useRef<HTMLDivElement | null>(null);
  const leave = useRef(marks.onLeave);
  leave.current = marks.onLeave;
  useLayoutEffect(() => focusKept(layer.current), []);
  useEffect(() => {
    const pressed = (event: MouseEvent): void => {
      if (event.target instanceof Node && layer.current?.contains(event.target))
        return;
      leave.current();
    };
    window.addEventListener("click", pressed, true);
    return () => window.removeEventListener("click", pressed, true);
  }, []);
  return (
    <div
      ref={layer}
      data-spot-layer=""
      tabIndex={-1}
      className="absolute inset-0 z-[2] cursor-crosshair outline-none"
      onClick={(event) => {
        event.stopPropagation();
        const size = scroll.place(event.currentTarget);
        const at = {
          x: event.nativeEvent.offsetX,
          y: event.nativeEvent.offsetY,
        };
        const worded = wordsAt(
          drawing.querySelector("iframe"),
          at,
          scroll.pointed,
        );
        marks.onAim({
          kind: "spot",
          x: shareOf(at.x, size.width),
          y: shareOf(at.y, size.height),
          ...worded,
        });
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        marks.onWhole();
      }}
    />
  );
}

function SpotMarks({
  marks,
  drawing,
}: {
  readonly marks: Marks;
  readonly drawing: HTMLElement;
}) {
  const scroll = useScroll();
  const seat = useCanvasSeat();
  useCanvasScale();
  const size = useSizeOf(drawing, scroll.place);
  const [first, setFirst] = useState<HTMLSpanElement | null>(null);
  const drawn = useSizeOf(first, scroll.place).width;
  const shrink = Math.min(1, seat === null ? 1 : seat.scale);
  const grow = { "--pin-grow": String(1 / shrink) } as CSSProperties;
  const board = useContext(BoardCommentsContext);
  const ordered = [...marks.pins].sort(
    (one, other) => one.number - other.number,
  );
  const pins = spreadPins(
    ordered.map(({ on, number, thread }) => ({
      on,
      number,
      thread,
      left: (on.x / 100) * size.width,
      top: (on.y / 100) * size.height,
    })),
    drawn,
  );
  const open = pins.find((pin) => spotKeyOf(pin.on) === marks.open);
  const pressed = (
    event: PressEvent<HTMLButtonElement>,
    own: (typeof pins)[number],
  ): (typeof pins)[number] => {
    if (event.detail === 0) return own;
    const press = scroll.place(event.currentTarget);
    const at = {
      left: own.left + drawn / 2 + event.nativeEvent.offsetX - press.width / 2,
      top: own.top - drawn / 2 + event.nativeEvent.offsetY - press.height / 2,
    };
    return nearestPin(pins, at, drawn / 2) ?? own;
  };
  return (
    <>
      {pins.map((pin, index) => {
        const key = spotKeyOf(pin.on);
        const words = `${pinName(pin.number)}, at ${onWords(pin.on)}`;
        return (
          <Tip detail={null} keys={null} key={key} text={words}>
            <button
              type="button"
              data-spot-pin={key}
              data-comment-pin={pin.thread?.id}
              aria-current={
                pin.thread !== null && board?.inPanel === pin.thread.id
                  ? "true"
                  : undefined
              }
              aria-label={words}
              aria-expanded={marks.open === key}
              className={cx(
                PIN_SIZES,
                PIN_PRESS,
                "aria-[current=true]:ring-2 aria-[current=true]:ring-focus",
              )}
              style={{ ...grow, left: `${pin.left}px`, top: `${pin.top}px` }}
              onClick={(event) => {
                const card = drawing.closest<HTMLElement>("[data-card]");
                if (card !== null) seat?.bring(card);
                marks.onPin(spotKeyOf(pressed(event, pin).on));
              }}
            >
              <span
                ref={index === 0 ? setFirst : undefined}
                data-pin-seen=""
                className={cx(PIN_SEEN, FOCUS_RING_OFF_A_MARK)}
              >
                {pin.number}
              </span>
            </button>
          </Tip>
        );
      })}
      {marks.aiming ? (
        <ClearLayer marks={marks} drawing={drawing} />
      ) : (
        <FrameSelection drawing={drawing} onAim={marks.onAim} />
      )}
      {open === undefined ? null : (
        <SpotBox
          key={seat === null ? marks.open : null}
          at={open}
          pin={drawn}
          opener={spotKeyOf(open.on)}
          drawing={drawing}
          room={size}
          onClose={marks.onClose}
        >
          {marks.box}
        </SpotBox>
      )}
    </>
  );
}

export function Marked({ children }: { readonly children: ReactNode }) {
  const marks = useContext(MarksContext);
  const [drawing, setDrawing] = useState<HTMLDivElement | null>(null);
  if (marks === null) return children;
  return (
    <div ref={setDrawing} data-drawing="" className="relative w-full flex-none">
      {children}
      {drawing === null ? null : <SpotMarks marks={marks} drawing={drawing} />}
    </div>
  );
}

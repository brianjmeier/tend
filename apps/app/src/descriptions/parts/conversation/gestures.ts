import {
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type HTMLAttributes,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";

import type { Size } from "../../../kit/measure";
import { capture } from "../../../kit/pointer";
import { CARRY_SLOP } from "../../../kit/primitives";
import { useScroll, type Box } from "../../../transcript/scroll";
import {
  onCardWords,
  selectsWords,
  useSelection,
  wordsSelectedIn,
} from "../../selection";
import {
  pinchCamera,
  wheelCamera,
  wheelPixels,
  type Camera,
  type Point,
} from "./camera";
import { broughtIn } from "./seen";

type Moving =
  | { readonly kind: "still" }
  | { readonly kind: "box"; readonly from: Point }
  | {
      readonly kind: "press" | "drag";
      readonly from: Point;
      readonly camera: Camera;
    }
  | {
      readonly kind: "pinch";
      readonly camera: Camera;
      readonly a: Point;
      readonly b: Point;
    };

const STILL: Moving = { kind: "still" };

const scrollsAside = (
  target: EventTarget | null,
  toward: number,
  until: Element,
): boolean => {
  if (!(target instanceof HTMLElement) || target === until) return false;
  const room =
    toward > 0
      ? target.scrollLeft + target.clientWidth < target.scrollWidth
      : target.scrollLeft > 0;
  if (room) {
    const overflow = getComputedStyle(target).overflowX;
    if (overflow === "auto" || overflow === "scroll") return true;
  }
  return scrollsAside(target.parentElement, toward, until);
};

const CONTROLS =
  "button, a, input, textarea, select, label, summary, iframe, [contenteditable]";

const OWN_TOUCH =
  'iframe, [aria-modal="true"], input[type="range"], [role="slider"], input:focus, textarea:focus, select:focus, [contenteditable]:focus-within';

const canStartPan = ({
  pointerType,
  target,
  currentTarget,
}: PointerEvent<HTMLDivElement>): boolean => {
  if (!(target instanceof Element)) return true;
  const own = target.closest(pointerType === "touch" ? OWN_TOUCH : CONTROLS);
  return own === null || own.contains(currentTarget);
};

const scrollsAcross = (
  event: PointerEvent<HTMLDivElement>,
  from: Point,
  at: Point,
): boolean => {
  if (
    event.pointerType !== "touch" ||
    Math.abs(at.x - from.x) <= Math.abs(at.y - from.y)
  )
    return false;
  return (
    event.target instanceof Element &&
    event.target.closest(
      "[data-scroll-x]:is([data-more-before], [data-more-after])",
    ) !== null
  );
};

const onGround = (target: EventTarget | null, canvas: HTMLElement): boolean => {
  if (
    !(target instanceof Element) ||
    target.closest(CONTROLS) !== null ||
    target.closest("[data-board-dock]") !== null
  )
    return false;
  return (
    canvas.querySelector(
      "[data-composer-head], [data-dot-thread], [data-spot-box]",
    ) === null
  );
};

const onCard = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest("[data-card]") !== null;

const boxBetween = (from: Point, to: Point): Box => ({
  x: Math.min(from.x, to.x),
  y: Math.min(from.y, to.y),
  width: Math.abs(to.x - from.x),
  height: Math.abs(to.y - from.y),
});

const cardsMet = (
  ground: HTMLElement,
  from: Point,
  to: Point,
): readonly string[] => {
  const at = ground.getBoundingClientRect();
  const box = boxBetween(from, to);
  const [left, top, right, bottom] = [
    at.left + box.x,
    at.top + box.y,
    at.left + box.x + box.width,
    at.top + box.y + box.height,
  ];
  return [...ground.querySelectorAll<HTMLElement>("[data-card-key]")].flatMap(
    (card) => {
      const met = card.getBoundingClientRect();
      const touches =
        met.right >= left &&
        met.left <= right &&
        met.bottom >= top &&
        met.top <= bottom;
      return touches && card.dataset.cardKey !== undefined
        ? [card.dataset.cardKey]
        : [];
    },
  );
};

type Board = {
  readonly ground: RefObject<HTMLDivElement | null>;
  readonly world: RefObject<HTMLDivElement | null>;
  readonly now: RefObject<{
    readonly camera: Camera;
    readonly pane: Size;
    readonly open: Box;
  }>;
  readonly moveTo: (next: Camera) => void;
  readonly pin: ((point: Point) => void) | null;
};

export function useBoardGestures({ ground, world, now, moveTo, pin }: Board) {
  const scroll = useScroll();
  const moving = useRef<Moving>(STILL);
  const { select, add, adds } = useSelection();
  const pointers = useRef(new Map<number, Point>());
  const dragOrigin = useRef<Point | null>(null);
  const panned = useRef(false);
  const fromWords = useRef(false);
  const [boxed, setBoxed] = useState<Box | null>(null);
  const onCanvas = (target: EventTarget | null): boolean =>
    target === ground.current ||
    (target instanceof HTMLElement && target.hasAttribute("data-board-dock")) ||
    (target instanceof Node &&
      world.current !== null &&
      world.current.contains(target));
  useLayoutEffect(() => {
    const element = ground.current;
    if (element === null) return;
    const wheeled = (event: WheelEvent): void => {
      if (!onCanvas(event.target)) return;
      const pixels = wheelPixels(event, now.current.pane.height);
      const zoom = event.ctrlKey || event.metaKey;
      const sideways = !zoom && event.shiftKey && pixels.x === 0;
      const deltaX = sideways ? pixels.y : pixels.x;
      const deltaY = sideways ? 0 : pixels.y;
      if (
        !zoom &&
        Math.abs(deltaX) > Math.abs(deltaY) &&
        scrollsAside(event.target, deltaX, element)
      )
        return;
      event.preventDefault();
      const at = zoom
        ? (() => {
            const box = element.getBoundingClientRect();
            return { x: event.clientX - box.left, y: event.clientY - box.top };
          })()
        : { x: 0, y: 0 };
      moveTo(wheelCamera(now.current.camera, { deltaX, deltaY, zoom, at }));
    };
    element.addEventListener("wheel", wheeled, { passive: false });
    return () => element.removeEventListener("wheel", wheeled);
  }, []);
  const pointOf = (
    event: PointerEvent<HTMLDivElement>,
    useCached: boolean,
  ): Point => {
    const origin = useCached ? dragOrigin.current : null;
    if (origin !== null)
      return { x: event.clientX - origin.x, y: event.clientY - origin.y };
    const box = event.currentTarget.getBoundingClientRect();
    dragOrigin.current = { x: box.left, y: box.top };
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const settled = (one: "press" | "drag"): Moving => {
    const [a, b] = pointers.current.values();
    if (a !== undefined && b !== undefined)
      return { kind: "pinch", camera: now.current.camera, a, b };
    if (a !== undefined)
      return { kind: one, from: a, camera: now.current.camera };
    return STILL;
  };
  const pressed = (event: PointerEvent<HTMLDivElement>): void => {
    fromWords.current =
      selectsWords(event.pointerType) && onCardWords(event.target);
    if (
      event.button !== 0 ||
      !onCanvas(event.target) ||
      !canStartPan(event) ||
      fromWords.current
    )
      return;
    const from = pointOf(event, false);
    pointers.current.set(event.pointerId, from);
    if (adds(event) && !onCard(event.target)) {
      moving.current = { kind: "box", from };
      capture(event.currentTarget, event.pointerId);
      setBoxed(boxBetween(from, from));
      return;
    }
    moving.current = settled("press");
    if (moving.current.kind !== "pinch") return;
    panned.current = true;
    for (const pointer of pointers.current.keys())
      capture(event.currentTarget, pointer);
  };
  const moved = (event: PointerEvent<HTMLDivElement>): void => {
    if (!pointers.current.has(event.pointerId)) return;
    const at = pointOf(event, true);
    pointers.current.set(event.pointerId, at);
    const held = moving.current;
    if (held.kind === "box") return setBoxed(boxBetween(held.from, at));
    if (held.kind === "pinch") {
      const [a, b] = pointers.current.values();
      if (a !== undefined && b !== undefined) moveTo(pinchCamera(held, a, b));
      return;
    }
    if (
      held.kind === "press" &&
      Math.hypot(at.x - held.from.x, at.y - held.from.y) >= CARRY_SLOP
    ) {
      panned.current = true;
      if (scrollsAcross(event, held.from, at)) {
        moving.current = STILL;
        return;
      }
      capture(event.currentTarget, event.pointerId);
      moving.current = { ...held, kind: "drag" };
    }
    const dragging = moving.current;
    if (dragging.kind === "drag")
      moveTo({
        ...dragging.camera,
        x: dragging.camera.x + at.x - dragging.from.x,
        y: dragging.camera.y + at.y - dragging.from.y,
      });
  };
  const released = (event: PointerEvent<HTMLDivElement>): void => {
    if (!pointers.current.delete(event.pointerId)) return;
    const held = moving.current;
    if (held.kind === "box") {
      const at = pointOf(event, true);
      if (pointers.current.size === 0) dragOrigin.current = null;
      setBoxed(null);
      moving.current = STILL;
      if (Math.hypot(at.x - held.from.x, at.y - held.from.y) < CARRY_SLOP)
        return;
      panned.current = true;
      add(cardsMet(event.currentTarget, held.from, at));
      return;
    }
    if (pointers.current.size === 0) dragOrigin.current = null;
    moving.current = settled("drag");
  };
  const stopFocused = (event: FocusEvent<HTMLDivElement>): void => {
    const stop = event.target;
    if (
      pointers.current.size > 0 ||
      world.current === null ||
      !(stop instanceof HTMLElement) ||
      !world.current.contains(stop)
    )
      return;
    if (!stop.matches("[data-stop], [data-need], [data-call] :focus-visible"))
      return;
    moveTo(
      broughtIn(
        scroll.box(stop, world.current),
        now.current.camera,
        now.current.open,
      ),
    );
  };
  const cancelled = (event: PointerEvent<HTMLDivElement>): void => {
    if (moving.current.kind !== "box") return released(event);
    pointers.current.delete(event.pointerId);
    if (pointers.current.size === 0) dragOrigin.current = null;
    moving.current = STILL;
    setBoxed(null);
  };
  // A short touch drag can still generate mousedown (focus) and click. Keyboard clicks have no click count.
  const suppressAfterPan = (event: MouseEvent<HTMLDivElement>): void => {
    if (!panned.current || event.detail === 0) return;
    if (event.type === "click") panned.current = false;
    event.preventDefault();
    event.stopPropagation();
  };
  const grounded = (event: MouseEvent<HTMLDivElement>): void => {
    if (adds(event) || !onCanvas(event.target) || onCard(event.target)) return;
    if (fromWords.current && wordsSelectedIn(event.currentTarget)) return;
    if (pin !== null && onGround(event.target, event.currentTarget)) {
      const { camera } = now.current;
      const bounds = event.currentTarget.getBoundingClientRect();
      const x = Math.round(
        (event.clientX - bounds.left - camera.x) / camera.scale,
      );
      const y = Math.round(
        (event.clientY - bounds.top - camera.y) / camera.scale,
      );
      pin({ x, y });
    }
    select(null);
  };

  // Observe touches before controls can stop them. Mouse and pen still let a control claim the press.
  const handlers = {
    onPointerDownCapture(event) {
      if (pointers.current.size === 0) panned.current = false;
      if (event.pointerType === "touch") pressed(event);
    },
    onPointerDown(event) {
      if (event.pointerType !== "touch") pressed(event);
    },
    onPointerMoveCapture: moved,
    onPointerUpCapture: released,
    onPointerCancelCapture: cancelled,
    onLostPointerCapture(event) {
      if (event.target === event.currentTarget) cancelled(event);
    },
    onMouseDownCapture: suppressAfterPan,
    onClickCapture: suppressAfterPan,
    onClick: grounded,
    onFocus: stopFocused,
  } satisfies HTMLAttributes<HTMLDivElement>;
  return { handlers, boxed };
}

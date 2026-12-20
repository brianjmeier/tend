import { useEffect, useRef, useState } from "react";

import { CARRY_SLOP } from "./primitives";

export type Point = { readonly x: number; readonly y: number };

export type Pressed = {
  readonly button: number;
  readonly pointerId: number;
  readonly pointerType: string;
  readonly clientX: number;
  readonly clientY: number;
};

export type Held<D> = { readonly dragged: D; readonly at: Point };

export type DragRules<D, T> = {
  readonly targetAt: (at: Point, dragged: D) => T | null;
  readonly same: (a: T | null, b: T | null) => boolean;
  readonly onDrop: (dragged: D, target: T | null, at: Point) => void;
};

export type PointerDrag<D, T> = {
  readonly begin: (event: Pressed, dragged: D, holder: Element) => void;
  readonly held: Held<D> | null;
  readonly target: T | null;
  readonly swallowsClick: () => boolean;
};

type Candidate<D> = {
  readonly pointer: number;
  readonly dragged: D;
  readonly start: Point;
  readonly holder: Element;
  dragging: boolean;
};

export const usePointerDrag = <D, T>(
  rules: DragRules<D, T>,
): PointerDrag<D, T> => {
  const candidate = useRef<Candidate<D> | null>(null);
  const [held, setHeld] = useState<Held<D> | null>(null);
  const [target, setTarget] = useState<T | null>(null);
  const targetRef = useRef<T | null>(null);
  const rulesRef = useRef(rules);
  rulesRef.current = rules;
  const dropped = useRef(false);

  useEffect(() => {
    const clear = () => {
      const was = candidate.current;
      if (was !== null && was.holder.hasPointerCapture(was.pointer))
        was.holder.releasePointerCapture(was.pointer);
      candidate.current = null;
      targetRef.current = null;
      setHeld(null);
      setTarget(null);
    };
    const move = (event: PointerEvent) => {
      const was = candidate.current;
      if (was === null || event.pointerId !== was.pointer) return;
      if (
        !was.dragging &&
        Math.hypot(event.clientX - was.start.x, event.clientY - was.start.y) <
          CARRY_SLOP
      )
        return;
      if (!was.dragging) was.holder.setPointerCapture(was.pointer);
      was.dragging = true;
      event.preventDefault();
      const at = { x: event.clientX, y: event.clientY };
      setHeld({ dragged: was.dragged, at });
      const next = rulesRef.current.targetAt(at, was.dragged);
      if (rulesRef.current.same(targetRef.current, next)) return;
      targetRef.current = next;
      setTarget(next);
    };
    const finish = (event: PointerEvent) => {
      const was = candidate.current;
      if (was === null || event.pointerId !== was.pointer) return;
      const landed = targetRef.current;
      clear();
      if (!was.dragging) return;
      dropped.current = true;
      rulesRef.current.onDrop(was.dragged, landed, {
        x: event.clientX,
        y: event.clientY,
      });
    };
    const cancel = (event: PointerEvent) => {
      if (candidate.current?.pointer === event.pointerId) clear();
    };
    const pressed = () => {
      dropped.current = false;
    };
    const escape = (event: KeyboardEvent) => {
      dropped.current = false;
      if (event.key !== "Escape" || candidate.current?.dragging !== true)
        return;
      event.preventDefault();
      clear();
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("lostpointercapture", cancel);
    window.addEventListener("blur", clear);
    window.addEventListener("keydown", escape);
    window.addEventListener("pointerdown", pressed, true);
    return () => {
      window.removeEventListener("pointerdown", pressed, true);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("lostpointercapture", cancel);
      window.removeEventListener("blur", clear);
      window.removeEventListener("keydown", escape);
    };
  }, []);

  return {
    begin: (event, dragged, holder) => {
      if (
        event.button !== 0 ||
        event.pointerType !== "mouse" ||
        candidate.current !== null
      )
        return;
      candidate.current = {
        pointer: event.pointerId,
        dragged,
        start: { x: event.clientX, y: event.clientY },
        holder,
        dragging: false,
      };
    },
    held,
    target,
    swallowsClick: () => {
      const was = dropped.current;
      dropped.current = false;
      return was;
    },
  };
};

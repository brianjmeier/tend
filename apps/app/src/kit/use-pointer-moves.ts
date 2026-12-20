import { useRef } from "react";

export type Point = { readonly x: number; readonly y: number };

export type PointedAt = { readonly clientX: number; readonly clientY: number };

export type Step = { readonly from: Point; readonly to: Point };

export type PointerMoves = {
  readonly moved: (event: PointedAt) => Step | null;
  readonly forget: () => void;
};

export const usePointerMoves = (): PointerMoves => {
  const last = useRef<Point | null>(null);
  return {
    moved: (event) => {
      const from = last.current;
      const to: Point = { x: event.clientX, y: event.clientY };
      if (from !== null && from.x === to.x && from.y === to.y) return null;
      last.current = to;
      return from === null ? null : { from, to };
    },
    forget: () => {
      last.current = null;
    },
  };
};

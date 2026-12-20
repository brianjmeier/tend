import { createContext, useContext, useLayoutEffect, useState } from "react";

import type { Size } from "../kit/measure";

export type Point = { readonly x: number; readonly y: number };

export type Box = Size & Point;

export type Anchor = { readonly row: number; readonly offset: number };

export const entryHolding = (
  log: HTMLElement,
  row: number,
): HTMLElement | null =>
  [...log.querySelectorAll<HTMLElement>("[data-entry-key]")].find(
    (entry) =>
      Number(entry.dataset.entryKey) <= row &&
      row <= Number(entry.dataset.entryLast),
  ) ?? null;

export type NearView = { readonly element: Element; readonly shown: boolean };

export type RevealWay = "jump" | "glide" | "nearest";

export type Scroll = {
  readonly anchor: (log: HTMLElement) => Anchor | null;
  readonly hold: (log: HTMLElement, anchor: Anchor) => boolean;
  readonly seen: (log: HTMLElement) => readonly number[];
  readonly near: (log: HTMLElement, within: number) => boolean;
  readonly position: (log: HTMLElement) => number;
  readonly end: (log: HTMLElement) => number;
  readonly bottom: (log: HTMLElement) => void;
  readonly move: (log: HTMLElement, position: number) => void;
  readonly reveal: (element: HTMLElement, way: RevealWay) => void;
  readonly revealAcross: (element: HTMLElement, row: HTMLElement) => void;
  readonly resized: (log: HTMLElement, changed: () => void) => () => void;
  readonly size: (element: HTMLElement) => Size;
  readonly place: (element: HTMLElement) => Size;
  readonly box: (element: HTMLElement, within: HTMLElement) => Box;
  readonly roomAbove: (element: HTMLElement) => number | null;
  readonly under: (
    element: HTMLElement,
    changed: (room: number | null) => void,
  ) => () => void;
  readonly pointed: (document: Document, at: Spot) => Element | null;
  readonly nearView: (
    root: HTMLElement,
    elements: readonly Element[],
    marginPx: number,
    changed: (entries: readonly NearView[]) => void,
  ) => () => void;
};

export type Spot = { readonly x: number; readonly y: number };

export const ScrollContext = createContext<Scroll | null>(null);

export const useScroll = (): Scroll => {
  const scroll = useContext(ScrollContext);
  if (scroll === null)
    throw new Error("a transcript is drawn inside a ScrollContext");
  return scroll;
};

const NOTHING: Size = { width: 0, height: 0 };

export const useSizeOf = (
  element: HTMLElement | null,
  read: (element: HTMLElement) => Size,
): Size => {
  const scroll = useScroll();
  const [size, setSize] = useState<Size>(NOTHING);
  const measured = (): void => {
    if (element === null) return;
    const next = read(element);
    setSize((was) =>
      was.width === next.width && was.height === next.height ? was : next,
    );
  };
  useLayoutEffect(measured);
  useLayoutEffect(
    () => (element === null ? undefined : scroll.resized(element, measured)),
    [element, scroll],
  );
  return size;
};

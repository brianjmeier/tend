import { createContext, useContext } from "react";

import { cx } from "../kit/icons";
import { NAMED_CARDS } from "./canvas-holds";

export const OutlinedContext = createContext<ReadonlySet<string>>(new Set());

export type CardOnCanvas = {
  readonly region: string;
  readonly element: HTMLElement;
};

const restOf = (region: string): string => `${region}\u0000rest`;

const keyOf = (element: HTMLElement): string | null => {
  if (element.dataset.card !== undefined) return element.dataset.card;
  return element.dataset.cardRest === undefined
    ? null
    : restOf(element.dataset.cardRest);
};

export const cardsOn = (world: HTMLElement): readonly CardOnCanvas[] =>
  [...world.querySelectorAll<HTMLElement>(NAMED_CARDS)].flatMap((element) => {
    const region = keyOf(element);
    return region === null ? [] : [{ region, element }];
  });

export const useCardLook = (region: string): string =>
  cx(
    useContext(OutlinedContext).has(region) &&
      "rounded-card outline-2 outline-offset-2 outline-accent",
  );

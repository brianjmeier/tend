import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import {
  WHOLE,
  type CardAbout,
  type On,
  type PlacedCard,
  type Pointed,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { Size } from "../kit/measure";
import type { Box, Point } from "../transcript/scroll";
import { isEditable, ownerOf, type Platform } from "../shell/keys";

export const SELECTED_RING =
  "rounded-card outline-[3px] outline-offset-4 data-selected:outline-ink";

export const RING_OUT_PX = 7;

const CARD_WORDS =
  "p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote, dt, dd, figcaption, span, strong, em, code, small, time";

const NOT_WORDS = "button, [data-card-bar]";

export const CARD_WORDS_SELECT =
  "[&_:is(p,li,h1,h2,h3,h4,h5,h6,td,th,pre,blockquote,dt,dd,figcaption,span,strong,em,code,small,time):not(button_*,[data-card-bar]_*)]:select-text";

export const onCardWords = (target: EventTarget | null): boolean => {
  if (!(target instanceof Element)) return false;
  const card = target.closest("[data-card]");
  const words = target.closest(CARD_WORDS);
  return (
    card !== null &&
    words !== null &&
    card.contains(words) &&
    words.closest(NOT_WORDS) === null
  );
};

export const selectsWords = (pointer: string): boolean => pointer !== "touch";

export const wordsSelectedIn = (element: Element): boolean => {
  const selection = element.ownerDocument.getSelection();
  return (
    selection !== null &&
    !selection.isCollapsed &&
    element.contains(selection.anchorNode)
  );
};

export type Selected = {
  readonly card: string;
  readonly tendy: TendyId;
  readonly about: CardAbout;
  readonly inner: On | null;
};

export type Selection = {
  readonly picked: readonly Selected[];
  readonly selected: Selected | null;
  readonly pointed: readonly Pointed[];
  readonly select: (next: Selected | null) => void;
  readonly toggle: (one: Selected) => void;
  readonly add: (cards: readonly string[]) => void;
  readonly known: (one: Selected) => () => void;
  readonly drop: (card: string) => void;
  readonly putBack: (at: number) => void;
  readonly adds: (event: PickKeys) => boolean;
  readonly commenting: boolean;
  readonly comment: (on: boolean) => void;
};

export const cardKeyOf = (tendy: TendyId, about: CardAbout): string =>
  JSON.stringify([tendy, about]);

export type PickKeys = { readonly metaKey: boolean; readonly ctrlKey: boolean };

export const addsToPicked = (platform: Platform, event: PickKeys): boolean =>
  platform === "mac" ? event.metaKey : event.ctrlKey;

export const pointedOf = (one: Selected): Pointed => ({
  tendy: one.tendy,
  about: { ...one.about, on: one.inner ?? WHOLE },
});

const SelectionContext = createContext<Selection | null>(null);

const aiming = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest("[data-spot-layer]") !== null;

const threadOpen = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  target.closest("[data-dot-thread], [data-comment-panel]") !== null;

const talking = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  (target.closest("[data-tendy-corner]")?.querySelector("[data-bubble]") ??
    null) !== null;

/** A phone's board lies in a sheet, and the cards on it are still a page's cards. */
const onABoard = (target: EventTarget | null): boolean =>
  ownerOf(target) === "page" ||
  (target instanceof Element &&
    target.closest('[aria-modal="true"]')?.hasAttribute("data-board-sheet") ===
      true);

const outerOf = (picked: readonly Selected[]): readonly Selected[] => {
  const only = picked.length === 1 ? picked[0]! : null;
  return only === null || only.inner === null ? [] : [{ ...only, inner: null }];
};

const without = (
  picked: readonly Selected[],
  card: string,
): readonly Selected[] => picked.filter((one) => one.card !== card);

export function SelectionIn({
  platform,
  children,
}: {
  readonly platform: Platform;
  readonly children: ReactNode;
}) {
  const [picked, pick] = useState<readonly Selected[]>([]);
  const [commenting, comment] = useState(false);
  const cards = useRef(new Map<string, Selected>());
  const known = useCallback((one: Selected): (() => void) => {
    cards.current.set(one.card, one);
    return () => {
      if (cards.current.get(one.card) === one) cards.current.delete(one.card);
    };
  }, []);
  const held = useRef({ picked, commenting });
  held.current = { picked, commenting };
  useEffect(() => {
    const escaped = (event: KeyboardEvent): void => {
      const now = held.current;
      if (
        event.key !== "Escape" ||
        (now.picked.length === 0 && !now.commenting) ||
        event.defaultPrevented ||
        isEditable(event.target) ||
        threadOpen(event.target) ||
        talking(event.target) ||
        !onABoard(event.target)
      )
        return;
      if (!now.commenting && aiming(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      if (now.commenting) comment(false);
      pick(now.commenting ? [] : outerOf(now.picked));
    };
    window.addEventListener("keydown", escaped, true);
    return () => window.removeEventListener("keydown", escaped, true);
  }, []);
  const acts = useMemo(
    () => ({
      select: (next: Selected | null) => pick(next === null ? [] : [next]),
      toggle: (one: Selected) =>
        pick((was) =>
          was.some((kept) => kept.card === one.card)
            ? without(was, one.card)
            : [...was, { ...one, inner: null }],
        ),
      add: (keys: readonly string[]) =>
        pick((was) => [
          ...was,
          ...keys
            .filter((key) => !was.some((kept) => kept.card === key))
            .flatMap((key) => cards.current.get(key) ?? []),
        ]),
      drop: (card: string) =>
        pick((was) =>
          was.some((kept) => kept.card === card) ? without(was, card) : was,
        ),
      putBack: (at: number) =>
        pick((was) => was.filter((_one, index) => index !== at)),
      adds: (event: PickKeys) => addsToPicked(platform, event),
    }),
    [platform],
  );
  const selection = useMemo<Selection>(
    () => ({
      ...acts,
      picked,
      selected: picked.length === 1 ? picked[0]! : null,
      pointed: picked.map(pointedOf),
      known,
      commenting,
      comment,
    }),
    [acts, picked, commenting, known],
  );
  return (
    <SelectionContext.Provider value={selection}>
      {children}
    </SelectionContext.Provider>
  );
}

export const useSelection = (): Selection => {
  const selection = useContext(SelectionContext);
  if (selection === null)
    throw new Error("What is selected is kept where a description is drawn.");
  return selection;
};

export type CanvasSeat = {
  readonly layer: HTMLElement | null;
  readonly room: Size;
  readonly placed: HTMLElement | null;
  readonly at: (card: HTMLElement) => {
    readonly x: number;
    readonly y: number;
  };
  readonly placeOf: (
    tendy: TendyId,
    card: PlacedCard,
  ) => { readonly x: number; readonly y: number } | null;
  readonly strip: HTMLElement | null;
  readonly sheet: HTMLElement | null;
  readonly scale: number;
  readonly barOf: (
    card: HTMLElement,
    bar: Size,
    moved: { readonly x: number; readonly y: number },
  ) => CSSProperties | null;
  readonly besideOf: (
    drawing: HTMLElement,
    at: { readonly left: number; readonly top: number },
    pin: number,
    box: Size,
    bar: Size | null,
    about: Box | null,
  ) => CSSProperties | null;
  readonly composerOf: (
    card: HTMLElement,
    bar: Size,
    composer: Size,
    beside: HTMLElement | null,
  ) => {
    readonly left: number;
    readonly top: number;
    readonly maxWidth: number;
  } | null;
  readonly zoomDrawing: (drawing: HTMLElement, scale: number | "fit") => void;
  readonly bring: (card: HTMLElement, keep?: HTMLElement) => void;
  readonly bringAbove: (element: HTMLElement, below: number) => void;
  readonly roomFor: (card: HTMLElement, bar: Size) => void;
  readonly bringBeside: (element: HTMLElement, right: number) => void;
  readonly makeRoom: (needed: Size) => void;
  readonly ask: (drawing: HTMLElement) => () => void;
  readonly land: () => void;
  readonly stay: () => void;
};

/** How far a card in the column stands from where the column puts it. */
export type InFlow = { readonly lowered: number; readonly aside: number };

export type Stands = {
  readonly placed: ReadonlyMap<
    HTMLElement,
    { readonly wanted: Point; readonly at: Point }
  >;
  readonly flowing: ReadonlyMap<HTMLElement, InFlow>;
};

export const STANDING_AS_WANTED: Stands = {
  placed: new Map(),
  flowing: new Map(),
};

export type Standing = {
  readonly stands: Stands;
  readonly moved: () => void;
};

export const StandingContext = createContext<Standing>({
  stands: STANDING_AS_WANTED,
  moved: () => {},
});

export const CanvasSeatContext = createContext<CanvasSeat | null>(null);

export const useCanvasSeat = (): CanvasSeat | null =>
  useContext(CanvasSeatContext);

export const CanvasScaleContext = createContext<number>(1);

export const useCanvasScale = (): number => useContext(CanvasScaleContext);

export const CanvasCameraContext = createContext<unknown>(null);

export const useCanvasCamera = (): void => {
  useContext(CanvasCameraContext);
};

import { hand, type Hand } from "./answer";
import {
  struct,
  text,
  union,
  whole,
  type Shaped,
  type Json,
  type Schemed,
} from "./decode";
import { CallId, RegionId, TendyId } from "./ids";

export type BoardView =
  | { readonly kind: "zoom"; readonly percent: number }
  | { readonly kind: "fit" }
  | { readonly kind: "bring"; readonly region: RegionId }
  | { readonly kind: "note"; readonly note: string }
  | {
      readonly kind: "element";
      readonly region: RegionId;
      readonly element: string;
    }
  | { readonly kind: "ask"; readonly ask: CallId };

export type BoardViewing = {
  readonly garden: TendyId;
  readonly view: BoardView;
};

export type ViewAsked = {
  readonly garden: TendyId;
  readonly view: BoardView;
  readonly id: string;
  readonly by: Hand;
};

export const ZOOM_PERCENT = { least: 10, most: 1000 } as const;

const said = <T>(decoder: Shaped<T>, schema: Json): Schemed<T> => ({
  ...decoder,
  schema,
});

const boardView = union<BoardView>({
  zoom: {
    percent: said(whole, {
      type: "integer",
      minimum: ZOOM_PERCENT.least,
      maximum: ZOOM_PERCENT.most,
      description:
        "The size to show the board at, in percent: 100 is its own size.",
    }),
  },
  fit: {},
  bring: {
    region: said(RegionId, {
      type: "string",
      description:
        "The region to bring into view, as board.component names it.",
    }),
  },
  note: {
    note: said(text, {
      type: "string",
      description:
        "The note to bring into view, by the name board.note gave it.",
    }),
  },
  element: {
    region: said(RegionId, {
      type: "string",
      description:
        "The region whose page holds the element, as board.component names it.",
    }),
    element: said(text, {
      type: "string",
      description: "The id of one element of that page, without #.",
    }),
  },
  ask: {
    ask: said(CallId, {
      type: "string",
      description:
        "The question to bring into view, by its ask id: where it is drawn in a note, from the note's top down to the question, else its card at the top of the board.",
    }),
  },
});

export const boardViewing = struct<BoardViewing>({
  garden: said(TendyId, {
    type: "string",
    description:
      "The garden whose board the person sees: your own, or one inside it.",
  }),
  view: boardView,
});

export const viewAsked = struct<ViewAsked>({
  garden: TendyId,
  view: boardView,
  id: text,
  by: hand,
});

export const REVEAL_SAYS =
  "Reveals a thing on a garden's board to the person: call it whenever they say show me, where is, take me to, or point at, and instead of telling in words where something is. note brings one note into view, ask one question where it is drawn with the explanation above it, bring one region, element one element of a region's page by its id; zoom shows the board at a size in percent and fit fits the widest card across it from its top, as the board's − % + Fit bar does. It moves the board the person has in view at once, making their chat smaller only as far as it must not cover what it shows; a board not in view moves when the person opens it next.";

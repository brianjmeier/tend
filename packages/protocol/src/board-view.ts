import { hand, type Hand } from "./answer"
import { struct, text, union, whole, type Decoder, type Json, type Schemed } from "./decode"
import { RegionId, TendyId } from "./ids"

export type BoardView =
  | { readonly kind: "zoom"; readonly percent: number }
  | { readonly kind: "fit" }
  | { readonly kind: "bring"; readonly region: RegionId }
  | { readonly kind: "note"; readonly note: string }
  | { readonly kind: "element"; readonly region: RegionId; readonly element: string }

export type BoardViewing = { readonly garden: TendyId; readonly view: BoardView }

export type ViewAsked = { readonly garden: TendyId; readonly view: BoardView; readonly id: string; readonly by: Hand }

export const ZOOM_PERCENT = { least: 10, most: 1000 } as const

const said = <T>(decoder: Decoder<T>, schema: Json): Schemed<T> => ({ ...decoder, schema })

const boardView = union<BoardView>({
  zoom: { percent: said(whole, { type: "integer", minimum: ZOOM_PERCENT.least, maximum: ZOOM_PERCENT.most, description: "The size to show the board at, in percent: 100 is its own size." }) },
  fit: {},
  bring: { region: said(RegionId, { type: "string", description: "The region to bring into view, as board.component names it." }) },
  note: { note: said(text, { type: "string", description: "The note to bring into view, by the name board.note gave it." }) },
  element: {
    region: said(RegionId, { type: "string", description: "The region whose page holds the element, as board.component names it." }),
    element: said(text, { type: "string", description: "The id of one element of that page, without #." }),
  },
})

export const boardViewing = struct<BoardViewing>({ garden: said(TendyId, { type: "string", description: "The garden whose board the person sees: your own, or one inside it." }), view: boardView })

export const viewAsked = struct<ViewAsked>({ garden: TendyId, view: boardView, id: text, by: hand })

export const VIEW_SAYS = "Moves what the person sees of a garden's board, as the board's − % + Fit bar does: zoom shows it at a size in percent, fit fits the widest card across the board from its top, bring brings one region wholly into view, note one note, and element one element of a region's page, named by its id. A bring, note or element makes the person's chat smaller only as far as it needs to not cover what it shows. Use it to show the person a thing on a board instead of saying in words where it is. It moves the board the person has in view at once; a board not in view moves only if the person opens it next."

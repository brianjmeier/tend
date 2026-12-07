import { hand, type Hand } from "./answer"
import { struct, text, union, whole, type Decoder, type Json, type Schemed } from "./decode"
import { RegionId, TendyId } from "./ids"

export type BoardView = { readonly kind: "zoom"; readonly percent: number } | { readonly kind: "fit" } | { readonly kind: "bring"; readonly region: RegionId }

export type BoardViewing = { readonly garden: TendyId; readonly view: BoardView }

export type ViewAsked = { readonly garden: TendyId; readonly view: BoardView; readonly id: string; readonly by: Hand }

export const ZOOM_PERCENT = { least: 10, most: 1000 } as const

const said = <T>(decoder: Decoder<T>, schema: Json): Schemed<T> => ({ ...decoder, schema })

const boardView = union<BoardView>({
  zoom: { percent: said(whole, { type: "integer", minimum: ZOOM_PERCENT.least, maximum: ZOOM_PERCENT.most, description: "The size to show the board at, in percent: 100 is its own size." }) },
  fit: {},
  bring: { region: said(RegionId, { type: "string", description: "The region to bring into view, as board.component names it." }) },
})

export const boardViewing = struct<BoardViewing>({ garden: said(TendyId, { type: "string", description: "The garden whose board the person sees: your own, or one inside it." }), view: boardView })

export const viewAsked = struct<ViewAsked>({ garden: TendyId, view: boardView, id: text, by: hand })

export const VIEW_SAYS = "Moves what the person sees of a garden's board, as the board's − % + Fit bar does: zoom shows it at a size in percent, fit fits the widest card across the board from its top, and bring brings one region wholly into view. It moves the board the person has in view at once; a board not in view moves only if the person opens it next."

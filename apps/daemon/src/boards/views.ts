import { notARegionWords, type Answer, type BoardView, type Hand, type TendyId, type ViewAsked } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { derivedToolkit } from "../../../../packages/tend/src/derived"
import { getTendy, reaches } from "../../../../packages/tend/src/ports"
import { asItsTendy, type ItsTendyWords, type Tend } from "../../../../packages/tend/src/tend"
import type { Toolkit } from "../../../../packages/tend/src/toolkit"
import type { Ids } from "../../../../packages/world/src/index"

export type Views = {
  readonly ask: (garden: TendyId, view: BoardView, by: Hand) => Answer
  readonly asked: () => readonly ViewAsked[]
}

export const views = (ids: Ids, touched: () => void): Views => {
  const held = new Map<TendyId, ViewAsked>()
  return {
    ask: (garden, view, by) => {
      held.set(garden, { garden, view, id: ids.mint(), by })
      touched()
      return done("view", view.kind)
    },
    asked: () => [...held.values()],
  }
}

const UNREACHED = "the board is of a garden you do not reach: your own, or one inside it"

const VIEWING: ItsTendyWords = {
  byToolkit: "a board's view is moved by a Tendy or by the person, never by a toolkit's own code",
  undrawn: "a press moves a board's view only as the Tendy that drew it, and no Tendy drew this one, so nothing moved: the person moves it with the board's own − % + Fit bar",
}

const whoseBoard = (tend: Tend, garden: TendyId, by: Hand): string => (by.kind === "tendy" && by.tendy === garden ? "your" : `${getTendy(tend.roster(), garden)?.name ?? garden}'s`)

const unseenRegion = (tend: Tend, garden: TendyId, view: BoardView, by: Hand): Answer | null => {
  if (view.kind !== "bring") return null
  const board = tend.board(garden)
  if (board.kind === "refused") return refused("invalid", board.why)
  return board.regions.some((one) => one.id === view.region) ? null : refused("invalid", notARegionWords(board.regions, view.region, whoseBoard(tend, garden, by)))
}

export const viewsToolkit = (held: () => Views): Toolkit =>
  derivedToolkit("boards.view", "Board", "anyRole", (tend, input) =>
    asItsTendy(tend, VIEWING, null, async (by) => (reaches(tend.roster(), by, input.garden) ? (unseenRegion(tend, input.garden, input.view, by) ?? held().ask(input.garden, input.view, by)) : refused("denied", UNREACHED))),
  )

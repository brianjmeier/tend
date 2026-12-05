import type { Answer, BoardView, Hand, TendyId, ViewAsked } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { derivedToolkit } from "../../../../packages/tend/src/derived"
import { reaches } from "../../../../packages/tend/src/ports"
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

export const viewsToolkit = (held: () => Views): Toolkit => derivedToolkit("boards.view", "Board", "anyRole", async (tend, input) => (reaches(tend.roster(), tend.caller.who, input.garden) ? held().ask(input.garden, input.view, tend.caller.who) : refused("denied", UNREACHED)))

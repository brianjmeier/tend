import { pageIds } from "../../../../packages/boards/src/board-anchors"
import { speakably } from "../../../../packages/protocol/src/errors"
import type { SessionRecord } from "../state/state-document"

export type SessionBoardPlace = { readonly board: string; readonly shape: string | null; readonly element: string | null }

export const requireBoardTarget = (session: SessionRecord, target: SessionBoardPlace): void => {
  const boards = session.run?.kind === "conversation" ? session.run.boards ?? {} : {}
  const board = boards[target.board]
  if (board === undefined) {
    const held = Object.keys(boards)
    speakably(`This session has no board "${target.board}"${held.length === 0 ? "" : `; its boards are ${held.join(", ")}`}.`)
  }
  if (target.shape !== null && !board.shapes.some((shape) => shape.id === target.shape)) {
    speakably(`The board "${target.board}" has no shape "${target.shape}".`)
  }
  if (target.element !== null) {
    const shape = board.shapes.find((candidate) => candidate.id === target.shape)
    if (shape?.kind !== "html") {
      speakably(`The shape "${target.shape}" is not a doc; an element is named inside an html shape.`)
    }
    if (!pageIds(shape.html).has(target.element)) {
      speakably(`The doc "${target.shape}" has no element "${target.element}".`)
    }
  }
}

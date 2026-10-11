import { BOARD_COMMENT_MAX_QUOTE_CHARS, BOARD_COMMENTS_MAX_BYTES, boardCommentBytes, decodeBoardComments, type BoardComment, type BoardCommentChange, type BoardCommentElement, type BoardCommentTarget } from "./board-comments"
import { boardElementSelector, boardArrowEnds, type BoardRecord } from "./board-geometry"
import { boardAnchorParts, boardPageOrigin, projectedAnchorShape } from "./board-anchors"
import { boardShapeBox } from "./board-layout"
import type { BoardOp } from "../../tend/src/handle"
import { speakably } from "../../protocol/src/errors"

type PersonOp = Extract<BoardOp, { op: "edit" | "mark" }>

export const personArtifact = (board: BoardRecord, op: PersonOp, at: string): BoardRecord => {
  const comments = [...board.comments ?? []]
  let change: BoardCommentChange
  let target: BoardCommentTarget
  let body: string
  let index: number
  if (op.op === "edit") {
    const selector = boardElementSelector(op.element)
    const page = board.shapes.find(shape => shape.id === op.id && shape.kind === "html")
    if (page?.kind !== "html") speakably("An edited label belongs to an HTML page.")
    const origin = boardPageOrigin(board, page.id, new Set())
    target = { shape: page.id, element: { selector, text: op.before.slice(0, BOARD_COMMENT_MAX_QUOTE_CHARS) }, at: origin, box: { ...origin, w: page.w, h: page.h } }
    index = comments.findIndex(comment => comment.state === "draft" && comment.target.shape === page.id && comment.edited?.selector === selector)
    const previous = comments[index]?.edited
    change = { edited: { selector, before: previous?.before ?? op.before, after: op.after } }
    body = `Edited ${selector}.`
  } else {
    const shape = board.shapes.find(shape => shape.id === op.id)
    if (shape === undefined) speakably(`The marked shape ${JSON.stringify(op.id)} is gone.`)
    const anchor = boardAnchorParts(shape).find(part => part.part === op.part)?.value.anchor
    if (anchor === undefined) speakably("A mark names an anchored shape or arrow end.")
    const selector = boardElementSelector(anchor.element)
    if (op.quote.selector !== selector) speakably("A mark's selector must name its anchored element.")
    const page = board.shapes.find(shape => shape.id === anchor.page && shape.kind === "html")
    if (page?.kind !== "html") speakably("A mark belongs to an HTML page.")
    const shown = projectedAnchorShape(shape, board)
    const pageAt = boardPageOrigin(board, page.id, new Set())
    let point = pageAt
    const box = boardShapeBox(shown)
    if (box !== undefined) point = { x: box.x + box.w / 2, y: box.y + box.h / 2 }
    if (shown.kind === "path" && shown.points.length > 0) point = { x: shown.points.reduce((sum, point) => sum + point.x, 0) / shown.points.length, y: shown.points.reduce((sum, point) => sum + point.y, 0) / shown.points.length }
    if (shown.kind === "arrow" || shown.kind === "line") {
      const ends = boardArrowEnds(shown, new Map(board.shapes.map(shape => [shape.id, projectedAnchorShape(shape, board)])))
      if (ends !== undefined) {
        if (op.part === "shape") point = { x: (ends.from.x + ends.to.x) / 2, y: (ends.from.y + ends.to.y) / 2 }
        else point = ends[op.part]
      }
    }
    const element: BoardCommentElement = { ...op.quote }
    target = { shape: page.id, element, at: point, box: { ...pageAt, w: page.w, h: page.h } }
    change = { marked: { shape: shape.id, selector, text: element.text } }
    index = comments.findIndex(comment => comment.state === "draft" && comment.target.shape === page.id && comment.marked?.shape === shape.id && comment.marked.selector === selector)
    body = comments[index]?.body ?? `Marked ${selector} with ${shape.kind} ${JSON.stringify(shape.id)}.`
  }
  const previous = comments[index]
  let ordinal = comments.length
  let id = `bc-${board.revision + 1}-${ordinal}`
  while (comments.some(comment => comment.id === id)) { ordinal += 1; id = `bc-${board.revision + 1}-${ordinal}` }
  const comment: BoardComment = { id: previous?.id ?? id, author: "user", state: "draft", body, target, revision: board.revision + 1, createdAt: previous?.createdAt ?? at, ...change }
  if (index < 0) comments.push(comment)
  else comments[index] = comment
  const kept = comments.filter(comment => comment.edited === undefined || comment.edited.before !== comment.edited.after)
  if (kept.length > 0) decodeBoardComments(kept, "The board's comments", reason => speakably(`${reason}.`))
  if (boardCommentBytes(kept) > BOARD_COMMENTS_MAX_BYTES) speakably("The board's comments are full; send or delete drafts before making another mark.")
  const { comments: _old, ...drawing } = board
  return kept.length === 0 ? drawing : { ...drawing, comments: kept }
}

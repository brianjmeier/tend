import { replacePageLabel } from "../boards/page-source"
import { personArtifact } from "../../../../packages/boards/src/board-person-artifacts"
import { decodeBoardCommentElement, BOARD_COMMENT_MAX_CHARS, type BoardComment, type BoardCommentHistory } from "../../../../packages/boards/src/board-comments"
import { layoutAnchoredBoard, routeAcrossAnchors, boardAnchorParts, measureBoard, settleBoardAnchors, type BoardAnchorReport } from "../../../../packages/boards/src/board-anchors"
import { boardPlaceProblem, geometryChanges, placeReference, settlePlaced, withoutDraggedPlace } from "../../../../packages/boards/src/board-place"

import {
  BOARD_MAX_BYTES,
  BOARDS_MAX_BYTES_PER_SESSION,
  BOARDS_MAX_BYTES_PER_STATION,
  BOARD_MAX_NAME_CHARS,
  BOARD_MAX_OPS_PER_PATCH,
  BOARD_MAX_SHAPES,
  BOARDS_MAX_PER_STATION,
  BOARDS_MAX_PER_SESSION,
  cloneBoard,
  decodeBoardShape,
  decodeBoardPlacement,
  mergeShapeFields,
  isBoxKind,
  isFramedKind,
  decodeLinkOp,
  linkedBoard,
  linkedSession,
  linkOf,
  sameBoardLink,
  type BoardLink,
  type BoardTarget,
  type BoardRecord,
  type BoardShape,
  type BoardSelector,
  type BoardsRecord,
  type ClosedBoardRecord,
  type ClosedBoardsRecord,
  type Refuse,
} from "../../../../packages/boards/src/board-geometry"
import { boardDrawing } from "../../../../packages/boards/src/board-comments"
import { fitBoxToText } from "../../../../packages/boards/src/board-text"
import { withMailTo, type MailCaller } from "./session-mail"
import { overlapsOf, type BoardCover, type BoardOverlap } from "../../../../packages/boards/src/board-overlaps"
import { TEND_STATION_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import type {
  StationRecord,
  ConversationRunRecord,
  RunRecord,
  SessionRecord,
  StateDocument,
} from "../state/state-document"
import {
  mapConversationRun,
  withSessionRun,
} from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { keptBoard, type SessionFileKeep } from "../state/session-files"
import {
  decodeTendToolInput,
  type ArchivedBoardsAnswer,
  type BoardCardReach,
  type BoardOp,
  type BoardPatchAnswer,
  type BoardOwnerRef,
  type BoardReadAnswer,
  type BoardReadBoard,
  type SpawnLink,
} from "../../../../packages/tend/src/index"
import { pageRemovalsOf, type PageReport } from "../../../../packages/boards/src/page-policy"
import { boardToImage } from "../boards/board-image"
import { pageTextFaces } from "../boards/page-text"
import type { PageCaptures } from "../boards/page-captures"
import { BOARD_IMAGE_STAND_INS, pageDrawnOf, type PageFace } from "../../../../packages/boards/src/board-page-face"
import { speakably } from "../../../../packages/protocol/src/errors"
import { isPerson } from "../transport/caller"
import { archivedEntryOf } from "../state/archive-index"

const encoder = new TextEncoder()

export type BoardCaller = MailCaller

export type SessionBoards = {
  patch(
    input: unknown,
    caller: BoardCaller,
    options?: { assertLive?: () => void },
  ): Promise<BoardPatchAnswer>
  read(input: unknown, caller: BoardCaller): Promise<BoardReadAnswer>
  archived(input: unknown, caller: BoardCaller): Promise<ArchivedBoardsAnswer>
  deleteClosed(input: unknown, caller: BoardCaller): Promise<void>
}

export const findLive = (
  document: StateDocument,
  id: string,
): SessionRecord | undefined => {
  for (const station of document.stations) {
    const session = station.sessions.find((candidate) => candidate.id === id)
    if (session !== undefined) return session
  }
  return undefined
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const assertSessionBox = (shape: Pick<BoardShape, "id" | "kind">, where: string): void => {
  if (isFramedKind(shape.kind)) return
  speakably(
    `${where}: only a box — rect, ellipse, diamond or Mermaid diagram — stands for a session; "${shape.id}" is a ${shape.kind}.`,
  )
}

const assertBoardBox = (shape: Pick<BoardShape, "id" | "kind">, where: string): void => {
  if (isBoxKind(shape.kind)) return
  speakably(`${where}: only a box — rect, ellipse or diamond — goes to a board; "${shape.id}" is a ${shape.kind}.`)
}

const assertBoxLinks = (shape: Pick<BoardShape, "id" | "kind">, link: BoardLink, where: string): void =>
  link.to === undefined ? assertSessionBox(shape, where) : assertBoardBox(shape, where)

const decodeOps = (value: unknown[]): BoardOp[] => {
  if (value.length === 0) speakably("board.patch needs at least one op.")
  if (value.length > BOARD_MAX_OPS_PER_PATCH) {
    speakably(`board.patch applies at most ${BOARD_MAX_OPS_PER_PATCH} ops in one call.`)
  }
  const refuse: Refuse = (detail) => speakably(`${detail}.`)
  const only = (op: Record<string, unknown>, keys: readonly string[], where: string) => {
    for (const key of Object.keys(op)) {
      if (key !== "op" && !keys.includes(key)) {
        speakably(`${where} does not take "${key}".`)
      }
    }
    for (const key of keys) {
      if (!Object.hasOwn(op, key)) speakably(`${where} needs "${key}".`)
    }
  }
  const id = (value: unknown, where: string): string => {
    if (typeof value !== "string" || value.length === 0) {
      speakably(`${where} must be a non-empty string.`)
    }
    return value
  }
  return value.map((entry, index) => {
    if (!isRecord(entry)) speakably(`ops[${index}] must be an object.`)
    const where = `ops[${index}] (${String(entry.op)})`
    switch (entry.op) {
      case "edit": {
        only(entry, ["id", "element", "before", "after"], where)
        if (typeof entry.element !== "string" || entry.element.length === 0 || entry.element.length > 1024) speakably(`${where}.element must name an element id.`)
        if (typeof entry.before !== "string" || typeof entry.after !== "string" || entry.before.length > BOARD_COMMENT_MAX_CHARS || entry.after.length > BOARD_COMMENT_MAX_CHARS) speakably(`${where} needs before and after labels of at most ${BOARD_COMMENT_MAX_CHARS} characters.`)
        return { op: "edit", id: id(entry.id, `${where}.id`), element: entry.element, before: entry.before, after: entry.after }
      }
      case "mark": {
        only(entry, ["id", "part", "quote"], where)
        if (entry.part !== "shape" && entry.part !== "from" && entry.part !== "to") speakably(`${where}.part must be shape, from or to.`)
        return { op: "mark", id: id(entry.id, `${where}.id`), part: entry.part, quote: decodeBoardCommentElement(entry.quote, `${where}.quote`, refuse) }
      }
      case "measure": {
        if (entry.part === "height") {
          only(entry, ["id", "part", "h"], where)
          if (typeof entry.h !== "number" || !Number.isFinite(entry.h) || entry.h <= 0) speakably(`${where}.h must be a positive number.`)
          return { op: "measure", id: id(entry.id, `${where}.id`), part: "height", h: entry.h }
        }
        only(entry, ["id", "part", "anchor", "placement", "gone"], where)
        if (entry.part !== "shape" && entry.part !== "from" && entry.part !== "to") speakably(`${where}.part must be shape, from, to or height.`)
        if (typeof entry.gone !== "boolean") speakably(`${where}.gone must be a boolean.`)
        const probe = decodeBoardShape({ id: "probe", kind: "text", x: 0, y: 0, text: "", anchor: entry.anchor }, where, refuse)
        if (probe.anchor === undefined) speakably(`${where} needs an anchor.`)
        return { op: "measure", id: id(entry.id, `${where}.id`), part: entry.part, anchor: probe.anchor, placement: decodeBoardPlacement(entry.placement, where, refuse), gone: entry.gone }
      }
      case "add": {
        for (const key of Object.keys(entry)) {
          if (!["op", "shape", "at"].includes(key)) speakably(`${where} does not take "${key}".`)
        }
        if (!Object.hasOwn(entry, "shape")) speakably(`${where} needs "shape".`)
        const shape = decodeBoardShape(entry.shape, `${where}.shape`, refuse)
        if (shape.link !== undefined) assertBoxLinks(shape, shape.link, where)
        if (!Object.hasOwn(entry, "at")) return { op: "add", shape }
        if (typeof entry.at !== "number" || !Number.isSafeInteger(entry.at) || entry.at < 0) {
          speakably(`${where}.at must be a non-negative integer.`)
        }
        return { op: "add", shape, at: entry.at }
      }
      case "replace": {
        only(entry, ["shape"], where)
        const shape = decodeBoardShape(entry.shape, `${where}.shape`, refuse)
        if (shape.link !== undefined) assertBoxLinks(shape, shape.link, where)
        return { op: "replace", shape }
      }
      case "set": {
        only(entry, ["id", "fields"], where)
        if (!isRecord(entry.fields)) speakably(`${where}.fields must be an object.`)
        for (const key of ["id", "kind", "link"]) {
          if (Object.hasOwn(entry.fields, key)) {
            speakably(
              `${where}.fields cannot change "${key}" — ${key === "link" ? "use link/unlink" : "remove and add instead"}.`,
            )
          }
        }
        return { op: "set", id: id(entry.id, `${where}.id`), fields: entry.fields }
      }
      case "remove":
        only(entry, ["id"], where)
        return { op: "remove", id: id(entry.id, `${where}.id`) }
      case "select": {
        only(entry, ["ids"], where)
        if (!Array.isArray(entry.ids)) speakably(`${where}.ids must be an array.`)
        return {
          op: "select",
          ids: entry.ids.map((value: unknown, at: number) =>
            id(value, `${where}.ids[${at}]`),
          ),
        }
      }
      case "link":
        return decodeLinkOp(entry, where, refuse)
      case "unlink":
        only(entry, ["id"], where)
        return { op: "unlink", id: id(entry.id, `${where}.id`) }
      case "clear":
        only(entry, [], where)
        return { op: "clear" }
      case "rename": {
        only(entry, ["name"], where)
        if (typeof entry.name !== "string") speakably(`${where}.name must be a string.`)
        if (entry.name.length > BOARD_MAX_NAME_CHARS) {
          speakably(`${where}.name is at most ${BOARD_MAX_NAME_CHARS} characters.`)
        }
        return { op: "rename", name: entry.name }
      }
      case "drop":
        only(entry, [], where)
        return { op: "drop" }
      case "restore":
        only(entry, [], where)
        return { op: "restore" }
      default:
        speakably(
          `ops[${index}].op must be one of add, set, replace, remove, select, link, unlink, clear, rename, drop, restore.`,
        )
    }
  })
}

const linkedOn = (board: BoardRecord | undefined, sessionId: string): boolean =>
  board?.shapes.some((shape) => linkedSession(shape.link) === sessionId) ?? false

export const resolveBoardOwner = (
  document: StateDocument,
  sessionId: string,
): { session: SessionRecord; run: Extract<RunRecord, { kind: "conversation" }> } => {
  const session = findLive(document, sessionId)
  if (session === undefined) {
    if (archivedEntryOf(document, sessionId) !== undefined) {
      speakably(`The session "${sessionId}" is archived; a board is drawn on a session that is on the board.`)
    }
    speakably(`The session "${sessionId}" does not exist.`)
  }
  const run = session.run
  if (run === undefined || run.kind !== "conversation") {
    speakably(`The session "${sessionId}" is a terminal; boards belong to conversations.`)
  }
  return { session, run }
}

const ownBoard = (boards: BoardsRecord | undefined, id: string): BoardRecord | undefined =>
  boards !== undefined && Object.hasOwn(boards, id) ? boards[id] : undefined

const ownClosed = (history: ClosedBoardsRecord | undefined, id: string): ClosedBoardRecord | undefined =>
  history !== undefined && Object.hasOwn(history, id) ? history[id] : undefined

const REVISION_CLASH = /^The board ".*" is at revision \d+, not expected revision \d+\.$/

export const isBoardRevisionClash = (error: unknown): boolean =>
  error instanceof Error && REVISION_CLASH.test(error.message)

const assertExpectedBoardRevision = (
  boards: BoardsRecord | undefined,
  boardId: string,
  expectedRevision: number | undefined,
): void => {
  if (expectedRevision === undefined) return
  const revision = ownBoard(boards, boardId)?.revision ?? 0
  if (revision !== expectedRevision) {
    speakably(`The board "${boardId}" is at revision ${revision}, not expected revision ${expectedRevision}.`)
  }
}

export const assertMayDraw = (
  run: Extract<RunRecord, { kind: "conversation" }>,
  ownerId: string,
  boardId: string,
  caller: BoardCaller,
): void => {
  if (
    caller.kind === "agent" &&
    caller.sessionId !== ownerId &&
    !linkedOn(ownBoard(run.boards, boardId), caller.sessionId)
  ) {
    speakably(
      `A session draws on its own boards, or on a board it is linked on; "${caller.sessionId}" is neither for "${boardId}".`,
    )
  }
}

const hostingStationOf = (document: StateDocument, sessionId: string): string | undefined =>
  document.stations.find((station) =>
    station.sessions.some((session) => session.id === sessionId),
  )?.id

export const assertMayDrawStationBoard = (
  document: StateDocument,
  station: StationRecord,
  boardId: string,
  caller: BoardCaller,
): void => {
  if (caller.kind === "user") return
  if (caller.kind === "station") {
    if (caller.stationId === station.id) return
    speakably(
      `A station draws on its own boards; "${caller.stationId}" does not hold "${station.id}/${boardId}".`,
    )
  }
  if (caller.kind !== "agent") return
  if (hostingStationOf(document, caller.sessionId) === station.id) return
  if (linkedOn(ownBoard(station.boards, boardId), caller.sessionId)) return
  speakably(
    `A session draws on its own boards, on a board it is linked on, or on its station's boards; "${caller.sessionId}" is none of those for "${station.id}/${boardId}".`,
  )
}

const closedOldestFirst = (history: ClosedBoardsRecord | undefined): [string, ClosedBoardRecord][] =>
  Object.entries(history ?? {}).sort(([, a], [, b]) => Date.parse(a.closedAt) - Date.parse(b.closedAt))

const withoutClosed = (history: ClosedBoardsRecord | undefined, boardId: string): ClosedBoardsRecord =>
  Object.fromEntries(Object.entries(history ?? {}).filter(([id]) => id !== boardId))

const withClosed = (
  history: ClosedBoardsRecord | undefined,
  boardId: string,
  closed: ClosedBoardRecord,
): ClosedBoardsRecord => ({ ...withoutClosed(history, boardId), [boardId]: closed })

const withoutClosedBoard = (run: ConversationRunRecord, boardId: string): ConversationRunRecord => {
  const kept = withoutClosed(run.archivedBoards, boardId)
  const { archivedBoards: _old, ...rest } = run
  return { ...rest, ...(Object.keys(kept).length === 0 ? {} : { archivedBoards: kept }) }
}

type Revised = {
  document: StateDocument
  answer: BoardPatchAnswer
  keeps: readonly SessionFileKeep[]
}

const withoutGoneLinks = (document: StateDocument, board: BoardRecord): BoardRecord => {
  const known = (id: string): boolean =>
    findLive(document, id) !== undefined || archivedEntryOf(document, id) !== undefined
  const keeps = (shape: BoardShape): boolean => {
    const session = linkedSession(shape.link)
    return session === null || known(session)
  }
  if (board.shapes.every(keeps)) return board
  return {
    ...board,
    shapes: board.shapes.map((shape) => {
      if (keeps(shape)) return shape
      const { link: _gone, ...rest } = shape
      return rest
    }),
  }
}

const assertMayClose = (
  board: BoardRecord | undefined,
  boardId: string,
  ops: readonly BoardOp[],
  caller: BoardCaller,
  permanent: boolean,
): void => {
  if (board === undefined || isPerson(caller) || !ops.some((op) => op.op === "drop")) return
  const comments = board.comments ?? []
  if (comments.some((comment) => comment.state === "draft")) {
    speakably(
      `The person is writing comments on the board "${boardId}" and has not sent them; only the person closes it until they are sent or deleted.`,
    )
  }
  const open = comments.filter((comment) => comment.state === "sent").length
  if (permanent && open > 0) {
    speakably(
      `The board "${boardId}" holds ${open} open comment${open === 1 ? "" : "s"} of the person's, and a station board keeps no history; resolve ${open === 1 ? "it" : "them"} before closing the board.`,
    )
  }
}

export type ResolvedHolder =
  | { kind: "session"; sessionId: string; run: Extract<RunRecord, { kind: "conversation" }> }
  | { kind: "station"; station: StationRecord }

export const resolveHolder = (
  document: StateDocument,
  asked: { session?: string; station?: string },
  caller: BoardCaller,
  missing: string,
): ResolvedHolder => {
  if (asked.session !== undefined && asked.station !== undefined) {
    speakably("A board belongs to a session or to a station — name one, not both.")
  }
  if (asked.station !== undefined) {
    const station = document.stations.find((candidate) => candidate.id === asked.station)
    if (station === undefined) speakably(`The station "${asked.station}" is not on the board.`)
    return { kind: "station", station }
  }
  let sessionId: string
  if (asked.session !== undefined) sessionId = asked.session
  else if (caller.kind === "agent") sessionId = caller.sessionId
  else speakably(missing)
  const { run } = resolveBoardOwner(document, sessionId)
  return { kind: "session", sessionId, run }
}

export const validateSpawnLink = (
  document: StateDocument,
  link: SpawnLink,
  caller: BoardCaller,
): string => {
  const ownerId =
    link.session ?? (caller.kind === "agent" ? caller.sessionId : undefined)
  if (ownerId === undefined) {
    speakably("A spawn link needs the session whose board holds the shape.")
  }
  const { run } = resolveBoardOwner(document, ownerId)
  assertMayDraw(run, ownerId, link.board, caller)
  const board = run.boards?.[link.board]
  if (board === undefined) {
    speakably(`The session "${ownerId}" holds no board "${link.board}".`)
  }
  const shape = board.shapes.find((candidate) => candidate.id === link.shape)
  if (shape === undefined) {
    speakably(`The board "${link.board}" holds no shape "${link.shape}".`)
  }
  const standsFor = linkedSession(shape.link)
  if (standsFor !== null) {
    speakably(`The shape "${link.shape}" already stands for "${standsFor}"; unlink it first.`)
  }
  const goesTo = linkedBoard(shape.link)
  if (goesTo !== null) {
    speakably(`The shape "${link.shape}" already goes to the board "${goesTo.board}"; unlink it first.`)
  }
  assertSessionBox(shape, `The board "${link.board}"`)
  return ownerId
}

export const linkShapeInDocument = (
  document: StateDocument,
  link: SpawnLink,
  caller: BoardCaller,
  newSessionId: string,
): StateDocument => {
  const ownerId = validateSpawnLink(document, link, caller)
  return {
    ...document,
    stations: document.stations.map((station) => ({
      ...station,
      sessions: station.sessions.map((session) => {
        if (session.id !== ownerId || session.run?.kind !== "conversation") return session
        const run = session.run
        const board = run.boards![link.board]!
        return mapConversationRun(session, (current) => ({
          ...current,
          boards: {
            ...current.boards,
            [link.board]: {
              ...board,
              revision: board.revision + 1,
              shapes: board.shapes.map((shape) =>
                shape.id === link.shape ? { ...shape, link: { session: newSessionId } } : shape,
              ),
            },
          },
        }))
      }),
    })),
  }
}

export const unlinkSessionInDocument = (
  document: StateDocument,
  sessionId: string,
): StateDocument => ({
  ...document,
  stations: document.stations.map((station) => ({
    ...station,
    sessions: station.sessions.map((session) => {
      const run = session.run
      if (run?.kind !== "conversation") return session
      let touched = false
      const withoutSessionLink = (board: BoardRecord): BoardRecord => {
        if (!board.shapes.some((shape) => linkedSession(shape.link) === sessionId)) return board
        touched = true
        return {
          ...board,
          revision: board.revision + 1,
          shapes: board.shapes.map((shape) => {
            if (linkedSession(shape.link) !== sessionId) return shape
            const { link: _gone, ...rest } = shape
            return rest
          }),
        }
      }
      const boards = run.boards === undefined
        ? undefined
        : Object.fromEntries(Object.entries(run.boards).map(([boardId, board]) => [boardId, withoutSessionLink(board)]))
      return touched
        ? mapConversationRun(session, (current) => ({
            ...current,
            ...(boards === undefined ? {} : { boards }),
          }))
        : session
    }),
  })),
})

export const selectorOf = (caller: BoardCaller): BoardSelector =>
  caller.kind === "agent" ? { session: caller.sessionId } : "user"

const labelOf = (id: string, board: BoardRecord): string =>
  board.name === undefined || board.name === "" ? id : `${id} (${JSON.stringify(board.name)})`

const boardsListed = (boards: Iterable<[string, BoardRecord]>): string =>
  [...boards].map(([id, board]) => labelOf(id, board)).join(", ")

const MIB = 1024 * 1024

const sizeWords = (bytes: number): string =>
  bytes % MIB === 0 ? `${bytes / MIB} MiB` : `${Math.ceil(bytes / 1024)} KiB`

const measured = new WeakMap<BoardRecord, number>()

const bytesOf = (board: BoardRecord): number => {
  const known = measured.get(board)
  if (known !== undefined) return known
  const bytes = encoder.encode(JSON.stringify(boardDrawing(board))).length
  if (Object.isFrozen(board)) measured.set(board, bytes)
  return bytes
}

type Shelf = { holder: string; held: string; limit: number; budget: number }

const CONVERSATION_SHELF: Shelf = {
  holder: "This conversation",
  held: "This conversation's open boards",
  limit: BOARDS_MAX_PER_SESSION,
  budget: BOARDS_MAX_BYTES_PER_SESSION,
}

const stationShelf = (id: string): Shelf => ({
  holder: `The station "${id}"`,
  held: `The station "${id}"'s boards`,
  limit: BOARDS_MAX_PER_STATION,
  budget: BOARDS_MAX_BYTES_PER_STATION,
})

const assertShelfRoom = (boards: BoardsRecord, boardId: string, shelf: Shelf): void => {
  if (ownBoard(boards, boardId) !== undefined || Object.keys(boards).length < shelf.limit) return
  speakably(
    `${shelf.holder} holds ${shelf.limit} boards, the most it can: ${boardsListed(Object.entries(boards))}. Put the next item on one of these as a page.`,
  )
}

const assertShelfFits = (
  standing: BoardsRecord | undefined,
  boards: BoardsRecord,
  shelf: Shelf,
  sized: { id: string; bytes: number },
): void => {
  const bytesHeld = (id: string, board: BoardRecord): number => (id === sized.id ? sized.bytes : bytesOf(board))
  const after = Object.entries(boards).reduce((sum, [id, board]) => sum + bytesHeld(id, board), 0)
  if (after <= shelf.budget) return
  const before = Object.values(standing ?? {}).reduce((sum, board) => sum + bytesOf(board), 0)
  if (after <= before) return
  const listed = Object.entries(boards)
    .map(([id, board]) => `${labelOf(id, board)} ${sizeWords(bytesHeld(id, board))}`)
    .join(", ")
  speakably(
    `${shelf.held} would be ${after} bytes; they share ${sizeWords(shelf.budget)}: ${listed}. Close a finished board, or put this work on one board as pages with an index page.`,
  )
}

const assertBoardAddressed = (
  boards: BoardsRecord,
  boardId: string,
  create: boolean,
  holder: string,
): void => {
  const exists = ownBoard(boards, boardId) !== undefined
  if (create && exists) {
    speakably(
      `${holder} already holds a board "${boardId}"; leave out "create" to draw on it, or choose a new id.`,
    )
  }
  if (create || exists) return
  const live = boardsListed(Object.entries(boards))
  speakably(
    live === ""
      ? `${holder} holds no board "${boardId}" and no boards yet; send "create": true to start one.`
      : `${holder} holds no board "${boardId}". Its boards: ${live}. Pass one of those ids as "board", or send "create": true to start a new board.`,
  )
}

export type BoardTargetCheck = (to: BoardTarget, where: string) => void

const noBoardTargets: BoardTargetCheck = (_to, where) => {
  speakably(`${where}: this board takes no links to other boards.`)
}

const isAnchored = (shape: BoardShape): boolean =>
  boardAnchorParts(shape).some((part) => part.value.anchor !== undefined)

const withoutMarksOn = (board: BoardRecord, shapeIds: ReadonlySet<string>): BoardRecord => {
  const comments = board.comments
  if (comments === undefined || shapeIds.size === 0) return board
  const kept = comments.filter((comment) =>
    comment.marked === undefined || comment.state !== "draft" || !shapeIds.has(comment.marked.shape),
  )
  if (kept.length === comments.length) return board
  if (kept.length === 0) {
    const { comments: _drafts, ...drawing } = board
    return drawing
  }
  return { ...board, comments: kept }
}

const personDrag = (standing: BoardShape, fields: Readonly<Record<string, unknown>>, selector: BoardSelector): Readonly<Record<string, unknown>> => {
  const routed = standing.kind === "arrow" && Object.hasOwn(fields, "points") && !Object.hasOwn(fields, "route")
    ? { ...fields, route: "hand" }
    : fields
  return selector === "user" ? withoutDraggedPlace(standing, routed) : routed
}

const withoutPlaceOn = (board: BoardRecord, reference: string): BoardRecord => ({
  ...board,
  shapes: board.shapes.map((shape) => {
    if (!("place" in shape) || shape.place === undefined || placeReference(shape.place) !== reference) return shape
    const { place: _gone, ...free } = shape
    return free
  }),
})

export type PageGrowth = { page: string; from: number; to: number; covers: BoardCover[] }

const pageHeight = (board: BoardRecord, id: string): number => {
  const page = board.shapes.find(shape => shape.id === id)
  return page?.kind === "html" ? page.h : 0
}

const pageGrowth = (before: BoardRecord, after: BoardRecord, id: string): PageGrowth[] => {
  const covered = new Set(overlapsOf(before, [id]).flatMap(overlap => overlap.covers.map(cover => cover.id)))
  const covers = overlapsOf(after, [id]).flatMap(overlap => overlap.covers.filter(cover => !covered.has(cover.id)))
  return covers.length === 0 ? [] : [{ page: id, from: pageHeight(before, id), to: pageHeight(after, id), covers }]
}

const shownId = (id: string): string => /^[\w.:-]+$/.test(id)
  ? id
  : JSON.stringify(id).replace(/[^\x20-\x7e]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`)

const growthMessage = (boardId: string, growths: readonly PageGrowth[]): string =>
  growths.map(growth => {
    const covers = growth.covers.map(cover => `${shownId(cover.id)} (${Math.round(cover.w)}×${Math.round(cover.h)})`).join(", ")
    return `On board ${shownId(boardId)}, \`${shownId(growth.page)}\` grew from ${Math.round(growth.from)} to ${Math.round(growth.to)} and now covers ${covers}; move what it covers or the page.`
  }).join("\n")

export const applyBoardPatch = (
  standing: BoardsRecord | undefined,
  boardId: string,
  ops: readonly BoardOp[],
  sessionExists: (id: string) => boolean,
  options: {
    selector?: BoardSelector
    onDrop?: (board: BoardRecord) => void
    shelf?: Shelf
    create?: boolean
    boardTarget?: BoardTargetCheck
    anchorReports?: BoardAnchorReport[]
    growths?: PageGrowth[]
    overlaps?: BoardOverlap[]
    artifacts: { at: string; mintId: () => string } | "agent"
  },
): BoardsRecord | undefined => {
  const {
    selector = "user",
    onDrop,
    shelf = CONVERSATION_SHELF,
    create = false,
    boardTarget = noBoardTargets,
  } = options
  const assertLinkTarget = (link: BoardLink, where: string): void => {
    if (link.to !== undefined) {
      boardTarget(link.to, where)
      return
    }
    if (!sessionExists(link.session)) {
      speakably(`${where}: no session "${link.session}" is on the board to link.`)
    }
  }
  const boards: BoardsRecord = Object.assign(Object.create(null), standing ?? {})
  assertBoardAddressed(boards, boardId, create, shelf.holder)
  const existing = ownBoard(boards, boardId)
  assertShelfRoom(boards, boardId, shelf)
  let board: BoardRecord = existing ?? { revision: 0, shapes: [] }
  let dropped = false
  const touched = new Set<string>()
  const unmarked = new Set<string>()
  let moved = false
  const refuse: Refuse = (detail) => speakably(`${detail}.`)
  const shapeAt = (id: string, where: string) => {
    const index = board.shapes.findIndex((shape) => shape.id === id)
    if (index < 0) speakably(`${where}: the board holds no shape "${id}".`)
    return index
  }
  const replace = (index: number, shape: BoardRecord["shapes"][number]) => {
    board = {
      ...board,
      shapes: board.shapes.map((held, at) => (at === index ? shape : held)),
    }
  }
  ops.forEach((op, at) => {
    if (dropped) {
      speakably(`ops[${at}]: the board "${boardId}" was dropped by an earlier op in this patch.`)
    }
    const where = `ops[${at}] (${op.op})`
    switch (op.op) {
      case "edit": {
        if (selector !== "user") speakably("Only the person edits page labels in place.")
        if (options.artifacts === "agent") speakably("A label edit needs the person's artifact timestamp.")
        const page = board.shapes.find(shape => shape.id === op.id)
        if (page?.kind !== "html") speakably("A label edit names an HTML page.")
        const html = replacePageLabel(page.html, op.element, op.before, op.after)
        const edited = decodeBoardShape({ ...page, html }, `shape ${page.id}`, refuse)
        board = { ...board, shapes: board.shapes.map(shape => shape.id === page.id ? edited : shape) }
        board = personArtifact(board, op, options.artifacts.at, options.artifacts.mintId())
        moved = true
        break
      }
      case "mark":
        if (selector !== "user") speakably("Only the person sends anchored marks.")
        if (options.artifacts === "agent") speakably("A mark needs the person's artifact timestamp.")
        board = personArtifact(board, op, options.artifacts.at, options.artifacts.mintId())
        break
      case "measure": {
        if (selector !== "user") speakably("Only the person measures pages and their anchors.")
        const next = measureBoard(board, op)
        if (next !== board && op.part === "height") options.growths?.push(...pageGrowth(board, next, op.id))
        if (next !== board && op.part !== "height" && op.gone) {
          options.anchorReports?.push({ id: op.id, element: op.anchor.element, gone: true })
          unmarked.add(op.id)
        }
        board = next
        return
      }
      case "add": {
        if (op.shape.kind === "mermaid") {
          speakably(`${where}: new Mermaid blocks are unavailable; convert supported Mermaid with boardMermaid to editable shapes.`)
        }
        if (board.shapes.some((shape) => shape.id === op.shape.id)) {
          speakably(`${where}: the board already holds a shape "${op.shape.id}".`)
        }
        if (board.shapes.length >= BOARD_MAX_SHAPES) {
          speakably(`${where}: a board holds at most ${BOARD_MAX_SHAPES} shapes.`)
        }
        if (op.shape.link !== undefined) assertLinkTarget(op.shape.link, where)
        const at = op.at === undefined ? board.shapes.length : Math.min(op.at, board.shapes.length)
        board = { ...board, shapes: [...board.shapes.slice(0, at), op.shape, ...board.shapes.slice(at)] }
        touched.add(op.shape.id)
        moved = true
        return
      }
      case "replace": {
        const index = shapeAt(op.shape.id, where)
        const standing = board.shapes[index]!
        if (op.shape.kind === "mermaid" && standing.kind !== "mermaid") {
          speakably(`${where}: new Mermaid blocks are unavailable; replace may edit only an existing Mermaid block under the same id.`)
        }
        if (!sameBoardLink(standing.link, op.shape.link)) {
          speakably(`${where}: a replace carries the shape's link through unchanged — use link/unlink to change it.`)
        }
        if (isAnchored(standing) && !isAnchored(op.shape)) unmarked.add(op.shape.id)
        replace(index, op.shape)
        touched.add(op.shape.id)
        moved = true
        return
      }
      case "set": {
        const index = shapeAt(op.id, where)
        const standing = board.shapes[index]!
        const fields = personDrag(standing, op.fields, selector)
        const merged = decodeBoardShape(
          mergeShapeFields(standing, fields),
          `${where}.fields`,
          refuse,
        )
        if (merged.kind === "mermaid" && standing.kind !== "mermaid") {
          speakably(`${where}: new Mermaid blocks are unavailable; set may edit only an existing Mermaid block under the same id.`)
        }
        if (isAnchored(standing) && !isAnchored(merged)) unmarked.add(op.id)
        replace(index, merged)
        touched.add(op.id)
        moved = true
        return
      }
      case "remove": {
        const index = shapeAt(op.id, where)
        unmarked.add(op.id)
        board = withoutPlaceOn(board, op.id)
        const { selection: standingSelection, selectedBy, ...rest } = board
        const selection = standingSelection?.filter((id) => id !== op.id) ?? []
        board = {
          ...rest,
          shapes: board.shapes.filter((_, at) => at !== index),
          ...(selection.length === 0 || selectedBy === undefined
            ? {}
            : { selection, selectedBy }),
          ...(selection.length === 0 || selectedBy !== undefined ? {} : { selection }),
        }
        moved = true
        return
      }
      case "select": {
        for (const id of op.ids) shapeAt(id, where)
        const { selection: _old, selectedBy: _hand, ...rest } = board
        board =
          op.ids.length === 0
            ? rest
            : { ...rest, selection: [...new Set(op.ids)], selectedBy: selector }
        return
      }
      case "link": {
        const index = shapeAt(op.id, where)
        const link = linkOf(op)
        assertBoxLinks(board.shapes[index]!, link, where)
        assertLinkTarget(link, where)
        replace(index, { ...board.shapes[index]!, link })
        moved = true
        return
      }
      case "unlink": {
        const index = shapeAt(op.id, where)
        const { link: _link, ...rest } = board.shapes[index]!
        replace(index, rest)
        moved = true
        return
      }
      case "clear": {
        const { selection: _old, selectedBy: _hand, ...rest } = board
        board = { ...rest, shapes: [] }
        moved = true
        return
      }
      case "rename": {
        board = { ...board, name: op.name }
        return
      }
      case "drop": {
        if (existing === undefined) {
          speakably(`${where}: there is no board "${boardId}" to drop.`)
        }
        dropped = true
        return
      }
      case "restore":
        speakably(`${where}: restore must be the only op in a board patch.`)
    }
  })
  if (dropped) {
    onDrop?.(board)
    delete boards[boardId]
    return Object.keys(boards).length === 0 ? undefined : boards
  }
  if (unmarked.size > 0) board = withoutMarksOn(board, unmarked)
  if (touched.size > 0) {
    board = {
      ...board,
      shapes: board.shapes.map((shape) => {
        if (!touched.has(shape.id)) return shape
        if (shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "diamond") {
          return fitBoxToText(shape)
        }
        return shape.kind === "arrow" &&
          typeof shape.from === "string" &&
          typeof shape.to === "string" &&
          shape.points === undefined &&
          shape.route === undefined
          ? { ...shape, route: "auto" as const }
          : shape
      }),
    }
  }
  const placeProblem = boardPlaceProblem(board)
  if (placeProblem !== undefined) speakably(`${placeProblem}.`)
  board = settlePlaced(board, geometryChanges(existing, board))
  for (const shape of board.shapes) {
    for (const { value } of boardAnchorParts(shape)) {
      if (value.anchor !== undefined) {
        const page = board.shapes.find(candidate => candidate.id === value.anchor!.page)
        const prior = existing?.shapes.find(candidate => candidate.id === value.anchor!.page)
        if (page?.kind !== "html" && !(page === undefined && prior?.kind === "html")) speakably(`Shape ${shape.id} anchor page ${value.anchor.page} must be an HTML shape.`)
      }
    }
  }
  const settledAnchors = settleBoardAnchors(board, existing ?? board)
  board = settledAnchors.board
  if (board !== existing) options.anchorReports?.push(...settledAnchors.reports)
  for (const shape of board.shapes) {
    for (const part of boardAnchorParts(shape)) {
      if (part.value.anchor !== undefined) {
        const anchor = part.value.anchor
        const page = board.shapes.find(candidate => candidate.id === anchor.page)
        if (page?.kind !== "html") speakably(`Shape ${shape.id} anchor page ${anchor.page} must be an HTML shape.`)
        const seen = new Set([shape.id])
        let parent: BoardShape | undefined = page
        while (parent?.anchor !== undefined) {
          if (seen.has(parent.id)) speakably(`Shape ${shape.id} has a cyclic page anchor.`)
          seen.add(parent.id)
          parent = board.shapes.find(candidate => candidate.id === parent!.anchor!.page)
        }
      }
    }
  }
  if (moved) board = layoutAnchoredBoard(board)
  else board = routeAcrossAnchors(board)
  options.overlaps?.push(...overlapsOf(board, touched))
  if (board === existing) return standing
  const next: BoardRecord = { ...board, revision: (existing?.revision ?? 0) + 1 }
  const bytes = bytesOf(next)
  measured.set(next, bytes)
  if (bytes > BOARD_MAX_BYTES) {
    speakably(
      `Board ${labelOf(boardId, next)} would be ${bytes} bytes; a board holds ${sizeWords(BOARD_MAX_BYTES)}. Put whole pages on another board and link to them from the index page; do not split a page.`,
    )
  }
  boards[boardId] = next
  assertShelfFits(standing, boards, shelf, { id: boardId, bytes })
  return boards
}

const passes = (check: () => void): boolean => {
  try {
    check()
    return true
  } catch {
    return false
  }
}

export type HeldBoards = {
  readonly owner: BoardOwnerRef
  readonly name: string
  readonly boards: BoardsRecord
  readonly assertMayUse: (boardId: string) => void
  readonly mayUse: (boardId: string) => boolean
  readonly history: BoardCommentHistory
  readonly withBoard: (document: StateDocument, boardId: string, board: BoardRecord, aged: readonly BoardComment[]) => StateDocument
}

const withoutCommentHistory = <Holder extends { boardCommentHistory?: BoardCommentHistory }>(holder: Holder, boardId: string): Holder => {
  if (holder.boardCommentHistory?.[boardId] === undefined) return holder
  const { [boardId]: _gone, ...kept } = holder.boardCommentHistory
  const { boardCommentHistory: _old, ...rest } = holder
  return (Object.keys(kept).length === 0 ? rest : { ...rest, boardCommentHistory: kept }) as Holder
}

const withAged = (history: BoardCommentHistory | undefined, boardId: string, aged: readonly BoardComment[]): { boardCommentHistory?: BoardCommentHistory } =>
  aged.length === 0 ? {} : { boardCommentHistory: { ...history, [boardId]: [...(history?.[boardId] ?? []), ...aged] } }

export const heldBoards = (document: StateDocument, holder: ResolvedHolder, caller: BoardCaller): HeldBoards => {
  const held = holder.kind === "station"
    ? {
        owner: { station: holder.station.id },
        name: `The station "${holder.station.id}"`,
        boards: holder.station.boards ?? {},
        history: holder.station.boardCommentHistory ?? {},
        assertMayUse: (id: string) => assertMayDrawStationBoard(document, holder.station, id, caller),
        withBoard: (into: StateDocument, boardId: string, board: BoardRecord, aged: readonly BoardComment[]): StateDocument => ({
          ...into,
          stations: into.stations.map((station) =>
            station.id === holder.station.id
              ? { ...station, boards: { ...(station.boards ?? {}), [boardId]: board }, ...withAged(station.boardCommentHistory, boardId, aged) }
              : station,
          ),
        }),
      }
    : {
        owner: { session: holder.sessionId },
        name: `The session "${holder.sessionId}"`,
        boards: holder.run.boards ?? {},
        history: holder.run.boardCommentHistory ?? {},
        assertMayUse: (id: string) => assertMayDraw(holder.run, holder.sessionId, id, caller),
        withBoard: (into: StateDocument, boardId: string, board: BoardRecord, aged: readonly BoardComment[]): StateDocument =>
          withSessionRun(into, holder.sessionId, {
            ...holder.run,
            boards: { ...(holder.run.boards ?? {}), [boardId]: board },
            ...withAged(holder.run.boardCommentHistory, boardId, aged),
          }),
      }
  return { ...held, mayUse: (id) => passes(() => held.assertMayUse(id)) }
}

const holderAt = (document: StateDocument, to: BoardTarget): ResolvedHolder | undefined => {
  if (to.session === undefined) {
    const station = document.stations.find((candidate) => candidate.id === to.station)
    return station === undefined ? undefined : { kind: "station", station }
  }
  const run = findLive(document, to.session)?.run
  return run?.kind === "conversation" ? { kind: "session", sessionId: to.session, run } : undefined
}

export const boardTargetCheck = (document: StateDocument, caller: BoardCaller): BoardTargetCheck => (to, where) => {
  const holder = holderAt(document, to)
  const shelf = holder === undefined ? undefined : heldBoards(document, holder, caller)
  const board = shelf === undefined ? undefined : ownBoard(shelf.boards, to.board)
  if (board !== undefined && (to.shape === undefined || board.shapes.some((shape) => shape.id === to.shape))) return
  const place = to.session === undefined ? `the station "${to.station}"` : `the session "${to.session}"`
  const readable = shelf === undefined ? "" : boardsListed(Object.entries(shelf.boards).filter(([id]) => shelf.mayUse(id)))
  speakably(
    `${where}: no live board "${to.board}"${to.shape === undefined ? "" : ` with a shape "${to.shape}"`} on ${place} to link to.${readable === "" ? "" : ` Boards there you may read: ${readable}.`}`,
  )
}

const pageSourceOf = (op: BoardOp): { id: string; html: string } | undefined => {
  if ((op.op === "add" || op.op === "replace") && op.shape.kind === "html") return { id: op.shape.id, html: op.shape.html }
  if (op.op === "set" && typeof op.fields.html === "string") return { id: op.id, html: op.fields.html }
  return undefined
}

const pagesOf = (ops: readonly BoardOp[]): PageReport[] | undefined => {
  const pages = ops
    .map(pageSourceOf)
    .filter((page) => page !== undefined)
    .map((page) => ({ id: page.id, removed: pageRemovalsOf(page.html) }))
    .filter((page) => page.removed.length > 0)
  return pages.length === 0 ? undefined : pages
}

const cardsOf = (ops: readonly BoardOp[], machine: string): BoardCardReach[] | undefined => {
  const cards: BoardCardReach[] = []
  for (const op of ops) {
    const shape = op.op === "add" || op.op === "replace" ? op.shape : undefined
    if (shape === undefined || shape.kind !== "file") continue
    cards.push({
      id: shape.id,
      machine: shape.source.machine,
      onThisMachine: shape.source.machine === machine,
    })
  }
  return cards.length === 0 ? undefined : cards
}

export const createSessionBoards = (options: {
  writer: StateWriter
  now: () => Date
  mintId: () => string
  capturePages: PageCaptures["capture"]
}): SessionBoards => {
  const { writer, now, mintId } = options

  const patch: SessionBoards["patch"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.patch", input)
    const boardId = decoded.board as string
    const asked = {
      session: decoded.session as string | undefined,
      station: decoded.station as string | undefined,
    }
    const missing = "board.patch needs the session whose board to draw on."
    if (asked.session === undefined && asked.station === undefined && caller.kind !== "agent") {
      speakably(missing)
    }
    const ops = decodeOps(decoded.ops as unknown[])
    const anchorReports: BoardAnchorReport[] = []
    const overlaps: BoardOverlap[] = []
    const create = decoded.create === true
    const expectedRevision = decoded.expectedRevision as number | undefined
    if (
      expectedRevision !== undefined &&
      (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
    ) {
      speakably("board.patch expectedRevision must be a nonnegative safe integer.")
    }
    if (ops.some(op => op.op === "edit") && expectedRevision === undefined) speakably("A label edit requires expectedRevision.")
    const restore = ops.some((op) => op.op === "restore")
    const closing = ops.some((op) => op.op === "drop")
    if (create && restore) {
      speakably('A restore brings back a closed board; it does not take "create".')
    }
    const closedAt = now().toISOString()
    const artifacts: { at: string; mintId: () => string } | "agent" = isPerson(caller)
      ? { at: closedAt, mintId }
      : "agent"
    const pages = pagesOf(ops)
    const paged: BoardPatchAnswer = pages === undefined ? {} : { pages }

    const revise = (document: StateDocument, restoring: BoardRecord | undefined): Revised => {
      overlaps.length = 0
      const holder = resolveHolder(document, asked, caller, missing)
      if (holder.kind === "station") {
        const { station } = holder
        assertMayDrawStationBoard(document, station, boardId, caller)
        assertExpectedBoardRevision(station.boards, boardId, expectedRevision)
        if (restore) {
          speakably("A station's boards keep no history; there is nothing to restore.")
        }
        assertMayClose(ownBoard(station.boards, boardId), boardId, ops, caller, true)
        const boards = applyBoardPatch(
          station.boards,
          boardId,
          ops,
          (id) => findLive(document, id) !== undefined,
          {
            selector: selectorOf(caller),
            shelf: stationShelf(station.id),
            create,
            boardTarget: boardTargetCheck(document, caller),
            anchorReports,
            overlaps,
            artifacts,
          },
        )
        const { boards: _old, ...standing } = station
        const rest = boards?.[boardId] === undefined ? withoutCommentHistory(standing, boardId) : standing
        return {
          answer: paged,
          keeps: [],
          document: {
            ...document,
            stations: document.stations.map((candidate) =>
              candidate.id === station.id
                ? { ...rest, ...(boards === undefined ? {} : { boards }) }
                : candidate,
            ),
          },
        }
      }
      const { sessionId, run } = holder
      assertMayDraw(run, sessionId, boardId, caller)
      assertExpectedBoardRevision(run.boards, boardId, expectedRevision)
      const on = document.stations
        .flatMap((station) => station.sessions)
        .find((candidate) => candidate.id === sessionId)?.machine
      const cards = on === undefined ? undefined : cardsOf(ops, on)
      const answer: BoardPatchAnswer = { ...(cards === undefined ? {} : { cards }), ...paged }
      if (restore && (ops.length !== 1 || ops[0]?.op !== "restore")) {
        speakably("A board restore must be the only op in its patch.")
      }
      if (restore) {
        if (ownBoard(run.boards, boardId) !== undefined) {
          speakably(`The board "${boardId}" is already live.`)
        }
        if (ownClosed(run.archivedBoards, boardId) === undefined) {
          speakably(`There is no closed board "${boardId}" to restore.`)
        }
        if (restoring === undefined) {
          speakably(`The closed board "${boardId}" has no file left to restore it from; delete it from history.`)
        }
        assertShelfRoom(run.boards ?? {}, boardId, CONVERSATION_SHELF)
        const back: BoardRecord = { ...withoutGoneLinks(document, restoring), revision: restoring.revision + 1 }
        const boards: BoardsRecord = { ...(run.boards ?? {}), [boardId]: back }
        assertShelfFits(run.boards, boards, CONVERSATION_SHELF, { id: boardId, bytes: bytesOf(back) })
        return {
          answer,
          keeps: [],
          document: withSessionRun(document, sessionId, { ...withoutClosedBoard(run, boardId), boards }),
        }
      }
      if (
        ownBoard(run.boards, boardId) === undefined &&
        ownClosed(run.archivedBoards, boardId) !== undefined
      ) {
        speakably(
          `The board "${boardId}" is closed in history; restore it or use another id.`,
        )
      }
      assertMayClose(ownBoard(run.boards, boardId), boardId, ops, caller, false)
      let closedBoard: BoardRecord | undefined
      const growths: PageGrowth[] = []
      const boards = applyBoardPatch(
        run.boards,
        boardId,
        ops,
        (id) => findLive(document, id) !== undefined,
        {
          selector: selectorOf(caller),
          onDrop: (board) => {
            closedBoard = board
          },
          create,
          boardTarget: boardTargetCheck(document, caller),
          anchorReports,
          growths,
          overlaps,
          artifacts,
        },
      )
      const told = growths.length === 0
        ? document
        : withMailTo(document, sessionId, { id: mintId(), from: { kind: "station", stationId: TEND_STATION_ID }, body: growthMessage(boardId, growths), createdAt: closedAt, when: "now", meta: { delivery: "queue" } })
      const { boards: _old, archivedBoards: standingArchive, boardViewers, ...restRun } = run
      const viewers = { ...(boardViewers ?? {}) }
      if (closing) delete viewers[boardId]
      const archivedBoards = closedBoard === undefined
        ? standingArchive
        : withClosed(standingArchive, boardId, {
            ...(closedBoard.name === undefined ? {} : { name: closedBoard.name }),
            closedAt,
          })
      return {
        answer,
        keeps: closedBoard === undefined ? [] : [keptBoard(sessionId, boardId, closedBoard)],
        document: withSessionRun(told, sessionId, {
          ...restRun,
          ...(boards === undefined ? {} : { boards }),
          ...(archivedBoards === undefined ? {} : { archivedBoards }),
          ...(Object.keys(viewers).length === 0 ? {} : { boardViewers: viewers }),
        }),
      }
    }

    const restoring = async (): Promise<BoardRecord | undefined> => {
      if (!restore) return undefined
      const holder = resolveHolder(writer.current(), asked, caller, missing)
      return holder.kind === "session" ? await writer.files.closedBoard(holder.sessionId, boardId) : undefined
    }
    const kept = await restoring()
    let answer: BoardPatchAnswer = {}
    await writer.change((document: StateDocument) => {
      callOptions?.assertLive?.()
      const revised = revise(document, kept)
      answer = revised.answer
      return { document: revised.document, keeps: revised.keeps }
    })
    return {
      ...answer,
      ...(anchorReports.length === 0 ? {} : { anchors: anchorReports }),
      ...(overlaps.length === 0 ? {} : { overlaps }),
    }
  }

  const read: SessionBoards["read"] = async (input, caller) => {
    const decoded = decodeTendToolInput("board.read", input ?? {})
    const boardId = decoded.board as string | undefined
    const since = decoded.since as number | undefined
    const asImage = decoded.as === "image"
    if (asImage && boardId === undefined) {
      speakably('board.read as "image" needs the board to draw.')
    }
    const document = writer.current()
    const holder = resolveHolder(
      document,
      {
        session: decoded.session as string | undefined,
        station: decoded.station as string | undefined,
      },
      caller,
      "board.read needs the session whose boards to read.",
    )
    const { boards: held, owner, name: holderName, assertMayUse: assertMayLook, mayUse: visible } = heldBoards(document, holder, caller)
    if (boardId !== undefined) {
      const board = ownBoard(held, boardId)
      if (board === undefined) {
        const live = boardsListed(Object.entries(held).filter(([id]) => visible(id)))
        speakably(
          live === ""
            ? `${holderName} holds no board "${boardId}".`
            : `${holderName} holds no board "${boardId}". Its boards: ${live}. Pass one of those ids as "board".`,
        )
      }
      assertMayLook(boardId)
      if (asImage) {
        const htmlPages = board.shapes.flatMap((shape) => (shape.kind === "html" ? [shape] : []))
        const shots = await options.capturePages(owner, boardId, board.revision, htmlPages.map((page) => page.id))
        const faces = new Map(htmlPages.map((page): [string, PageFace] => {
          const shot = shots.get(page.id)
          return [page.id, shot === undefined ? pageTextFaces(page) : { kind: "captured", png: shot.png, width: shot.width, height: shot.height }]
        }))
        const image = await boardToImage(board, (page) => faces.get(page.id)!)
        const pages = Object.fromEntries([...faces].map(([id, face]) => [id, face.kind]))
        const standIns = [...faces.values()].some((face) => face.kind === "text") ? { standIns: BOARD_IMAGE_STAND_INS } : {}
        return { board: boardId, revision: board.revision, ...image, pages, ...standIns }
      }
      return { boards: { [boardId]: pageOf(board, since) }, owner }
    }
    const boards: Record<string, BoardReadBoard> = Object.create(null)
    for (const [id, board] of Object.entries(held)) {
      if (visible(id)) boards[id] = pageOf(board, since)
    }
    return { boards, owner }
  }

  const archived: SessionBoards["archived"] = async (input, caller) => {
    if (!isRecord(input)) speakably("boards.archived input must be an object.")
    for (const key of Object.keys(input)) {
      if (key === "station") speakably("A station's boards keep no history.")
      if (key !== "session") speakably(`boards.archived does not know the key "${key}".`)
    }
    const asked = input.session
    if (asked !== undefined && (typeof asked !== "string" || asked.length === 0)) {
      speakably("boards.archived session must be a non-empty string.")
    }
    let sessionId: string
    if (typeof asked === "string") sessionId = asked
    else if (caller.kind === "agent") sessionId = caller.sessionId
    else speakably("boards.archived needs the session whose history to read.")
    if (caller.kind === "agent" && caller.sessionId !== sessionId) {
      speakably("A session reads only its own closed boards.")
    }
    const { run } = resolveBoardOwner(writer.current(), sessionId)
    return {
      boards: closedOldestFirst(run.archivedBoards).map(([boardId, { name }]) => ({
        sessionId,
        boardId,
        ...(name === undefined ? {} : { name }),
      })),
    }
  }

  const deleteClosed: SessionBoards["deleteClosed"] = async (input, caller) => {
    if (!isPerson(caller)) speakably("Only the person deletes a closed board.")
    if (!isRecord(input)) speakably("boards.delete input must be an object.")
    for (const key of Object.keys(input)) {
      if (key !== "session" && key !== "board") speakably(`boards.delete does not know the key "${key}".`)
    }
    const { session: sessionId, board: boardId } = input
    if (typeof sessionId !== "string" || sessionId.length === 0) speakably("boards.delete session must be a non-empty string.")
    if (typeof boardId !== "string" || boardId.length === 0) speakably("boards.delete board must be a non-empty string.")
    await writer.write((document: StateDocument) => {
      const { run } = resolveBoardOwner(document, sessionId)
      if (ownClosed(run.archivedBoards, boardId) === undefined) {
        speakably(`The session "${sessionId}" holds no closed board "${boardId}".`)
      }
      return withSessionRun(document, sessionId, withoutCommentHistory(withoutClosedBoard(run, boardId), boardId))
    })
  }

  return { patch, read, archived, deleteClosed }
}

const pageOf = (board: BoardRecord, since: number | undefined): BoardReadBoard =>
  since !== undefined && board.revision <= since
    ? { revision: board.revision, unchanged: true }
    : cloneBoard(boardDrawing(board))

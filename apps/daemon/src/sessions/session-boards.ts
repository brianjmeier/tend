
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
  mergeShapeFields,
  isBoxKind,
  isFramedKind,
  decodeBoardTarget,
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
import { routeBoard } from "../../../../packages/boards/src/board-route"
import type { MailCaller } from "./session-mail"
import type {
  StationRecord,
  ConversationRunRecord,
  RunRecord,
  SessionRecord,
  StateDocument,
} from "../state/state-document"
import {
  mapConversationRun,
  withConversationRun,
} from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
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
import { layoutBoardText } from "../../../../packages/boards/src/board-layout"
import { pageRemovalsOf, type PageReport } from "../../../../packages/boards/src/page-policy"
import { boardToImage } from "../boards/board-image"
import { speakably } from "../../../../packages/protocol/src/errors"
import { isPerson } from "../transport/caller"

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
      case "link": {
        if (Object.hasOwn(entry, "session") && Object.hasOwn(entry, "to")) {
          speakably(`${where} names a session or a board — "session" or "to", not both.`)
        }
        if (Object.hasOwn(entry, "to")) {
          only(entry, ["id", "to"], where)
          return { op: "link", id: id(entry.id, `${where}.id`), to: decodeBoardTarget(entry.to, `${where}.to`, refuse) }
        }
        if (!Object.hasOwn(entry, "session")) speakably(`${where} names a session or a board — "session" or "to".`)
        only(entry, ["id", "session"], where)
        return {
          op: "link",
          id: id(entry.id, `${where}.id`),
          session: id(entry.session, `${where}.session`),
        }
      }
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
    if (document.archived.some((entry) => entry.session.id === sessionId)) {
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

const withClosed = (
  history: ClosedBoardsRecord | undefined,
  boardId: string,
  closed: ClosedBoardRecord,
): ClosedBoardsRecord =>
  Object.fromEntries([...Object.entries(history ?? {}).filter(([id]) => id !== boardId), [boardId, closed]])

type ClosedBoard = { sessionId: string; board: BoardRecord }

type Revised = {
  document: StateDocument
  answer: BoardPatchAnswer
  closed?: ClosedBoard
  restored?: { sessionId: string }
}

const sameClose = (closed: ClosedBoard, planned: ClosedBoard | undefined): boolean =>
  planned !== undefined &&
  closed.sessionId === planned.sessionId &&
  JSON.stringify(closed.board) === JSON.stringify(planned.board)

const withoutGoneLinks = (document: StateDocument, board: BoardRecord): BoardRecord => {
  const known = (id: string): boolean =>
    findLive(document, id) !== undefined || document.archived.some((entry) => entry.session.id === id)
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

export type BoardHolder =
  | { kind: "session"; sessionId: string; run: Extract<RunRecord, { kind: "conversation" }> }
  | { kind: "station"; station: StationRecord }

export const resolveHolder = (
  document: StateDocument,
  asked: { session?: string; station?: string },
  caller: BoardCaller,
  missing: string,
): BoardHolder => {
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
  } = {},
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
        replace(index, op.shape)
        touched.add(op.shape.id)
        moved = true
        return
      }
      case "set": {
        const index = shapeAt(op.id, where)
        const standing = board.shapes[index]!
        const fields = standing.kind === "arrow" &&
          Object.hasOwn(op.fields, "points") && !Object.hasOwn(op.fields, "route")
          ? { ...op.fields, route: "hand" }
          : op.fields
        const merged = decodeBoardShape(
          mergeShapeFields(standing, fields),
          `${where}.fields`,
          refuse,
        )
        if (merged.kind === "mermaid" && standing.kind !== "mermaid") {
          speakably(`${where}: new Mermaid blocks are unavailable; set may edit only an existing Mermaid block under the same id.`)
        }
        replace(index, merged)
        touched.add(op.id)
        moved = true
        return
      }
      case "remove": {
        const index = shapeAt(op.id, where)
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
  if (moved) board = routeBoard(layoutBoardText(board))
  const next: BoardRecord = { ...board, revision: (existing?.revision ?? 0) + 1 }
  const bytes = bytesOf(next)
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

const targetShelf = (
  document: StateDocument,
  to: BoardTarget,
  caller: BoardCaller,
): { boards: BoardsRecord; mayRead: (id: string) => boolean } | undefined => {
  if (to.session === undefined) {
    const station = document.stations.find((candidate) => candidate.id === to.station)
    return station === undefined
      ? undefined
      : { boards: station.boards ?? {}, mayRead: (id) => passes(() => assertMayDrawStationBoard(document, station, id, caller)) }
  }
  const run = findLive(document, to.session)?.run
  const sessionId = to.session
  return run?.kind === "conversation"
    ? { boards: run.boards ?? {}, mayRead: (id) => passes(() => assertMayDraw(run, sessionId, id, caller)) }
    : undefined
}

export const boardTargetCheck = (document: StateDocument, caller: BoardCaller): BoardTargetCheck => (to, where) => {
  const shelf = targetShelf(document, to, caller)
  const board = shelf === undefined ? undefined : ownBoard(shelf.boards, to.board)
  if (board !== undefined && (to.shape === undefined || board.shapes.some((shape) => shape.id === to.shape))) return
  const place = to.session === undefined ? `the station "${to.station}"` : `the session "${to.session}"`
  const readable = shelf === undefined ? "" : boardsListed(Object.entries(shelf.boards).filter(([id]) => shelf.mayRead(id)))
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
}): SessionBoards => {
  const { writer, now } = options

  const { closedBoards } = writer
  let historyTurn: Promise<unknown> = Promise.resolve()
  const serially = <T>(work: () => Promise<T>): Promise<T> => {
    const turn = historyTurn.then(work, work)
    historyTurn = turn.catch(() => undefined)
    return turn
  }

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
    const create = decoded.create === true
    const expectedRevision = decoded.expectedRevision as number | undefined
    if (
      expectedRevision !== undefined &&
      (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
    ) {
      speakably("board.patch expectedRevision must be a nonnegative safe integer.")
    }
    const restore = ops.some((op) => op.op === "restore")
    const closing = ops.some((op) => op.op === "drop")
    if (create && restore) {
      speakably('A restore brings back a closed board; it does not take "create".')
    }
    const closedAt = now().toISOString()

    const revise = (document: StateDocument, restoring: BoardRecord | undefined): Revised => {
      const holder = resolveHolder(document, asked, caller, missing)
      if (holder.kind === "station") {
        const { station } = holder
        assertMayDrawStationBoard(document, station, boardId, caller)
        assertExpectedBoardRevision(station.boards, boardId, expectedRevision)
        if (restore) {
          speakably("A station's boards keep no history; there is nothing to restore.")
        }
        const pages = pagesOf(ops)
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
          },
        )
        const { boards: _old, ...rest } = station
        return {
          answer: pages === undefined ? {} : { pages },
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
      const pages = pagesOf(ops)
      const answer = { ...(cards === undefined ? {} : { cards }), ...(pages === undefined ? {} : { pages }) }
      const withRun = (nextRun: ConversationRunRecord): StateDocument => ({
        ...document,
        stations: document.stations.map((station) => ({
          ...station,
          sessions: station.sessions.map((candidate) =>
            candidate.id === sessionId ? withConversationRun(candidate, nextRun) : candidate,
          ),
        })),
      })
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
        const archivedBoards = Object.fromEntries(
          Object.entries(run.archivedBoards ?? {}).filter(([id]) => id !== boardId),
        )
        const { archivedBoards: _oldArchive, ...restoredRun } = run
        return {
          answer,
          restored: { sessionId },
          document: withRun({
            ...restoredRun,
            boards,
            ...(Object.keys(archivedBoards).length === 0 ? {} : { archivedBoards }),
          }),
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
        },
      )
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
        ...(closedBoard === undefined ? {} : { closed: { sessionId, board: closedBoard } }),
        document: withRun({
          ...restRun,
          ...(boards === undefined ? {} : { boards }),
          ...(archivedBoards === undefined ? {} : { archivedBoards }),
          ...(Object.keys(viewers).length === 0 ? {} : { boardViewers: viewers }),
        }),
      }
    }

    const commit = async (restoring: BoardRecord | undefined): Promise<Revised> => {
      let revised: Revised | undefined
      await writer.write((document: StateDocument) => {
        callOptions?.assertLive?.()
        revised = revise(document, restoring)
        return revised.document
      })
      return revised!
    }

    if (!restore && !closing) return (await commit(undefined)).answer
    return serially(async () => {
      if (restore) {
        const holder = resolveHolder(writer.current(), asked, caller, missing)
        const restoring = holder.kind === "session" ? await closedBoards.read(holder.sessionId, boardId) : undefined
        const revised = await commit(restoring)
        if (revised.restored !== undefined) await closedBoards.remove(revised.restored.sessionId, boardId)
        return revised.answer
      }
      const planned = revise(writer.current(), undefined).closed
      if (planned !== undefined) await closedBoards.write(planned.sessionId, boardId, planned.board)
      const revised = await commit(undefined)
      const { closed } = revised
      if (closed !== undefined && !sameClose(closed, planned)) {
        await closedBoards.write(closed.sessionId, boardId, closed.board)
      }
      return revised.answer
    })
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
    const held: BoardsRecord =
      holder.kind === "station" ? (holder.station.boards ?? {}) : (holder.run.boards ?? {})
    const owner: BoardOwnerRef =
      holder.kind === "station"
        ? { station: holder.station.id }
        : { session: holder.sessionId }
    const holderName =
      holder.kind === "station"
        ? `The station "${holder.station.id}"`
        : `The session "${holder.sessionId}"`
    const assertMayLook = (id: string): void => {
      if (holder.kind === "station") {
        assertMayDrawStationBoard(document, holder.station, id, caller)
      } else {
        assertMayDraw(holder.run, holder.sessionId, id, caller)
      }
    }
    const visible = (id: string): boolean => passes(() => assertMayLook(id))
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
        const image = await boardToImage(board)
        return { board: boardId, revision: board.revision, ...image }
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
    await serially(async () => {
      await writer.write((document: StateDocument) => {
        const { run } = resolveBoardOwner(document, sessionId)
        if (ownClosed(run.archivedBoards, boardId) === undefined) {
          speakably(`The session "${sessionId}" holds no closed board "${boardId}".`)
        }
        const kept = Object.fromEntries(Object.entries(run.archivedBoards ?? {}).filter(([id]) => id !== boardId))
        const { archivedBoards: _old, ...rest } = run
        const nextRun: ConversationRunRecord = { ...rest, ...(Object.keys(kept).length === 0 ? {} : { archivedBoards: kept }) }
        return {
          ...document,
          stations: document.stations.map((station) => ({
            ...station,
            sessions: station.sessions.map((candidate) =>
              candidate.id === sessionId ? withConversationRun(candidate, nextRun) : candidate,
            ),
          })),
        }
      })
      await closedBoards.remove(sessionId, boardId)
    })
  }

  return { patch, read, archived, deleteClosed }
}

const pageOf = (board: BoardRecord, since: number | undefined): BoardReadBoard =>
  since !== undefined && board.revision <= since
    ? { revision: board.revision, unchanged: true }
    : cloneBoard(boardDrawing(board))

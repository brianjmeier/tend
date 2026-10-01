/**
 * Boards, the verb: `board.patch` commits geometry onto a conversation's
 * whiteboard through the one writer, like every other write in Tend.
 *
 * One verb, an ordered list of ops, both hands alike: the user drags a
 * rect, the agent adds one, a linked worker draws its child — all arrive
 * here as the same ops. The scope rule is the only place a caller's
 * identity matters: a board is patched by the user, by station code, by
 * the conversation that owns it, and by any session currently linked on
 * it (so a worker can draw where it was drawn). Anyone else is refused.
 *
 * A board has one of two owners. A conversation's boards live on its run
 * and follow it into the archive; a station's own boards (prs draws one
 * per PR) live on the station record, outlive every lane that drew on
 * them, and keep no history — a station patches its own, and so does any
 * session hosted in that station.
 *
 * The bounds live in the pure update so the writer's serialized queue is
 * what makes a board's revision monotonic. Over any bound the patch refuses
 * whole — a board is a drawing someone reads, never a log to rotate.
 */

import {
  BOARD_MAX_BYTES,
  BOARD_MAX_NAME_CHARS,
  BOARD_MAX_OPS_PER_PATCH,
  BOARD_MAX_SHAPES,
  BOARDS_MAX_CLOSED_PER_SESSION,
  BOARDS_MAX_PER_STATION,
  BOARDS_MAX_PER_SESSION,
  cloneBoard,
  decodeBoardShape,
  mergeShapeFields,
  isFramedKind,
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
import { boardToImage } from "../boards/board-image"
import { speakably } from "../../../../packages/protocol/src/errors"
import { isPerson } from "../transport/caller"

const encoder = new TextEncoder()

/** Who is patching: the same three identities the mail reads know. */
export type BoardCaller = MailCaller

export type SessionBoards = {
  /** Verb: apply one ordered patch to one board of one conversation. */
  patch(
    input: unknown,
    caller: BoardCaller,
    options?: { assertLive?: () => void },
  ): Promise<BoardPatchAnswer>
  /** Read: the conversation's boards as geometry, or one board as an SVG
   *  image. Changes nothing; scoped like the patch. */
  read(input: unknown, caller: BoardCaller): Promise<BoardReadAnswer>
  /** Read: summaries of one live conversation's closed boards. */
  archived(input: unknown, caller: BoardCaller): Promise<ArchivedBoardsAnswer>
  /** The person's hand only: permanently delete one closed board. */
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

/* 'Only boxes link' is the daemon's rule, not the island's alone (ledger 171
   #12): a session stands inside a shape someone can read its name in, and an
   arrow, a line, a path or a bare text is not that. Every hand — the canvas,
   the agent's patch, a spawn — arrives through one of these two checks. */
const assertBoxLinks = (
  shape: Pick<BoardShape, "id" | "kind">,
  where: string,
): void => {
  /* A diagram is a box whose words Mermaid draws (BD-53): the spec's wire
     gives it a link, and the canvas marks it under the box. */
  if (isFramedKind(shape.kind)) return
  speakably(
    `${where}: only a box — rect, ellipse, diamond or Mermaid diagram — stands for a session; "${shape.id}" is a ${shape.kind}.`,
  )
}

/* The ops arrive through the catalogue's schema (every key known, `shape`
   and `fields` opaque there); this is where each op is read whole. The
   refusals are the speakable kind — a bad op is a caller's mistake, not a
   corrupt document. */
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
        if (shape.link !== undefined) assertBoxLinks(shape, where)
        if (!Object.hasOwn(entry, "at")) return { op: "add", shape }
        if (typeof entry.at !== "number" || !Number.isSafeInteger(entry.at) || entry.at < 0) {
          speakably(`${where}.at must be a non-negative integer.`)
        }
        return { op: "add", shape, at: entry.at }
      }
      case "replace": {
        only(entry, ["shape"], where)
        const shape = decodeBoardShape(entry.shape, `${where}.shape`, refuse)
        if (shape.link !== undefined) assertBoxLinks(shape, where)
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
        only(entry, ["id", "session"], where)
        return {
          op: "link",
          id: id(entry.id, `${where}.id`),
          session: id(entry.session, `${where}.session`),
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
  board?.shapes.some((shape) => shape.link?.session === sessionId) ?? false

/** The conversation a board belongs to, or the speakable reason there is
 *  none: boards are drawn on a conversation that is on the board. */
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

/** Run within the writer's serialized update, before applying any op. A
 * missing live board has revision zero, including a closed board awaiting
 * restore; `create` and restore still enforce their own addressing rules. */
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

/** The scope rule (Q12b), in one place: the user and station code draw
 *  anywhere; a session draws on its own boards and on any board it is
 *  linked on. */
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

/** The station a session is hosted in right now, or undefined when it is
 *  not on the board — a session's reach onto its station's boards follows
 *  the document, never the input. */
const hostingStationOf = (document: StateDocument, sessionId: string): string | undefined =>
  document.stations.find((station) =>
    station.sessions.some((session) => session.id === sessionId),
  )?.id

/** The scope rule for a station's own boards: the user and the owning
 *  station draw; a session draws when it is hosted in that station or
 *  linked on the board. Any other station or session is refused. */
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
  /* A paired phone is the user's own hand, like the socket. */
  if (caller.kind !== "agent") return
  if (hostingStationOf(document, caller.sessionId) === station.id) return
  if (linkedOn(ownBoard(station.boards, boardId), caller.sessionId)) return
  speakably(
    `A session draws on its own boards, on a board it is linked on, or on its station's boards; "${caller.sessionId}" is none of those for "${station.id}/${boardId}".`,
  )
}

const closedOldestFirst = (history: ClosedBoardsRecord | undefined): [string, ClosedBoardRecord][] =>
  Object.entries(history ?? {}).sort(([, a], [, b]) => Date.parse(a.closedAt) - Date.parse(b.closedAt))

/** A conversation's history with one more closed board, keeping it and the
 *  most recently closed of the rest, BOARDS_MAX_CLOSED_PER_SESSION in all. */
const withClosed = (
  history: ClosedBoardsRecord | undefined,
  boardId: string,
  closed: ClosedBoardRecord,
): ClosedBoardsRecord => {
  const kept = closedOldestFirst(history)
    .filter(([id]) => id !== boardId)
    .slice(-(BOARDS_MAX_CLOSED_PER_SESSION - 1))
  return Object.fromEntries([...kept, [boardId, closed]])
}

/** A close is the person's to make while the board holds the person's
 *  unsent drafts: to any other hand the drafts are unreadable, and a drop
 *  would take them out of the person's reach — into a session's history no
 *  surface lists, or, for a station board that keeps no history, gone. The
 *  refusal says only that drafts stand, never a word of them. A station
 *  board's drop is also permanent for the person's sent threads, so another
 *  hand closes it only once each one is resolved. */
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

/** The holder a patch or read names: a conversation (the caller's own for
 *  a session credential) or a station. Never both. */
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

/** A spawn-time link, checked before anything is launched: the board and
 *  the shape exist, the caller may draw there, and the shape is free — a
 *  shape already standing for a session is unlinked first, never
 *  silently re-pointed. Answers the resolved owner id. */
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
  if (shape.link !== undefined) {
    speakably(
      `The shape "${link.shape}" already stands for "${shape.link.session}"; unlink it first.`,
    )
  }
  assertBoxLinks(shape, `The board "${link.board}"`)
  return ownerId
}

/** The pure half of a spawn's accept: the shape gains the new session in
 *  the same document the session record enters. Re-validates against the
 *  document as it stands, so a shape that moved on since the pre-launch
 *  check refuses the whole commit rather than dangling. */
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

/** A session that never stood takes its link back with its record: no
 *  shape is left standing for a session that does not exist. */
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
        if (!board.shapes.some((shape) => shape.link?.session === sessionId)) return board
        touched = true
        return {
          ...board,
          revision: board.revision + 1,
          shapes: board.shapes.map((shape) => {
            if (shape.link?.session !== sessionId) return shape
            const { link: _gone, ...rest } = shape
            return rest
          }),
        }
      }
      const boards = run.boards === undefined
        ? undefined
        : Object.fromEntries(Object.entries(run.boards).map(([boardId, board]) => [boardId, withoutSessionLink(board)]))
      const archivedBoards = run.archivedBoards === undefined
        ? undefined
        : Object.fromEntries(Object.entries(run.archivedBoards).map(([boardId, closed]) => [
            boardId,
            { ...closed, board: withoutSessionLink(closed.board) },
          ]))
      return touched
        ? mapConversationRun(session, (current) => ({
            ...current,
            ...(boards === undefined ? {} : { boards }),
            ...(archivedBoards === undefined ? {} : { archivedBoards }),
          }))
        : session
    }),
  })),
})

/** The hand behind a patch, for the selection it may set: a session's
 *  credential is that session; the user and station code are the user. */
export const selectorOf = (caller: BoardCaller): BoardSelector =>
  caller.kind === "agent" ? { session: caller.sessionId } : "user"

/** How the holder's live boards are named back to a caller that missed:
 *  the id it must pass, then the name it may have passed instead. */
const boardsListed = (boards: Iterable<[string, BoardRecord]>): string =>
  [...boards]
    .map(([id, board]) =>
      board.name === undefined || board.name === "" ? id : `${id} (${JSON.stringify(board.name)})`,
    )
    .join(", ")

/** Starting a board is deliberate (WB-10): a patch names a board its holder
 *  has, or says `create` and names one it does not. A miss refuses before
 *  any op is read, naming the live boards by id and name, so a caller that
 *  passed a board's name instead of its id corrects itself in one step. */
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

/** The pure update: one board's ops in order, then the bounds, then the
 *  revision. Returns the session's whole boards map, or undefined when the
 *  last board was dropped — so "no boards" is spelled by absence alone.
 *  `selector` is the hand that sent the ops — what a `select` records.
 *  `onDrop` receives the board after every preceding op in the patch.
 *  `create` starts the board, which must not exist yet; without it the
 *  board must. */
export const applyBoardPatch = (
  standing: BoardsRecord | undefined,
  boardId: string,
  ops: readonly BoardOp[],
  sessionExists: (id: string) => boolean,
  options: {
    selector?: BoardSelector
    onDrop?: (board: BoardRecord) => void
    shelf?: { limit: number; holder: string }
    create?: boolean
  } = {},
): BoardsRecord | undefined => {
  const {
    selector = "user",
    onDrop,
    shelf = { limit: BOARDS_MAX_PER_SESSION, holder: "This conversation" },
    create = false,
  } = options
  const boards: BoardsRecord = Object.assign(Object.create(null), standing ?? {})
  assertBoardAddressed(boards, boardId, create, shelf.holder)
  const existing = ownBoard(boards, boardId)
  if (existing === undefined && Object.keys(boards).length >= shelf.limit) {
    speakably(
      `${shelf.holder} already holds ${shelf.limit} boards; drop one before drawing a new one.`,
    )
  }
  let board: BoardRecord = existing ?? { revision: 0, shapes: [] }
  let dropped = false
  /* The shapes this patch wrote, and whether it moved the drawing at all —
     the two questions the fit and the routing ask once the ops are in. */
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
        if (op.shape.link !== undefined && !sessionExists(op.shape.link.session)) {
          speakably(`${where}: no session "${op.shape.link.session}" is on the board to link.`)
        }
        /* `at` is clamped, never refused: the index a shape had before it
           was removed may no longer exist on a board that moved on. */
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
        const same =
          (standing.link === undefined && op.shape.link === undefined) ||
          (standing.link !== undefined && op.shape.link !== undefined && standing.link.session === op.shape.link.session)
        if (!same) {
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
        // Explicit geometry is authored, even when the standing arrow was
        // automatic. Only an explicit route choice may override that edit.
        const fields = standing.kind === "arrow" &&
          Object.hasOwn(op.fields, "points") && !Object.hasOwn(op.fields, "route")
          ? { ...op.fields, route: "hand" }
          : op.fields
        // An end set back to its default is removed, not stored (BD-58).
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
        /* The selection and its hand travel together: an empty select
           clears both, so a stale "selected by" never outlives its ids. */
        const { selection: _old, selectedBy: _hand, ...rest } = board
        board =
          op.ids.length === 0
            ? rest
            : { ...rest, selection: [...new Set(op.ids)], selectedBy: selector }
        return
      }
      case "link": {
        const index = shapeAt(op.id, where)
        assertBoxLinks(board.shapes[index]!, where)
        if (!sessionExists(op.session)) {
          speakably(`${where}: no session "${op.session}" is on the board to link.`)
        }
        replace(index, { ...board.shapes[index]!, link: { session: op.session } })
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
  /* The drawing settles before the revision is stamped, so the canvas, the
     image and the agent's read-back all see one truth.

     A box the patch wrote GROWS to hold its words — never shrinks, so a box
     someone sized last week keeps that size until it is edited again. An
     arrow the patch wrote between two shapes, with no points and no say
     about who routes it, is handed to the daemon. Then every auto arrow on
     the board is re-routed, because a box the user just dragged moves the
     corridors every one of them runs in. */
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
  /* The drawing's budget measures the drawing: comments keep their own
     (board-comments.ts), so a long thread never refuses a stroke. */
  const bytes = encoder.encode(JSON.stringify(boardDrawing(next))).length
  if (bytes > BOARD_MAX_BYTES) {
    speakably(
      `The board "${boardId}" would be ${bytes} bytes; a board is at most ${BOARD_MAX_BYTES} bytes.`,
    )
  }
  boards[boardId] = next
  return boards
}

/** The file cards a patch writes, judged against the machine the
 *  conversation is on (DK-12). `set` is not read: it merges plain fields and
 *  may not carry a source, so a card's machine only ever arrives whole. */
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
  /** The clock a closed board's `closedAt` reads. */
  now: () => Date
}): SessionBoards => {
  const { writer, now } = options

  const patch: SessionBoards["patch"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("board.patch", input)
    const boardId = decoded.board as string
    const asked = {
      session: decoded.session as string | undefined,
      station: decoded.station as string | undefined,
    }
    /* A session credential implies its own conversation; the user and
       station code hold the socket, not a conversation, so they name one —
       or a station — before the ops are even read. */
    if (asked.session === undefined && asked.station === undefined && caller.kind !== "agent") {
      speakably("board.patch needs the session whose board to draw on.")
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
    if (create && ops.some((op) => op.op === "restore")) {
      speakably('A restore brings back a closed board; it does not take "create".')
    }
    let answer: BoardPatchAnswer = {}

    await writer.write((document: StateDocument) => {
      callOptions?.assertLive?.()
      const holder = resolveHolder(
        document,
        asked,
        caller,
        "board.patch needs the session whose board to draw on.",
      )
      if (holder.kind === "station") {
        const { station } = holder
        assertMayDrawStationBoard(document, station, boardId, caller)
        assertExpectedBoardRevision(station.boards, boardId, expectedRevision)
        if (ops.some((op) => op.op === "restore")) {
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
            shelf: { limit: BOARDS_MAX_PER_STATION, holder: `The station "${station.id}"` },
            create,
          },
        )
        const { boards: _old, ...rest } = station
        return {
          ...document,
          stations: document.stations.map((candidate) =>
            candidate.id === station.id
              ? { ...rest, ...(boards === undefined ? {} : { boards }) }
              : candidate,
          ),
        }
      }
      const { sessionId, run } = holder
      assertMayDraw(run, sessionId, boardId, caller)
      assertExpectedBoardRevision(run.boards, boardId, expectedRevision)
      /* Judged here, inside the write, because this is where the document —
         and so the session's machine — is in hand. A retried write simply
         answers again from the document it was handed. */
      const on = document.stations
        .flatMap((station) => station.sessions)
        .find((candidate) => candidate.id === sessionId)?.machine
      const cards = on === undefined ? undefined : cardsOf(ops, on)
      answer = cards === undefined ? {} : { cards }
      const restore = ops.some((op) => op.op === "restore")
      if (restore && (ops.length !== 1 || ops[0]?.op !== "restore")) {
        speakably("A board restore must be the only op in its patch.")
      }
      let nextRun: ConversationRunRecord
      if (restore) {
        if (ownBoard(run.boards, boardId) !== undefined) {
          speakably(`The board "${boardId}" is already live.`)
        }
        const archived = ownClosed(run.archivedBoards, boardId)
        if (archived === undefined) {
          speakably(`There is no closed board "${boardId}" to restore.`)
        }
        if (Object.keys(run.boards ?? {}).length >= BOARDS_MAX_PER_SESSION) {
          speakably(
            `This conversation already holds ${BOARDS_MAX_PER_SESSION} boards; close one before restoring another.`,
          )
        }
        const archivedBoards = { ...(run.archivedBoards ?? {}) }
        delete archivedBoards[boardId]
        const { archivedBoards: _oldArchive, ...restoredRun } = run
        nextRun = {
          ...restoredRun,
          boards: {
            ...(run.boards ?? {}),
            [boardId]: { ...archived.board, revision: archived.board.revision + 1 },
          },
          ...(Object.keys(archivedBoards).length === 0
            ? {}
            : { archivedBoards }),
        }
      } else {
        if (
          ownBoard(run.boards, boardId) === undefined &&
          ownClosed(run.archivedBoards, boardId) !== undefined
        ) {
          speakably(
            `The board "${boardId}" is closed in history; restore it or use another id.`,
          )
        }
        const closing = ops.some((op) => op.op === "drop")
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
          },
        )
        const { boards: _old, archivedBoards: standingArchive, boardViewers, ...restRun } = run
        const viewers = { ...(boardViewers ?? {}) }
        if (closing) delete viewers[boardId]
        nextRun = {
          ...restRun,
          ...(boards === undefined ? {} : { boards }),
          ...(closedBoard === undefined
            ? standingArchive === undefined
              ? {}
              : { archivedBoards: standingArchive }
            : { archivedBoards: withClosed(standingArchive, boardId, { board: closedBoard, closedAt: now().toISOString() }) }),
          ...(Object.keys(viewers).length === 0 ? {} : { boardViewers: viewers }),
        }
      }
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
    return answer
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
    /* The two holders read alike; only who may look, and how the holder is
       named, differ. */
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
    /* Reading is as wide as drawing: the owner and the user see every board,
       a linked session sees the boards it is linked on — a foreign board is
       simply absent from the page rather than a refusal, unless it was
       named. */
    const visible = (id: string): boolean => {
      try {
        assertMayLook(id)
        return true
      } catch {
        return false
      }
    }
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
      boards: closedOldestFirst(run.archivedBoards).map(([boardId, { board }]) => ({
        sessionId,
        boardId,
        ...(board.name === undefined ? {} : { name: board.name }),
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
      const { [boardId]: _deleted, ...kept } = run.archivedBoards ?? {}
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
  }

  return { patch, read, archived, deleteClosed }
}

/** Whole, or — at or below `since` — the revision alone. The drawing only:
 *  comments are read with `board.comments.list`, which never answers a
 *  draft — so no board read can carry the person's unsent words. */
const pageOf = (board: BoardRecord, since: number | undefined): BoardReadBoard =>
  since !== undefined && board.revision <= since
    ? { revision: board.revision, unchanged: true }
    : cloneBoard(boardDrawing(board))

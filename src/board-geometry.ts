/**
 * Boards: the geometry a conversation's whiteboard holds, and the one
 * decoder every reader of it shares.
 *
 * A board is shapes at positions — rect, ellipse, text, arrow, freehand
 * path — and nothing else. Tend renders the geometry and never reads what it
 * means: a rectangle is a rectangle, whatever the text inside it says. The
 * one crossing into the rest of Tend is `link`: a shape may name a session,
 * and a renderer may paint that session's live facts inside the geometry
 * the author drew. Nothing here acts on a link; it is a reference by id.
 *
 * This module is pure and shared three ways — the state document's boot
 * decoder, the daemon-to-daemon channel client, and the renderer's stream
 * decoder all read the same shape through `decodeBoards`. Like
 * wire-vocabulary it decides nothing about what happens on refusal: the
 * caller hands in its own `refuse`, so a corrupt document stops the boot
 * while a corrupt stream frame is merely dropped.
 */

export type BoardPoint = { x: number; y: number }

/** A shape's end of an arrow: a free point, or another shape's id. */
export type BoardAnchor = BoardPoint | string

/** The one binding: which session, if any, this shape stands for. */
export type BoardLink = { session: string }

/** A shape's colour, by NAME — never a hex. The renderer resolves each name
 *  per appearance (ink is the page's ink in light and in dark alike), so a
 *  board drawn under one theme reads under the other. Absent is ink. */
export const BOARD_COLORS = Object.freeze([
  "ink",
  "accent",
  "green",
  "amber",
  "brick",
  "muted",
] as const)
export type BoardColor = (typeof BOARD_COLORS)[number]

/** A text shape's size: 12 / 16 / 24 board px. Absent is "s" — exactly the
 *  one size every board had before sizes existed, so nothing moves. */
export const BOARD_TEXT_SIZES = Object.freeze(["s", "m", "l"] as const)
export type BoardTextSize = (typeof BOARD_TEXT_SIZES)[number]

type ShapeBase = { id: string; link?: BoardLink; color?: BoardColor }

export type BoardShape =
  | (ShapeBase & {
      kind: "rect" | "ellipse" | "diamond"
      x: number
      y: number
      w: number
      h: number
      text?: string
    })
  | (ShapeBase & {
      kind: "text"
      x: number
      y: number
      text: string
      size?: BoardTextSize
      bold?: boolean
    })
  | (ShapeBase & {
      kind: "arrow"
      from: BoardAnchor
      to: BoardAnchor
      /** Intermediate board points: absent is the original straight arrow. */
      points?: BoardPoint[]
      text?: string
    })
  | (ShapeBase & {
      /** A line is an arrow without a head. */
      kind: "line"
      from: BoardAnchor
      to: BoardAnchor
      text?: string
    })
  | (ShapeBase & {
      kind: "path"
      points: BoardPoint[]
      /** The stroke's weight — a pen's pressure, one number per path.
       *  Absent is BOARD_PATH_WIDTH_DEFAULT; a mouse never writes one. */
      width?: number
    })

export type BoardShapeKind = BoardShape["kind"]

/** A freehand path's stroke when it names none, and the widest a pen
 *  can press — the renderer's unit, the same on every screen. */
export const BOARD_PATH_WIDTH_DEFAULT = 1.25
export const BOARD_PATH_WIDTH_MAX = 8

/** Round a sampled route while retaining its exact endpoints. Two
 *  corner-cutting passes are enough to read as a curve at board scale;
 *  the shared path bound keeps the result safe to persist. */
export const smoothBoardPoints = (points: readonly BoardPoint[]): BoardPoint[] => {
  if (points.length < 3) return [...points]
  let rounded = [...points]
  for (let pass = 0; pass < 2; pass += 1) {
    const next: BoardPoint[] = [rounded[0]!]
    for (let index = 1; index < rounded.length; index += 1) {
      const before = rounded[index - 1]!
      const after = rounded[index]!
      next.push(
        { x: before.x * 0.75 + after.x * 0.25, y: before.y * 0.75 + after.y * 0.25 },
        { x: before.x * 0.25 + after.x * 0.75, y: before.y * 0.25 + after.y * 0.75 },
      )
    }
    next.push(rounded[rounded.length - 1]!)
    rounded = next
  }
  if (rounded.length <= BOARD_MAX_PATH_POINTS) return rounded
  const step = (rounded.length - 1) / (BOARD_MAX_PATH_POINTS - 1)
  return Array.from({ length: BOARD_MAX_PATH_POINTS }, (_, index) => rounded[Math.round(index * step)]!)
}

export const BOARD_SHAPE_KINDS = Object.freeze([
  "rect",
  "ellipse",
  "diamond",
  "text",
  "arrow",
  "line",
  "path",
] as const)

/** The kinds that are a box: the same four numbers, drawn differently. */
export const isBoxKind = (kind: string): kind is "rect" | "ellipse" | "diamond" =>
  kind === "rect" || kind === "ellipse" || kind === "diamond"
/** The kinds that run between two anchors. */
export const isLineKind = (kind: string): kind is "arrow" | "line" =>
  kind === "arrow" || kind === "line"

export type BoardRecord = {
  /** Plain text the author gave the board; absent is unnamed. */
  name?: string
  /** Bumped once per accepted patch, never per op. */
  revision: number
  shapes: BoardShape[]
  /** The shared focus: what either hand has picked out. Absent is none. */
  selection?: string[]
  /** Whose hand picked it: the user's, or the session's whose credential
   *  sent the select. Present exactly when `selection` is. */
  selectedBy?: BoardSelector
}

/** The hand behind a selection. Context code selects as the user. */
export type BoardSelector = "user" | { session: string }

export type BoardsRecord = Record<string, BoardRecord>

/* The bounds. A board is a drawing someone reads, not a log: over any of
   these the patch refuses speakably rather than dropping a stroke. */
export const BOARDS_MAX_PER_SESSION = 8
export const BOARD_MAX_SHAPES = 500
export const BOARD_MAX_PATH_POINTS = 2_000
export const BOARD_MAX_TEXT_CHARS = 2_000
export const BOARD_MAX_NAME_CHARS = 80
export const BOARD_MAX_ID_CHARS = 64
export const BOARD_MAX_BYTES = 256 * 1024
export const BOARD_MAX_OPS_PER_PATCH = 200

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export type Refuse = (detail: string) => never

export const expectKeys = (
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  where: string,
  refuse: Refuse,
): void => {
  for (const key of Object.keys(value)) {
    if (!required.includes(key) && !optional.includes(key)) {
      refuse(`${where} carries an unknown key "${key}"`)
    }
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) refuse(`${where} is missing "${key}"`)
  }
}

const expectFinite = (value: unknown, where: string, refuse: Refuse): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    refuse(`${where} must be a finite number`)
  }
  return value
}

const expectId = (value: unknown, where: string, refuse: Refuse): string => {
  if (typeof value !== "string" || value.length === 0) {
    refuse(`${where} must be a non-empty string`)
  }
  if (value.length > BOARD_MAX_ID_CHARS) {
    refuse(`${where} must be at most ${BOARD_MAX_ID_CHARS} characters`)
  }
  return value
}

export const expectText = (
  value: unknown,
  where: string,
  limit: number,
  refuse: Refuse,
): string => {
  if (typeof value !== "string") refuse(`${where} must be a string`)
  if (value.length > limit) {
    refuse(`${where} must be at most ${limit} characters`)
  }
  return value
}

export const decodeBoardPoint = (
  value: unknown,
  where: string,
  refuse: Refuse,
): BoardPoint => {
  if (!isRecord(value)) refuse(`${where} must be a point`)
  expectKeys(value, ["x", "y"], [], where, refuse)
  return {
    x: expectFinite(value.x, `${where}.x`, refuse),
    y: expectFinite(value.y, `${where}.y`, refuse),
  }
}

const decodeAnchor = (
  value: unknown,
  where: string,
  refuse: Refuse,
): BoardAnchor =>
  typeof value === "string"
    ? expectId(value, where, refuse)
    : decodeBoardPoint(value, where, refuse)

const decodeLink = (value: unknown, where: string, refuse: Refuse): BoardLink => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["session"], [], where, refuse)
  return { session: expectId(value.session, `${where}.session`, refuse) }
}

export const expectOneOf = <T extends string>(
  value: unknown,
  choices: readonly T[],
  where: string,
  refuse: Refuse,
): T => {
  if (typeof value !== "string" || !(choices as readonly string[]).includes(value)) {
    refuse(`${where} must be one of ${choices.join(", ")}`)
  }
  return value as T
}

const decodeSelector = (value: unknown, where: string, refuse: Refuse): BoardSelector => {
  if (value === "user") return "user"
  if (!isRecord(value)) refuse(`${where} must be "user" or {session}`)
  expectKeys(value, ["session"], [], where, refuse)
  return { session: expectId(value.session, `${where}.session`, refuse) }
}

/** One shape, whole and exact for its kind. The geometry is checked for
 *  being numbers, never for making sense: a zero-width rect is a drawing. */
export const decodeBoardShape = (
  value: unknown,
  where: string,
  refuse: Refuse,
): BoardShape => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const kind = value.kind
  if (
    typeof kind !== "string" ||
    !(BOARD_SHAPE_KINDS as readonly string[]).includes(kind)
  ) {
    refuse(`${where}.kind must be one of ${BOARD_SHAPE_KINDS.join(", ")}`)
  }
  const base = (): ShapeBase => ({
    id: expectId(value.id, `${where}.id`, refuse),
    ...(Object.hasOwn(value, "link")
      ? { link: decodeLink(value.link, `${where}.link`, refuse) }
      : {}),
    ...(Object.hasOwn(value, "color")
      ? { color: expectOneOf(value.color, BOARD_COLORS, `${where}.color`, refuse) }
      : {}),
  })
  const optionalText = (): { text?: string } =>
    Object.hasOwn(value, "text")
      ? {
          text: expectText(
            value.text,
            `${where}.text`,
            BOARD_MAX_TEXT_CHARS,
            refuse,
          ),
        }
      : {}
  switch (kind as BoardShapeKind) {
    case "rect":
    case "ellipse":
    case "diamond": {
      expectKeys(
        value,
        ["id", "kind", "x", "y", "w", "h"],
        ["text", "link", "color"],
        where,
        refuse,
      )
      return {
        ...base(),
        kind: kind as "rect" | "ellipse" | "diamond",
        x: expectFinite(value.x, `${where}.x`, refuse),
        y: expectFinite(value.y, `${where}.y`, refuse),
        w: expectFinite(value.w, `${where}.w`, refuse),
        h: expectFinite(value.h, `${where}.h`, refuse),
        ...optionalText(),
      }
    }
    case "text": {
      expectKeys(
        value,
        ["id", "kind", "x", "y", "text"],
        ["link", "color", "size", "bold"],
        where,
        refuse,
      )
      if (Object.hasOwn(value, "bold") && typeof value.bold !== "boolean") {
        refuse(`${where}.bold must be true or false`)
      }
      return {
        ...base(),
        kind: "text",
        x: expectFinite(value.x, `${where}.x`, refuse),
        y: expectFinite(value.y, `${where}.y`, refuse),
        text: expectText(value.text, `${where}.text`, BOARD_MAX_TEXT_CHARS, refuse),
        ...(Object.hasOwn(value, "size")
          ? { size: expectOneOf(value.size, BOARD_TEXT_SIZES, `${where}.size`, refuse) }
          : {}),
        ...(Object.hasOwn(value, "bold") ? { bold: value.bold as boolean } : {}),
      }
    }
    case "arrow": {
      expectKeys(value, ["id", "kind", "from", "to"], ["text", "link", "color", "points"], where, refuse)
      if (Object.hasOwn(value, "points") && !Array.isArray(value.points)) {
        refuse(`${where}.points must be an array`)
      }
      const points = Object.hasOwn(value, "points") ? (value.points as unknown[]) : undefined
      if (points !== undefined && points.length > BOARD_MAX_PATH_POINTS) {
        refuse(`${where}.points must hold at most ${BOARD_MAX_PATH_POINTS} points`)
      }
      return {
        ...base(),
        kind: "arrow",
        from: decodeAnchor(value.from, `${where}.from`, refuse),
        to: decodeAnchor(value.to, `${where}.to`, refuse),
        ...(points === undefined
          ? {}
          : { points: points.map((point, index) => decodeBoardPoint(point, `${where}.points[${index}]`, refuse)) }),
        ...optionalText(),
      }
    }
    case "line": {
      expectKeys(value, ["id", "kind", "from", "to"], ["text", "link", "color"], where, refuse)
      return {
        ...base(),
        kind: "line",
        from: decodeAnchor(value.from, `${where}.from`, refuse),
        to: decodeAnchor(value.to, `${where}.to`, refuse),
        ...optionalText(),
      }
    }
    case "path": {
      expectKeys(value, ["id", "kind", "points"], ["link", "color", "width"], where, refuse)
      if (!Array.isArray(value.points)) refuse(`${where}.points must be an array`)
      const width = Object.hasOwn(value, "width")
        ? expectFinite(value.width, `${where}.width`, refuse)
        : undefined
      if (width !== undefined && (width <= 0 || width > BOARD_PATH_WIDTH_MAX)) {
        refuse(`${where}.width must be between 0 and ${BOARD_PATH_WIDTH_MAX}`)
      }
      if (value.points.length > BOARD_MAX_PATH_POINTS) {
        refuse(`${where}.points must hold at most ${BOARD_MAX_PATH_POINTS} points`)
      }
      return {
        ...base(),
        kind: "path",
        points: value.points.map((point: unknown, index: number) =>
          decodeBoardPoint(point, `${where}.points[${index}]`, refuse),
        ),
        ...(width === undefined ? {} : { width }),
      }
    }
  }
}

export const decodeBoard = (
  value: unknown,
  where: string,
  refuse: Refuse,
): BoardRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["revision", "shapes"], ["name", "selection", "selectedBy"], where, refuse)
  const revision = value.revision
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0
  ) {
    refuse(`${where}.revision must be a non-negative integer`)
  }
  if (!Array.isArray(value.shapes)) refuse(`${where}.shapes must be an array`)
  if (value.shapes.length > BOARD_MAX_SHAPES) {
    refuse(`${where}.shapes must hold at most ${BOARD_MAX_SHAPES} shapes`)
  }
  const shapes = value.shapes.map((shape: unknown, index: number) =>
    decodeBoardShape(shape, `${where}.shapes[${index}]`, refuse),
  )
  const ids = new Set<string>()
  for (const shape of shapes) {
    if (ids.has(shape.id)) refuse(`${where}.shapes repeats the id "${shape.id}"`)
    ids.add(shape.id)
  }
  const board: BoardRecord = { revision, shapes }
  if (Object.hasOwn(value, "name")) {
    board.name = expectText(value.name, `${where}.name`, BOARD_MAX_NAME_CHARS, refuse)
  }
  if (Object.hasOwn(value, "selection")) {
    if (!Array.isArray(value.selection)) {
      refuse(`${where}.selection must be an array`)
    }
    board.selection = value.selection.map((id: unknown, index: number) => {
      const selected = expectId(id, `${where}.selection[${index}]`, refuse)
      if (!ids.has(selected)) {
        refuse(`${where}.selection names a shape "${selected}" the board does not hold`)
      }
      return selected
    })
  }
  if (Object.hasOwn(value, "selectedBy")) {
    if (board.selection === undefined || board.selection.length === 0) {
      refuse(`${where}.selectedBy names a hand while nothing is selected`)
    }
    board.selectedBy = decodeSelector(value.selectedBy, `${where}.selectedBy`, refuse)
  }
  return board
}

/** A session's boards by id. Absent upstream means none; here an empty
 *  object is refused so "no boards" has exactly one spelling. */
export const decodeBoards = (
  value: unknown,
  where: string,
  refuse: Refuse,
): BoardsRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const ids = Object.keys(value)
  if (ids.length === 0) refuse(`${where} must hold at least one board`)
  if (ids.length > BOARDS_MAX_PER_SESSION) {
    refuse(`${where} must hold at most ${BOARDS_MAX_PER_SESSION} boards`)
  }
  const boards: BoardsRecord = {}
  for (const id of ids) {
    expectId(id, `${where} board id`, refuse)
    boards[id] = decodeBoard(value[id], `${where}.${id}`, refuse)
  }
  return boards
}

const clonePoint = (point: BoardPoint): BoardPoint => ({ x: point.x, y: point.y })

const cloneAnchor = (anchor: BoardAnchor): BoardAnchor =>
  typeof anchor === "string" ? anchor : clonePoint(anchor)

export const cloneBoardShape = (shape: BoardShape): BoardShape => {
  const link = shape.link === undefined ? {} : { link: { session: shape.link.session } }
  switch (shape.kind) {
    case "rect":
    case "ellipse":
    case "diamond":
      return { ...shape, ...link }
    case "text":
      return { ...shape, ...link }
    case "arrow":
      return {
        ...shape,
        ...link,
        from: cloneAnchor(shape.from),
        to: cloneAnchor(shape.to),
        ...(shape.points === undefined ? {} : { points: shape.points.map(clonePoint) }),
      }
    case "line":
      return {
        ...shape,
        ...link,
        from: cloneAnchor(shape.from),
        to: cloneAnchor(shape.to),
      }
    case "path":
      return { ...shape, ...link, points: shape.points.map(clonePoint) }
  }
}

export const cloneBoard = (board: BoardRecord): BoardRecord => ({
  ...(board.name === undefined ? {} : { name: board.name }),
  revision: board.revision,
  shapes: board.shapes.map(cloneBoardShape),
  ...(board.selection === undefined ? {} : { selection: [...board.selection] }),
  ...(board.selectedBy === undefined
    ? {}
    : {
        selectedBy:
          board.selectedBy === "user" ? "user" : { session: board.selectedBy.session },
      }),
})

/* The document's values are the writer's own; every reader hands back a
   copy so nothing a caller holds is the document. */
export const cloneBoards = (boards: BoardsRecord): BoardsRecord =>
  Object.fromEntries(
    Object.entries(boards).map(([id, board]) => [id, cloneBoard(board)]),
  )

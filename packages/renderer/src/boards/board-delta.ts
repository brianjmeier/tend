/**
 * The board delta that rides a user's message (Q20b): what changed on the
 * conversation's boards since the agent last saw them, as a few lines of
 * plain text under a fixed header — transport, never interpretation. The
 * renderer keeps what it last sent per board (renderer state, per session)
 * and diffs against it; nothing kept means "list it all".
 */

import type { BoardLineShape, BoardRecord, BoardShape } from "../../../boards/src/board-geometry"
import { lineHeadsOf } from "../../../boards/src/board-line-ends"
import { mermaidLabel, mermaidLabelLine } from "../../../boards/src/board-mermaid"

/** Pinned equal to the daemon's `TEND_BOARD_DELTA_HEADER` by test. */
export const BOARD_DELTA_HEADER = "[tend board]"

export type BoardSeen = {
  readonly revision: number
  readonly shapes: ReadonlyMap<string, string>
}

/** What the renderer remembers per board: the revision it last sent and a
 *  fingerprint per shape, so a moved box prints and an untouched one
 *  does not. */
export type BoardsSeen = ReadonlyMap<string, BoardSeen>

export type BoardDeltaRow = {
  readonly board: string
  readonly label: string
  readonly revision: number
  readonly changes: number
  readonly unchanged: boolean
}

export type BoardDelta = {
  /** The whole block, header included; empty when no board changed. */
  readonly text: string
  readonly rows: readonly BoardDeltaRow[]
  /** At least one board was never shown to this session in this renderer. */
  readonly snapshot: boolean
  /** What to remember once the message is accepted. */
  readonly next: BoardsSeen
}

const fingerprint = (shape: BoardShape): string => JSON.stringify(shape)

const num = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1))

const quote = (text: string): string => JSON.stringify(text.length > 80 ? `${text.slice(0, 77)}…` : text)

const anchor = (value: unknown): string =>
  typeof value === "string" ? value : isPoint(value) ? `${num(value.x)},${num(value.y)}` : "?"

const isPoint = (value: unknown): value is { x: number; y: number } =>
  typeof value === "object" && value !== null && "x" in value && "y" in value

/** What an arrow or a line wears beyond its anchors (BD-58), only when it
 *  wears anything: the heads as `ends <from>→<to>`, and `dashed`. */
const ends = (shape: BoardLineShape): string => {
  const worn = lineHeadsOf(shape)
  const heads = shape.fromHead === undefined && shape.toHead === undefined ? "" : ` ends ${worn.from}→${worn.to}`
  return `${heads}${shape.dash === true ? " dashed" : ""}`
}

/** One shape as one line, its link and its group last. */
export const shapeLine = (shape: BoardShape): string => {
  const link = shape.link === undefined ? "" : ` link ${shape.link.session}`
  const group = shape.group === undefined ? "" : ` group ${shape.group}`
  return `${shapeBody(shape)}${link}${group}`
}

/** What a shape's line says of its own kind. */
const shapeBody = (shape: BoardShape): string => {
  switch (shape.kind) {
    case "rect":
    case "ellipse":
    case "diamond":
      return `${shape.id} ${shape.kind} ${num(shape.x)},${num(shape.y)} ${num(shape.w)}×${num(shape.h)}${shape.text === undefined || shape.text === "" ? "" : ` ${quote(shape.text)}`}`
    case "text":
      return `${shape.id} text ${num(shape.x)},${num(shape.y)} ${quote(shape.text)}`
    case "arrow": {
      const via = shape.points === undefined || shape.points.length === 0
        ? ""
        : ` via ${shape.points.length} point${shape.points.length === 1 ? "" : "s"}`
      return `${shape.id} arrow ${anchor(shape.from)} → ${anchor(shape.to)}${via}${ends(shape)}${shape.text === undefined || shape.text === "" ? "" : ` ${quote(shape.text)}`}`
    }
    case "line":
      return `${shape.id} line ${anchor(shape.from)} → ${anchor(shape.to)}${ends(shape)}${shape.text === undefined || shape.text === "" ? "" : ` ${quote(shape.text)}`}`
    /* One card, one line: the file it names, and the lines it points at
       when it points at some. */
    case "html":
      return `${shape.id} html ${num(shape.x)},${num(shape.y)} ${num(shape.w)}×${num(shape.h)}`
    case "file":
      return `${shape.id} file ${num(shape.x)},${num(shape.y)} ${num(shape.w)}×${num(shape.h)} ${quote(shape.range === undefined ? shape.source.path : `${shape.source.path}:${shape.range.from}–${shape.range.to}`)}`
    /* A diagram is its type and title, never its source: the agent reads
       the source with board.read when it wants it. */
    case "mermaid": {
      return `${shape.id} mermaid ${num(shape.x)},${num(shape.y)} ${num(shape.w)}×${num(shape.h)} ${quote(mermaidLabelLine(mermaidLabel(shape.source)))}`
    }
    case "path": {
      const xs = shape.points.map((p) => p.x)
      const ys = shape.points.map((p) => p.y)
      const bbox =
        shape.points.length === 0
          ? ""
          : ` (bbox ${num(Math.min(...xs))},${num(Math.min(...ys))} ${num(Math.max(...xs) - Math.min(...xs))}×${num(Math.max(...ys) - Math.min(...ys))})`
      return `${shape.id} path ${shape.points.length} points${bbox}`
    }
  }
}

export const describeBoards = (
  boards: Readonly<Record<string, BoardRecord>> | undefined,
  seen: BoardsSeen,
): BoardDelta => {
  const next = new Map<string, BoardSeen>()
  const rows: BoardDeltaRow[] = []
  const lines: string[] = []
  let snapshot = false
  for (const [id, board] of Object.entries(boards ?? {})) {
    const label = board.name === undefined || board.name === "" ? id : board.name
    /* The agent is shown the id it must pass back, and the name the person
       calls the board by (WB-10): an agent that saw only the name drew a
       second board under it. */
    const head = label === id ? `board ${id}` : `board ${id} ${JSON.stringify(label)}`
    const before = seen.get(id)
    if (before === undefined) snapshot = true
    const current = new Map(board.shapes.map((shape) => [shape.id, fingerprint(shape)]))
    next.set(id, { revision: board.revision, shapes: current })
    if (before !== undefined && before.revision === board.revision) {
      rows.push({ board: id, label, revision: board.revision, changes: 0, unchanged: true })
      continue
    }
    const changed: string[] = []
    for (const shape of board.shapes) {
      if (before?.shapes.get(shape.id) !== fingerprint(shape)) changed.push(shapeLine(shape))
    }
    const removed = before === undefined ? [] : [...before.shapes.keys()].filter((held) => !current.has(held))
    const changes = changed.length + removed.length
    rows.push({ board: id, label, revision: board.revision, changes, unchanged: false })
    lines.push(`${head} @${board.revision}`)
    lines.push(...changed)
    lines.push(...removed.map((held) => `- ${held}`))
    if (board.selection !== undefined && board.selection.length > 0) {
      lines.push(`selection: ${board.selection.join(", ")}`)
    }
  }
  return {
    text: lines.length === 0 ? "" : [BOARD_DELTA_HEADER, ...lines].join("\n"),
    rows,
    snapshot,
    next,
  }
}

/** The message as it rides the wire: the user's words, a blank line, the
 *  block. Nothing appended when there is nothing to say. */
export const withBoardDelta = (message: string, delta: BoardDelta): string =>
  delta.text === "" ? message : `${message}\n\n${delta.text}`

/** Keep large Board blocks out of the prompt body. A person's own words do
 * not count toward this limit. The file carries the complete delta block. */
export const BOARD_DELTA_INLINE_MAX_CHARS = 3_800
export const BOARD_DELTA_FILE_NAME = "tend-board-state.txt"
export const boardDeltaDelivery = (message: string, delta: BoardDelta):
  | { readonly kind: "inline"; readonly spoken: string }
  | { readonly kind: "file"; readonly spoken: string; readonly file: File } => {
  if (delta.text.length <= BOARD_DELTA_INLINE_MAX_CHARS) return { kind: "inline", spoken: withBoardDelta(message, delta) }
  return {
    kind: "file",
    spoken: `${message}\n\n${delta.snapshot ? "The Board state snapshot" : "The Board changes"} is attached in ${BOARD_DELTA_FILE_NAME}. Read the complete file before acting on the Board.`,
    file: new File([delta.text], BOARD_DELTA_FILE_NAME, { type: "text/plain" }),
  }
}

/** What every conversation's agent has seen of its boards, keyed by session
 *  — renderer state for the renderer's life. A fresh window lists every
 *  board whole once, which is the honest first delta. */
export type BoardsMemory = Map<string, BoardsSeen>

/** A message about to be spoken, with the boards' delta riding it. The
 *  memory moves only through `remember`, called once the prompt is
 *  accepted — a refused prompt leaves the agent's view where it was. */
export const speakWithBoards = (
  memory: BoardsMemory,
  sessionId: string,
  boards: Readonly<Record<string, BoardRecord>> | undefined,
  message: string,
): { spoken: string; delta: BoardDelta; remember: () => void } => {
  const delta = describeBoards(boards, memory.get(sessionId) ?? new Map())
  return {
    spoken: withBoardDelta(message, delta),
    delta,
    remember: () => {
      memory.set(sessionId, delta.next)
    },
  }
}

/** The renderer's side of the split: the user's own words, and the block
 *  if one rode along — so a bubble prints the words and folds the rest. */
export const splitBoardDelta = (
  text: string,
): { words: string; delta: string | null; summary: string } => {
  const marker = `\n\n${BOARD_DELTA_HEADER}\n`
  const at = text.indexOf(marker)
  if (at < 0) {
    return text.startsWith(`${BOARD_DELTA_HEADER}\n`)
      ? { words: "", delta: text, summary: summaryOf(text) }
      : { words: text, delta: null, summary: "" }
  }
  const delta = text.slice(at + 2)
  return { words: text.slice(0, at), delta, summary: summaryOf(delta) }
}

/** A board line's label for the person: its name when the line carries one
 *  (`board b-pgx7v8 "Board 1" @3`), else what stands before the revision —
 *  the id, or a name as older messages spelled it (`board Board 1 @3`). */
const BOARD_HEAD = /^board (?:\S+ ("(?:[^"\\]|\\.)*")|(.+)) @(\d+)( unchanged)?$/
const boardHeadOf = (line: string): { label: string; revision: string; unchanged: boolean } | null => {
  const head = BOARD_HEAD.exec(line)
  if (head === null) return null
  const [, quoted, plain, revision, unchanged] = head
  return { label: quoted === undefined ? plain! : (JSON.parse(quoted) as string), revision: revision!, unchanged: unchanged !== undefined }
}

/** "pipeline @2 · 3 changes" — one clause per board line. The row that
 *  shows this already says the word 'board'; the clauses do not repeat it. */
const summaryOf = (delta: string): string => {
  const parts: string[] = []
  const lines = delta.split("\n").slice(1)
  let index = 0
  while (index < lines.length) {
    const line = lines[index]!
    const head = boardHeadOf(line)
    index += 1
    if (head === null) continue
    if (head.unchanged) {
      parts.push(`${head.label} @${head.revision} unchanged`)
      continue
    }
    let changes = 0
    while (index < lines.length && !lines[index]!.startsWith("board ")) {
      if (!lines[index]!.startsWith("selection:")) changes += 1
      index += 1
    }
    parts.push(`${head.label} @${head.revision} · ${changes} change${changes === 1 ? "" : "s"}`)
  }
  return parts.join(" · ")
}


import { ASKS_WIDGET_SHAPE } from "../../../protocol/src/session-ask"
import { BOARD_FILE_NAME, boardFileNote } from "../../../protocol/src/conversation-pages"
import { boardTargetHolderWords, linkWords, type BoardLineShape, type LinkVoice, type BoardRecord, type BoardShape, type BoardTarget } from "../../../boards/src/board-geometry"
import { lineHeadsOf } from "../../../boards/src/board-line-ends"
import { mermaidLabel, mermaidLabelLine } from "../../../boards/src/board-mermaid"

export const BOARD_DELTA_HEADER = "[tend board]"

export type BoardSeen = {
  readonly revision: number
  readonly shapes: ReadonlyMap<string, string>
}

export type BoardsSeen = ReadonlyMap<string, BoardSeen>

export type BoardDeltaRow = {
  readonly board: string
  readonly label: string
  readonly revision: number
  readonly changes: number
  readonly unchanged: boolean
}

export type BoardDelta = {
  readonly text: string
  readonly rows: readonly BoardDeltaRow[]
  readonly snapshot: boolean
  readonly next: BoardsSeen
}

const fingerprint = (shape: BoardShape): string => JSON.stringify(shape)

const num = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1))

const quote = (text: string): string => JSON.stringify(text.length > 80 ? `${text.slice(0, 77)}…` : text)

const anchor = (value: unknown): string =>
  typeof value === "string" ? value : isPoint(value) ? `${num(value.x)},${num(value.y)}` : "?"

const isPoint = (value: unknown): value is { x: number; y: number } =>
  typeof value === "object" && value !== null && "x" in value && "y" in value

const ends = (shape: BoardLineShape): string => {
  const worn = lineHeadsOf(shape)
  const heads = shape.fromHead === undefined && shape.toHead === undefined ? "" : ` ends ${worn.from}→${worn.to}`
  return `${heads}${shape.dash === true ? " dashed" : ""}`
}

type TargetName = (to: BoardTarget) => string | undefined

const unnamed: TargetName = () => undefined

const deltaVoice = (nameOf: TargetName): LinkVoice => ({
  session: (session) => ` link ${session}`,
  board: (to) => {
    const name = nameOf(to)
    const named = name === undefined || name === "" ? "" : ` ${JSON.stringify(name)}`
    const shape = to.shape === undefined ? "" : ` shape ${to.shape}`
    return ` link board ${to.board}${named}${shape} on ${boardTargetHolderWords(to)}`
  },
})

const describedShape = (shape: BoardShape, voice: LinkVoice): string => {
  const link = shape.link === undefined ? "" : linkWords(shape.link, voice)
  const group = shape.group === undefined ? "" : ` group ${shape.group}`
  return `${shapeBody(shape)}${link}${group}`
}

const UNNAMED_VOICE = deltaVoice(unnamed)

export const shapeLine = (shape: BoardShape): string => describedShape(shape, UNNAMED_VOICE)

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
    case "html":
      return `${shape.id} html ${num(shape.x)},${num(shape.y)} ${num(shape.w)}×${num(shape.h)}`
    case "file":
      return `${shape.id} file ${num(shape.x)},${num(shape.y)} ${num(shape.w)}×${num(shape.h)} ${quote(shape.range === undefined ? shape.source.path : `${shape.source.path}:${shape.range.from}–${shape.range.to}`)}`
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
  reader: string,
): BoardDelta => {
  const nameOf: TargetName = (to) =>
    to.session === reader && boards !== undefined && Object.hasOwn(boards, to.board) ? boards[to.board]!.name : undefined
  const voice = deltaVoice(nameOf)
  const next = new Map<string, BoardSeen>()
  const rows: BoardDeltaRow[] = []
  const lines: string[] = []
  let snapshot = false
  for (const [id, board] of Object.entries(boards ?? {})) {
    const label = board.name === undefined || board.name === "" ? id : board.name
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
      if (shape.id !== ASKS_WIDGET_SHAPE && before?.shapes.get(shape.id) !== fingerprint(shape)) changed.push(describedShape(shape, voice))
    }
    const removed = before === undefined ? [] : [...before.shapes.keys()].filter((held) => held !== ASKS_WIDGET_SHAPE && !current.has(held))
    const changes = changed.length + removed.length
    const tendOnly = before !== undefined && changes === 0 && before.shapes.get(ASKS_WIDGET_SHAPE) !== current.get(ASKS_WIDGET_SHAPE) && (board.selection?.length ?? 0) === 0
    if (tendOnly) {
      rows.push({ board: id, label, revision: board.revision, changes: 0, unchanged: true })
      continue
    }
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

export const withBoardDelta = (message: string, delta: BoardDelta): string =>
  delta.text === "" ? message : `${message}\n\n${delta.text}`

export const BOARD_DELTA_INLINE_MAX_CHARS = 3_800
export const boardDeltaDelivery = (message: string, delta: BoardDelta):
  | { readonly kind: "inline"; readonly spoken: string }
  | { readonly kind: "file"; readonly spoken: string; readonly file: File; readonly note: string } => {
  if (delta.text.length <= BOARD_DELTA_INLINE_MAX_CHARS) return { kind: "inline", spoken: withBoardDelta(message, delta) }
  return {
    kind: "file",
    spoken: message,
    file: new File([delta.text], BOARD_FILE_NAME, { type: "text/plain" }),
    note: boardFileNote(delta.snapshot),
  }
}

export type BoardsMemory = Map<string, BoardsSeen>

export const speakWithBoards = (
  memory: BoardsMemory,
  sessionId: string,
  boards: Readonly<Record<string, BoardRecord>> | undefined,
  message: string,
): { spoken: string; delta: BoardDelta; remember: () => void } => {
  const delta = describeBoards(boards, memory.get(sessionId) ?? new Map(), sessionId)
  return {
    spoken: withBoardDelta(message, delta),
    delta,
    remember: () => {
      memory.set(sessionId, delta.next)
    },
  }
}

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

const BOARD_HEAD = /^board (?:\S+ ("(?:[^"\\]|\\.)*")|(.+)) @(\d+)( unchanged)?$/
const boardHeadOf = (line: string): { label: string; revision: string; unchanged: boolean } | null => {
  const head = BOARD_HEAD.exec(line)
  if (head === null) return null
  const [, quoted, plain, revision, unchanged] = head
  return { label: quoted === undefined ? plain! : (JSON.parse(quoted) as string), revision: revision!, unchanged: unchanged !== undefined }
}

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

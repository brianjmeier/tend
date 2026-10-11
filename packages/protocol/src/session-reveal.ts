import { decoderWith, type Refuse } from "./decode"

/** What a session puts in front of the person: a file in its working folder
 *  (relative path, 1-based line), or a board of its own and a shape on it. */
export type SessionRevealTarget =
  | { readonly kind: "file"; readonly path: string; readonly line: number | null }
  | { readonly kind: "board"; readonly board: string; readonly shape: string | null }

/** The latest thing a session revealed; each reveal takes the next nonce. */
export type SessionRevealed = { readonly nonce: number; readonly target: SessionRevealTarget }

export const decodeSessionRevealTarget = (value: unknown, where: string, refuse: Refuse): SessionRevealTarget => {
  const d = decoderWith(refuse)
  const record = d.expectRecord(value, where)
  const kind = d.expectOneOf(record.kind, ["file", "board"] as const, `${where}.kind`)
  if (kind === "file") {
    d.expectExactKeys(record, ["kind", "path", "line"], where)
    return {
      kind,
      path: d.expectNonEmptyString(record.path, `${where}.path`),
      line: record.line === null ? null : d.expectNonNegativeInteger(record.line, `${where}.line`),
    }
  }
  d.expectExactKeys(record, ["kind", "board", "shape"], where)
  return {
    kind,
    board: d.expectNonEmptyString(record.board, `${where}.board`),
    shape: record.shape === null ? null : d.expectNonEmptyString(record.shape, `${where}.shape`),
  }
}

export const decodeSessionRevealed = (value: unknown, where: string, refuse: Refuse): SessionRevealed => {
  const d = decoderWith(refuse)
  const record = d.expectExactRecord(value, ["nonce", "target"], where)
  return { nonce: d.expectNonNegativeInteger(record.nonce, `${where}.nonce`), target: decodeSessionRevealTarget(record.target, `${where}.target`, refuse) }
}

/** The agent's words for a reveal — a file and maybe its line, or a board
 *  and maybe a shape on it — as the one target they name. */
export const revealTargetOf = (input: { readonly file?: unknown; readonly line?: unknown; readonly board?: unknown; readonly shape?: unknown }, refuse: Refuse): SessionRevealTarget => {
  const hasFile = input.file !== undefined
  const hasBoard = input.board !== undefined
  if (hasFile === hasBoard) refuse("sessions.reveal names a file or a board, not both and not neither")
  if (hasFile) {
    if (input.shape !== undefined) refuse("sessions.reveal takes a shape only with a board")
    if (typeof input.file !== "string" || input.file === "") refuse("sessions.reveal file must be a path in the session's working folder")
    if (input.line !== undefined && (typeof input.line !== "number" || !Number.isSafeInteger(input.line) || input.line < 1)) {
      refuse("sessions.reveal line counts from 1")
    }
    return { kind: "file", path: input.file, line: input.line === undefined ? null : input.line as number }
  }
  if (input.line !== undefined) refuse("sessions.reveal takes a line only with a file")
  if (typeof input.board !== "string" || input.board === "") refuse("sessions.reveal board must be a board id")
  if (input.shape !== undefined && (typeof input.shape !== "string" || input.shape === "")) refuse("sessions.reveal shape must be a shape id")
  return { kind: "board", board: input.board, shape: input.shape === undefined ? null : input.shape as string }
}

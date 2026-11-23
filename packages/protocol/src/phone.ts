import { decodeWith, refined, text, union, whole, words, type Decoder } from "./decode"
import { encodePlainChunk, encodePlainControl, SEAL_FRAME_BOUND } from "./seal"

export const LINE_CHUNK_HEADER_BYTES = 5
export const LINE_PIECE_BYTES = 1024 * 1024
export const LINE_REQUEST_BYTES_BOUND = 8 * 1024 * 1024
export const LINE_ID_LIMIT = 2 ** 32
export const LINE_PATH_BOUND = 2048

export type LineMethod = "GET" | "POST"

export type LineAsk =
  | { readonly kind: "request"; readonly id: number; readonly method: LineMethod; readonly path: string; readonly bytes: number }
  | { readonly kind: "abort"; readonly id: number }

export type LineTold =
  | { readonly kind: "answer"; readonly id: number; readonly status: number }
  | { readonly kind: "end"; readonly id: number }
  | { readonly kind: "cut"; readonly id: number; readonly why: string }

const lineId: Decoder<number> = refined(whole, (id) => (id < LINE_ID_LIMIT ? null : "an id of a line is below 2^32"))

const path: Decoder<string> = refined(text, (said) => (said.startsWith("/") && said.length <= LINE_PATH_BOUND ? null : "a path starts with / and is at most 2048 characters"))

const requestBytes: Decoder<number> = refined(whole, (bytes) => (bytes <= LINE_REQUEST_BYTES_BOUND ? null : `a request carries at most ${LINE_REQUEST_BYTES_BOUND} bytes`))

const status: Decoder<number> = refined(whole, (code) => (code >= 100 && code <= 599 ? null : "a status is between 100 and 599"))

export const lineAsk = union<LineAsk>({
  request: { id: lineId, method: words<LineMethod>(["GET", "POST"]), path, bytes: requestBytes },
  abort: { id: lineId },
})

export const lineTold = union<LineTold>({
  answer: { id: lineId, status },
  end: { id: lineId },
  cut: { id: lineId, why: text },
})

const readJson = (said: string): unknown => {
  try {
    return JSON.parse(said)
  } catch {
    return undefined
  }
}

export const readLineAsk = (said: string): LineAsk | null => {
  const read = decodeWith(lineAsk, readJson(said))
  return read.kind === "decoded" ? read.value : null
}

export const readLineTold = (said: string): LineTold | null => {
  const read = decodeWith(lineTold, readJson(said))
  return read.kind === "decoded" ? read.value : null
}

export const lineControl = (said: LineAsk | LineTold): Uint8Array => encodePlainControl(JSON.stringify(said))

export const linePieces = (id: number, bytes: Uint8Array): readonly Uint8Array[] => {
  const room = Math.min(LINE_PIECE_BYTES, SEAL_FRAME_BOUND - LINE_CHUNK_HEADER_BYTES)
  const pieces: Uint8Array[] = []
  for (let at = 0; at < bytes.length; at += room) pieces.push(encodePlainChunk(id, bytes.subarray(at, at + room)))
  return pieces
}

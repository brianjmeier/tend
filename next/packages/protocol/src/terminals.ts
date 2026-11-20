import { list, real, struct, text, union } from "./decode"
import { TendyId } from "./ids"

export const TERMINAL_INPUT_BOUND = 8 * 1024

export const TERMINAL_CHUNK_BYTES = 8192

export const TERMINAL_OUTPUT_BOUND = 256 * 1024

export const TERMINAL_MOST_SIDE = 1000

export const TERMINAL_SIZE_WORDS = `Terminal rows and columns must be integers from 1 to ${TERMINAL_MOST_SIDE}.`

export const TERMINAL_STOPPED_READING = "The terminal viewer stopped reading."

export type TerminalLease = { readonly tendy: TendyId; readonly lease: string }
export const terminalLease = struct<TerminalLease>({ tendy: TendyId, lease: text })

export type TerminalOpening = TerminalLease & { readonly rows: number; readonly cols: number }
export const terminalOpening = struct<TerminalOpening>({ tendy: TendyId, lease: text, rows: real, cols: real })

export type TerminalWriting = TerminalLease & { readonly bytes: string }
export const terminalWriting = struct<TerminalWriting>({ tendy: TendyId, lease: text, bytes: text })

export type TerminalResizing = TerminalOpening
export const terminalResizing = terminalOpening

export type TerminalOpened = { readonly machine: string }
export const terminalOpened = struct<TerminalOpened>({ machine: text })

export type TerminalRead =
  | { readonly kind: "output"; readonly chunks: readonly string[] }
  | { readonly kind: "closed" }
  | { readonly kind: "failed"; readonly why: string }

export const terminalRead = union<TerminalRead>({ output: { chunks: list(text) }, closed: {}, failed: { why: text } })

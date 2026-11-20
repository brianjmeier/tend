import type { Call, Refused, Waits } from "../../../../packages/client/src/index"
import type { TendyId } from "../../../../packages/protocol/src/index"
import { outcomeOf } from "../outcome"

export type TerminalSize = { readonly rows: number; readonly cols: number }

export type Opened = { readonly kind: "opened" } | { readonly kind: "failed"; readonly why: string }

export type Reading = { readonly kind: "output"; readonly chunks: readonly Uint8Array[] } | { readonly kind: "closed" } | { readonly kind: "failed"; readonly why: string }

export type TerminalPort = {
  readonly open: (lease: string, size: TerminalSize) => Promise<Opened>
  readonly read: (lease: string) => Promise<Reading>
  readonly write: (lease: string, bytes: Uint8Array) => Promise<string | null>
  readonly resize: (lease: string, size: TerminalSize) => Promise<string | null>
  readonly close: (lease: string) => Promise<void>
}

export const bytesOf = (base64: string): Uint8Array => Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))

export const base64Of = (bytes: Uint8Array): string => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))

const whyOf = <A,>(called: A | Refused | Waits): { readonly kind: "answer"; readonly answer: A } | { readonly kind: "failed"; readonly why: string } => {
  const outcome = outcomeOf(called)
  return outcome.kind === "answer" ? outcome : { kind: "failed", why: outcome.why }
}

export const terminalPort = (call: Call, tendy: TendyId): TerminalPort => ({
  open: async (lease, { rows, cols }) => {
    const opened = whyOf(await call("terminals.open", { tendy, lease, rows, cols }))
    return opened.kind === "answer" ? { kind: "opened" } : opened
  },
  read: async (lease) => {
    const read = whyOf(await call("terminals.read", { tendy, lease }))
    if (read.kind === "failed") return read
    const { answer } = read
    return answer.kind === "output" ? { kind: "output", chunks: answer.chunks.map(bytesOf) } : answer
  },
  write: async (lease, bytes) => {
    const written = whyOf(await call("terminals.write", { tendy, lease, bytes: base64Of(bytes) }))
    return written.kind === "answer" ? null : written.why
  },
  resize: async (lease, { rows, cols }) => {
    const resized = whyOf(await call("terminals.resize", { tendy, lease, rows, cols }))
    return resized.kind === "answer" ? null : resized.why
  },
  close: async (lease) => {
    await call("terminals.close", { tendy, lease })
  },
})

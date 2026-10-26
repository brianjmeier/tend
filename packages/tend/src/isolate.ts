/** The one bridge a run has: each name the code may call on `api`, and the
 *  station's handler that answers it. Arguments arrive and the answer leaves
 *  as JSON; a throw rejects the call inside the code with its message. */
export type IsolateApi = Readonly<Record<string, (...args: unknown[]) => unknown>>

/** `source` is the body of `async function (api)`, in JavaScript, strict. */
export type IsolateRunInput = {
  readonly source: string
  readonly api: IsolateApi
  readonly timeoutMs: number
}

export type IsolateAnswer =
  | { readonly kind: "returned"; readonly value: unknown }
  | { readonly kind: "threw"; readonly message: string }
  | { readonly kind: "timed-out"; readonly reason: string }
  | { readonly kind: "cut"; readonly reason: string }
  | { readonly kind: "stopped"; readonly reason: string }
  | { readonly kind: "crashed"; readonly reason: string }

export const ISOLATE_SOURCE_BYTES = 256 * 1024
export const ISOLATE_MESSAGE_CHARACTERS = 64 * 1024
export const ISOLATE_TIMEOUT_MS = 300_000
export const ISOLATE_API_NAMES = 16
export const ISOLATE_API_NAME = /^[A-Za-z_$][A-Za-z0-9_$]{0,39}$/



import { createDaemonChannelClient } from "../../daemon/src/transport/daemon-channel-client"
import { isMachineUnavailable } from "../../daemon/src/machines/machine-failures"
import type { Report } from "../../daemon/src/runtime/report"
import { TEND_TOOL_DEFINITIONS } from "../../../packages/tend/src/index"
import { refusalCodeOf } from "../../../packages/protocol/src/session-refusals"
import { messageOf } from "../../../packages/protocol/src/errors"

export const EXIT_OK = 0
export const EXIT_REFUSED = 1
export const EXIT_UNREACHABLE = 2
export const EXIT_USAGE = 64

export type UnixFetch = (
  input: string | URL | Request,
  init: RequestInit & { readonly unix: string },
) => Promise<Response>

export type Speaker =
  | { readonly kind: "session"; readonly token: string }
  | { readonly kind: "user" }

export const USER: Speaker = Object.freeze({ kind: "user" })

export class MalformedCredential extends Error {
  constructor() {
    super("The session token is not a Tend credential.")
  }
}

export const sessionSpeaker = (token: string): Speaker => {
  if (!/^[0-9a-f]{32}$/.test(token)) throw new MalformedCredential()
  return { kind: "session", token }
}


const READS: ReadonlySet<string> = new Set(
  TEND_TOOL_DEFINITIONS.filter((entry) => entry.kind === "read").map((entry) => entry.name),
)

export const kindOf = (name: string): "verb" | "read" => (READS.has(name) ? "read" : "verb")

export type ObjectSchema = Record<string, unknown> & { readonly type: "object" }

export type CatalogueEntry = {
  readonly name: string
  readonly description: string
  readonly input: ObjectSchema
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isObjectSchema = (value: unknown): value is ObjectSchema => isRecord(value) && value.type === "object"


const decodeCatalogue = (answer: unknown): CatalogueEntry[] => {
  const tools = isRecord(answer) ? answer.tools : undefined
  if (!Array.isArray(tools)) throw new Error("The daemon's catalogue is unreadable.")
  return tools.map((entry): CatalogueEntry => {
    if (!isRecord(entry) || typeof entry.name !== "string" || typeof entry.description !== "string" || !isObjectSchema(entry.input)) {
      throw new Error("The daemon's catalogue is unreadable.")
    }
    return { name: entry.name, description: entry.description, input: entry.input }
  })
}

export type Call = {
  /** The replay key the call carries — present exactly when it acts. */
  readonly invocationId: string | undefined
  readonly answer: Promise<unknown>
}

export type TendApi = {
  readonly socketPath: string
  /** This speaker's fetch on the daemon's socket, for the streams and
   *  health a projection reads itself. */
  readonly fetch: UnixFetch
  /** The catalogue this speaker may call, asked afresh. */
  catalogue(signal?: AbortSignal): Promise<CatalogueEntry[]>
  /** The same catalogue, read for the bridge's own bookkeeping: the daemon
   *  does not take it as the program listing its tools. */
  peek(signal?: AbortSignal): Promise<CatalogueEntry[]>
  /** One call of a catalogue procedure: invocation-stamped when it acts
   *  (`mint` names the replay key), unstamped when it reads. */
  call(
    name: string,
    input: Record<string, unknown>,
    options: { readonly mint: () => string; readonly deadlineMs: number; readonly signal: AbortSignal | undefined },
  ): Call
  /** A daemon read outside the catalogue (health's companions), unstamped. */
  read(name: string, input: Record<string, unknown>, deadlineMs: number): Promise<unknown>
}

export const openTendApi = (options: {
  readonly socketPath: string
  readonly speaker: Speaker
  readonly now: () => number
  readonly startTimer: (ms: number, onDue: () => void) => () => void
  readonly fetch: UnixFetch
  /** Where the channel's transport faults are spoken; a projection whose
   *  stdout is a protocol keeps them on its stderr. */
  readonly report: Report | undefined
}): TendApi => {
  const { speaker } = options
  const fetch: UnixFetch =
    speaker.kind === "user"
      ? options.fetch
      : (input, init) =>
          options.fetch(input, {
            ...init,
            headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${speaker.token}` },
          })
  const client = createDaemonChannelClient({
    now: options.now,
    timers: {
      setTimeout: (callback, ms) => options.startTimer(ms, callback),
      clearTimeout: handle => { if (typeof handle === "function") handle() },
    },
    socketPath: options.socketPath,
    machineId: "local",
    fetch,
    ...(options.report === undefined ? {} : { report: options.report }),
  })
  return {
    socketPath: options.socketPath,
    fetch,
    catalogue: async (signal) => decodeCatalogue(await client.rpc("tools", {}, signal === undefined ? {} : { signal })),
    peek: async (signal) => decodeCatalogue(await client.rpc("tools", { peek: true }, signal === undefined ? {} : { signal })),
    call: (name, input, { mint, deadlineMs, signal }) => {
      const invocationId = kindOf(name) === "verb" ? mint() : undefined
      const stamped = invocationId === undefined ? input : { ...input, invocationId }
      return {
        invocationId,
        answer: client.rpc(name, stamped, { deadlineMs, ...(signal === undefined ? {} : { signal }) }),
      }
    },
    read: (name, input, deadlineMs) => client.rpc(name, input, { deadlineMs }),
  }
}

export const STATUS_READ_MS = 5_000

export type Refusal = { readonly sentence: string; readonly isUnreachable: boolean; readonly code: string | null }

/** What a failed call says, word for word, in every projection, with the
 *  code of a refusal that carries one. */
export const refusalOf = (error: unknown, socketPath: string): Refusal =>
  isMachineUnavailable(error, "local")
    ? { sentence: `no daemon at ${socketPath} — is Tend running?`, isUnreachable: true, code: null }
    : { sentence: messageOf(error), isUnreachable: false, code: refusalCodeOf(error) }

/** A refusal as one line: the sentence, then its code when it has one. */
export const refusalLine = (refusal: Refusal): string =>
  refusal.code === null ? refusal.sentence : `${refusal.sentence} (code: ${refusal.code})`

/** An answer's words: pretty for a person, one line for a pipe or a tool. */
export const answerText = (answer: unknown, pretty: boolean): string =>
  JSON.stringify(answer, null, pretty ? 2 : 0)

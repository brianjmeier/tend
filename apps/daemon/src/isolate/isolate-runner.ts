import type { Timers } from "../runtime/timers"
import { IsolateLineTooLong, linesOf } from "./isolate-lines"
import {
  ISOLATE_API_CALLS,
  ISOLATE_API_NAME,
  ISOLATE_API_NAMES,
  ISOLATE_MESSAGE_CHARACTERS,
  ISOLATE_SOURCE_BYTES,
  ISOLATE_TIMEOUT_MS,
  type IsolateAnswer,
  type IsolateApi,
  type IsolateRunInput,
} from "../../../../packages/tend/src/isolate"

export type IsolateProcess = {
  readonly stdin: { write(chunk: string): unknown; flush(): unknown }
  readonly stdout: ReadableStream<Uint8Array>
  readonly stderr: ReadableStream<Uint8Array>
  readonly exited: Promise<number>
  kill(signal: "SIGKILL"): void
}

export type IsolateSpawn = (command: readonly string[], options: { readonly env: Readonly<Record<string, string>>; readonly cwd: string }) => IsolateProcess

export const spawnIsolate: IsolateSpawn = (command, options) =>
  Bun.spawn([...command], { env: { ...options.env }, cwd: options.cwd, stdin: "pipe", stdout: "pipe", stderr: "pipe" })

export type IsolateRun = {
  readonly answer: Promise<IsolateAnswer>
  stop(): Promise<void>
}

export type IsolateRunner = { start(input: IsolateRunInput): IsolateRun }

const STDERR_CHARACTERS = 2_048

const refuseInput = (input: IsolateRunInput): void => {
  if (typeof input.source !== "string" || new TextEncoder().encode(input.source).byteLength > ISOLATE_SOURCE_BYTES) {
    throw new Error(`An isolate's source is a string of at most ${ISOLATE_SOURCE_BYTES / 1024} KiB.`)
  }
  if (!Number.isInteger(input.timeoutMs) || input.timeoutMs < 1 || input.timeoutMs > ISOLATE_TIMEOUT_MS) {
    throw new Error(`An isolate's timeoutMs is a whole number from 1 to ${ISOLATE_TIMEOUT_MS}.`)
  }
  const names = Object.keys(input.api)
  if (names.length > ISOLATE_API_NAMES) throw new Error(`An isolate's api holds at most ${ISOLATE_API_NAMES} calls.`)
  for (const name of names) {
    if (!ISOLATE_API_NAME.test(name)) throw new Error(`"${name}" is not a name an isolate's api can hold.`)
    if (typeof input.api[name] !== "function") throw new Error(`api.${name} is not a function.`)
  }
}

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

const handlerOf = (api: IsolateApi, name: string): IsolateApi[string] | undefined =>
  Object.hasOwn(api, name) ? api[name] : undefined

export const cpuSecondsOf = (timeoutMs: number): number => Math.ceil(timeoutMs / 1_000) + 1

export const ISOLATE_DATA_KIB = 1024 * 1024

const bounded = (command: readonly string[], timeoutMs: number): string[] =>
  ["/bin/sh", "-c", 'ulimit -d "$2" 2>/dev/null; ulimit -t "$1" && shift 2 && exec "$@"', "isolate", String(cpuSecondsOf(timeoutMs)), String(ISOLATE_DATA_KIB), ...command]

type ChildMessage =
  | { readonly t: "call"; readonly id: number; readonly name: string; readonly args: unknown[] }
  | { readonly t: "done"; readonly ok: true; readonly value: unknown }
  | { readonly t: "done"; readonly ok: false; readonly message: string }

const decodeMessage = (line: string): ChildMessage | undefined => {
  let parsed: unknown
  try { parsed = JSON.parse(line) } catch { return undefined }
  if (typeof parsed !== "object" || parsed === null) return undefined
  const message = parsed as Record<string, unknown>
  if (message.t === "call" && typeof message.id === "number" && typeof message.name === "string" && Array.isArray(message.args)) {
    return { t: "call", id: message.id, name: message.name, args: message.args }
  }
  if (message.t === "done" && message.ok === true && "value" in message) return { t: "done", ok: true, value: message.value }
  if (message.t === "done" && message.ok === false && typeof message.message === "string") return { t: "done", ok: false, message: message.message }
  return undefined
}

const readCapped = async (stream: ReadableStream<Uint8Array>, characters: number): Promise<string> => {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let kept = ""
  try {
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      if (kept.length < characters) kept = (kept + decoder.decode(read.value, { stream: true })).slice(0, characters)
    }
  } catch {
    return kept.trim()
  }
  return kept.trim()
}

/** Runs a source string in a child of this executable with an empty
 *  environment at `/`, in a realm holding only the language's intrinsics;
 *  `api` is its one way out. The child's CPU time is capped by the kernel,
 *  so a busy run ends even when the daemon is gone; where the kernel enforces
 *  a data limit (Linux), so is its memory. */
export const createIsolateRunner = (options: {
  readonly spawn: IsolateSpawn
  readonly command: readonly string[]
  readonly timers: Timers
}): IsolateRunner => ({
  start: (input) => {
    refuseInput(input)
    const child = options.spawn(bounded(options.command, input.timeoutMs), { env: {}, cwd: "/" })
    const decided = Promise.withResolvers<IsolateAnswer>()
    const ended = new AbortController()
    let settled = false
    const finish = (answer: IsolateAnswer): void => {
      if (settled) return
      settled = true
      options.timers.clearTimeout(timer)
      child.kill("SIGKILL")
      ended.abort(new Error(answer.kind === "returned" || answer.kind === "threw" ? "The run answered." : answer.reason))
      decided.resolve(answer)
    }
    const timer = options.timers.setTimeout(
      () => finish({ kind: "timed-out", reason: `The run passed its ${input.timeoutMs} ms and was stopped.` }),
      input.timeoutMs,
    )
    const send = (line: string): void => {
      try {
        child.stdin.write(`${line}\n`)
        child.stdin.flush()
      } catch {
        finish({ kind: "crashed", reason: "The run's channel closed before it answered." })
      }
    }
    const calls: Promise<void>[] = []
    const answerCall = async (id: number, name: string, args: unknown[]): Promise<void> => {
      let reply: string
      try {
        const handler = handlerOf(input.api, name)
        if (handler === undefined) throw new Error(`api.${name} is not a call this run holds.`)
        const value = await handler(args, { signal: ended.signal })
        reply = JSON.stringify({ id, ok: true, value: value === undefined ? null : value })
      } catch (error) {
        reply = JSON.stringify({ id, ok: false, message: messageOf(error) })
      }
      if (!settled) send(reply)
    }
    const heard = (line: string): void => {
      const message = decodeMessage(line)
      if (message === undefined) finish({ kind: "crashed", reason: "The run sent a message Tend cannot read." })
      else if (message.t === "call" && calls.length >= ISOLATE_API_CALLS) finish({ kind: "cut", reason: `The run made more than ${ISOLATE_API_CALLS} api calls and was cut.` })
      else if (message.t === "call") calls.push(Promise.race([answerCall(message.id, message.name, message.args), decided.promise.then(() => undefined)]))
      else if (message.ok) finish({ kind: "returned", value: message.value })
      else finish({ kind: "threw", message: message.message })
    }
    const stderr = readCapped(child.stderr, STDERR_CHARACTERS)
    const watch = async (): Promise<void> => {
      try {
        for await (const line of linesOf(child.stdout, ISOLATE_MESSAGE_CHARACTERS)) {
          if (!settled) heard(line)
        }
      } catch (error) {
        if (error instanceof IsolateLineTooLong) finish({ kind: "cut", reason: error.message })
        else finish({ kind: "crashed", reason: `Tend lost the run's output: ${messageOf(error)}` })
      }
      const code = await child.exited
      const said = await stderr
      finish({ kind: "crashed", reason: `The run stopped (exit ${code}) before it answered${said === "" ? "." : `: ${said}`}` })
    }
    send(JSON.stringify({ source: input.source, names: Object.keys(input.api) }))
    const watched = watch()
    const answer = (async () => {
      const decision = await decided.promise
      await watched
      await Promise.all(calls)
      return decision
    })()
    return {
      answer,
      stop: async () => {
        finish({ kind: "stopped", reason: "The run was stopped before it answered." })
        await answer
      },
    }
  },
})

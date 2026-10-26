import type { Clock } from "../../../../packages/protocol/src/clock"
import { speakably } from "../../../../packages/protocol/src/errors"
import { TEND_TOOL_DEFINITIONS, type TendToolName } from "../../../../packages/tend/src/catalogue"
import type { IsolateAnswer } from "../../../../packages/tend/src/isolate"
import {
  CODE_RUN_ANSWER_MAX_BYTES,
  CODE_RUN_TIMEOUT_MS,
  SAVED_CODE_ARGS_MAX_BYTES,
  utf8Bytes,
  type SavedCode,
  type SavedCodeArgs,
  type SavedCodeRun,
  type SavedCodeRunAnswer,
  type SavedCodeRunCall,
  type SavedCodeToolAnswer,
} from "../../../../packages/tend/src/saved-code"
import type { IsolateRunner } from "../isolate/isolate-runner"
import type { Report } from "../runtime/report"
import type { SavedCodeRunNote } from "./saved-code"

/** What a run reaches: the session's record, and its Tend tools through the
 *  door its own calls take. A session runs one program at a time. */
export type CodeRunDoor = {
  readonly session: string
  readonly record: (name: string) => Promise<SavedCode>
  readonly call: (tool: TendToolName, input: unknown, signal: AbortSignal) => Promise<unknown>
  readonly noteRun: (note: SavedCodeRunNote) => Promise<void>
}

export type CodeRun = (input: { readonly name: string; readonly args?: SavedCodeArgs }, door: CodeRunDoor, signal: AbortSignal | undefined) => Promise<SavedCodeRunAnswer>

const RUNNABLE: ReadonlySet<string> = new Set(
  TEND_TOOL_DEFINITIONS.flatMap((definition) => "agent" in definition && definition.name !== "code.run" ? [definition.name] : []),
)

const MCP_PREFIX = "mcp__tend__"

const toolNameOf = (name: unknown): TendToolName | undefined => {
  const plain = typeof name === "string" && name.startsWith(MCP_PREFIX) ? name.slice(MCP_PREFIX.length) : name
  const dotted = typeof plain === "string" ? plain.replaceAll("_", ".") : ""
  return RUNNABLE.has(dotted) ? dotted as TendToolName : undefined
}

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

const NOT_A_TEND_TOOL = "(not a Tend tool)"

const refusal = (text: string): SavedCodeToolAnswer => ({ result: null, isError: true, text })

const sourceOf = (program: string, args: SavedCodeArgs): string => `const call = api.tool;
const tool = (name, input) => call(String(name), input === undefined ? {} : input);
const tools = new Proxy(Object.create(null), { get: (_target, name) => typeof name === "string" && name !== "then" ? (input) => tool(name, input) : undefined });
const program = ((api) => (
${program}
))(undefined);
if (typeof program !== "function") throw new Error("A saved program is a function: async (tools, args) => { … }.");
return await program(tools, ${JSON.stringify(args)});`

const answerOf = (name: string, answer: IsolateAnswer): unknown => {
  if (answer.kind === "returned") return answer.value
  if (answer.kind === "threw") return speakably(`The saved program "${name}" threw: ${answer.message}`)
  return speakably(`The saved program "${name}" was stopped: ${answer.reason}`)
}

type Settled = { readonly ok: true; readonly answer: SavedCodeRunAnswer } | { readonly ok: false; readonly error: unknown }

/** Runs a session's saved program in the isolate. Its one binding, `tools`,
 *  reaches the session's Tend tools through `door.call`; every answer and
 *  every refusal comes back as a `SavedCodeToolAnswer`, so the program goes on. */
export const createCodeRun = (options: { readonly isolate: IsolateRunner; readonly clock: Clock; readonly report: Report }): CodeRun => {
  const runningFor = new Set<string>()
  const runOnce: CodeRun = async (input, door, signal) => {
    const args = input.args ?? {}
    if (utf8Bytes(JSON.stringify(args)) > SAVED_CODE_ARGS_MAX_BYTES) speakably(`A saved program's args are at most ${SAVED_CODE_ARGS_MAX_BYTES} bytes of JSON.`)
    const record = await door.record(input.name)
    if (record.kind !== "program") speakably(`"${record.name}" is a ${record.kind}; only a program runs.`)
    const log: SavedCodeRunCall[] = []
    const answerCall = async (name: unknown, toolInput: unknown, callSignal: AbortSignal): Promise<SavedCodeToolAnswer> => {
      const tool = toolNameOf(name)
      if (tool === undefined) return refusal(`"${String(name).slice(0, 80)}" is not a Tend tool a saved program can call; it reaches Tend's tools only.`)
      try {
        const answered = await door.call(tool, toolInput, callSignal)
        const result = answered === undefined ? {} : answered
        return { result, isError: false, text: JSON.stringify(result) }
      } catch (error) {
        return refusal(messageOf(error))
      }
    }
    const startedAt = options.clock.now()
    const isolated = options.isolate.start({
      source: sourceOf(record.source, args),
      timeoutMs: CODE_RUN_TIMEOUT_MS,
      api: {
        tool: async ([name, toolInput], call) => {
          const answer = await answerCall(name, toolInput, call.signal)
          log.push({ tool: toolNameOf(name) ?? NOT_A_TEND_TOOL, isError: answer.isError })
          return answer
        },
      },
    })
    let stopping: Promise<void> = Promise.resolve()
    const stop = () => { stopping = isolated.stop() }
    signal?.addEventListener("abort", stop, { once: true })
    if (signal?.aborted === true) stop()
    const at = new Date(startedAt).toISOString()
    const msSince = () => options.clock.now() - startedAt
    const settle = async (): Promise<Settled> => {
      try {
        const answer = await isolated.answer
        await stopping
        const answered = { result: answerOf(record.name, answer), log, ms: msSince() }
        if (utf8Bytes(JSON.stringify(answered)) > CODE_RUN_ANSWER_MAX_BYTES) speakably(`The saved program "${record.name}" answered more than ${CODE_RUN_ANSWER_MAX_BYTES / 1024} KiB with its log; return less.`)
        return { ok: true, answer: answered }
      } catch (error) {
        return { ok: false, error }
      } finally {
        signal?.removeEventListener("abort", stop)
      }
    }
    const settled = await settle()
    const run: SavedCodeRun = settled.ok ? { at, ms: settled.answer.ms, ok: true } : { at, ms: msSince(), ok: false, error: messageOf(settled.error) }
    const { name, revision, savedAt, sha256 } = record
    await door.noteRun({ name, revision, savedAt, sha256, run }).catch((error: unknown) => options.report(`[tend] the run of saved program "${name}" was not noted on its ledger:`, error))
    if (!settled.ok) throw settled.error
    return settled.answer
  }
  return async (input, door, signal) => {
    if (runningFor.has(door.session)) speakably("Your session is already running a saved program; run the next when it answers.")
    runningFor.add(door.session)
    try {
      return await runOnce(input, door, signal)
    } finally {
      runningFor.delete(door.session)
    }
  }
}

import { isRecord, type GateAnswer, type Json, type ProgramCall } from "../../../protocol/src/index"
import type { Output } from "../../../world/src/index"
import { readOwnCall, type CallTable, type HookCall, type HookSaid, type OwnCall } from "../index"

export const SHELL = "shell"

export const PATCH = "apply_patch"

export const GATE_SAYS = "Tend's gate"

export const CALLS: CallTable = [
  [SHELL, { kind: "shell", field: "command" }],
  [PATCH, { kind: "call", call: "edit", field: "path", absent: null }],
]

export const ownCall = (tool: string, input: Json): OwnCall => readOwnCall(CALLS, tool, input)

export type Question = { readonly tool: string; readonly input: Json; readonly cwd: string }

export const question = (asked: Question): string => JSON.stringify(asked)

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export const hookCall = (stdin: string): HookCall => {
  const read = parsed(stdin)
  if (!isRecord(read)) return { kind: "unread", why: "Tend's Codex adapter sent no JSON object" }
  const { tool, input, cwd } = read
  if (typeof tool !== "string" || tool === "") return { kind: "unread", why: "Tend's Codex adapter named no tool" }
  if (!isRecord(input)) return { kind: "unread", why: `Tend's Codex adapter sent no input object for ${tool}` }
  if (typeof cwd !== "string" || !cwd.startsWith("/")) return { kind: "unread", why: `Tend's Codex adapter named no folder ${tool} runs in` }
  const own = ownCall(tool, input as Json)
  const call: ProgramCall = own.kind === "command"
    ? { tool, input: input as Json, call: "command", subject: own.line, cwd }
    : { tool, input: input as Json, call: own.call, subject: own.subject, cwd }
  return { kind: "call", call }
}

const BLOCKS = 2

const decision = (said: object): string => `${JSON.stringify(said)}\n`

export const hookAnswer = (answer: GateAnswer): HookSaid =>
  answer.kind === "allow"
    ? { code: 0, stdout: decision({ decision: "accept" }), stderr: "" }
    : { code: 0, stdout: decision({ decision: "decline", reason: `${GATE_SAYS} refused it: ${answer.reason}` }), stderr: "" }

export const hookBlocked = (why: string): HookSaid => {
  const reason = `${GATE_SAYS} could not judge it, so it was declined: ${why}`
  return { code: BLOCKS, stdout: decision({ decision: "decline", reason }), stderr: `${reason}\n` }
}

export const accepted = (said: Output): boolean => {
  if (said.exit.kind !== "code" || said.exit.code !== 0) return false
  const read = parsed(new TextDecoder().decode(said.stdout))
  return isRecord(read) && read.decision === "accept"
}

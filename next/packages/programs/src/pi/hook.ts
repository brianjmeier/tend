import { isRecord, type GateAnswer, type Json, type ProgramCall } from "../../../protocol/src/index"
import { readOwnCall, type CallTable, type OwnCall } from "../index"
import type { HookCall, HookSaid } from "../claude-code/hook"
import { GATE_SAYS } from "./translate"

export const CALLS: CallTable = [
  ["bash", { kind: "shell", field: "command" }],
  ["edit", { kind: "call", call: "edit", field: "path", absent: null }],
  ["write", { kind: "call", call: "edit", field: "path", absent: null }],
  ["read", { kind: "call", call: "read", field: "path", absent: null }],
  ["grep", { kind: "call", call: "read", field: "path", absent: "." }],
  ["find", { kind: "call", call: "read", field: "path", absent: "." }],
  ["ls", { kind: "call", call: "read", field: "path", absent: "." }],
]

export const ownCall = (tool: string, input: Json): OwnCall => readOwnCall(CALLS, tool, input)

const parsed = (stdin: string): unknown => {
  try {
    return JSON.parse(stdin)
  } catch {
    return null
  }
}

export const hookCall = (stdin: string): HookCall => {
  const read = parsed(stdin)
  if (!isRecord(read)) return { kind: "unread", why: "Tend's Pi add-on sent no JSON object" }
  const { tool, input, cwd } = read
  if (typeof tool !== "string" || tool === "") return { kind: "unread", why: "Tend's Pi add-on named no tool" }
  if (!isRecord(input)) return { kind: "unread", why: `Tend's Pi add-on sent no input object for ${tool}` }
  if (typeof cwd !== "string" || !cwd.startsWith("/")) return { kind: "unread", why: `Tend's Pi add-on named no folder ${tool} runs in` }
  const own = ownCall(tool, input as Json)
  const call: ProgramCall = own.kind === "command"
    ? { tool, input: input as Json, call: "command", subject: own.line, cwd }
    : { tool, input: input as Json, call: own.call, subject: own.subject, cwd }
  return { kind: "call", call }
}

const BLOCKS = 2

const block = (code: number, reason: string): HookSaid => ({ code, stdout: `${JSON.stringify({ block: true, reason })}\n`, stderr: "" })

export const hookAnswer = (answer: GateAnswer): HookSaid =>
  answer.kind === "allow" ? { code: 0, stdout: "", stderr: "" } : block(0, `${GATE_SAYS}: ${answer.reason}`)

export const hookBlocked = (why: string): HookSaid => block(BLOCKS, `${GATE_SAYS} could not judge this call, so it was blocked: ${why}`)

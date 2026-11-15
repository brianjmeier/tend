import { isRecord, type GateAnswer, type Json, type ProgramCall } from "../../../protocol/src/index"
import { readOwnCall, type CallTable, type OwnCall } from "../index"

export const CALLS: CallTable = [
  ["Bash", { kind: "shell", field: "command" }],
  ["Edit", { kind: "call", call: "edit", field: "file_path", absent: null }],
  ["Write", { kind: "call", call: "edit", field: "file_path", absent: null }],
  ["MultiEdit", { kind: "call", call: "edit", field: "file_path", absent: null }],
  ["NotebookEdit", { kind: "call", call: "edit", field: "notebook_path", absent: null }],
  ["Read", { kind: "call", call: "read", field: "file_path", absent: null }],
  ["Grep", { kind: "call", call: "read", field: "path", absent: "." }],
  ["Glob", { kind: "call", call: "read", field: "path", absent: "." }],
  ["LS", { kind: "call", call: "read", field: "path", absent: "." }],
  ["WebFetch", { kind: "call", call: "web", field: "url", absent: null }],
  ["WebSearch", { kind: "call", call: "web", field: "query", absent: null }],
]

export const ownCall = (tool: string, input: Json): OwnCall => readOwnCall(CALLS, tool, input)

export type HookSaid = { readonly code: number; readonly stdout: string; readonly stderr: string }

export type HookCall = { readonly kind: "call"; readonly call: ProgramCall } | { readonly kind: "unread"; readonly why: string }

const parsed = (stdin: string): unknown => {
  try {
    return JSON.parse(stdin)
  } catch {
    return null
  }
}

export const hookCall = (stdin: string): HookCall => {
  const read = parsed(stdin)
  if (!isRecord(read)) return { kind: "unread", why: "Claude Code's hook input is not a JSON object" }
  if (read.hook_event_name !== "PreToolUse") return { kind: "unread", why: "Claude Code's hook input is not a PreToolUse call" }
  const { tool_name: tool, tool_input: input, cwd } = read
  if (typeof tool !== "string" || tool === "") return { kind: "unread", why: "Claude Code's hook input names no tool" }
  if (!isRecord(input)) return { kind: "unread", why: `Claude Code's hook input for ${tool} carries no input object` }
  if (typeof cwd !== "string" || !cwd.startsWith("/")) return { kind: "unread", why: `Claude Code's hook input for ${tool} names no folder it runs in` }
  const own = ownCall(tool, input as Json)
  const call: ProgramCall = own.kind === "command"
    ? { tool, input: input as Json, call: "command", subject: own.line, cwd }
    : { tool, input: input as Json, call: own.call, subject: own.subject, cwd }
  return { kind: "call", call }
}

const ALLOWED: HookSaid = { code: 0, stdout: "", stderr: "" }

const BLOCKS = 2

export const hookAnswer = (answer: GateAnswer): HookSaid => {
  if (answer.kind === "allow") return ALLOWED
  const decision = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `Tend's gate refused this call: ${answer.reason}` } }
  return { code: 0, stdout: `${JSON.stringify(decision)}\n`, stderr: "" }
}

export const hookBlocked = (why: string): HookSaid => ({ code: BLOCKS, stdout: "", stderr: `Tend could not judge this call, so it was blocked: ${why}\n` })

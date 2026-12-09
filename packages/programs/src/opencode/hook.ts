import { isRecord, type GateAnswer, type Json, type ProgramCall, type ToolKind } from "../../../protocol/src/index"
import type { Output } from "../../../world/src/index"
import { parsed } from "../fields"
import type { CallKind, HookCall, HookSaid, OwnCall } from "../index"

export const GATE_SAYS = "Tend's gate"

export type Reading = { readonly call: CallKind | "command"; readonly fields: readonly string[]; readonly does: ToolKind; readonly shows: readonly string[] }

export const CALLS: Readonly<Record<string, Reading>> = {
  execute: { call: "command", fields: ["command", "cmd"], does: "shell", shows: ["command", "cmd"] },
  edit: { call: "edit", fields: ["filePath", "filepath", "path"], does: "edit", shows: ["filePath", "filepath", "path"] },
  read: { call: "read", fields: ["filePath", "filepath", "path"], does: "read", shows: ["filePath", "filepath", "path"] },
  search: { call: "read", fields: ["path"], does: "search", shows: ["pattern", "query", "path"] },
  fetch: { call: "web", fields: ["url"], does: "web", shows: ["url", "query"] },
}

const fieldOf = (input: Json, field: string): string | null => {
  if (!isRecord(input)) return null
  const value = (input as { readonly [key: string]: Json })[field]
  return typeof value === "string" ? value : null
}

export const ownCall = (kind: string, input: Json): OwnCall => {
  const reading = Object.hasOwn(CALLS, kind) ? CALLS[kind]! : null
  const named = reading === null ? null : (reading.fields.map((field) => fieldOf(input, field)).find((value) => value !== null) ?? null)
  if (reading === null || named === null) return { kind: "tool", call: "other", subject: `${kind} ${JSON.stringify(input)}` }
  if (reading.call === "command") return { kind: "command", line: named }
  return { kind: "tool", call: reading.call, subject: named }
}

export type Question = { readonly tool: string; readonly kind: string; readonly input: Json; readonly cwd: string }

export const question = (asked: Question): string => JSON.stringify(asked)

export const hookCall = (stdin: string): HookCall => {
  const read = parsed(stdin)
  if (read === null) return { kind: "unread", why: "Tend's OpenCode adapter sent no JSON object" }
  const { tool, kind, input, cwd } = read
  if (typeof tool !== "string" || tool === "") return { kind: "unread", why: "Tend's OpenCode adapter named no tool" }
  if (typeof kind !== "string") return { kind: "unread", why: `Tend's OpenCode adapter named no kind of call for ${tool}` }
  if (!isRecord(input)) return { kind: "unread", why: `Tend's OpenCode adapter sent no input object for ${tool}` }
  if (typeof cwd !== "string" || !cwd.startsWith("/")) return { kind: "unread", why: `Tend's OpenCode adapter named no folder ${tool} runs in` }
  const own = ownCall(kind, input as Json)
  const call: ProgramCall = own.kind === "command"
    ? { tool, input: input as Json, call: "command", subject: own.line, cwd }
    : { tool, input: input as Json, call: own.call, subject: own.call === "other" ? `${tool} ${JSON.stringify(input)}` : own.subject, cwd }
  return { kind: "call", call }
}

const BLOCKS = 2

const decision = (said: object): string => `${JSON.stringify(said)}\n`

export const hookAnswer = (answer: GateAnswer): HookSaid =>
  answer.kind === "allow"
    ? { code: 0, stdout: decision({ decision: "allow" }), stderr: "" }
    : { code: 0, stdout: decision({ decision: "reject", reason: `${GATE_SAYS} refused it: ${answer.reason}` }), stderr: "" }

export const hookBlocked = (why: string): HookSaid => {
  const reason = `${GATE_SAYS} could not judge it, so it was declined: ${why}`
  return { code: BLOCKS, stdout: decision({ decision: "reject", reason }), stderr: `${reason}\n` }
}

export const allowed = (said: Output): boolean => {
  if (said.exit.kind !== "code" || said.exit.code !== 0) return false
  const read = parsed(new TextDecoder().decode(said.stdout))
  return read !== null && read.decision === "allow"
}

import { isRecord, type GateAnswer, type Json, type ProgramCall, type ToolKind } from "../../../protocol/src/index"
import type { Output } from "../../../world/src/index"
import { fieldsOf, parsed, textOf, type Fields } from "../fields"
import { GATED_AS, type HookCall, type HookSaid, type OwnCall } from "../index"

export const GATE_SAYS = "Tend's gate"

export type Reading = { readonly does: ToolKind; readonly gated: readonly string[]; readonly shows: readonly string[] }

const COMMAND = ["CommandLine", "commandLine", "command_line", "command", "cmd"]

const FILE = ["Path", "path", "TargetFile", "AbsolutePath", "filePath", "filepath"]

const SEARCH = ["SearchPath", "DirectoryPath", "Path", "path"]

const WEB = ["url", "Url", "query", "Query"]

export const TOOL_CALLS: Readonly<Record<string, Reading>> = {
  run_command: { does: "shell", gated: COMMAND, shows: COMMAND },
  read_file: { does: "read", gated: FILE, shows: FILE },
  write_file: { does: "write", gated: FILE, shows: FILE },
  edit_file: { does: "edit", gated: FILE, shows: FILE },
  search_web: { does: "web", gated: WEB, shows: WEB },
  read_url_content: { does: "web", gated: WEB, shows: WEB },
  grep_search: { does: "search", gated: SEARCH, shows: ["Query", "pattern", "query", ...SEARCH] },
  find_by_name: { does: "search", gated: SEARCH, shows: ["Pattern", "pattern", ...SEARCH] },
  list_dir: { does: "read", gated: ["DirectoryPath", ...FILE], shows: ["DirectoryPath", ...FILE] },
}

export const KIND_CALLS: Readonly<Record<string, Reading>> = {
  execute: { does: "shell", gated: COMMAND, shows: COMMAND },
  edit: { does: "edit", gated: FILE, shows: FILE },
  delete: { does: "edit", gated: FILE, shows: FILE },
  move: { does: "edit", gated: FILE, shows: FILE },
  read: { does: "read", gated: FILE, shows: FILE },
  search: { does: "search", gated: SEARCH, shows: ["pattern", "query", "Query", "Pattern", ...SEARCH] },
  fetch: { does: "web", gated: WEB, shows: WEB },
}

const fieldOf = (input: Json, field: string): string | null => {
  if (!isRecord(input)) return null
  const value = (input as { readonly [key: string]: Json })[field]
  return typeof value === "string" && value !== "" ? value : null
}

const firstField = (input: Json, fields: readonly string[]): string | null =>
  fields.map((field) => fieldOf(input, field)).find((value) => value !== null) ?? null

const readingFor = (name: string, kind: string): Reading | null => {
  if (Object.hasOwn(TOOL_CALLS, name)) return TOOL_CALLS[name]!
  if (Object.hasOwn(KIND_CALLS, kind)) return KIND_CALLS[kind]!
  return null
}

const isMcpTool = (name: string): boolean => name === "call_mcp_tool" || name.startsWith("mcp_") || name.startsWith("mcp__")

export const tendToolOf = (server: string, name: string | null, title: string | null, input: Fields): string | null => {
  const eagerPrefix = `mcp_${server}_`
  if (name !== null && name.startsWith(eagerPrefix)) {
    const tool = name.slice(eagerPrefix.length)
    return tool === "" ? null : tool
  }
  const doublePrefix = `mcp__${server}__`
  if (name !== null && name.startsWith(doublePrefix)) {
    const tool = name.slice(doublePrefix.length)
    return tool === "" ? null : tool
  }
  if (name === "call_mcp_tool" && textOf(input.ServerName) === server) {
    return textOf(input.ToolName)
  }
  if (name === null && title !== null) {
    const runMatch = /^Run\s+mcp_([A-Za-z0-9_-]+)\??$/.exec(title.trim())
    if (runMatch !== null && `mcp_${runMatch[1]}`.startsWith(eagerPrefix)) {
      const tool = `mcp_${runMatch[1]}`.slice(eagerPrefix.length)
      return tool === "" ? null : tool
    }
    if (textOf(input.ServerName) === server && /^MCP Tool\s+/.test(title.trim())) {
      return textOf(input.ToolName)
    }
  }
  return null
}

export const isOwnTendTool = (server: string, name: string | null, kind: string | null, input: Fields): boolean => {
  if (name === null || (kind !== null && kind !== "other")) return false
  if (input.ServerName !== undefined && input.ServerName !== server) return false
  const tool = tendToolOf(server, name, null, input)
  return tool !== null && tool.trim() !== ""
}

const mcpSubject = (tool: string, input: Json): string => {
  if (tool === "call_mcp_tool" && isRecord(input)) {
    const fields = fieldsOf(input)
    const server = textOf(fields.ServerName)
    const named = textOf(fields.ToolName)
    if (server !== null && named !== null) return `${server}/${named} ${JSON.stringify(fields.Arguments ?? {})}`
  }
  return `${tool} ${JSON.stringify(input)}`
}

export const ownCall = (tool: string, input: Json, kind = "other"): OwnCall => {
  if (isMcpTool(tool)) return { kind: "tool", call: "mcp", subject: mcpSubject(tool, input) }
  const reading = readingFor(tool, kind)
  if (reading === null) return { kind: "tool", call: "other", subject: `${tool} ${JSON.stringify(input)}` }
  const named = firstField(input, reading.gated)
  if (named === null) return { kind: "tool", call: "other", subject: `${tool} ${JSON.stringify(input)}` }
  const gated = GATED_AS[reading.does]
  if (gated === "command") return { kind: "command", line: named }
  return { kind: "tool", call: gated, subject: named }
}

export type Question = { readonly tool: string; readonly kind: string; readonly input: Json; readonly cwd: string }

export const question = (asked: Question): string => JSON.stringify(asked)

export const hookCall = (stdin: string): HookCall => {
  const read = parsed(stdin)
  if (read === null) return { kind: "unread", why: "Tend's Antigravity adapter sent no JSON object" }
  const { tool, kind, input, cwd } = read
  if (typeof tool !== "string" || tool === "") return { kind: "unread", why: "Tend's Antigravity adapter named no tool" }
  if (typeof kind !== "string") return { kind: "unread", why: `Tend's Antigravity adapter named no kind of call for ${tool}` }
  if (!isRecord(input)) return { kind: "unread", why: `Tend's Antigravity adapter sent no input object for ${tool}` }
  if (typeof cwd !== "string" || !cwd.startsWith("/")) return { kind: "unread", why: `Tend's Antigravity adapter named no folder ${tool} runs in` }
  const own = ownCall(tool, input as Json, kind)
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

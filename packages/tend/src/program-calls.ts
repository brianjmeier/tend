import type { GatedCallKind } from "./permissions"

/** One program tool call as the permission gate reads it. */
export type ProgramCall = { readonly kind: GatedCallKind; readonly tool: string; readonly subject: string }

type Reading = { readonly kind: GatedCallKind; readonly field: string; readonly fallback: string | null }

const whole = (tool: string, input: unknown): string => `${tool} ${JSON.stringify(input ?? {})}`

const fieldOf = (input: unknown, field: string): unknown =>
  typeof input === "object" && input !== null && Object.hasOwn(input, field) ? (input as Record<string, unknown>)[field] : undefined

const callOf = (tool: string, input: unknown, reading: Reading): ProgramCall => {
  const value = fieldOf(input, reading.field)
  if (value === undefined && reading.fallback !== null) return { kind: reading.kind, tool, subject: reading.fallback }
  return { kind: reading.kind, tool, subject: typeof value === "string" ? value : whole(tool, input) }
}

const CLAUDE_CODE: Readonly<Record<string, Reading>> = {
  Bash: { kind: "shell", field: "command", fallback: null },
  Edit: { kind: "edit", field: "file_path", fallback: null },
  Write: { kind: "edit", field: "file_path", fallback: null },
  MultiEdit: { kind: "edit", field: "file_path", fallback: null },
  NotebookEdit: { kind: "edit", field: "notebook_path", fallback: null },
  Read: { kind: "read", field: "file_path", fallback: null },
  Grep: { kind: "read", field: "path", fallback: "." },
  Glob: { kind: "read", field: "path", fallback: "." },
  LS: { kind: "read", field: "path", fallback: "." },
  WebFetch: { kind: "web", field: "url", fallback: null },
  WebSearch: { kind: "web", field: "query", fallback: null },
}

const claudeCodeCallOf = (tool: string, input: unknown): ProgramCall => {
  if (tool.startsWith("mcp__")) return { kind: "mcp", tool, subject: whole(tool, input) }
  const reading = CLAUDE_CODE[tool]
  return reading === undefined ? { kind: "other", tool, subject: whole(tool, input) } : callOf(tool, input, reading)
}

const PI: Readonly<Record<string, Reading>> = {
  bash: { kind: "shell", field: "command", fallback: null },
  edit: { kind: "edit", field: "path", fallback: null },
  write: { kind: "edit", field: "path", fallback: null },
  read: { kind: "read", field: "path", fallback: null },
  grep: { kind: "read", field: "path", fallback: "." },
  find: { kind: "read", field: "path", fallback: "." },
  ls: { kind: "read", field: "path", fallback: "." },
}

const piCallOf = (tool: string, input: unknown): ProgramCall => {
  if (tool.startsWith("mcp__")) return { kind: "mcp", tool, subject: whole(tool, input) }
  const reading = PI[tool]
  return reading === undefined ? { kind: "other", tool, subject: whole(tool, input) } : callOf(tool, input, reading)
}

const READERS: Readonly<Record<string, (tool: string, input: unknown) => ProgramCall>> = {
  "claude-code": claudeCodeCallOf,
  pi: piCallOf,
}

/** What the gate judges for a tool call a program is about to make. */
export const programCallOf = (door: string, tool: string, input: unknown): ProgramCall => {
  const reader = READERS[door]
  if (reader === undefined) throw new Error(`Tend cannot read the calls of "${door}".`)
  return reader(tool, input)
}

/** What the gate judges when a session's program calls one of Tend's own
 *  tools, or null for a program whose calls of them no checker reads. */
export const tendToolCallOf = (door: string, name: string, input: unknown): ProgramCall | null => {
  const reader = Object.hasOwn(READERS, door) ? READERS[door] : undefined
  return reader === undefined ? null : reader(`mcp__tend__${name.replaceAll(".", "_")}`, input)
}

const SHELL_TOOLS: Readonly<Record<string, string>> = { "claude-code": "Bash", pi: "bash" }

const BARE_WORD = /^[A-Za-z0-9_@%+=:,./-]+$/

const shellWordOf = (word: string): string => BARE_WORD.test(word) ? word : `'${word.replaceAll("'", `'"'"'`)}'`

/** A command run on a session's behalf, read as its program's own shell call, or why it cannot be. */
export type CommandReading =
  | { readonly kind: "read"; readonly call: ProgramCall }
  | { readonly kind: "unread"; readonly reason: string }

/** What the gate judges for a command run on a session's behalf: its program's own shell call. */
export const programCommandOf = (door: string, argv: readonly string[]): CommandReading => {
  const tool = Object.hasOwn(SHELL_TOOLS, door) ? SHELL_TOOLS[door] : undefined
  return tool === undefined
    ? { kind: "unread", reason: `Tend cannot read the shell calls of "${door}", so it cannot judge a command run for it.` }
    : { kind: "read", call: programCallOf(door, tool, { command: argv.map(shellWordOf).join(" ") }) }
}

/** A program's own approval ask the gate can answer: the calls it would
 *  allow, and the option values that allow or refuse them. */
export type GatedAsk = { readonly calls: readonly ProgramCall[]; readonly allow: string; readonly refuse: string }

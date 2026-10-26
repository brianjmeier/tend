import { describe, expect, test } from "bun:test"

import { programCallOf, programCommandOf } from "./program-calls"

describe("a Claude Code tool call, as the gate reads it", () => {
  const of = (tool: string, input: unknown) => programCallOf("claude-code", tool, input)

  test("a shell command is judged by its command line", () => {
    expect(of("Bash", { command: "git push origin main", description: "push" })).toEqual({ kind: "shell", tool: "Bash", subject: "git push origin main" })
  })

  test("an edit by the file it writes, a read by the path it reads", () => {
    expect(of("Edit", { file_path: "/w/a.ts", old_string: "a", new_string: "b" })).toEqual({ kind: "edit", tool: "Edit", subject: "/w/a.ts" })
    expect(of("Write", { file_path: "/w/b.ts", content: "x" })).toMatchObject({ kind: "edit", subject: "/w/b.ts" })
    expect(of("MultiEdit", { file_path: "/w/c.ts", edits: [] })).toMatchObject({ kind: "edit", subject: "/w/c.ts" })
    expect(of("NotebookEdit", { notebook_path: "/w/n.ipynb" })).toMatchObject({ kind: "edit", subject: "/w/n.ipynb" })
    expect(of("Read", { file_path: "/w/a.ts" })).toEqual({ kind: "read", tool: "Read", subject: "/w/a.ts" })
    expect(of("Grep", { pattern: "x", path: "/w/src" })).toMatchObject({ kind: "read", subject: "/w/src" })
    expect(of("Grep", { pattern: "x" })).toMatchObject({ kind: "read", subject: "." })
    expect(of("Glob", { pattern: "**/*.ts" })).toMatchObject({ kind: "read", subject: "." })
  })

  test("the web by its address or query, an MCP tool by its name and input, anything else by its name and input", () => {
    expect(of("WebFetch", { url: "https://example.com", prompt: "read" })).toEqual({ kind: "web", tool: "WebFetch", subject: "https://example.com" })
    expect(of("WebSearch", { query: "bun 1.4" })).toMatchObject({ kind: "web", subject: "bun 1.4" })
    expect(of("mcp__tend__sessions_send", { id: "x" })).toEqual({ kind: "mcp", tool: "mcp__tend__sessions_send", subject: 'mcp__tend__sessions_send {"id":"x"}' })
    expect(of("Task", { description: "explore" })).toEqual({ kind: "other", tool: "Task", subject: 'Task {"description":"explore"}' })
  })

  test("a field that is not text never becomes the subject: the call is judged by its name and input instead", () => {
    expect(of("Bash", { command: 7 })).toEqual({ kind: "shell", tool: "Bash", subject: 'Bash {"command":7}' })
  })
})

describe("a Pi tool call, as the gate reads it", () => {
  const of = (tool: string, input: unknown) => programCallOf("pi", tool, input)

  test("bash by its command, edit and write by their file, read, grep, find and ls by their path, anything else by its name and input", () => {
    expect(of("bash", { command: "bun test" })).toEqual({ kind: "shell", tool: "bash", subject: "bun test" })
    expect(of("edit", { path: "/w/a.ts", oldText: "a", newText: "b" })).toEqual({ kind: "edit", tool: "edit", subject: "/w/a.ts" })
    expect(of("write", { path: "/w/b.ts", content: "x" })).toMatchObject({ kind: "edit", subject: "/w/b.ts" })
    expect(of("read", { path: "/w/a.ts" })).toMatchObject({ kind: "read", subject: "/w/a.ts" })
    expect(of("grep", { pattern: "x" })).toMatchObject({ kind: "read", subject: "." })
    expect(of("mcp__tend__sessions_ask", { question: "q" })).toEqual({ kind: "mcp", tool: "mcp__tend__sessions_ask", subject: 'mcp__tend__sessions_ask {"question":"q"}' })
    expect(of("subagent", { task: "x" })).toEqual({ kind: "other", tool: "subagent", subject: 'subagent {"task":"x"}' })
  })
})

test("a door Tend has no reading for refuses", () => {
  expect(() => programCallOf("cursor", "Run", {})).toThrow('Tend cannot read the calls of "cursor".')
})

test("a command for a door with no shell reading answers why it cannot be judged, without throwing", () => {
  expect(programCommandOf("codex", ["ls"])).toEqual({ kind: "unread", reason: 'Tend cannot read the shell calls of "codex", so it cannot judge a command run for it.' })
})

test("a command run for a session is that program's own shell call, its words quoted only where a shell needs them", () => {
  expect(programCommandOf("pi", ["gh", "pr", "list", "--search", "is:open author:@me"])).toEqual({ kind: "read", call: { kind: "shell", tool: "bash", subject: "gh pr list --search 'is:open author:@me'" } })
  expect(programCommandOf("claude-code", ["sh", "-c", "timeout 25 gh pr list"])).toEqual({ kind: "read", call: { kind: "shell", tool: "Bash", subject: "sh -c 'timeout 25 gh pr list'" } })
  expect(programCommandOf("pi", ["echo", "it's", ""])).toMatchObject({ call: { subject: `echo 'it'"'"'s' ''` } })
})

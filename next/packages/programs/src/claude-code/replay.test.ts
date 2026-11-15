import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { FileError } from "../../../world/src/index"
import { realWorld } from "../../../world/src/real"
import { readRustRecording } from "../../fixtures/rust-recording"
import { checkTranslation } from "../contract"
import type { ProgramEvent } from "../index"
import { difference, replay, type Difference, type Scenario } from "../record"
import { CLAUDE_CODE, claudeCode } from "./index"
import { tendTool } from "./translate"

const RECORDED = resolve(import.meta.dir, "../../fixtures/claude-code")

const NOT_COPIED = "not in fixtures/claude-code: its init line carries the person's own Claude Code setup (their MCP servers, skills and plugins), so it waits on a clean recording"

type Listed = {
  readonly differences: readonly Difference[]
  readonly reads: (expected: readonly ProgramEvent[]) => readonly ProgramEvent[]
}

const same: Listed = { differences: [], reads: (expected) => expected }

const SUBAGENT_LINE = "Agent {\"description\":\"Reply with pong\",\"prompt\":\"Reply with the single word: pong. Do not use any tools.\",\"subagent_type\":\"general-purpose\",\"run_in_background\":false}"

const LISTED: Readonly<Record<string, Listed>> = {
  "approval-allow": same,
  "approval-deny": same,
  "fork": same,
  "resume": same,
  "steer": same,
  "stop-mid-turn": same,
  "tools-changed": {
    differences: [difference(CLAUDE_CODE, "tools-changed", "a call of Tend's tool names the bare tool, `first`, where the recording names `mcp__tend_d1299cda6a5f3fe7__first`", "next/'s adapter names Tend's tools by the tool alone, as Tend's catalogue does; the Rust adapter kept Claude Code's whole name")],
    reads: (expected) => expected.map((event) => (event.kind === "item-opened" && event.what.kind === "tool" ? { ...event, what: { kind: "tool", tool: tendTool(event.what.tool) ?? event.what.tool } } : event)),
  },
  "subagent": {
    differences: [difference(CLAUDE_CODE, "subagent", "Claude Code's `Agent` call opens a command item with the call's whole input, not an agent item named by its description", "next/'s adapter reads no agent of Claude Code's yet; it needs the Rust adapter's agent tools (`Task`, `Agent`), the name from `description` or `subagent_type`, and the item left open until the agent's report (`tool_use_result.agentId`)")],
    reads: (expected) => expected.map((event) => (event.kind === "item-opened" && event.what.kind === "agent" ? { ...event, what: { kind: "command", line: SUBAGENT_LINE } } : event)),
  },
  "compaction": {
    differences: [difference(CLAUDE_CODE, "compaction", "Claude Code's compaction gives no `compacting` and no `context-reset`", "next/'s adapter reads no compaction yet; it needs `system` `status: \"compacting\"` as compacting, `compact_result: \"failed\"` as compaction-failed and `compact_boundary` as context-reset")],
    reads: (expected) => expected.filter((event) => event.kind !== "compacting" && event.kind !== "context-reset"),
  },
}

const world = realWorld()

const held = async (): Promise<readonly string[]> => {
  try {
    return await world.files.list(RECORDED)
  } catch (error) {
    if (error instanceof FileError) return []
    throw error
  }
}

const files = await held()

const fileFor = (scenario: string): string | null => {
  const name = `/${scenario.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())}.json`
  return files.find((file) => file.endsWith(name)) ?? null
}

const program = claudeCode(world, { executable: "/opt/claude/bin/claude" })

describe("Claude Code's recorded runs", () => {
  for (const [scenario, listed] of Object.entries(LISTED)) {
    const file = fileFor(scenario)
    if (file === null) {
      test.todo(`${scenario}: ${NOT_COPIED}`, () => {
        throw new Error(NOT_COPIED)
      })
    } else {
      test(`${scenario} replays into its expected events but for its ${listed.differences.length} listed differences`, async () => {
        const read = readRustRecording(await world.files.read(file))
        if (read.kind !== "read") throw new Error(`${file}: ${JSON.stringify(read)}`)
        expect(read.recording.program).toBe(CLAUDE_CODE)
        expect(read.recording.scenario).toBe(scenario as Scenario)
        expect(replay(program, read.recording)).toEqual(listed.reads(read.recording.events))
        checkTranslation(program, read.recording)
      })
    }
  }
})

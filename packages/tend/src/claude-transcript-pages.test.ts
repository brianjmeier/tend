import { describe, expect, test } from "bun:test"

import { claudeCodeTransport } from "./claude-code-transport"
import type { ChildTransport } from "./index"

const TURNS = 5_000
const PAGE_ROWS = 1_000
const BUDGET_MS = 100

const largeTranscript = (): unknown[] => {
  const lines: unknown[] = []
  let parent: string | null = null
  const push = (line: Record<string, unknown>) => {
    const uuid = `u${lines.length}`
    lines.push({ ...line, uuid, parentUuid: parent, timestamp: "2026-10-28T17:00:00.000Z", sessionId: "s" })
    parent = uuid
  }
  const words = "the keeper reads every report and writes the spec ".repeat(12)
  for (let turn = 0; turn < TURNS; turn += 1) {
    push({ type: "user", message: { role: "user", content: `${words}${turn}` } })
    push({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: words }, { type: "tool_use", id: `t${turn}`, name: "Bash", input: { command: `echo ${turn}` } }] } })
    push({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: `t${turn}`, content: words }] } })
  }
  return lines
}

type TranscriptSelect = NonNullable<ChildTransport["transcript"]>["select"]

const walkedMs = (select: TranscriptSelect, lines: readonly unknown[]): { rows: number; elapsed: number } => {
  const started = performance.now()
  let rows = 0
  let cursor: string | undefined
  for (;;) {
    const page = select(lines, { ...(cursor === undefined ? {} : { cursor }), limit: PAGE_ROWS })
    rows += page.items.length
    if (page.next === undefined) break
    cursor = page.next
  }
  return { rows, elapsed: performance.now() - started }
}

describe("reading a large Claude transcript in pages", () => {
  test(`walks every page of ${TURNS * 3} rows in under ${BUDGET_MS} ms`, () => {
    const select = claudeCodeTransport().transcript!.select
    const lines = largeTranscript()
    const walks = Array.from({ length: 5 }, () => walkedMs(select, [...lines]))
    expect(walks.map((walk) => walk.rows)).toEqual(Array(5).fill(TURNS * 3))
    expect(Math.min(...walks.map((walk) => walk.elapsed))).toBeLessThan(BUDGET_MS)
  })
})

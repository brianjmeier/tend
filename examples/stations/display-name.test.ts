import { describe, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { boundedDisplayName as workerName } from "./workers/display-name"
import { boundedDisplayName as plannerName } from "./planner/display-name"
import { boundedDisplayName as babysitterName } from "./pr-babysitters/display-name"
import { boundedDisplayName as reviewerName } from "./pr-reviewers/display-name"

describe("external-work session display names", () => {
  test("every copied helper handles exactly 80, 81+, and Unicode deterministically", () => {
    for (const [nameFor, identity] of [
      [workerName, "TEN-15"],
      [plannerName, "TEN-16"],
      [babysitterName, "#42"],
      [reviewerName, "#43"],
    ] as const) {
      const exactTitle = "x".repeat(80 - `${identity} · `.length)
      expect(nameFor(identity, exactTitle)).toBe(`${identity} · ${exactTitle}`)
      const over = nameFor(identity, `${exactTitle}x`)
      expect(over).toHaveLength(80)
      expect(over.endsWith("…")).toBe(true)
      expect(over.startsWith(`${identity} · `)).toBe(true)
      const unicode = nameFor(identity, "🧵".repeat(80))
      expect(unicode.length).toBeLessThanOrEqual(80)
      expect(unicode.endsWith("…")).toBe(true)
      expect(unicode.includes("\ufffd")).toBe(false)
      expect(nameFor(identity, "🧵".repeat(80))).toBe(unicode)
    }
  })

  test("the independently copied helpers stay identical", async () => {
    const sources = await Promise.all(
      ["workers", "planner", "pr-babysitters", "pr-reviewers"].map((name) =>
        readFile(join(import.meta.dir, name, "display-name.ts"), "utf8"),
      ),
    )
    expect(new Set(sources).size).toBe(1)
  })
})

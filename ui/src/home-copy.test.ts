/**
 * The workspace is called Home (Brian, 2026-08-28): the visible copy says
 * so, while the code names, the selectors and the `tend board` verb keep
 * the old word — those are wire and frozen surface, not copy.
 */

import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const source = (file: string): string => readFileSync(join(import.meta.dir, file), "utf8")

describe("Home", () => {
  test("no visible copy calls the workspace the Board", () => {
    const app = source("App.tsx")
    expect(app).toContain('aria-label="Back to Home"')
    expect(app).toContain("<span>Home</span>")
    expect(app).toContain('aria-label="Home"')
    expect(app).toContain("An empty Home.")
    expect(app).not.toMatch(/Back to the Board|aria-label="Tend board"|An empty board\.|<span>Board<\/span>|returns to the Board/)
    expect(source("Stage.tsx")).not.toMatch(/returns to the Board/)
  })
})

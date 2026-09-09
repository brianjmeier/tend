import { expect, test } from "bun:test"
import { pi, TEND_BOARD_SKILL } from "tend/agents"

import authoring from "./authoring"
import pairing from "./pairing"
import workflow from "./workflow"

/** The three copy-owned preference sources, each an ordinary `pi({guidance:{source}})` selection. */
const sources = { pairing, authoring, workflow } as const

const frontmatterOf = (source: string) => /^---\n([\s\S]*?)\n---\n/.exec(source)?.[1] ?? ""
const bodyOf = (source: string) => source.slice(source.indexOf("\n---\n") + "\n---\n".length)
const nameOf = (source: string) => /^name: (.+)$/m.exec(frontmatterOf(source))?.[1]

test("each shipped source passes pi() frontmatter validation under a unique name that is not tend-board", () => {
  const names = Object.values(sources).map(nameOf)
  expect(names).toEqual(["my-pairing", "my-authoring", "my-workflow"])
  expect(new Set(names).size).toBe(3)
  expect(names).not.toContain("tend-board")
  for (const source of Object.values(sources)) expect(() => pi({ guidance: { source } })).not.toThrow()
})

test("selecting one source supplies exactly the capability reference plus that source; guidance:false supplies the reference alone", () => {
  for (const source of Object.values(sources)) {
    expect(pi({ guidance: { source } }).files).toEqual({ "tend-board.md": TEND_BOARD_SKILL, "tend-pairing.md": source })
  }
  expect(pi({ guidance: false }).files).toEqual({ "tend-board.md": TEND_BOARD_SKILL })
  expect(Object.keys(pi().files!)).toEqual(["tend-board.md", "tend-pairing.md"])
})

test("no source grants a tool, names a workflow verb, or makes itself mandatory", () => {
  for (const source of Object.values(sources)) {
    /* Frontmatter is name and description only: no tools/permissions keys of any spelling. */
    const keys = frontmatterOf(source).split("\n").map((line) => line.split(":")[0]).sort()
    expect(keys).toEqual(["description", "name"])
    const body = bodyOf(source)
    /* Prose preferences, not SDK calls: no `tend.*`, `sessions.*`, `workflow.*`, `run.*`, `stage.*` verbs or tool commands. */
    expect(body).not.toMatch(/\b(tend|sessions|workflows?|runs?|stages?|board)\.[a-zA-Z]+/)
    expect(body).not.toMatch(/"command"|--skill|allowed-tools|tools:/)
    expect(body).not.toMatch(/\b(must|always|never|mandatory|required)\b/i)
    expect(body).toMatch(/grant\s+no\s+additional\s+authority/)
    expect(body.split("\n").length).toBeLessThanOrEqual(12)
  }
})

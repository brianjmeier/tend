import { expect, test } from "bun:test"
import { pi, TEND_PAGES_SKILL, TEND_SKILL } from "tend/agents"

import authoring from "./authoring"
import pairing from "./pairing"
import workflow from "./workflow"

const sources = { pairing, authoring, workflow } as const

const frontmatterOf = (source: string) => /^---\n([\s\S]*?)\n---\n/.exec(source)?.[1] ?? ""
const bodyOf = (source: string) => source.slice(source.indexOf("\n---\n") + "\n---\n".length)
const nameOf = (source: string) => /^name: (.+)$/m.exec(frontmatterOf(source))?.[1]

test("each optional authored preference source has a distinct name outside Tend's general guidance", () => {
  const names = Object.values(sources).map(nameOf)
  expect(names).toEqual(["my-pairing", "my-authoring", "my-workflow"])
  expect(new Set(names).size).toBe(3)
  expect(names).not.toContain("tend")
  for (const source of Object.values(sources)) expect(() => pi({ guidance: { source } })).not.toThrow()
})

test("Tend's general guidance is always present beside optional authored preferences", () => {
  for (const source of Object.values(sources)) {
    expect(pi({ guidance: { source } }).skills).toEqual({ tend: TEND_SKILL, "tend-pages": TEND_PAGES_SKILL, [nameOf(source)!]: source })
  }
  expect(pi({ guidance: false }).skills).toEqual({ tend: TEND_SKILL, "tend-pages": TEND_PAGES_SKILL })
  expect(Object.keys(pi().skills!)).toEqual(["tend", "tend-pages"])
})

test("no source grants a tool or SDK authority", () => {
  for (const source of Object.values(sources)) {
    const keys = frontmatterOf(source).split("\n").map((line) => line.split(":")[0]).sort()
    expect(keys).toEqual(["description", "name"])
    const body = bodyOf(source)
    expect(body).not.toMatch(/\b(tend|sessions|workflows?|runs?|stages?|board)\.[a-zA-Z]+/)
    expect(body).not.toMatch(/"command"|allowed-tools|tools:/)
    expect(body).not.toMatch(/\b(must|always|never|mandatory|required)\b/i)
    expect(body).toMatch(/grant\s+no\s+additional\s+authority/)
  }
})

import { expect, test } from "bun:test"
import { writeCommand } from "./cli"
import { type AnalysisInput } from "./reads"
import { readTypeScriptLibs } from "./typescript-lib"

const station = "examples/stations/brian/stations/fixture"
const entry = `${station}/rules.ts`
const libs = await readTypeScriptLibs()
const input = (text: string): AnalysisInput => ({
  sources: [
    { path: "examples/stations/brian/lib/rules-engine/rules.ts", text: `export const rule = <F>(name: string, reason: string, holds: (subject: F) => boolean) => ({ name, reason, holds })` },
    { path: entry, text: `import { rule } from "../../lib/rules-engine/rules"\n${text}` },
  ],
  entries: [entry],
  links: [],
  libs,
})

test("write binds the pure generator to the supplied station file and is idempotent", async () => {
  const tree = input(`export const ready = rule("ready", "held", (subject: { ready: boolean }) => subject.ready)`)
  const files: { path: string; text: string }[] = []
  const save = async (path: string, text: string) => { files.push({ path, text }) }
  expect(await writeCommand(tree, station, save)).toBe("written")
  expect(await writeCommand(tree, station, save)).toBe("written")
  expect(files).toEqual([
    { path: `${station}/rules.reads.ts`, text: `export const READS = {\n  "ready": ["ready"],\n} as const\n` },
    { path: `${station}/rules.reads.ts`, text: `export const READS = {\n  "ready": ["ready"],\n} as const\n` },
  ])
})

test("write does not create a reads file for a station without rules", async () => {
  const files: string[] = []
  expect(await writeCommand(input("export const ready = true"), station, async path => { files.push(path) })).toBe("no-rules")
  expect(files).toEqual([])
})

test("write refuses ambiguous names without writing", async () => {
  const files: string[] = []
  const tree = input(`export const a = rule("ready", "held", (s: { a: boolean }) => s.a)
export const b = rule("ready", "held", (s: { b: boolean }) => s.b)`)
  await expect(writeCommand(tree, station, async path => { files.push(path) })).rejects.toThrow(`${entry}:2 and ${entry}:3`)
  expect(files).toEqual([])
})

test("write refuses analyzer findings without writing", async () => {
  const files: string[] = []
  const tree = input(`export const ready = rule("ready", "held", (s: { ready: boolean }) => { return s.ready })`)
  await expect(writeCommand(tree, station, async path => { files.push(path) })).rejects.toThrow(`${entry}:2: rule ready must be one expression over its subject`)
  expect(files).toEqual([])
})

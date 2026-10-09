import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

const checker = join(import.meta.dir, "check-station-rules.ts")
const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

const tree = async (files: Readonly<Record<string, string>>) => {
  const root = await mkdtemp(join(tmpdir(), "tend-station-rules-"))
  roots.push(root)
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), text)
  }
  return root
}
const check = async (root: string, ...flags: readonly string[]) => {
  const child = Bun.spawn([process.execPath, checker, ...flags, root], { stdout: "pipe", stderr: "pipe", env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" } })
  const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { exit, stdout: stdout.trim(), stderr: stderr.trim() }
}

const prs = "examples/stations/brian/stations/prs"
const plainView = `export const SITUATIONS = [] as const\n`

test("a station that finds its situation by hand fails", async () => {
  const root = await tree({
    [`${prs}/view.ts`]: plainView,
    [`${prs}/landing.ts`]: `import { SITUATIONS } from "./view"\nexport const situationOf = (seen: unknown) => SITUATIONS.find((candidate) => candidate === seen)\n`,
  })
  const result = await check(root)
  expect(result.exit).toBe(1)
  expect(result.stderr).toBe([
    "SITUATIONS.find appears once; station code reaches decisions through the rules engine:",
    `  ${prs}/landing.ts:2`,
  ].join("\n"))
})

test("every use of a banned name fails, and a tree without any passes", async () => {
  const root = await tree({ [`${prs}/rules.ts`]: `export const a = isMine.holds(pr, me)\n`, [`${prs}/lanes.ts`]: `export const c = isOpen.holds(pr, me) && isDraft.holds(pr, me)\n` })
  const used = await check(root)
  expect(used.exit).toBe(1)
  expect(used.stderr).toBe([
    ".holds( appears 3 times; station code reaches decisions through the rules engine:",
    `  ${prs}/lanes.ts:1`,
    `  ${prs}/lanes.ts:1`,
    `  ${prs}/rules.ts:1`,
  ].join("\n"))

  const clean = await tree({ [`${prs}/rules.ts`]: `export const a = isAuthor(pr, me)\n` })
  const passed = await check(clean)
  expect(passed.stderr).toBe("")
  expect(passed.exit).toBe(0)
})

test("names in the files that own them, in tests and outside station code are not counted", async () => {
  const root = await tree({
    [`${prs}/view.ts`]: `export const SITUATIONS = [{ plate: "needsYou" }] as const\n`,
    [`${prs}/view-presentation.ts`]: `export const PLATE: Record<Plate, string> = {}\nexport const PRESS: Record<NonNullable<Press>, string> = {}\n`,
    [`${prs}/view.test.ts`]: `SITUATIONS.find((s) => s.holds(f))\n`,
    "examples/stations/brian/stations/backlog/desk.tsx": `export const Plate = ({ row }) => row.plate\n`,
    [`${prs}/lib/rules-engine/check.ts`]: `export const passes = (rules, f) => selectSnapshot(rules, f).holds(f)\n`,
    "examples/stations/brian/lib/rules-engine/table.ts": `export const gate = (rules, f) => evaluateSnapshot(rules, f).checks.filter((c) => c.holds(f))\n`,
  })
  const result = await check(root)
  expect(result.stderr).toBe("")
  expect(result.exit).toBe(0)
})

test("a prs component reading the plate fails, the same read in a backlog component passes", async () => {
  const root = await tree({
    [`${prs}/view.ts`]: plainView,
    [`${prs}/line.tsx`]: `export const Line = ({ row }) => row.plate\n`,
    "examples/stations/brian/stations/backlog/line.tsx": `export const Line = ({ row }) => row.plate\n`,
  })
  const result = await check(root)
  expect(result.exit).toBe(1)
  expect(result.stderr).toBe([".plate in a prs .tsx appears once; station code reaches decisions through the rules engine:", `  ${prs}/line.tsx:1`].join("\n"))
})

test("--counts prints the totals of every name on this tree", async () => {
  const root = await tree({
    [`${prs}/view.ts`]: plainView,
    [`${prs}/landing.ts`]: `SITUATIONS.find((s) => s.holds(f)) ?? SITUATIONS[0]\n`,
    [`${prs}/page.ts`]: `export type Page = Record<Plate, Node[]>\nconst p = { plate: "muted" }\n`,
  })
  const result = await check(root, "--counts")
  expect(result.exit).toBe(0)
  expect(result.stdout).toBe([
    "1\t.holds(",
    "1\tSITUATIONS.find",
    "1\t?? SITUATIONS[",
    "0\tselectSnapshot(",
    "0\tevaluateSnapshot(",
    "1\tplate: \" outside view.ts",
    "0\t.plate in a prs .tsx",
    "1\tRecord<Plate, outside view-presentation.ts",
    "0\tRecord<NonNullable<Press>, outside view-presentation.ts",
  ].join("\n"))
})

test("a tree with no station sources fails instead of passing empty", async () => {
  const root = await tree({ "README.md": "fixture\n" })
  const result = await check(root)
  expect(result.exit).toBe(1)
  expect(result.stderr).toBe("no station sources under examples/stations/*/stations/")
})

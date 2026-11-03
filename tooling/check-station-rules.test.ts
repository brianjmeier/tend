import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { checkStationRules } from "./check-station-rules"
import type { AnalysisInput } from "./station-rules/lint"
import { readTypeScriptLibs } from "./station-rules/typescript-lib"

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

const prs = "examples/stations/brian/stations/fixers"
const engine = "examples/stations/brian/lib/pr-station"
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

test("the engine under lib/pr-station is checked, and the rest of lib is not", async () => {
  const root = await tree({
    [`${prs}/view.ts`]: plainView,
    [`${engine}/x.ts`]: `export const a = isMine.holds(pr, me)\n`,
    "examples/stations/brian/lib/other.ts": `export const b = isMine.holds(pr, me)\n`,
  })
  const result = await check(root)
  expect(result.exit).toBe(1)
  expect(result.stderr).toBe([
    ".holds( appears once; station code reaches decisions through the rules engine:",
    `  ${engine}/x.ts:1`,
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
    [`${engine}/view.ts`]: plainView,
    [`${engine}/line.tsx`]: `export const Line = ({ row }) => row.plate\n`,
    "examples/stations/brian/stations/backlog/line.tsx": `export const Line = ({ row }) => row.plate\n`,
  })
  const result = await check(root)
  expect(result.exit).toBe(1)
  expect(result.stderr).toBe([".plate in a prs .tsx appears once; station code reaches decisions through the rules engine:", `  ${engine}/line.tsx:1`].join("\n"))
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

const libs = await readTypeScriptLibs()
const fixture = `${prs}/rules.ts`
const api = {
  path: "examples/stations/brian/lib/rules-engine/rules.ts",
  text: `export const rule = <F>(name: string, reason: string, holds: (subject: F) => boolean) => ({ name, reason, holds })`,
}
const lint = (text: string, helpers: readonly { path: string; text: string }[]) => checkStationRules(async () => ({
  sources: [api, { path: fixture, text: `import { rule } from "../../lib/rules-engine/rules"\n${text}` }, ...helpers],
  libs,
  links: [],
  entries: [fixture],
}))

test("unresolvable subject reads fail at the call", async () => {
  expect(await lint(`declare const opaque: (subject: { ready: boolean }) => boolean
export const ready = rule("ready", "held", (subject: { ready: boolean }) =>
  opaque(subject))`, [])).toEqual([`${fixture}:4: cannot see what opaque reads`, `${fixture}:2: rule ready must not read mutable module-level binding opaque`])
})

test("a block arrow is refused even with one return", async () => {
  expect(await lint(`export const ready = rule("ready", "held",
  (subject: { ready: boolean }) => { return subject.ready })`, [])).toEqual([`${fixture}:3: rule ready must be one expression over its subject`])
})

test("a function holds with derived statements is refused", async () => {
  expect(await lint(`function ready(subject: { ready: boolean }) {
  const value = subject.ready
  return value
}
export const checked = rule("ready", "held", ready)`, [])).toEqual([`${fixture}:2: rule ready must be one expression over its subject`])
})

test("if and switch in the holds closure are refused at their statements", async () => {
  expect(await lint(`function ready(subject: { ready: boolean }) {
  if (subject.ready) return true
  switch (subject.ready) { default: return false }
}
export const checked = rule("ready", "held", ready)`, [])).toEqual([
    `${fixture}:2: rule ready must be one expression over its subject`,
    `${fixture}:3: rule ready must not contain if statements`,
    `${fixture}:4: rule ready must not contain switch statements`,
  ])
})

test("branches inside callbacks in the holds closure are refused", async () => {
  expect(await lint(`export const ready = rule("ready", "held", (subject: { values: boolean[] }) =>
  subject.values.some(value => { if (value) return true; return false }))`, [])).toEqual([`${fixture}:3: rule ready must not contain if statements`])
})

for (const [call, label] of [
  ["Date.now()", "Date.now"],
  ["new Date(0)", "new Date"],
  ["performance.now()", "performance.now"],
  ["Math.random()", "Math.random"],
  ["crypto.randomUUID()", "crypto.randomUUID"],
]) {
  test(`a helper calling ${label} fails at the impure call`, async () => {
    const helper = `${prs}/helper.ts`
    expect(await lint(`import { derived } from "./helper"
export const ready = rule("ready", "held", (subject: { ready: boolean }) => derived(subject))`, [
      { path: helper, text: `export const derived = (subject: { ready: boolean }) => {
  const value = ${call}
  return subject.ready && Boolean(value)
}` },
    ])).toEqual([`${helper}:2: rule ready must not call ${label}`])
  })
}

test("environment reads through a constant alias fail at the read", async () => {
  const helper = `${prs}/helper.ts`
  expect(await lint(`import { derived } from "./helper"
export const ready = rule("ready", "held", (subject: { ready: boolean }) => derived(subject))`, [
    { path: helper, text: `const env = process.env
export const derived = (subject: { ready: boolean }) => subject.ready && env.READY === "yes"` },
  ])).toEqual([`${helper}:1: rule ready must not read process.env`, `${helper}:1: rule ready must not read mutable module-level binding env`])
})

for (const kind of ["let", "var"]) {
  test(`module ${kind} reads through helpers fail at the declaration`, async () => {
    const helper = `${prs}/helper.ts`
    expect(await lint(`import { derived } from "./helper"
export const ready = rule("ready", "held", (subject: { ready: boolean }) => derived(subject))`, [
      { path: helper, text: `${kind} enabled = true
const alias = enabled
export const derived = (subject: { ready: boolean }) => subject.ready && alias` },
    ])).toEqual([`${helper}:1: rule ready must not read mutable module-level binding enabled`])
  })
}

test("clean closures allow single-return functions and helpers with derived blocks and branches", async () => {
  expect(await lint(`const enabled = true
function derived(subject: { ready: boolean }) {
  let value = subject.ready
  if (!enabled) value = false
  switch (value) { default: return value }
}
function ready(subject: { ready: boolean }) { return derived(subject) }
export const checked = rule("ready", "held", ready)
export const direct = rule("direct", "held", (subject: { ready: boolean }) => derived(subject))`, [])).toEqual([])
})

test("the checker analyzes every injected station and preserves constructor directory links", async () => {
  const other = "examples/stations/another/stations/other/rules.ts"
  expect(await checkStationRules(async () => ({
    sources: [api, { path: fixture, text: `import { rule } from "./lib/rules-engine/rules"
export const ready = rule("ready", "held", (subject: boolean) => { return subject })` },
      { path: other, text: `import { rule } from "./lib/rules-engine/rules"
export const other = rule("other", "held", (subject: boolean) => { return subject })` }],
    libs,
    links: [
      { from: `${prs}/lib`, to: "examples/stations/brian/lib" },
      { from: "examples/stations/another/stations/other/lib", to: "examples/stations/brian/lib" },
    ],
    entries: [fixture, other],
  }))).toEqual([
    `${fixture}:2: rule ready must be one expression over its subject`,
    `${other}:2: rule other must be one expression over its subject`,
  ])
})

test("mutable module functions and destructured state remain impure", async () => {
  expect(await lint(`let predicate = (subject: boolean) => subject
var { enabled } = { enabled: true }
export const ready = rule("ready", "held", (subject: boolean) => predicate(subject) && enabled)`, [])).toEqual([
    `${fixture}:2: rule ready must not read mutable module-level binding predicate`,
    `${fixture}:3: rule ready must not read mutable module-level binding { enabled }`,
  ])
})

test("destructuring the environment still reads process.env", async () => {
  expect(await lint(`const { env } = process
export const ready = rule("ready", "held", (subject: boolean) => subject && env.READY === "yes")`, [])).toEqual([`${fixture}:2: rule ready must not read process.env`, `${fixture}:2: rule ready must not read mutable module-level binding { env }`])
})

test("local names shadowing process and impure builtins are clean", async () => {
  expect(await lint(`const process = { env: { READY: "yes" } } as const
const performance = { now: () => 1 } as const
const crypto = { randomUUID: () => "fixed" } as const
export const ready = rule("ready", "held", (subject: boolean) => subject && process.env.READY === "yes" && performance.now() > 0 && crypto.randomUUID() === "fixed")`, [])).toEqual([])
})

test("process aliases and local environment destructuring remain impure", async () => {
  expect(await lint(`const system = process
const derived = (subject: boolean) => {
  const { env } = system
  return subject && env.READY === "yes"
}
export const ready = rule("ready", "held", (subject: boolean) => derived(subject))`, [])).toEqual([`${fixture}:4: rule ready must not read process.env`, `${fixture}:2: rule ready must not read mutable module-level binding system`])
})

test("deterministic date parsing and UTC construction do not call the clock", async () => {
  expect(await lint(`export const ready = rule("ready", "held", (subject: { at: string }) => Date.parse(subject.at) > Date.UTC(2020, 0, 1))`, [])).toEqual([])
})

const tableApi = {
  path: "examples/stations/brian/lib/rules-engine/table.ts",
  text: `export const engineFor = <F>() => {
  const branch = <R>(name: string, checks: unknown[], value: (f: F) => R) => ({ name, checks, value })
  const otherwise = <R>(name: string, value: (f: F) => R) => ({ name, value })
  return { branch, otherwise }
}`,
}
const lintRows = (text: string) => checkStationRules(async () => ({
  sources: [tableApi, { path: fixture, text: `import { engineFor } from "../../lib/rules-engine/table"
const engine = engineFor<{ ready: boolean; text: string | null; count: number }>()
${text}` }],
  libs, links: [], entries: [fixture],
}))

for (const [body, decision] of [
  ['f.ready ? "ready" : "waiting"', "conditional expressions"],
  ['{ if (f.ready) return "ready"; return "waiting" }', "if statements"],
  ['{ switch (f.ready) { default: return "waiting" } }', "switch statements"],
  ['f.ready && "ready"', "value-picking &&"],
  ['f.text || "waiting"', "value-picking ||"],
  ['f.text ?? "waiting"', "value-picking ??"],
]) {
  for (const constructor of ["branch", "otherwise"]) {
    test(`${constructor} values refuse ${decision}`, async () => {
      const checks = constructor === "branch" ? "[], " : ""
      expect(await lintRows(`export const row = engine.${constructor}("Ready", ${checks}f => ${body})`)).toEqual([
        `${fixture}:3: row Ready value must not contain ${decision}`,
      ])
    })
  }
}

test("row factories and their returned closures cannot hide display decisions", async () => {
  expect(await lintRows(`const shown = (text: string) => (f: { ready: boolean }) => ({ text: f.ready ? text : "waiting" })
const row = (name: string, text: string) => engine.branch(name, [], shown(text))
export const ready = row("Ready", "ready")`)).toEqual([
    `${fixture}:3: row Ready value must not contain conditional expressions`,
  ])
})

test("a returned closure referenced through an alias is still a row value", async () => {
  expect(await lintRows(`const shown = () => {
  const value = (f: { text: string | null }) => f.text ?? "waiting"
  return value
}
export const ready = engine.otherwise("Ready", shown())`)).toEqual([
    `${fixture}:4: row Ready value must not contain value-picking ??`,
  ])
})

test("row callbacks cannot hide value picking", async () => {
  expect(await lintRows(`export const ready = engine.otherwise("Ready", f => [f.text].map(text => text || "waiting"))`)).toEqual([
    `${fixture}:3: row Ready value must not contain value-picking ||`,
  ])
})

test("row values allow boolean logic, data, and calls to named derived helpers", async () => {
  expect(await lintRows(`const headline = (f: { text: string | null }) => f.text ?? "waiting"
export const ready = engine.branch("Ready", [], f => ({ text: headline(f), ready: f.ready && f.count > 0, held: f.ready || f.count === 0, fallback: f.ready ?? false }))
export const waiting = engine.otherwise("Waiting", f => headline(f))`)).toEqual([])
})


test("every closure a value factory can return is linted", async () => {
  expect(await lintRows(`const shown = (ready: boolean) => {
  if (ready) return (f: { text: string | null }) => f.text ?? "waiting"
  return (f: { text: string | null }) => f.text
}
export const ready = engine.otherwise("Ready", shown(true))`)).toEqual([
    `${fixture}:4: row Ready value must not contain value-picking ??`,
  ])
})

test("a factory returning a conditional pair of closures cannot hide their decisions", async () => {
  expect(await lintRows(`const shown = (ready: boolean) => ready
  ? (f: { text: string | null }) => f.text ?? "ready"
  : (f: { text: string | null }) => f.text || "waiting"
export const ready = engine.otherwise("Ready", shown(true))`)).toEqual([
    `${fixture}:4: row Ready value must not contain value-picking ??`,
    `${fixture}:5: row Ready value must not contain value-picking ||`,
  ])
})

test("a boolean-or-null result still picks a value", async () => {
  expect(await lintRows(`export const ready = engine.otherwise("Ready", f => f.text && f.ready)`)).toEqual([
    `${fixture}:3: row Ready value must not contain value-picking &&`,
  ])
})


test("an immediately invoked block cannot hide statements inside a rule", async () => {
  expect(await lint(`export const ready = rule("ready", "held", (subject: { ready: boolean }) =>
  (() => { const value = subject.ready; return value })())`, [])).toEqual([
    `${fixture}:3: rule ready must be one expression over its subject`,
  ])
})

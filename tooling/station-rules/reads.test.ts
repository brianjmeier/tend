import { expect, test } from "bun:test"
import { analyzeClosureReads, analyzeReads } from "./reads"
import { readTypeScriptLibs } from "./typescript-lib"

const libs = await readTypeScriptLibs()

const lib = "examples/stations/brian/lib/rules-engine"
const entry = "examples/stations/brian/stations/fixture/rules.ts"
const api = [
  {
    path: `${lib}/rules.ts`,
    text: `export type Holds<F, I> = (facts: F, input: I) => boolean
export const rule = <F, I>(name: string, reason: string, holds: Holds<F, I>) => ({ name, reason, holds } as const)
export const wait = <F, I>(name: string, reason: string, holds: Holds<F, I>) => ({ name, reason, holds } as const)`,
  },
  {
    path: `${lib}/table.ts`,
    text: `export const engineFor = <F>() => {
  const check = (name: string, reason: string, holds: (facts: F) => boolean) => ({ name, reason, holds } as const)
  const wait = (name: string, reason: string, holds: (facts: F) => boolean) => ({ name, reason, holds } as const)
  const refuse = <K extends string>(name: string, hold: K, reason: string, holds: (facts: F) => boolean) => ({ name, hold, reason, holds })
  const guard = <G extends F>(name: string, reason: string, holds: (facts: F) => facts is G) => ({ name, reason, holds } as const)
  return { check, wait, refuse, guard }
}`,
  },
]
const imports = `import { rule, wait, type Holds } from "../../lib/rules-engine/rules"`
const facts = `type Facts = { gh: { head: string; isDraft: boolean; threads: { resolved: boolean }[] }; memory: { owed: boolean } }`
const run = (text: string, files: readonly { path: string; text: string }[]) => analyzeReads({ sources: [...api, { path: entry, text }, ...files], libs, links: [], entries: [entry] })

test("nested plain gate tables retain predicate and selected-value helper reads", () => {
  const definitions = run(`${imports}
type Facts = { gh: { failing: boolean; conflicts: boolean; head: string }; me: string }
type Gate = { readonly tone: string; readonly holds: (gh: Facts["gh"], me: string) => boolean; readonly says: (gh: Facts["gh"], me: string) => string }
const gate = (tone: string, holds: Gate["holds"], says: Gate["says"]): Gate => ({ tone, holds, says })
const CI = [gate("bad", gh => gh.failing, gh => gh.head), gate("ok", gh => true, gh => "green")] as const
const REBASE = [gate("bad", (gh, me) => gh.conflicts && me !== "", gh => "conflict")] as const
const GATES = [{ id: "ci", table: CI }, { id: "rebase", table: REBASE }] as const
const pick = (table: readonly Gate[], gh: Facts["gh"], me: string) => table.find(entry => entry.holds(gh, me)) ?? table[table.length - 1]!
const gatesOf = (gh: Facts["gh"], me: string) => GATES.map(({ id, table }) => {
  const picked = pick(table, gh, me)
  return { id, tone: picked.tone, facts: [picked.says(gh, me)] }
})
export const broken = rule("broken", "no bad gate", (f: Facts) => gatesOf(f.gh, f.me).some(gate => gate.tone === "bad"))`, [])
  expect(definitions).toEqual([
    { name: "broken", at: `${entry}:13`, via: `${entry}:13`, reads: ["gh.conflicts", "gh.failing", "gh.head", "me"], problems: [], impure: [], mutable: [] },
  ])
})

test("closure-root reads preserve the original subject through a forwarded rule and retain mapped view reads", () => {
  const input = { sources: [...api, { path: entry, text: `${imports}
import { engineFor } from "../../lib/rules-engine/table"
type PullRequest = { gh: { author: string } }
const isMine = rule("isMine", "theirs", (pr: PullRequest, me: string) => pr.gh.author === me)
const engine = engineFor<{ pr: PullRequest; me: string }>()
const on = (name: string, reason: string, holds: Holds<PullRequest, string>) => engine.check(name, reason, f => holds(f.pr, f.me))
const ruled = (source: typeof isMine) => on(source.name, source.reason, source.holds)
export const checked = ruled(isMine)` }], libs, links: [], entries: [entry] }
  expect(analyzeReads(input).map(({ reads }) => reads)).toEqual([["gh.author", "input"], ["me", "pr.gh.author"]])
  expect(analyzeClosureReads(input).map(({ name, reads }) => ({ name, reads }))).toEqual([
    { name: "isMine", reads: ["gh.author", "input"] },
    { name: "isMine", reads: ["gh.author", "input"] },
  ])
})

test("closure-root reads keep ordinary helper calls rooted in the holds subject", () => {
  const input = { sources: [...api, { path: entry, text: `${imports}
type PullRequest = { gh: { author: string } }
const author = (gh: PullRequest["gh"]) => gh.author
export const isMine = rule("isMine", "theirs", (pr: PullRequest, me: string) => author(pr.gh) === me)` }], libs, links: [], entries: [entry] }
  expect(analyzeClosureReads(input).map(({ reads }) => reads)).toEqual([["gh.author", "input"]])
})

test("a factory-bound helper does not replace the rule's own holds subject", () => {
  const input = { sources: [...api, { path: entry, text: `${imports}
type Facts = { gh: { ready: boolean } }
const make = (read: (gh: Facts["gh"]) => boolean) => rule("ready", "held", (pr: Facts) => read(pr.gh))
export const ready = make(gh => gh.ready)` }], libs, links: [], entries: [entry] }
  expect(analyzeClosureReads(input).map(({ reads }) => reads)).toEqual([["gh.ready"]])
})

test("an ordinary helper object named holds keeps reads in the rule's subject", () => {
  const input = { sources: [...api, { path: entry, text: `${imports}
type Facts = { gh: { ready: boolean } }
const helper = { holds: (gh: Facts["gh"]) => gh.ready }
export const ready = rule("ready", "held", (pr: Facts) => helper.holds(pr.gh))` }], libs, links: [], entries: [entry] }
  expect(analyzeClosureReads(input).map(({ reads }) => reads)).toEqual([["gh.ready"]])
})

test("a rule object forwarded through a check adapter retains its literal name and mapped reads", () => {
  const definitions = run(`${imports}
import { engineFor } from "../../lib/rules-engine/table"
${facts}
const original = rule("author", "theirs", (pr: Facts, me: string) => pr.gh.head === me)
const engine = engineFor<{ pr: Facts; me: string }>()
const adapt = (name: string, reason: string, holds: Holds<Facts, string>) => engine.check(name, reason, f => holds(f.pr, f.me))
const lift = (source: typeof original) => adapt(source.name, source.reason, source.holds)
export const checked = lift(original)`, [])
  expect(definitions).toEqual([
    { name: "author", at: `${entry}:4`, via: `${entry}:4`, reads: ["gh.head", "input"], problems: [], impure: [], mutable: [] },
    { name: "author", at: `${entry}:6`, via: `${entry}:8`, reads: ["me", "pr.gh.head"], problems: [], impure: [], mutable: [] },
  ])
})

test("static rule arrays with spreads and const object properties union mapped holds reads", () => {
  const definitions = run(`${imports}
${facts}
const published = rule("published", "draft", (pr: Facts) => !pr.gh.isDraft)
const named = rule("named", "empty", (pr: Facts, me: string) => pr.gh.head === me)
const base = [published] as const
const lane = { rules: [...base, named] } as const
const evaluate = (rules: readonly (typeof named)[], pr: Facts, me: string) => rules.map(({ holds }) => holds(pr, me)).every(Boolean)
const forward = (rules: readonly (typeof named)[], pr: Facts, me: string) => evaluate(rules, pr, me)
export const ready = rule("ready", "held", (f: { pr: Facts; me: string }) => forward(lane.rules, f.pr, f.me))`, [])
  expect(definitions.at(-1)).toEqual({ name: "ready", at: `${entry}:9`, via: `${entry}:9`, reads: ["me", "pr.gh.head", "pr.gh.isDraft"], problems: [], impure: [], mutable: [] })
})

test("an unresolved rule object or array keeps the dynamic holds problem", () => {
  const definitions = run(`${imports}
${facts}
declare const original: { name: string; reason: string; holds: Holds<Facts, string> }
declare const rules: readonly (typeof original)[]
const evaluate = (checks: typeof rules, pr: Facts, me: string) => checks.map(item => item.holds(pr, me)).every(Boolean)
export const ready = rule("ready", "held", (pr: Facts, me: string) => original.holds(pr, me) && evaluate(rules, pr, me))`, [])
  expect(definitions[0]!.problems).toEqual([`${entry}:6: cannot see what original.holds reads`, `${entry}:5: cannot see what item.holds reads`])
})

test("a known array of factory rules reads a copied subject through element properties", () => {
  const definitions = run(`${imports}
${facts}
const make = (headOf: (pr: Facts) => string) => ({ named: rule("named", "empty", (pr: Facts) => headOf(pr) !== "") } as const)
const { named } = make(pr => pr.gh.head)
const lane = { rules: [named] } as const
const copy = (pr: Facts) => ({ ...pr, memory: { ...pr.memory, owed: true } })
const evaluate = (rules: readonly (typeof named)[], pr: Facts) => rules.some(item => item.holds(pr))
export const ready = rule("ready", "held", (f: { pr: Facts }) => evaluate(lane.rules, copy(f.pr)))`, [])
  expect(definitions.at(-1)).toEqual({ name: "ready", at: `${entry}:8`, via: `${entry}:8`, reads: ["pr.gh.head"], problems: [], impure: [], mutable: [] })
})

test("a partly unresolved array cannot hide a dynamic holds call", () => {
  const definitions = run(`${imports}
${facts}
const named = rule("named", "empty", (pr: Facts) => pr.gh.head !== "")
declare const unknown: typeof named
const rules = [named, unknown]
export const ready = rule("ready", "held", (pr: Facts, me: string) => rules.every(({ holds }) => holds(pr, me)))`, [])
  expect(definitions.at(-1)!.problems).toEqual([`${entry}:6: cannot see what holds reads`])
})

test("direct reads use sorted unique dotted paths and definition positions", () => {
  expect(run(`${imports}
${facts}
export const ready = rule("ready", "held", (pr: Facts) => pr.gh.head === "a" && !pr["gh"].isDraft && pr.gh.head !== "b")`, [])).toEqual([
    { name: "ready", at: `${entry}:3`, via: `${entry}:3`, reads: ["gh.head", "gh.isDraft"], problems: [], impure: [], mutable: [] },
  ])
})

test("an imported helper maps a subject sub-object to its parameter", () => {
  expect(run(`${imports}
${facts}
import { published } from "./helpers"
export const ready = rule("ready", "held", (pr: Facts) => published(pr.gh))`, [
    { path: entry.replace("rules.ts", "helpers.ts"), text: `export function published(gh: { head: string; isDraft: boolean }) { return gh.head !== "" && !gh.isDraft }` },
  ])).toEqual([{ name: "ready", at: `${entry}:4`, via: `${entry}:4`, reads: ["gh.head", "gh.isDraft"], problems: [], impure: [], mutable: [] }])
})

test("nested helpers re-root parameters across calls and aliases", () => {
  expect(run(`${imports}
${facts}
const named = (head: string) => head.length > 0
const published = (gh: Facts["gh"]) => named(gh.head)
const ready = (pr: Facts) => published(pr.gh)
export const check = rule("ready", "held", (pr: Facts) => ready(pr))`, [])).toEqual([
    { name: "ready", at: `${entry}:6`, via: `${entry}:6`, reads: ["gh.head"], problems: [], impure: [], mutable: [] },
  ])
})

test("array methods, indexes, and length end the path at the array", () => {
  expect(run(`${imports}
${facts}
export const ready = rule("ready", "held", (pr: Facts) => pr.gh.threads.some(thread => thread.resolved) && pr.gh.threads.length > 0 && pr.gh.threads[0].resolved)`, [])).toEqual([
    { name: "ready", at: `${entry}:3`, via: `${entry}:3`, reads: ["gh.threads"], problems: [], impure: [], mutable: [] },
  ])
})

test("the second parameter reads input and its properties", () => {
  expect(run(`${imports}
${facts}
export const author = rule("author", "held", (pr: Facts, me: string) => pr.gh.head === me)
export const owner = wait("owner", "held", (pr: Facts, me: { x: string }) => pr.gh.head === me.x)`, [])).toEqual([
    { name: "author", at: `${entry}:3`, via: `${entry}:3`, reads: ["gh.head", "input"], problems: [], impure: [], mutable: [] },
    { name: "owner", at: `${entry}:4`, via: `${entry}:4`, reads: ["gh.head", "input.x"], problems: [], impure: [], mutable: [] },
  ])
})

test("identifier holds follows a const arrow typed through an imported alias and a function declaration", () => {
  expect(run(`${imports}
${facts}
const owesFix: Holds<Facts, string> = (pr, me) => pr.memory.owed && pr.gh.head === me
function published(pr: Facts) { return !pr.gh.isDraft }
export const owed = rule("doesOweFix", "nothing owed", owesFix)
export const visible = wait("published", "draft", published)`, [])).toEqual([
    { name: "doesOweFix", at: `${entry}:5`, via: `${entry}:5`, reads: ["gh.head", "input", "memory.owed"], problems: [], impure: [], mutable: [] },
    { name: "published", at: `${entry}:6`, via: `${entry}:6`, reads: ["gh.isDraft"], problems: [], impure: [], mutable: [] },
  ])
})

test("destructured parameters and local destructuring retain subject paths", () => {
  expect(run(`${imports}
${facts}
const ready = ({ gh: { head }, memory }: Facts, { x }: { x: string }) => head === x && memory.owed
const published = (pr: Facts) => { const { gh: status } = pr; return !status.isDraft }
export const named = rule("named", "held", ready)
export const visible = rule("visible", "held", published)`, [])).toEqual([
    { name: "named", at: `${entry}:5`, via: `${entry}:5`, reads: ["gh.head", "input.x", "memory.owed"], problems: [], impure: [], mutable: [] },
    { name: "visible", at: `${entry}:6`, via: `${entry}:6`, reads: ["gh.isDraft"], problems: [], impure: [], mutable: [] },
  ])
})

test("engineFor constructors resolve check, guard, wait, and refuse declarations", () => {
  expect(run(`import { engineFor as makeEngine } from "../../lib/rules-engine/table"
${facts}
const engine = makeEngine<Facts>()
const { check: verify, guard } = engine
export const ready = verify("ready", "held", pr => !pr.gh.isDraft)
export const named = guard("named", "held", (pr): pr is Facts & { named: true } => pr.gh.head !== "")
export const waiting = engine.wait("waiting", "held", pr => pr.memory.owed)
export const refused = engine.refuse("refused", "missing", "held", pr => pr.gh.head === "")`, [])).toEqual([
    { name: "ready", at: `${entry}:5`, via: `${entry}:5`, reads: ["gh.isDraft"], problems: [], impure: [], mutable: [] },
    { name: "named", at: `${entry}:6`, via: `${entry}:6`, reads: ["gh.head"], problems: [], impure: [], mutable: [] },
    { name: "waiting", at: `${entry}:7`, via: `${entry}:7`, reads: ["memory.owed"], problems: [], impure: [], mutable: [] },
    { name: "refused", at: `${entry}:8`, via: `${entry}:8`, reads: ["gh.head"], problems: [], impure: [], mutable: [] },
  ])
})

test("a local rule and an unrelated engineFor are ignored", () => {
  expect(run(`${facts}
const rule = (name: string, reason: string, holds: (pr: Facts) => boolean) => holds
const engineFor = () => ({ check: rule })
export const local = rule("local", "held", pr => pr.gh.isDraft)
export const checked = engineFor().check("checked", "held", pr => pr.memory.owed)`, [])).toEqual([])
})

test("import aliases and re-exports preserve rule identity; only entry definitions are reported", () => {
  expect(run(`import { renamed } from "./helpers"
${facts}
export const ready = renamed("ready", "held", (pr: Facts) => !pr.gh.isDraft)`, [
    { path: entry.replace("rules.ts", "helpers.ts"), text: `${imports}
export { rule as renamed } from "../../lib/rules-engine/rules"
export const hidden = rule("hidden", "held", (pr: { secret: boolean }) => pr.secret)` },
  ])).toEqual([{ name: "ready", at: `${entry}:3`, via: `${entry}:3`, reads: ["gh.isDraft"], problems: [], impure: [], mutable: [] }])
})

test("a factory's function-valued parameter reports the call's source position", () => {
  expect(run(`${imports}
${facts}
export const factory = (headOf: (pr: Facts) => string) =>
  rule("ready", "held", (pr: Facts) =>
    headOf(pr) !== "")`, [])).toEqual([
    { name: "ready", at: `${entry}:4`, via: `${entry}:4`, reads: [""], problems: [`${entry}:5: cannot see what headOf reads`], impure: [], mutable: [] },
  ])
})

test("function properties and any callees receiving derived arguments are problems", () => {
  expect(run(`${imports}
${facts}
declare const opaque: { check: (gh: Facts["gh"]) => boolean }
declare const unknown: any
export const ready = rule("ready", "held", (pr: Facts) => opaque.check(pr.gh) && unknown(pr.memory))`, [])).toEqual([
    { name: "ready", at: `${entry}:5`, via: `${entry}:5`, reads: ["gh", "memory"], problems: [
      `${entry}:5: cannot see what opaque.check reads`, `${entry}:5: cannot see what unknown reads`,
    ], impure: [], mutable: [`${entry}:3: reads mutable module-level binding opaque`, `${entry}:4: reads mutable module-level binding unknown`] },
  ])
})

test("opaque callees can only read the primitive subject values they receive", () => {
  for (const type of ["string", "number", "boolean", "bigint", "null", "undefined", "string | number | boolean | bigint | null | undefined"]) {
    const definitions = run(`${imports}
type Subject = { value: ${type} }
declare const opaque: (value: unknown, extra: object) => boolean
export const ready = rule("ready", "held", (s: Subject) => opaque(s.value, {}))`, [])
    expect(definitions[0]!.reads).toEqual(["value"])
    expect(definitions[0]!.problems).toEqual([])
  }
})

test("opaque methods can read primitive receivers without hiding subject reads", () => {
  const definitions = run(`${imports}
interface String { opaque(): boolean }
type Subject = { text: string }
export const ready = rule("ready", "held", (s: Subject) => s.text.opaque())`, [])
  expect(definitions[0]!.reads).toEqual(["text"])
  expect(definitions[0]!.problems).toEqual([])
})

test("opaque primitive arguments retain their paths through imported helpers and fluent calls", () => {
  const helper = entry.replace("rules.ts", "helpers.ts")
  const definitions = run(`${imports}
${facts}
import { digest } from "./helpers"
export const ready = rule("ready", "held", (s: Facts) => digest(s.gh.head) !== "")`, [
    { path: helper, text: `declare const createHash: () => { update(text: string): { digest(): string } }
export const digest = (text: string) => createHash().update(text).digest()` },
  ])
  expect(definitions[0]!.reads).toEqual(["gh.head"])
  expect(definitions[0]!.problems).toEqual([])
})

test("opaque calls still refuse subject objects, arrays, functions, and mixed unions", () => {
  for (const type of ["{ head: string }", "string[]", "() => string", "string | { head: string }", "unknown", "any"]) {
    const definitions = run(`${imports}
type Subject = { value: ${type} }
declare const opaque: (value: unknown) => boolean
export const ready = rule("ready", "held", (s: Subject) => opaque(s.value))`, [])
    expect(definitions[0]!.reads).toEqual(["value"])
    expect(definitions[0]!.problems).toEqual([`${entry}:4: cannot see what opaque reads`])
  }
})

test("primitive arguments cannot excuse a subject object receiver", () => {
  const definitions = run(`${imports}
type Subject = { remote: { check(value: string): boolean }; text: string }
export const ready = rule("ready", "held", (s: Subject) => s.remote.check(s.text))`, [])
  expect(definitions[0]!.reads).toEqual(["remote", "text"])
  expect(definitions[0]!.problems).toEqual([`${entry}:3: cannot see what s.remote.check reads`])
})

test("whole-object operations and pure primitive methods read their source paths", () => {
  expect(run(`${imports}
${facts}
export const ready = rule("ready", "held", (pr: Facts) => Object.keys(pr.memory).length > 0 && Object.values(pr.memory).length > 0 && Object.entries(pr.memory).length > 0 && JSON.stringify(pr.gh) !== "" && ({ ...pr.gh }).head !== "" && pr.gh.head.toLowerCase().includes("a") && Number.isFinite(pr.gh.head.length))`, [])).toEqual([
    { name: "ready", at: `${entry}:3`, via: `${entry}:3`, reads: ["gh", "gh.head", "memory"], problems: [], impure: [], mutable: [] },
  ])
})

test("local functions shadowing builtins are analyzed by their own declarations", () => {
  expect(run(`${imports}
${facts}
const Object = { keys: (gh: Facts["gh"]) => gh.head } as const
export const ready = rule("ready", "held", (pr: Facts) => Object.keys(pr.gh) !== "")`, [])).toEqual([
    { name: "ready", at: `${entry}:4`, via: `${entry}:4`, reads: ["gh.head"], problems: [], impure: [], mutable: [] },
  ])
})

test("recursive helpers terminate while retaining reads on each visited body", () => {
  expect(run(`${imports}
${facts}
function ready(pr: Facts): boolean { return pr.memory.owed || published(pr) }
function published(pr: Facts): boolean { return !pr.gh.isDraft && ready(pr) }
export const check = rule("ready", "held", (pr: Facts) => ready(pr))`, [])).toEqual([
    { name: "ready", at: `${entry}:5`, via: `${entry}:5`, reads: ["gh.isDraft", "memory.owed"], problems: [], impure: [], mutable: [] },
  ])
})

test("a non-literal name is reported at the argument position", () => {
  expect(run(`${imports}
${facts}
const name = "ready"
export const ready = rule(
  name, "held", (pr: Facts) => !pr.gh.isDraft)`, [])).toEqual([
    { name: "name", at: `${entry}:4`, via: `${entry}:4`, reads: ["gh.isDraft"], problems: [`${entry}:5: rule name must be a string literal`], impure: [], mutable: [] },
  ])
})

test("absolute source paths retain their supplied positions and API identity", () => {
  const root = "/virtual/project/"
  expect(analyzeReads({ sources: [
    ...api.map((source) => ({ path: `${root}${source.path}`, text: source.text })),
    { path: `${root}${entry}`, text: `${imports}\n${facts}\nexport const ready = rule("ready", "held", (pr: Facts) => pr.memory.owed)` },
  ], libs, links: [], entries: [`${root}${entry}`] })).toEqual([
    { name: "ready", at: `${root}${entry}:3`, via: `${root}${entry}:3`, reads: ["memory.owed"], problems: [], impure: [], mutable: [] },
  ])
})

test("array chains and readonly arrays keep the array boundary", () => {
  expect(run(`${imports}
type Facts = { gh: { threads: readonly { resolved: boolean }[] } }
export const ready = rule("ready", "held", (pr: Facts) => pr.gh.threads.filter(thread => thread.resolved).some(thread => thread.resolved))`, [])).toEqual([
    { name: "ready", at: `${entry}:3`, via: `${entry}:3`, reads: ["gh.threads"], problems: [], impure: [], mutable: [] },
  ])
})

test("array callbacks retain captured reads through calls and local aliases", () => {
  expect(run(`${imports}
${facts}
const nonempty = (threads: Facts["gh"]["threads"]) => threads.length > 0
export const direct = rule("direct", "held", (pr: Facts) => pr.gh.threads.filter(thread => thread.resolved && pr.memory.owed).some(thread => thread.resolved))
export const helper = rule("helper", "held", (pr: Facts) => nonempty(pr.gh.threads.filter(thread => thread.resolved && pr.memory.owed)))
export const alias = rule("alias", "held", (pr: Facts) => { const threads = pr.gh.threads.filter(thread => thread.resolved && pr.memory.owed); return threads.length > 0 })`, [])).toEqual([
    { name: "direct", at: `${entry}:4`, via: `${entry}:4`, reads: ["gh.threads", "memory.owed"], problems: [], impure: [], mutable: [] },
    { name: "helper", at: `${entry}:5`, via: `${entry}:5`, reads: ["gh.threads", "memory.owed"], problems: [], impure: [], mutable: [] },
    { name: "alias", at: `${entry}:6`, via: `${entry}:6`, reads: ["gh.threads", "memory.owed"], problems: [], impure: [], mutable: [] },
  ])
})

test("a computed index retains its own subject and input reads", () => {
  expect(run(`${imports}
${facts}
export const indexed = rule("indexed", "held", (pr: Facts, me: { index: number }) => pr.gh.threads[me.index].resolved)`, [])).toEqual([
    { name: "indexed", at: `${entry}:3`, via: `${entry}:3`, reads: ["gh.threads", "input.index"], problems: [], impure: [], mutable: [] },
  ])
})

test("problems in imported helpers point to the helper file", () => {
  const helper = entry.replace("rules.ts", "helpers.ts")
  expect(run(`${imports}
${facts}
import { ready } from "./helpers"
export const check = rule("ready", "held", (pr: Facts) => ready(pr.gh))`, [
    { path: helper, text: `declare const probe: (value: unknown) => boolean
export const ready = (gh: { head: string }) =>
  probe(gh)` },
  ])).toEqual([
    { name: "ready", at: `${entry}:4`, via: `${entry}:4`, reads: ["gh"], problems: [`${helper}:3: cannot see what probe reads`], impure: [], mutable: [`${helper}:1: reads mutable module-level binding probe`] },
  ])
})

test("clock and randomness retain nearby subject reads and are recorded as impure", () => {
  expect(run(`${imports}
${facts}
export const ready = rule("ready", "held", (pr: Facts) => Math.max(Number(pr.gh.head), Date.now(), Math.random(), Number(new Date()), Number(new Date(pr.gh.head))) > 0)`, [])).toEqual([
    { name: "ready", at: `${entry}:3`, via: `${entry}:3`, reads: ["gh.head"], problems: [], mutable: [], impure: [
      `${entry}:3: Date.now`, `${entry}:3: Math.random`, `${entry}:3: new Date`,
    ] },
  ])
})

test("Map and Set methods read the subject collection without a problem", () => {
  expect(run(`${imports}
type Facts = { memory: { byId: Map<string, boolean>; seen: Set<string> }; id: string }
export const ready = rule("ready", "held", (pr: Facts) => pr.memory.byId.get(pr.id) === true && pr.memory.seen.has(pr.id))`, [])).toEqual([
    { name: "ready", at: `${entry}:3`, via: `${entry}:3`, reads: ["id", "memory.byId", "memory.seen"], problems: [], impure: [], mutable: [] },
  ])
})

test("standard utility types preserve the array read boundary", () => {
  expect(run(`${imports}
type Facts = { memory: Record<string, Awaited<Promise<{ resolved: boolean }[]>>> }
export const ready = rule("ready", "held", (pr: Facts) => pr.memory.pending.some(item => item.resolved))`, [])).toEqual([
    { name: "ready", at: `${entry}:3`, via: `${entry}:3`, reads: ["memory.pending"], problems: [], impure: [], mutable: [] },
  ])
})

test("an entry missing from the supplied sources throws an Error naming it", () => {
  const missing = entry.replace("rules.ts", "missing.ts")
  expect(() => analyzeReads({ sources: api, libs, links: [], entries: [missing] })).toThrow(new Error(`Entry source not found: ${missing}`))
})

test("builtin names on opaque objects do not conceal unresolved calls", () => {
  expect(run(`${imports}
${facts}
declare const Math: { max: (value: unknown) => boolean }
declare const Object: { keys: (value: unknown) => boolean }
export const ready = rule("ready", "held", (pr: Facts) => Math.max(pr.gh) && Object.keys(pr.memory))`, [])).toEqual([
    { name: "ready", at: `${entry}:5`, via: `${entry}:5`, reads: ["gh", "memory"], problems: [
      `${entry}:5: cannot see what Math.max reads`, `${entry}:5: cannot see what Object.keys reads`,
    ], impure: [], mutable: [`${entry}:3: reads mutable module-level binding Math`, `${entry}:4: reads mutable module-level binding Object`] },
  ])
})

test("aliases of standard calls retain their declaration identity", () => {
  const helper = entry.replace("rules.ts", "helpers.ts")
  expect(run(`${imports}
${facts}
import { sample } from "./helpers"
const keys = Object.keys
const number = Number
const ceil = Math.ceil
export const ready = rule("ready", "held", (pr: Facts) => keys(pr.memory).length > 0 && ceil(number(pr.gh.head)).toFixed(0) !== "" && sample(pr.gh.head) > 0)`, [
    { path: helper, text: `const now = Date.now
const random = Math.random
const Clock = Date
export const sample = (head: string) => now() + random() + Number(new Clock(head))` },
  ])).toEqual([
    { name: "ready", at: `${entry}:7`, via: `${entry}:7`, reads: ["gh.head", "memory"], problems: [], mutable: [], impure: [
      `${helper}:4: Date.now`, `${helper}:4: Math.random`, `${helper}:4: new Date`,
    ] },
  ])
})

test("local clock and randomness names follow their bodies without being marked impure", () => {
  expect(run(`${imports}
${facts}
const Math = { random: (gh: Facts["gh"]) => gh.isDraft } as const
const Date = { now: (memory: Facts["memory"]) => memory.owed } as const
export const ready = rule("ready", "held", (pr: Facts) => Math.random(pr.gh) && Date.now(pr.memory))`, [])).toEqual([
    { name: "ready", at: `${entry}:5`, via: `${entry}:5`, reads: ["gh.isDraft", "memory.owed"], problems: [], impure: [], mutable: [] },
  ])
})


test("directory aliases resolve imports to canonical constructor declarations", () => {
  const alias = "examples/stations/brian/stations/fixture/lib"
  expect(analyzeReads({ sources: [...api, { path: entry, text: `import { rule } from "./lib/rules-engine/rules"
${facts}
export const ready = rule("ready", "held", (pr: Facts) => pr.gh.head !== "")` }], libs, links: [{ from: alias, to: "examples/stations/brian/lib" }], entries: [entry] })).toEqual([
    { name: "ready", at: `${entry}:3`, via: `${entry}:3`, reads: ["gh.head"], problems: [], impure: [], mutable: [] },
  ])
})

test("transitive constructor wrappers map reordered name and holds parameters", () => {
  expect(run(`${imports}
${facts}
const wrap = (holds: Holds<Facts, string>, name: string) => rule(name, "held", holds)
const again = (name: string, holds: Holds<Facts, string>) => wrap(holds, name)
export const ready = again("ready", (pr) => pr.memory.owed)`, [])).toEqual([
    { name: "ready", at: `${entry}:5`, via: `${entry}:5`, reads: ["memory.owed"], problems: [], impure: [], mutable: [] },
  ])
})

test("called factories bind function parameters and report definitions once per entry call", () => {
  const helper = entry.replace("rules.ts", "helpers.ts")
  expect(run(`${imports}
${facts}
import { make } from "./helpers"
const headOf = (pr: Facts) => pr.gh.head
const draftOf = (pr: Facts) => String(pr.gh.isDraft)
export const { ready } = make(headOf, "ready")
export const other = make(draftOf, "other")`, [{ path: helper, text: `${imports}
${facts}
export const make = (headOf: (pr: Facts) => string, name: string) => ({
  ready: rule(name, "held", (pr: Facts) => headOf(pr) !== ""),
})` }])).toEqual([
    { name: "ready", at: `${helper}:4`, via: `${entry}:6`, reads: ["gh.head"], problems: [], impure: [], mutable: [] },
    { name: "other", at: `${helper}:4`, via: `${entry}:7`, reads: ["gh.isDraft"], problems: [], impure: [], mutable: [] },
  ])
})

test("unresolvable factory arguments remain problems at the read site", () => {
  const helper = entry.replace("rules.ts", "helpers.ts")
  expect(run(`${imports}
${facts}
import { make } from "./helpers"
declare const opaque: (pr: Facts) => string
export const ready = make(opaque)`, [{ path: helper, text: `${imports}
${facts}
export const make = (headOf: (pr: Facts) => string) =>
  rule("ready", "held", (pr: Facts) => headOf(pr) !== "")` }])).toEqual([
    { name: "ready", at: `${helper}:4`, via: `${entry}:5`, reads: [""], problems: [`${helper}:4: cannot see what headOf reads`], impure: [], mutable: [] },
  ])
})

test("mutable module state reached through helpers and constant aliases is reported", () => {
  expect(run(`${imports}
${facts}
let wall = 0
const alias = wall
const up = (pr: Facts) => alias < Number(pr.gh.head)
export const ready = rule("ready", "held", up)`, [])).toEqual([
    { name: "ready", at: `${entry}:6`, via: `${entry}:6`, reads: ["gh.head"], problems: [], impure: [], mutable: [`${entry}:3: reads mutable module-level binding wall`] },
  ])
})

test("optional access includes the nullable base read even when the chain continues", () => {
  expect(run(`${imports}
type Facts = { memory: { landing: { by: string; stamp: string } | null } }
export const ready = rule("ready", "held", (pr: Facts) => pr.memory.landing?.by === "fix" && pr.memory.landing.stamp === "a")`, [])).toEqual([
    { name: "ready", at: `${entry}:3`, via: `${entry}:3`, reads: ["memory.landing", "memory.landing.by", "memory.landing.stamp"], problems: [], impure: [], mutable: [] },
  ])
})

test("local factories forwarded through another factory emit only bound entry instances", () => {
  expect(run(`${imports}
${facts}
const make = (headOf: (pr: Facts) => string, name: string) => rule(name, "held", (pr: Facts) => headOf(pr) !== "")
const forward = (headOf: (pr: Facts) => string, name: string) => make(headOf, name)
const headOf = (pr: Facts) => pr.gh.head
export const ready = forward(headOf, "ready")`, [])).toEqual([
    { name: "ready", at: `${entry}:3`, via: `${entry}:6`, reads: ["gh.head"], problems: [], impure: [], mutable: [] },
  ])
})

test("a factory-bound function remains visible when a read helper forwards it", () => {
  const helper = entry.replace("rules.ts", "helpers.ts")
  expect(run(`${imports}
${facts}
import { make } from "./helpers"
const headOf = (pr: Facts) => pr.gh.head
export const ready = make(headOf)`, [{ path: helper, text: `${imports}
${facts}
const read = (subject: Facts, get: (pr: Facts) => string) => get(subject)
export const make = (headOf: (pr: Facts) => string) => ({
  ready: rule("ready", "held", (pr: Facts) => read(pr, headOf)),
})` }])).toEqual([
    { name: "ready", at: `${helper}:5`, via: `${entry}:5`, reads: ["gh.head"], problems: [], impure: [], mutable: [] },
  ])
})

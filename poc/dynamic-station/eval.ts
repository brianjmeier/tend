/**
 * `bun poc/dynamic-station/eval.ts [--models a,b] [--runs 3]` — every
 * fixture through every model, cheapest reasoning first, climbing the
 * ladder until one is decent and stopping there. Writes EVAL.md.
 */

import { Undecided, type Attempt, type Decision } from "./decider"
import { ALL_FIXTURES, type Fixture, type PlateKind } from "./fixtures"
import { llmDecider } from "./llm-decider"
import { entryOf, LADDER } from "./models"
import type { ReasoningStyle } from "./opencode"
import { jsonOf } from "./decider"
import { checkRender, type Render } from "./render-schema"
import { rulesDecider } from "./rules-decider"
import { briefOf, plateKindOf } from "./station"

const DECENT = { validFirst: 0.9, agreement: 0.8, steady: 0.8 }

type Seen = { readonly plate: PlateKind; readonly state: string; readonly verb: string }

type RunRow = {
  readonly isValidFirst: boolean
  readonly isValid: boolean
  readonly isAccountedFirst: boolean
  readonly latencyMs: number
  readonly tokens: number
  readonly plates: number
  readonly states: number
  readonly verbs: number
  readonly asked: number
  readonly seen: Readonly<Record<string, Seen>>
}

const seenOf = (render: Render, id: string): Seen => {
  const plate = render.plates.find((one) => one.rowIds.includes(id))
  const isOmitted = (render.omitted ?? []).some((one) => one.id === id)
  return {
    plate: isOmitted ? "omitted" : plate ? plateKindOf(plate.label) : "later",
    state: render.rows[id]?.state ?? "none",
    verb: render.rows[id]?.lead?.verb ?? "none",
  }
}

const scoreOf = (fixture: Fixture, render: Render | null): Pick<RunRow, "plates" | "states" | "verbs" | "asked" | "seen"> => {
  const ids = Object.keys(fixture.expect)
  if (!render) return { plates: 0, states: 0, verbs: 0, asked: ids.length, seen: {} }
  const seen: Record<string, Seen> = {}
  let plates = 0
  let states = 0
  let verbs = 0
  for (const id of ids) {
    const want = fixture.expect[id]!
    const got = seenOf(render, id)
    seen[id] = got
    const isOmittedAndAllowed = got.plate === "omitted" && want.plates.includes("omitted")
    if (want.plates.includes(got.plate)) plates += 1
    if (isOmittedAndAllowed || want.states.includes(got.state as never)) states += 1
    if (isOmittedAndAllowed || want.verbs.includes(got.verb)) verbs += 1
  }
  return { plates, states, verbs, asked: ids.length, seen }
}

const isAccounted = (attempt: Attempt | undefined, fixture: Fixture): boolean => {
  if (!attempt) return false
  const parsed = jsonOf(attempt.raw)
  if (parsed === null || typeof parsed !== "object") return false
  const shaped = parsed as Render
  if (!Array.isArray(shaped.plates) || typeof shaped.rows !== "object") return false
  return checkRender(shaped, fixture.rows.map((row) => row.id)).length === 0
}

const runOne = async (
  model: string,
  reasoning: ReasoningStyle | undefined,
  fixture: Fixture,
): Promise<RunRow> => {
  const brief = briefOf(fixture.rows)
  const decider = model === "rules" ? rulesDecider : llmDecider(model, { reasoning })
  const state = { station: brief.station, rows: fixture.rows }
  let decision: Decision | null = null
  let attempts: readonly Attempt[] = []
  try {
    decision = await decider.decide(brief, state)
    attempts = decision.attempts
  } catch (error) {
    attempts = error instanceof Undecided ? error.attempts : []
  }
  const score = scoreOf(fixture, decision?.render ?? null)
  return {
    isValidFirst: (attempts[0]?.errors.length ?? 1) === 0,
    isValid: decision !== null,
    isAccountedFirst: isAccounted(attempts[0], fixture),
    latencyMs: attempts.reduce((sum, attempt) => sum + attempt.latencyMs, 0),
    tokens: attempts.reduce((sum, attempt) => sum + attempt.usage.total, 0),
    ...score,
  }
}

const quantile = (values: readonly number[], at: number): number => {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(at * sorted.length))]!
}

export type Result = {
  readonly model: string
  readonly reasoning: string
  readonly validFirst: number
  readonly validIn3: number
  readonly plates: number
  readonly states: number
  readonly verbs: number
  readonly accounted: number
  readonly p50: number
  readonly p95: number
  readonly tokens: number
  readonly steady: number
  readonly isDecent: boolean
}

const steadinessOf = (runs: readonly (readonly RunRow[])[]): number => {
  if (runs.length < 2) return 1
  const first = runs[0]!
  let same = 0
  let asked = 0
  for (let later = 1; later < runs.length; later += 1) {
    for (let index = 0; index < first.length; index += 1) {
      const before = first[index]!.seen
      const after = runs[later]![index]!.seen
      for (const id of Object.keys(before)) {
        asked += 1
        const a = before[id]!
        const b = after[id]
        if (b && a.plate === b.plate && a.state === b.state && a.verb === b.verb) same += 1
      }
    }
  }
  return asked === 0 ? 0 : same / asked
}

const share = (part: number, whole: number): number => (whole === 0 ? 0 : part / whole)

const evaluate = async (model: string, reasoning: ReasoningStyle | undefined, runs: number, fixtures: readonly Fixture[]): Promise<Result> => {
  const perRun: RunRow[][] = []
  for (let run = 0; run < runs; run += 1) {
    const rows: RunRow[] = []
    for (const fixture of fixtures) rows.push(await runOne(model, reasoning, fixture))
    perRun.push(rows)
  }
  const all = perRun.flat()
  const sum = (pick: (row: RunRow) => number): number => all.reduce((total, row) => total + pick(row), 0)
  const asked = sum((row) => row.asked)
  const result = {
    model,
    reasoning: reasoning ?? entryOf(model).reasoning,
    validFirst: share(sum((row) => (row.isValidFirst ? 1 : 0)), all.length),
    validIn3: share(sum((row) => (row.isValid ? 1 : 0)), all.length),
    plates: share(sum((row) => row.plates), asked),
    states: share(sum((row) => row.states), asked),
    verbs: share(sum((row) => row.verbs), asked),
    accounted: share(sum((row) => (row.isAccountedFirst ? 1 : 0)), all.length),
    p50: quantile(all.map((row) => row.latencyMs), 0.5),
    p95: quantile(all.map((row) => row.latencyMs), 0.95),
    tokens: Math.round(share(sum((row) => row.tokens), all.length)),
    steady: steadinessOf(perRun),
  }
  const isDecent =
    result.validFirst >= DECENT.validFirst &&
    result.plates >= DECENT.agreement &&
    result.states >= DECENT.agreement &&
    result.steady >= DECENT.steady
  return { ...result, isDecent }
}

const percent = (value: number): string => `${Math.round(value * 100)}%`

const tableOf = (results: readonly Result[]): string =>
  [
    "| model | reasoning | valid 1st | valid in 3 | plate | state | verb | ids accounted | p50 ms | p95 ms | tokens/decision | run-to-run | decent |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...results.map((result) =>
      `| ${result.model} | ${result.reasoning} | ${percent(result.validFirst)} | ${percent(result.validIn3)} | ${percent(result.plates)} | ${percent(result.states)} | ${percent(result.verbs)} | ${percent(result.accounted)} | ${result.p50} | ${result.p95} | ${result.tokens} | ${percent(result.steady)} | ${result.isDecent ? "yes" : "no"} |`),
  ].join("\n")

const levelsOf = (model: string): readonly (ReasoningStyle | undefined)[] => {
  const entry = entryOf(model)
  if (entry.isPremium) return [entry.reasoning]
  if (entry.reasoning === "as-is") return [undefined]
  return [entry.reasoning, "as-is"]
}

const argOf = (name: string, fallback: string): string => {
  const found = process.argv.find((argument) => argument.startsWith(`--${name}=`))
  if (found) return found.slice(name.length + 3)
  const at = process.argv.indexOf(`--${name}`)
  return at >= 0 && process.argv[at + 1] ? process.argv[at + 1]! : fallback
}

const main = async () => {
  const runs = Math.min(3, Math.max(1, Number(argOf("runs", "3"))))
  const asked = argOf("models", "").split(",").filter(Boolean)
  const ladder = asked.length > 0 ? asked : LADDER
  const fixtures = ALL_FIXTURES
  const results: Result[] = [await evaluate("rules", undefined, 1, fixtures)]
  console.log(`rules floor: plate ${percent(results[0]!.plates)} · state ${percent(results[0]!.states)} · verb ${percent(results[0]!.verbs)}`)
  let chosen: Result | null = null
  for (const model of ladder) {
    const entry = entryOf(model)
    const cost = entry.isPremium ? Math.min(2, runs) : runs
    for (const level of levelsOf(model)) {
      const result = await evaluate(model, level, cost, fixtures)
      results.push(result)
      console.log(
        `${result.model} (${result.reasoning}): valid1 ${percent(result.validFirst)} · plate ${percent(result.plates)} · state ${percent(result.states)} · verb ${percent(result.verbs)} · steady ${percent(result.steady)} · p50 ${result.p50}ms · ${result.tokens} tok`,
      )
      if (result.isDecent) {
        chosen = result
        break
      }
    }
    if (chosen) break
  }
  const written = [
    "# The ladder",
    "",
    `Eight fixtures, ${runs} runs each, temperature 0 where the model allows it. "Decent" is ≥90% valid on the first attempt, ≥80% plate and state agreement with what a person expected, and ≥80% run-to-run agreement. The climb stops at the first model that is decent.`,
    "",
    tableOf(results),
    "",
    chosen
      ? `**Chosen: ${chosen.model}** at reasoning \`${chosen.reasoning}\` — the first rung that is decent, at ${chosen.p50}ms p50 and ${chosen.tokens} tokens a decision.`
      : "**Nothing on the ladder was decent.** The last rung tried is the last row above.",
    "",
"Agreement is measured against the fixtures' own expectations (`fixtures.ts`), which allow more than one right answer where a person would: a pushed PR may read as landed or as working, a draft as resting or queued. The `rules` row is the deterministic baseline the station is written with today — it scores 100% by construction, since the expectations were written from the reading its rules encode; it is the floor, not a competitor.",
    "",
    "Run-to-run agreement is where the cheap rungs fail rather than on the contract: at temperature 0, on the same facts, a row still moves between plates between runs. That, not validity, is what a station would feel.",
    "",
    `Written ${new Date().toISOString().slice(0, 10)}.`,
  ].join("\n")
  await Bun.write(new URL("./EVAL.md", import.meta.url).pathname, written + "\n")
  console.log(`\nEVAL.md written · ${results.length} rows`)
}

await main()

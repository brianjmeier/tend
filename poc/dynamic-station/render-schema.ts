/**
 * The render contract a station consumes, derived from the question
 * vocabulary, plus the cross-field checks a schema cannot see. Both speak
 * the same plain words, and both end up in one numbered list a model can
 * act on.
 */

import { ParseResult, Schema } from "effect"

import type { LifeState } from "../../packages/protocol/src/presentation"
import { answerSchema, choice, noul, schemaOf, score, text, type Question } from "./questions"

/** The kit's dot vocabulary (packages/kit/src/primitives.tsx), exactly. */
export const LIFE_STATES = [
  "working",
  "settled",
  "queued",
  "needs",
  "returned",
  "resting",
  "gone",
  "broken",
  "lost",
] as const satisfies readonly LifeState[]

export const ATTENTION_LEVELS = ["nothing to do", "someday", "soon", "now"] as const

export type Lead = { readonly verb: string; readonly label: string }

export type RenderRow = {
  readonly state: LifeState
  readonly word: string
  readonly name: string
  readonly second?: string
  readonly chips?: readonly string[]
  readonly attention: number
  readonly needsYou: number
  readonly lead?: Lead
}

export type Render = {
  readonly plates: readonly { readonly label: string; readonly rowIds: readonly string[] }[]
  readonly rows: Readonly<Record<string, RenderRow>>
  readonly omitted?: readonly { readonly id: string; readonly why: string }[]
  readonly note?: string
}

/** What a station asks of every row it draws. */
export const rowQuestions = (verbs: readonly string[], plates: readonly string[]): readonly Question[] => [
  choice("plate", "which plate this row reads under", [...plates, "omitted"]),
  choice("state", "the dot the row wears", LIFE_STATES),
  text("word", "the state in the station's own word", 24, { isLower: true }),
  text("name", "what the row is, as a person would say it", 80),
  text("second", "the specific reason this row stands where it does", 140),
  text("chip", "one small fact worth a chip", 20),
  score("attention", "how much of the person's attention this row asks for", ATTENTION_LEVELS),
  noul("needsYou", "the next move on this row is the person's own"),
  choice("lead.verb", "the one press the row leads with", verbs),
  text("lead.label", "what that press says", 24),
]

/** What a station asks once, about the page as a whole. */
export const stationQuestions = (plates: readonly string[]): readonly Question[] => [
  choice("firstPlate", "the plate the person reads first", plates),
  text("note", "one sentence about the page, if anything is worth saying", 140),
]

const byId = (questions: readonly Question[]): Readonly<Record<string, Question>> =>
  Object.fromEntries(questions.map((question) => [question.id, question]))

export const renderSchemaOf = (verbs: readonly string[], plates: readonly string[]) => {
  const q = byId(rowQuestions(verbs, plates))
  const s = byId(stationQuestions(plates))
  const Row = Schema.Struct({
    state: schemaOf(q.state!),
    word: schemaOf(q.word!),
    name: schemaOf(q.name!),
    second: Schema.optional(schemaOf(q.second!)),
    chips: Schema.optional(Schema.Array(schemaOf(q["chip"]!)).pipe(Schema.maxItems(4))),
    attention: schemaOf(q.attention!),
    needsYou: schemaOf(q.needsYou!),
    lead: Schema.optional(Schema.Struct({ verb: schemaOf(q["lead.verb"]!), label: schemaOf(q["lead.label"]!) })),
  })
  return Schema.Struct({
    plates: Schema.Array(Schema.Struct({ label: Schema.String, rowIds: Schema.Array(Schema.String) })),
    rows: Schema.Record({ key: Schema.String, value: Row }),
    omitted: Schema.optional(
      Schema.Array(Schema.Struct({ id: Schema.String, why: Schema.String.pipe(Schema.maxLength(80)) })),
    ),
    note: Schema.optional(schemaOf(s.note!)),
  })
}

const decodeErrors = (error: ParseResult.ParseError): string[] => {
  const issues = ParseResult.ArrayFormatter.formatErrorSync(error)
  if (issues.length === 0) return [ParseResult.TreeFormatter.formatErrorSync(error)]
  const seen = new Map<string, string>()
  for (const issue of issues) {
    if (issue.message.startsWith("Expected undefined")) continue
    const where = issue.path.length === 0 ? "the answer" : issue.path.join(".")
    if (!seen.has(where)) seen.set(where, `${where}: ${issue.message}`)
  }
  return [...seen.values()]
}

const plateProblems = (render: Render): string[] => {
  const problems: string[] = []
  const labels = new Set<string>()
  for (const plate of render.plates) {
    if (plate.rowIds.length === 0) problems.push(`the plate "${plate.label}" holds no rows — leave it out instead`)
    if (labels.has(plate.label)) problems.push(`two plates are both called "${plate.label}" — every plate label is its own`)
    labels.add(plate.label)
  }
  return problems
}

const placementProblems = (render: Render, rowIds: readonly string[]): string[] => {
  const problems: string[] = []
  const known = new Set(rowIds)
  const placed = new Map<string, number>()
  for (const plate of render.plates) {
    for (const id of plate.rowIds) placed.set(id, (placed.get(id) ?? 0) + 1)
  }
  for (const left of render.omitted ?? []) placed.set(left.id, (placed.get(left.id) ?? 0) + 1)
  for (const id of placed.keys()) {
    if (!known.has(id)) problems.push(`"${id}" is not one of the rows you were given — drop it`)
  }
  for (const id of rowIds) {
    const count = placed.get(id) ?? 0
    if (count === 0) problems.push(`row "${id}" is in no plate and not omitted — every row you were given needs a home`)
    if (count > 1) problems.push(`row "${id}" appears ${count} times — a row stands in exactly one place`)
  }
  for (const id of rowIds) {
    const isOmitted = (render.omitted ?? []).some((left) => left.id === id)
    if (!isOmitted && !render.rows[id]) problems.push(`row "${id}" has no entry under "rows" — draw it or omit it`)
  }
  for (const id of Object.keys(render.rows)) {
    if (!known.has(id)) problems.push(`"${id}" under "rows" is not one of the rows you were given — drop it`)
  }
  return problems
}

/** Everything a schema cannot see: who is placed where, and how often. */
export const checkRender = (render: Render, rowIds: readonly string[]): string[] => [
  ...plateProblems(render),
  ...placementProblems(render, rowIds),
]

export const feedbackOf = (errors: readonly string[]): string =>
  errors.map((error, index) => `${index + 1}. ${error}`).join("\n")

export type Validation = { readonly render: Render | null; readonly errors: readonly string[] }

export const validateRender = (
  value: unknown,
  { verbs, plates, rowIds }: { verbs: readonly string[]; plates: readonly string[]; rowIds: readonly string[] },
): Validation => {
  const decoded = Schema.decodeUnknownEither(renderSchemaOf(verbs, plates), { errors: "all" })(value)
  if (decoded._tag === "Left") return { render: null, errors: decodeErrors(decoded.left) }
  const render = decoded.right as unknown as Render
  const errors = checkRender(render, rowIds)
  if (errors.length > 0) return { render: null, errors }
  return { render, errors: [] }
}

export const answerSchemaOf = (verbs: readonly string[], plates: readonly string[]) =>
  answerSchema(rowQuestions(verbs, plates))

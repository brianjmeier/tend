import type { z } from "zod/v4"

import { KIT_ROOT, LANGUAGE_OF, partNamed, TENDS_OWN, type Writer } from "./kit"
import { depthOf, doesIn, Do, placedIn, saidIn, type Parsed, type Said } from "./language"
import { actionsOf, wordOf, type Holds, type Part } from "./part"

export const DEEPEST = 64

export const MOST_STATEMENTS = 500

export const MOST_PARTS = 2000

export const DEEPEST_PARTS = 32

export type Problem =
  | { readonly about: "part"; readonly statement: string; readonly part: string; readonly message: string }
  | { readonly about: "statement"; readonly statement: string; readonly message: string }
  | { readonly about: "text"; readonly message: string }

const LITERAL = "a description is literal"

const START = "a description starts with root = Stack(...)"

const TENDS_UNNAMED = "belongs to Tend's own screens, so a garden's description cannot name it"

const TENDS = `${TENDS_UNNAMED} and it is left out`

const tendsOwn = (problem: Problem): Problem => (problem.about === "part" && TENDS_OWN.some((part) => part.name === problem.part) ? { ...problem, message: TENDS } : problem)

export const refusedAtWrite = (problem: Problem): Problem => (problem.message === TENDS ? { ...problem, message: TENDS_UNNAMED } : problem)

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null

const isWord = (value: unknown): boolean => typeof value === "string" || typeof value === "number" || typeof value === "boolean"

const shapeOf = (part: Part): Readonly<Record<string, z.ZodType>> => part.props.shape as Readonly<Record<string, z.ZodType>>

const isAction = (part: Part, key: string): boolean => actionsOf(part).includes(key)

const whatSaid = (said: Said): string => (said.kind === "call" ? `calls @${said.name}` : said.says)

export const heldBy = (holds: Holds, child: unknown): boolean => {
  const placed = placedIn(child)
  return holds === "any" || (holds !== "none" && placed !== null && holds.includes(placed.part))
}

const isPlain = (value: unknown): boolean => isWord(value) || (Array.isArray(value) && value.every(isPlain))

const partsDeepIn = (value: unknown, path: readonly string[]): readonly (readonly [string, string])[] => {
  if (Array.isArray(value)) return value.flatMap((each, at) => partsDeepIn(each, [...path, String(at)]))
  const placed = placedIn(value)
  return placed !== null && path.length > 2 ? [[path.join("/"), placed.part]] : []
}

const valueAt = (value: unknown, path: readonly PropertyKey[]): unknown => path.reduce<unknown>((at, key) => (isObject(at) ? (at as Readonly<Record<PropertyKey, unknown>>)[key] : undefined), value)

const saidByTheParser = (value: unknown, issue: z.core.$ZodIssue): boolean => issue.code === "invalid_type" && issue.path.length === 1 && valueAt(value, issue.path) !== undefined

const plainKeys = (part: Part): readonly (readonly [string, z.ZodType])[] => Object.entries(shapeOf(part)).filter(([key]) => key !== "children" && !isAction(part, key))

const keysWrong = (part: Part, props: Readonly<Record<string, unknown>>): readonly string[] =>
  plainKeys(part).flatMap(([key, schema]) => {
    const value = props[key]
    if (!isPlain(value)) return partsDeepIn(value, [key]).map(([at, put]) => `"${at}" holds words, so the ${put} put in it leaves this ${part.name} out`)
    const checked = schema.safeParse(value)
    if (checked.success) return []
    const issues = Array.isArray(value) ? checked.error.issues.filter((issue) => !saidByTheParser(value, issue)) : checked.error.issues
    return issues.map((issue) => `"${[key, ...issue.path.map(String)].join("/")}": ${issue.message}`)
  })

const disagreeing = (part: Part, props: Readonly<Record<string, unknown>>): readonly string[] => {
  const checked = part.props.safeParse(props)
  return checked.success ? [] : checked.error.issues.filter((issue) => issue.path.length === 0).map((issue) => issue.message)
}

export const wordsWrong = (part: Part, props: Readonly<Record<string, unknown>>): readonly string[] => {
  const own = keysWrong(part, props)
  return own.length > 0 ? own : disagreeing(part, props)
}

const actionWrong = (part: Part, key: string, value: unknown): readonly string[] => {
  const said = saidIn(value)
  if (said === null) return []
  if (said.kind === "call" && said.name === Do.name) return said.does === null ? [`"${key}": @${Do.name} holds the whole sentence its Tendy is told when it is pressed, and this one says nothing, so this ${part.name} is left out`] : []
  const named = said.kind === "call" ? `@${said.name}` : said.says
  return [`"${key}": only @${Do.name}("sentence") is the kit's own, so ${named} does nothing here and this ${part.name} is left out`]
}

const wordless = (part: Part, props: Readonly<Record<string, unknown>>, key: string): readonly string[] => (wordOf(part, props, key) === null ? [`"${key}": this ${part.name} gives the person no word to press, so it is left out`] : [])

const valueWrong = (key: string, value: unknown): readonly string[] => {
  const values = Array.isArray(value) ? value : [value]
  return values.flatMap((each) => [saidIn(each)].filter((said) => said !== null)).map((said) => `"${key}" ${whatSaid(said)}; ${LITERAL}`)
}

const childrenWrong = (part: Part, props: Readonly<Record<string, unknown>>): readonly string[] => {
  const children = Array.isArray(props.children) ? props.children : []
  return children
    .filter((child) => saidIn(child) === null && (placedIn(child) === null || !heldBy(part.holds, child)))
    .map((child) => placedIn(child))
    .map((placed) => (placed === null ? "holds only parts, so the value put in it is left out" : `holds only ${[part.holds].flat().join(", ")}, so the ${placed.part} put in it is left out`))
}

export type Found = { readonly problem: Problem; readonly spoils: boolean; readonly props?: Readonly<Record<string, unknown>> }

const leaves = (problem: Problem): Found => ({ problem, spoils: false })

const spoils = (problem: Problem): Found => ({ problem, spoils: true })

const foundIn = (part: Part, props: Readonly<Record<string, unknown>>, at: (message: string) => Problem): readonly Found[] => {
  const words = wordsWrong(part, props)
  const named = (key: string): readonly string[] => (words.length === 0 ? wordless(part, props, key) : [])
  return [
    ...words.map((message) => leaves(at(message))),
    ...Object.entries(props).flatMap(([key, value]) => (isAction(part, key) ? [...actionWrong(part, key, value), ...named(key)] : valueWrong(key, value))).map((message) => spoils(at(message))),
    ...childrenWrong(part, props).map((message) => leaves(at(message))),
  ]
}

const walked = (value: unknown, statement: string): readonly Found[] => {
  if (Array.isArray(value)) return value.flatMap((each) => walked(each, statement))
  const placed = placedIn(value)
  if (placed === null) return []
  const here = placed.statement ?? statement
  const part = partNamed(placed.part)
  const own = part === undefined ? [] : foundIn(part, placed.props, (message) => ({ about: "part", statement: here, part: placed.part, message }))
  return [...own.map((one) => ({ ...one, props: placed.props })), ...Object.values(placed.props).flatMap((each) => walked(each, here))]
}

const sizeOf = (root: unknown): { readonly parts: number; readonly deepest: number } => {
  let parts = 0
  let deepest = 0
  const visit = (value: unknown, depth: number): void => {
    if (parts > MOST_PARTS || deepest > DEEPEST_PARTS) return
    if (Array.isArray(value)) {
      value.forEach((each) => visit(each, depth))
      return
    }
    const placed = placedIn(value)
    if (placed === null) return
    parts += 1
    deepest = Math.max(deepest, depth)
    Object.values(placed.props).forEach((each) => visit(each, depth + 1))
  }
  visit(root, 0)
  return { parts, deepest }
}

const whole = (message: string): Problem => ({ about: "text", message })

const about = (statement: string, message: string): Problem => ({ about: "statement", statement, message })

const statementsOf = (parsed: Parsed): readonly Found[] => [
  ...parsed.variables.map((name) => spoils(about(name, `is a $variable; ${LITERAL}, so write its value where it is used`))),
  ...parsed.queries.map((name) => spoils(about(name, `is a Query; ${LITERAL} and reaches no data`))),
  ...parsed.mutations.map((name) => spoils(about(name, `is a Mutation; ${LITERAL} and reaches no data`))),
  ...parsed.unresolved.map((name) => leaves(about(name, "is used but never written"))),
  ...parsed.orphaned.map((name) => leaves(about(name, "is not reached from root, so it is not drawn"))),
]

const rootOf = (parsed: Parsed): readonly Found[] => {
  const root = placedIn(parsed.root)
  if (root === null && parsed.rootFaulted) return []
  if (root === null) return [spoils(whole(parsed.statements === 0 ? `has no statements; ${START}` : `has no root; ${START}`))]
  if (root.part === KIT_ROOT) return []
  return [spoils(about(root.statement ?? "root", `is a ${root.part}, and a description's root is always a ${KIT_ROOT}`))]
}

export type Reading = { readonly problems: readonly Problem[]; readonly drawn: boolean }

const refused = (problem: Problem): readonly Found[] => [spoils(problem)]

export const faultsIn = (text: string, by: Writer): readonly Found[] => {
  const depth = depthOf(text)
  if (depth > DEEPEST) return refused(whole(`nests brackets ${depth} deep; a description nests them at most ${DEEPEST} deep`))
  const parsed = LANGUAGE_OF[by].parse(text)
  if (parsed.statements > MOST_STATEMENTS) return refused(whole(`has ${parsed.statements} statements; a description holds at most ${MOST_STATEMENTS}`))
  const size = sizeOf(parsed.root)
  if (size.parts > MOST_PARTS) return refused(whole(`draws more than ${MOST_PARTS} parts; a description draws at most ${MOST_PARTS}`))
  if (size.deepest > DEEPEST_PARTS) return refused(whole(`nests parts more than ${DEEPEST_PARTS} deep; a description nests them at most ${DEEPEST_PARTS} deep`))
  return [...rootOf(parsed), ...parsed.problems.map(tendsOwn).map(leaves), ...statementsOf(parsed), ...walked(parsed.root, "root")]
}

export const distinctProblems = (found: readonly Found[]): readonly Problem[] =>
  [...new Map(found.map((one) => [JSON.stringify(one.problem), one.problem])).values()]

export const readDescription = (text: string, by: Writer): Reading => {
  const found = faultsIn(text, by)
  return { problems: distinctProblems(found), drawn: !found.some((one) => one.spoils) }
}

export const problemsIn = (text: string): readonly Problem[] => readDescription(text, "garden").problems

export const shippedProblemsIn = (text: string): readonly Problem[] => readDescription(text, "tend").problems

export type Told = { readonly word: string; readonly sentence: string }

type Verdict = Readonly<Record<string, Told>> | null

const VERDICTS = new WeakMap<object, ReadonlyMap<string, Verdict>>()

export const toldIn = (part: Part, props: Readonly<Record<string, unknown>>): Verdict => {
  const kept = VERDICTS.get(props)
  if (kept?.has(part.name)) return kept.get(part.name)!
  const verdict = checkedIn(part, props)
  VERDICTS.set(props, new Map([...(kept ?? []), [part.name, verdict]]))
  return verdict
}

const checkedIn = (part: Part, props: Readonly<Record<string, unknown>>): Verdict => {
  if (wordsWrong(part, props).length > 0) return null
  const actions = actionsOf(part)
  const told = actions.flatMap((key) => {
    const word = wordOf(part, props, key)
    const sentence = doesIn(props[key])
    return word === null || sentence === null ? [] : [[key, { word, sentence }] as const]
  })
  return told.length === actions.length ? Object.fromEntries(told) : null
}

export const drawable = (part: Part, props: Readonly<Record<string, unknown>>): boolean => toldIn(part, props) !== null

export const drawsAs = (child: unknown): boolean => {
  const placed = placedIn(child)
  const part = placed === null ? undefined : partNamed(placed.part)
  return placed !== null && part !== undefined && drawable(part, placed.props)
}

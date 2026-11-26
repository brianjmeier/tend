import { createParser } from "@openuidev/lang-core"
import type { z } from "zod/v4"

import { Do } from "./do"
import { KIT, KIT_LIBRARY, KIT_ROOT } from "./kit"
import type { Holds, Part } from "./part"

export type Problem = { readonly part: string; readonly message: string }

type Element = { readonly type: "element"; readonly typeName: string; readonly props: Readonly<Record<string, unknown>> }

const isElement = (value: unknown): value is Element => typeof value === "object" && value !== null && (value as { readonly type?: unknown }).type === "element"

const isWord = (value: unknown): boolean => typeof value === "string" || typeof value === "number" || typeof value === "boolean"

const BY_NAME: ReadonlyMap<string, Part> = new Map(KIT.map((one) => [one.name, one]))

export const heldBy = (holds: Holds, child: unknown): boolean => holds === "any" || (holds !== "none" && isElement(child) && holds.includes(child.typeName))

export const wordsWrong = (part: Part, props: Readonly<Record<string, unknown>>): readonly Problem[] => {
  return Object.entries(shapeOf(part)).flatMap(([key, schema]) => {
    const value = props[key]
    if (!isWord(value)) return []
    const checked = schema.safeParse(value)
    return checked.success ? [] : checked.error.issues.map((issue) => ({ part: part.name, message: `"${key}": ${issue.message}` }))
  })
}

type Said = { readonly k: string; readonly name?: string; readonly args?: readonly Said[]; readonly els?: readonly Said[] }

type Step = { readonly type: string; readonly name?: string }

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null

const shapeOf = (part: Part): Readonly<Record<string, z.ZodType>> => part.props.shape as Readonly<Record<string, z.ZodType>>

const actionProps = (part: Part): readonly string[] =>
  Object.entries(shapeOf(part))
    .filter(([, schema]) => schema === Do.ref)
    .map(([key]) => key)

const stepsSaid = (said: Said): readonly Said[] => (said.k === "Comp" && said.name === "Action" ? (said.args?.[0]?.els ?? []) : [said])

const nameSaid = (said: Said): string => `@${said.k === "Comp" ? (said.name ?? said.k) : said.k}`

export const actionsWrong = (part: Part, props: Readonly<Record<string, unknown>>): readonly Problem[] =>
  actionProps(part).flatMap((key) => {
    const value = props[key]
    if (!isObject(value)) return []
    const steps = stepsSaid(value as Said)
    if (steps.length === 0) return [{ part: part.name, message: `"${key}": names nothing to do, so this ${part.name} is left out` }]
    const other = steps.find((step) => step.k !== "Comp" || step.name !== Do.name)
    return other === undefined ? [] : [{ part: part.name, message: `"${key}": only @${Do.name} is the kit's own, so ${nameSaid(other)} does nothing here and this ${part.name} is left out` }]
  })

const onlyDo = (value: unknown): boolean => {
  const steps = isObject(value) && Array.isArray(value.steps) ? (value.steps as readonly Step[]) : []
  return steps.length > 0 && steps.every((step) => step.type === "custom_action" && step.name === Do.name)
}

export const drawable = (part: Part, props: Readonly<Record<string, unknown>>): boolean => wordsWrong(part, props).length === 0 && actionProps(part).every((key) => onlyDo(props[key]))

export const drawsAs = (child: unknown): boolean => {
  const part = isElement(child) ? BY_NAME.get(child.typeName) : undefined
  return part !== undefined && isElement(child) && drawable(part, child.props)
}

const problemsOf = (part: Part, props: Readonly<Record<string, unknown>>): readonly Problem[] => {
  const children = Array.isArray(props.children) ? props.children : []
  const misplaced = children.filter((child) => !isElement(child) || !heldBy(part.holds, child)).map((child) => ({
    part: part.name,
    message: isElement(child) ? `holds only ${[part.holds].flat().join(", ")}, so the ${child.typeName} put in it is left out` : "holds only parts, so the value put in it is left out",
  }))
  return [...wordsWrong(part, props), ...actionsWrong(part, props), ...misplaced]
}

const walked = (value: unknown): readonly Problem[] => {
  if (Array.isArray(value)) return value.flatMap(walked)
  if (!isElement(value)) return []
  const part = BY_NAME.get(value.typeName)
  const own = part === undefined ? [] : problemsOf(part, value.props)
  return [...own, ...Object.values(value.props).flatMap(walked)]
}

const parser = createParser(KIT_LIBRARY.toJSONSchema(), KIT_ROOT)

export const problemsIn = (text: string): readonly Problem[] => {
  const parsed = parser.parse(text)
  return [...parsed.meta.errors.map((error) => ({ part: error.component, message: error.message })), ...walked(parsed.root)]
}

import { decodeWith, PROCEDURES, type Answer, type Decoder, type InputOf, type Json, type ToolProcedureName } from "../../protocol/src/index"
import { refused } from "./answers"
import type { Tend } from "./tend"
import { defineToolkit, type Toolkit } from "./toolkit"
import type { ToolDeclaration } from "./tool"
import { keyHintOf, shapeHintOf, type InferToolInput, type ToolInputSchema } from "./tool-schema"

export type ProcedurePort<N extends ToolProcedureName> = (tend: Tend, input: InputOf<N>) => Promise<Answer>

const inputOf = (schema: Json): ToolInputSchema => {
  const properties = (schema as { readonly properties: Readonly<Record<string, Json>> }).properties
  return Object.fromEntries(Object.entries(properties).map(([key, field]) => [key, { type: "schema", schema: field }]))
}

const keyWords = (why: string, properties: Readonly<Record<string, Json>>, whole: ToolInputSchema): string => {
  const key = /^value\.([A-Za-z]+)/.exec(why)?.[1]
  const schema = key === undefined ? undefined : properties[key]
  if (key === undefined || schema === undefined) return `the input is not one this tool takes: it takes ${shapeHintOf(whole)}`
  return `the ${key} given is not one it takes: ${keyHintOf(key, schema)}`
}

const toolkitIdOf = (call: string): string => call.slice(0, call.indexOf("."))

const DERIVED = new WeakSet<Toolkit>()

export const isDerived = (toolkit: Toolkit): boolean => DERIVED.has(toolkit)

export const derivedToolkit = <N extends ToolProcedureName>(name: N, toolkitName: string, port: ProcedurePort<N>): Toolkit => {
  const { input, tool } = PROCEDURES[name]
  const properties = (input.schema as { readonly properties: Readonly<Record<string, Json>> }).properties
  const whole = inputOf(input.schema)
  const call = (tend: Tend, given: InferToolInput<ToolInputSchema>): Promise<Answer> => {
    const read = decodeWith(input as unknown as Decoder<InputOf<N>>, given)
    return read.kind === "decoded" ? port(tend, read.value) : Promise.resolve(refused("invalid", keyWords(read.why, properties, whole)))
  }
  const derived: ToolDeclaration<ToolInputSchema> = { says: tool.says, input: whole, onlyReads: tool.onlyReads, call }
  const toolkit = defineToolkit({
    id: toolkitIdOf(tool.calls[0]),
    name: toolkitName,
    settings: [],
    secrets: [],
    tools: Object.fromEntries(tool.calls.map((call) => [call.slice(call.indexOf(".") + 1), derived])),
    listens: [],
    publishes: {},
    base: false,
    supervises: null,
    parts: {},
    components: {},
    ended: async () => {},
  })
  DERIVED.add(toolkit)
  return toolkit
}

export const derivedClash = (held: Toolkit, derived: Toolkit): string | null => {
  const both = Object.keys(derived.tools).find((tool) => Object.hasOwn(held.tools, tool))
  return both === undefined ? null : `${held.id}.${both} is derived by Tend from its own procedure, so the toolkit ${held.id} may not declare it`
}

export const withDerived = (held: Toolkit, derived: Toolkit): Toolkit => ({ ...held, tools: { ...held.tools, ...derived.tools } })

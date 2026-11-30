import { PROCEDURES, type Answer, type Json, type ToolProcedureName } from "../../protocol/src/index"
import type { Tend } from "./tend"
import { defineToolkit, type Toolkit } from "./toolkit"
import type { ToolDeclaration } from "./tool"
import type { InferToolInput, ToolInputSchema } from "./tool-schema"

export type ProcedurePort = (tend: Tend, input: Json) => Promise<Answer>

const inputOf = (schema: Json): ToolInputSchema => {
  const properties = (schema as { readonly properties: Readonly<Record<string, Json>> }).properties
  return Object.fromEntries(Object.entries(properties).map(([key, field]) => [key, { type: "schema", schema: field }]))
}

const toolkitIdOf = (call: string): string => call.slice(0, call.indexOf("."))

const DERIVED = new WeakSet<Toolkit>()

export const isDerived = (toolkit: Toolkit): boolean => DERIVED.has(toolkit)

export const derivedToolkit = (name: ToolProcedureName, toolkitName: string, port: ProcedurePort): Toolkit => {
  const { input, tool } = PROCEDURES[name]
  const derived: ToolDeclaration<ToolInputSchema> = { says: tool.says, input: inputOf(input.schema), onlyReads: tool.onlyReads, call: (tend: Tend, given: InferToolInput<ToolInputSchema>) => port(tend, given as Json) }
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

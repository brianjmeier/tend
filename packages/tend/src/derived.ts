import { PROCEDURES, type Json, type ToolProcedureName } from "../../protocol/src/index"
import type { Tend } from "./tend"
import type { ToolDeclaration } from "./tool"
import type { InferToolInput, ToolInputSchema } from "./tool-schema"

const inputOf = (schema: Json): ToolInputSchema => {
  const properties = (schema as { readonly properties: Readonly<Record<string, Json>> }).properties
  return Object.fromEntries(Object.entries(properties).map(([key, field]) => [key, { type: "schema", schema: field }]))
}

type Named<C> = C extends `${string}.${infer N}` ? N : never

type CallsOf<N extends ToolProcedureName> = (typeof PROCEDURES)[N]["tool"]["calls"][number]

export type DerivedTools<N extends ToolProcedureName> = { readonly [C in CallsOf<N> as Named<C>]: ToolDeclaration<ToolInputSchema> }

export const toolsOf = <N extends ToolProcedureName>(name: N): DerivedTools<N> => {
  const { input, tool } = PROCEDURES[name]
  const derived: ToolDeclaration<ToolInputSchema> = { says: tool.says, input: inputOf(input.schema), onlyReads: tool.onlyReads, call: (tend: Tend, given: InferToolInput<ToolInputSchema>) => tend.procedure(name, given as Json) }
  return Object.fromEntries(tool.calls.map((call) => [call.slice(call.indexOf(".") + 1), derived])) as DerivedTools<N>
}

import type { Answer } from "../../protocol/src/index"
import { fn, spelledAs, words, type Fault } from "./declare"
import { ToolName } from "./ids"
import type { Tend } from "./tend"
import { InputShapeRefused, validateInputSchema, type InferToolInput, type ToolInputSchema } from "./tool-schema"

export type Tool<Schema extends ToolInputSchema = ToolInputSchema> = {
  readonly says: string
  readonly input: Schema
  readonly onlyReads: boolean
  call(tend: Tend, input: InferToolInput<Schema>): Promise<Answer>
}

export type ToolInputs = { readonly [name: string]: ToolInputSchema }

export type ToolDeclaration<Schema extends ToolInputSchema> = {
  readonly says: string
  readonly input: Schema
  readonly onlyReads: boolean
  readonly call: (tend: Tend, input: InferToolInput<Schema>) => Promise<Answer>
}

export const declaredTool = <Schema extends ToolInputSchema>(name: string, tool: ToolDeclaration<Schema>, fault: Fault): Tool<Schema> => {
  const field = `tools.${name}`
  spelledAs(ToolName, name, field, fault)
  try {
    validateInputSchema(tool.input)
  } catch (error) {
    if (error instanceof InputShapeRefused) fault(`${field}.input`, error.message)
    throw error
  }
  if (typeof tool.onlyReads !== "boolean") fault(`${field}.onlyReads`, "must be true or false")
  return { says: words(tool.says, `${field}.says`, fault), input: structuredClone(tool.input), onlyReads: tool.onlyReads, call: fn(tool.call, `${field}.call`, fault) }
}

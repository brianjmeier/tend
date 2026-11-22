import type { Answer } from "../../protocol/src/index"
import { declaredAs, fn, spelledAs, words, type Fault } from "./declare"
import { ToolName } from "./ids"
import type { Tend } from "./tend"
import { InputShapeRefused, validateInputSchema, type InferToolInput, type ToolInputSchema } from "./tool-schema"

export type Tool<Schema extends ToolInputSchema = ToolInputSchema> = {
  readonly says: string
  readonly input: Schema
  readonly onlyReads: boolean
  call(tend: Tend, input: InferToolInput<Schema>): Promise<Answer>
}

export type OpenTool<Schema extends ToolInputSchema = ToolInputSchema> = {
  readonly says: string
  readonly input: Schema
  readonly onlyReads: boolean
  readonly call: null
}

export type ToolInputs = { readonly [name: string]: ToolInputSchema }

export type ToolDeclaration<Schema extends ToolInputSchema> = {
  readonly says: string
  readonly input: Schema
  readonly onlyReads: boolean
  readonly call: (tend: Tend, input: InferToolInput<Schema>) => Promise<Answer>
}

const described = <Schema extends ToolInputSchema>(tool: Omit<OpenTool<Schema>, "call">, at: (field: string) => string, fault: Fault): Omit<OpenTool<Schema>, "call"> => {
  try {
    validateInputSchema(tool.input)
  } catch (error) {
    if (error instanceof InputShapeRefused) fault(at("input"), error.message)
    throw error
  }
  if (typeof tool.onlyReads !== "boolean") fault(at("onlyReads"), "must be true or false")
  return { says: words(tool.says, at("says"), fault), input: structuredClone(tool.input), onlyReads: tool.onlyReads }
}

const checked = <Schema extends ToolInputSchema>(tool: ToolDeclaration<Schema>, at: (field: string) => string, fault: Fault): Tool<Schema> => ({ ...described(tool, at, fault), call: fn(tool.call, at("call"), fault) })

export const declaredTool = <Schema extends ToolInputSchema>(name: string, tool: ToolDeclaration<Schema>, fault: Fault): Tool<Schema> => {
  spelledAs(ToolName, name, `tools.${name}`, fault)
  return checked(tool, (field) => `tools.${name}.${field}`, fault)
}

export const defineTool = <const Schema extends ToolInputSchema>(declaration: ToolDeclaration<Schema>): Tool<Schema> => declaredAs("a tool", (fault) => checked(declaration, (field) => field, fault))

export const declaredOpen = <Schema extends ToolInputSchema>(name: string, tool: OpenTool<Schema>, fault: Fault): OpenTool<Schema> => {
  spelledAs(ToolName, name, `tools.${name}`, fault)
  return { ...described(tool, (field) => `tools.${name}.${field}`, fault), call: null }
}

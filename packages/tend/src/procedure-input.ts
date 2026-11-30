import { decodeWith, PROCEDURES, type Answer, type Decoder, type InputOf, type Json, type ToolProcedureName } from "../../protocol/src/index"
import { refused } from "./answers"
import { keyHintOf, shapeHintOf, type ToolInputSchema } from "./tool-schema"

export type ProcedureInput<N extends ToolProcedureName> = { readonly kind: "decoded"; readonly value: InputOf<N> } | { readonly kind: "refused"; readonly answer: Answer }

const propertiesOf = (schema: Json): Readonly<Record<string, Json>> => (schema as { readonly properties: Readonly<Record<string, Json>> }).properties

export const inputSchemaOf = (name: ToolProcedureName): ToolInputSchema => Object.fromEntries(Object.entries(propertiesOf(PROCEDURES[name].input.schema)).map(([key, field]) => [key, { type: "schema", schema: field }]))

const keyWords = (why: string, name: ToolProcedureName, taker: string): string => {
  const properties = propertiesOf(PROCEDURES[name].input.schema)
  const wrong = /^value\.([A-Za-z]+)/.exec(why)?.[1]
  const missing = /^value is missing "([A-Za-z]+)"/.exec(why)?.[1]
  const key = wrong ?? missing
  const schema = key === undefined ? undefined : properties[key]
  if (key === undefined || schema === undefined) return `the input is not one ${taker} takes: it takes ${shapeHintOf(inputSchemaOf(name))}`
  return `the ${key} ${wrong === undefined ? "is missing" : "given is not one it takes"}: ${keyHintOf(key, schema)}`
}

export const procedureInput = <N extends ToolProcedureName>(name: N, given: unknown, taker: string): ProcedureInput<N> => {
  const read = decodeWith(PROCEDURES[name].input as unknown as Decoder<InputOf<N>>, given)
  return read.kind === "decoded" ? { kind: "decoded", value: read.value } : { kind: "refused", answer: refused("invalid", keyWords(read.why, name, taker)) }
}

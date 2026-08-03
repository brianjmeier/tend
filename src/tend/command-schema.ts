/**
 * The §6 input schema language — a JSON Schema subset, and nothing else.
 *
 * Each field is a `"string"` / `"number"` / `"boolean"` shorthand or an
 * object node — `{ type, optional?, enum?, description? }` for scalars,
 * `{ type: "array", items }`, `{ type: "object", properties }` — with
 * unknown keys refused like the wire envelope's. Absent `optional` means
 * required, at every depth. `enum` fits strings and numbers.
 *
 * Three readers, one grammar: `validateInputSchema` gates a context's
 * declaration at activation, `validateCommandInput` gates every invocation
 * before `run` is called, and `expandToJsonSchema` serves adapters the
 * mechanical JSON Schema expansion (§5: the declared schema IS the tool
 * schema). `InferCommandInput` derives the TypeScript shape the same
 * declaration promises.
 */

type ScalarType = "string" | "number" | "boolean"

export type SchemaNode =
  | ScalarType
  | {
      type: ScalarType
      optional?: boolean
      enum?: readonly (string | number)[]
      description?: string
    }
  | {
      type: "array"
      items: SchemaNode
      optional?: boolean
      description?: string
    }
  | {
      type: "object"
      properties: Record<string, SchemaNode>
      optional?: boolean
      description?: string
    }

export type CommandInputSchema = Record<string, SchemaNode>

/** The TypeScript shape a declared schema promises. `enum` narrows only
 *  when the author writes the array `as const`; a plain literal widens. */
export type InferCommandInput<Schema extends CommandInputSchema> =
  InferProperties<Schema>

type InferProperties<Properties> = {
  [Key in RequiredKeys<Properties>]: InferNode<Properties[Key]>
} & {
  [Key in OptionalKeys<Properties>]?: InferNode<Properties[Key]>
}

type OptionalKeys<Properties> = {
  [Key in keyof Properties]: Properties[Key] extends { optional: true }
    ? Key
    : never
}[keyof Properties]

type RequiredKeys<Properties> = Exclude<keyof Properties, OptionalKeys<Properties>>

type InferNode<Node> = Node extends "string"
  ? string
  : Node extends "number"
    ? number
    : Node extends "boolean"
      ? boolean
      : Node extends { type: "array"; items: infer Items }
        ? InferNode<Items>[]
        : Node extends { type: "object"; properties: infer Properties }
          ? InferProperties<Properties>
          : Node extends { type: "string"; enum: readonly (infer Member)[] }
            ? Member
            : Node extends { type: "number"; enum: readonly (infer Member)[] }
              ? Member
              : Node extends { type: "string" }
                ? string
                : Node extends { type: "number" }
                  ? number
                  : Node extends { type: "boolean" }
                    ? boolean
                    : never

const speakably: (message: string) => never = (message) => {
  throw new Error(message)
}

const SCALAR_TYPES = ["string", "number", "boolean"]

const nodeKeysFor = (type: string): string[] =>
  type === "array"
    ? ["type", "items", "optional", "description"]
    : type === "object"
      ? ["type", "properties", "optional", "description"]
      : ["type", "optional", "enum", "description"]

const validateNode = (node: unknown, path: string): void => {
  if (typeof node === "string") {
    if (!SCALAR_TYPES.includes(node)) {
      speakably(
        `${path} declares "${node}" — the shorthand types are "string", "number", "boolean".`,
      )
    }
    return
  }
  if (typeof node !== "object" || node === null) {
    speakably(`${path} must be a shorthand type or an object node.`)
  }
  const record = node as Record<string, unknown>
  const type = record.type
  if (
    typeof type !== "string" ||
    (!SCALAR_TYPES.includes(type) && type !== "array" && type !== "object")
  ) {
    speakably(
      `${path} declares type "${String(type)}" — the types are string, number, boolean, array, object.`,
    )
  }
  for (const key of Object.keys(record)) {
    if (!nodeKeysFor(type).includes(key)) {
      speakably(`${path} does not know the keyword "${key}".`)
    }
  }
  if (record.optional !== undefined && typeof record.optional !== "boolean") {
    speakably(`${path}.optional must be a boolean.`)
  }
  if (
    record.description !== undefined &&
    typeof record.description !== "string"
  ) {
    speakably(`${path}.description must be a string.`)
  }
  if (type === "array") {
    if (record.items === undefined) {
      speakably(`${path} is an array and needs its items node.`)
    }
    validateNode(record.items, `${path}.items`)
    return
  }
  if (type === "object") {
    if (
      typeof record.properties !== "object" ||
      record.properties === null ||
      Array.isArray(record.properties)
    ) {
      speakably(`${path} is an object and needs its properties map.`)
    }
    for (const [name, child] of Object.entries(
      record.properties as Record<string, unknown>,
    )) {
      validateNode(child, `${path}.${name}`)
    }
    return
  }
  if (record.enum !== undefined) {
    const wanted = type === "string" ? "string" : "number"
    if (
      type === "boolean" ||
      !Array.isArray(record.enum) ||
      record.enum.length === 0 ||
      record.enum.some((member) => typeof member !== wanted)
    ) {
      speakably(
        `${path}.enum fits strings and numbers, matching the declared type.`,
      )
    }
  }
}

/** Gate a declaration: the whole grammar, refused with the path named. */
export const validateInputSchema = (schema: CommandInputSchema): void => {
  if (typeof schema !== "object" || schema === null || Array.isArray(schema)) {
    speakably("The input schema must be an object of named fields.")
  }
  for (const [name, node] of Object.entries(schema)) {
    validateNode(node, `input.${name}`)
  }
}

type NormalizedNode = Exclude<SchemaNode, string>

const normalize = (node: SchemaNode): NormalizedNode =>
  typeof node === "string" ? { type: node } : node

const decodeNode = (node: SchemaNode, value: unknown, path: string): unknown => {
  const shape = normalize(node)
  if (shape.type === "array") {
    if (!Array.isArray(value)) speakably(`${path} must be an array.`)
    return value.map((entry, index) =>
      decodeNode(shape.items, entry, `${path}[${index}]`),
    )
  }
  if (shape.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      speakably(`${path} must be an object.`)
    }
    return decodeProperties(shape.properties, value as Record<string, unknown>, path)
  }
  if (typeof value !== shape.type) {
    speakably(`${path} must be a ${shape.type}.`)
  }
  if (shape.enum !== undefined && !shape.enum.includes(value as string | number)) {
    speakably(
      `${path} must be one of ${shape.enum.map((member) => JSON.stringify(member)).join(", ")}.`,
    )
  }
  return value
}

const decodeProperties = (
  properties: Record<string, SchemaNode>,
  value: Record<string, unknown>,
  path: string,
): Record<string, unknown> => {
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(properties, key)) {
      speakably(`${path === "input" ? "The input" : path} carries an unknown key "${key}".`)
    }
  }
  const decoded: Record<string, unknown> = {}
  for (const [name, node] of Object.entries(properties)) {
    const childPath = path === "input" ? name : `${path}.${name}`
    if (!Object.hasOwn(value, name)) {
      if (normalize(node).optional === true) continue
      speakably(`The input is missing "${childPath}".`)
    }
    decoded[name] = decodeNode(node, value[name], childPath)
  }
  return decoded
}

/** Gate an invocation: the speakable error answers before `run` is called. */
export const validateCommandInput = (
  schema: CommandInputSchema,
  value: unknown,
): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    speakably("The command input must be a JSON object.")
  }
  return decodeProperties(schema, value as Record<string, unknown>, "input")
}

type JsonSchema = {
  type: string
  description?: string
  enum?: readonly (string | number)[]
  items?: JsonSchema
  properties?: Record<string, JsonSchema>
  required?: string[]
  additionalProperties?: false
}

const expandNode = (node: SchemaNode): JsonSchema => {
  const shape = normalize(node)
  const description =
    shape.description === undefined ? {} : { description: shape.description }
  if (shape.type === "array") {
    return { type: "array", items: expandNode(shape.items), ...description }
  }
  if (shape.type === "object") {
    return { ...expandProperties(shape.properties), ...description }
  }
  return {
    type: shape.type,
    ...(shape.enum === undefined ? {} : { enum: [...shape.enum] }),
    ...description,
  }
}

const expandProperties = (
  properties: Record<string, SchemaNode>,
): JsonSchema => ({
  type: "object",
  additionalProperties: false,
  required: Object.entries(properties)
    .filter(([, node]) => normalize(node).optional !== true)
    .map(([name]) => name),
  properties: Object.fromEntries(
    Object.entries(properties).map(([name, node]) => [name, expandNode(node)]),
  ),
})

/** The mechanical JSON Schema expansion adapters serve (§5, §6). */
export const expandToJsonSchema = (schema: CommandInputSchema): JsonSchema =>
  expandProperties(schema)

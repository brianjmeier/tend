
import { speakably } from "./refusals"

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

export type ActionInputSchema = Record<string, SchemaNode>

export const INPUT_SHAPE = "input-shape" as const

/** A refused input, its sentence closed by the shape the input takes now. */
export class InputShapeRefused extends Error {
  readonly code = INPUT_SHAPE
  constructor(message: string) {
    super(message)
    this.name = "InputShapeRefused"
  }
}

class UnknownKeyRefused extends Error {}

const refuseUnknownKey = (message: string): never => {
  throw new UnknownKeyRefused(message)
}

/** The TypeScript shape a declared schema promises. `enum` narrows only
 *  when the author writes the array `as const`; a plain literal widens. */
export type InferActionInput<Schema extends ActionInputSchema> =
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

type ScalarOf<Type extends ScalarType> = {
  string: string
  number: number
  boolean: boolean
}[Type]

type InferNode<Node> = Node extends ScalarType
  ? ScalarOf<Node>
  : Node extends { type: "array"; items: infer Items }
    ? InferNode<Items>[]
    : Node extends { type: "object"; properties: infer Properties }
      ? InferProperties<Properties>
      : Node extends { type: infer Type extends ScalarType; enum: readonly (infer Member)[] }
        ? Member
        : Node extends { type: infer Type extends ScalarType }
          ? ScalarOf<Type>
          : never

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const SCALAR_TYPES = ["string", "number", "boolean"]

const SCALAR_NODE_KEYS = ["type", "optional", "enum", "description"]

const NODE_KEYS_BY_TYPE: Record<string, readonly string[]> = {
  string: SCALAR_NODE_KEYS,
  number: SCALAR_NODE_KEYS,
  boolean: SCALAR_NODE_KEYS,
  array: ["type", "items", "optional", "description"],
  object: ["type", "properties", "optional", "description"],
}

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
  if (typeof type !== "string" || !Object.hasOwn(NODE_KEYS_BY_TYPE, type)) {
    speakably(
      `${path} declares type "${String(type)}" — the types are string, number, boolean, array, object.`,
    )
  }
  const knownKeys = NODE_KEYS_BY_TYPE[type]
  for (const key of Object.keys(record)) {
    if (!knownKeys.includes(key)) {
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
    if (!isRecord(record.properties)) {
      speakably(`${path} is an object and needs its properties map.`)
    }
    for (const [name, child] of Object.entries(record.properties)) {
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

export const validateInputSchema = (schema: unknown): void => {
  if (!isRecord(schema)) {
    speakably("The input schema must be an object of named fields.")
  }
  for (const [name, node] of Object.entries(schema)) {
    validateNode(node, `input.${name}`)
  }
}

type NormalizedNode = Exclude<SchemaNode, string>

const normalize = (node: SchemaNode): NormalizedNode =>
  typeof node === "string" ? { type: node } : node

export const isRequiredNode = (node: SchemaNode): boolean =>
  normalize(node).optional !== true

export type ToolJsonSchema = {
  readonly type?:
    | "object"
    | "array"
    | "string"
    | "number"
    | "boolean"
    | readonly ["string", "null"]
    | readonly ["array", "null"]
  readonly description?: string
  readonly enum?: readonly (string | number | null)[]
  readonly minLength?: number
  readonly maxLength?: number
  readonly pattern?: string
  readonly items?: ToolJsonSchema
  readonly minItems?: number
  readonly maxItems?: number
  readonly properties?: Readonly<Record<string, ToolJsonSchema>>
  readonly required?: readonly string[]
  readonly additionalProperties?: boolean | ToolJsonSchema
}

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value))

const isOutsideLengthBounds = (
  text: string,
  minLength = 0,
  maxLength = Number.POSITIVE_INFINITY,
): boolean => {
  const units = text.length
  if (units >= 2 * minLength && units <= maxLength) return false
  const length = [...text].length
  return length < minLength || length > maxLength
}

const decodeArrayItems = (
  value: unknown[],
  decode: (entry: unknown, index: number) => unknown,
): unknown[] => {
  const length = value.length
  const decoded: unknown[] = []
  decoded.length = length
  for (let index = 0; index < length; index += 1) {
    decoded[index] = decode(value[index], index)
  }
  return decoded
}

const decodeActionNode = (
  node: SchemaNode,
  value: unknown,
  path: string,
): unknown => {
  const shape = normalize(node)
  if (shape.type === "array") {
    if (!Array.isArray(value)) speakably(`${path} must be an array.`)
    return decodeArrayItems(value, (entry, index) =>
      decodeActionNode(shape.items, entry, `${path}[${index}]`),
    )
  }
  if (shape.type === "object") {
    return decodeActionProperties(shape.properties, value, path)
  }
  if (typeof value !== shape.type) {
    speakably(`${path} must be a ${shape.type}.`)
  }
  if (shape.enum !== undefined && !shape.enum.includes(value as never)) {
    speakably(
      `${path} must be one of ${shape.enum.map((member) => JSON.stringify(member)).join(", ")}.`,
    )
  }
  return value
}

const decodeActionProperties = (
  schema: ActionInputSchema,
  value: unknown,
  path?: string,
): Record<string, unknown> => {
  if (!isPlainRecord(value)) {
    if (path === undefined) {
      speakably("The action input must be a JSON object.")
    }
    speakably(`${path} must be an object.`)
  }
  const decoded = Object.create(null) as Record<string, unknown>
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(schema, key)) {
      refuseUnknownKey(
        path === undefined
          ? `The input carries an unknown key "${key}".`
          : `${path} carries an unknown key "${key}".`,
      )
    }
  }
  for (const [key, node] of Object.entries(schema)) {
    const propertyPath = path === undefined ? key : `${path}.${key}`
    if (Object.hasOwn(value, key)) {
      decoded[key] = decodeActionNode(node, value[key], propertyPath)
    } else if (isRequiredNode(node)) {
      refuseMissingField(node, propertyPath)
    }
  }
  return decoded
}

const refuseMissingField = (node: SchemaNode, propertyPath: string): never => {
  const shape = normalize(node)
  const choice =
    "enum" in shape && shape.enum !== undefined
      ? ` Choose one of ${shape.enum.map((member) => JSON.stringify(member)).join(" or ")}.`
      : ""
  const meaning = shape.description === undefined ? "" : ` ${shape.description}`
  return speakably(`The input is missing "${propertyPath}".${choice}${meaning}`)
}

const unknownToolKeySentence = (path: string, key: string): string => {
  if (path === "sessions.archive") {
    return 'sessions.archive archives this session and takes no input; call it with {}. To wake another resting session, send it a coordination message with sessions.send.'
  }
  if (path === "sessions.deleteArchived") {
    return "sessions.deleteArchived takes no input; call it with {}."
  }
  if (path === "sessions.spawn.launch") {
    return `The launch does not know the key "${key}".`
  }
  return `${path} does not know the key "${key}".`
}

const decodeAdditionalProperty = (
  schema: ToolJsonSchema,
  value: unknown,
  path: string,
  key: string,
): unknown => {
  if (schema.additionalProperties === false) {
    refuseUnknownKey(unknownToolKeySentence(path, key))
  }
  if (typeof schema.additionalProperties === "object") {
    return decodeToolNode(schema.additionalProperties, value, `${path}.${key}`, key)
  }
  return value
}

const decodeToolNode = (
  schema: ToolJsonSchema,
  value: unknown,
  path: string,
  propertyName?: string,
): unknown => {
  if (schema.type === undefined) return value
  if (Array.isArray(schema.type)) {
    const [present] = schema.type
    if (value === null) {
      if (schema.enum !== undefined && !schema.enum.includes(null)) {
        speakably(`${path} must be one of ${schema.enum.map((member) => JSON.stringify(member)).join(", ")}.`)
      }
      return null
    }
    const holdsPresent = present === "array" ? Array.isArray(value) : typeof value === present
    if (!holdsPresent) {
      speakably(`${path} must be ${present === "array" ? "an array" : `a ${present}`} or null.`)
    }
    return decodeToolNode({ ...schema, type: present }, value, path, propertyName)
  }
  if (schema.type === "array") {
    if (!Array.isArray(value)) {
      if (path === "sessions.spawn.launch.args") {
        speakably("The launch args must be an array of strings.")
      }
      speakably(`${path} must be an array.`)
    }
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      speakably(`${path} carries at least ${schema.minItems} entries.`)
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      speakably(`${path} carries at most ${schema.maxItems} entries.`)
    }
    return decodeArrayItems(value, (entry, index) =>
      schema.items === undefined
        ? entry
        : decodeToolNode(schema.items, entry, `${path}[${index}]`),
    )
  }
  if (schema.type === "object") {
    if (!isPlainRecord(value)) {
      if (path === "sessions.spawn.launch") {
        speakably("spawn needs its launch: { executable, args?, cwd?, env? }.")
      }
      if (path === "sessions.spawn.launch.env") {
        speakably("The launch env must be an object of strings.")
      }
      speakably(`${path} must be a JSON object.`)
    }
    const properties = schema.properties ?? {}
    const decoded = Object.create(null) as Record<string, unknown>
    for (const key of Object.keys(value)) {
      const property = Object.hasOwn(properties, key) ? properties[key] : undefined
      if (property !== undefined) {
        decoded[key] = decodeToolNode(
          property,
          value[key],
          `${path}.${key}`,
          key,
        )
      } else {
        decoded[key] = decodeAdditionalProperty(schema, value[key], path, key)
      }
    }
    for (const required of schema.required ?? []) {
      if (!Object.hasOwn(value, required)) {
        if (path === "draw" && required === "view") {
          speakably("draw needs its view (use null to clear it).")
        }
        if (path === "sessions.draw" && required === "card") {
          speakably("sessions.draw needs its card (use null to clear it).")
        }
        if (path === "sessions.send" && required === "delivery") {
          speakably('sessions.send needs delivery: "queue" or "steer"; there is no default.')
        }
        if (path === "sessions.send" && required === "when") {
          speakably('sessions.send needs when: "now" or "running"; there is no default.')
        }
        const property = Object.hasOwn(properties, required)
          ? properties[required]
          : undefined
        if (property !== undefined) {
          decodeToolNode(property, undefined, `${path}.${required}`, required)
        }
        speakably(`The input is missing "${required}".`)
      }
    }
    return decoded
  }
  if (typeof value !== schema.type) {
    if (path.startsWith("sessions.spawn.launch.args[")) {
      speakably("The launch args must be an array of strings.")
    }
    if (path === "sessions.spawn.launch.cwd") {
      speakably("The launch cwd must be a string.")
    }
    if (path.startsWith("sessions.spawn.launch.env.")) {
      speakably(
        `The launch env value for "${propertyName ?? ""}" must be a string.`,
      )
    }
    if (path.endsWith(".displayName")) {
      speakably(
        "The display name must be one trimmed line, at most 80 characters.",
      )
    }
    if (schema.type === "string" && schema.minLength === 1) {
      speakably(`${propertyName ?? path} must be a non-empty string.`)
    }
    speakably(`${path} must be a ${schema.type}.`)
  }
  if (schema.type === "string") {
    const violatesLength = isOutsideLengthBounds(
      value as string,
      schema.minLength,
      schema.maxLength,
    )
    const violatesPattern =
      schema.pattern !== undefined &&
      !new RegExp(schema.pattern, "u").test(value as string)
    const length = [...(value as string)].length
    if (schema.maxLength !== undefined && length > schema.maxLength && !path.endsWith(".displayName")) {
      speakably(`${path} is ${length} characters; it keeps at most ${schema.maxLength}. ${path.startsWith("sessions.ask.") ? "Nothing was asked" : "Nothing was done"}; shorten this field.`)
    }
    if (violatesLength || violatesPattern) {
      if (schema.description !== undefined) {
        speakably(`${path}: ${schema.description}`)
      }
      if (path.endsWith(".displayName")) {
        speakably(
          "The display name must be one trimmed line, at most 80 characters.",
        )
      }
      speakably(`${propertyName ?? path} must be a non-empty string.`)
    }
  }
  if (schema.enum !== undefined && !schema.enum.includes(value as never)) {
    speakably(
      `${path} must be one of ${schema.enum.map((member) => JSON.stringify(member)).join(", ")}.`,
    )
  }
  return value
}

export const decodeToolInput = (
  schema: ToolJsonSchema,
  value: unknown,
  procedure: string,
): Record<string, unknown> =>
  refusedWithShape(
    () => {
      const decoded = decodeToolNode(schema, value, procedure)
      if (!isPlainRecord(decoded)) {
        speakably(`${procedure} must be a JSON object.`)
      }
      return decoded
    },
    () => `This tool now takes ${cappedHint(renderShape(schema))}.`,
  )

const expandNode = (node: SchemaNode): ToolJsonSchema => {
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
): ToolJsonSchema => {
  const expanded = Object.create(null) as Record<string, ToolJsonSchema>
  for (const [name, node] of Object.entries(properties)) {
    expanded[name] = expandNode(node)
  }
  return {
    type: "object",
    additionalProperties: false,
    required: Object.entries(properties)
      .filter(([, node]) => isRequiredNode(node))
      .map(([name]) => name),
    properties: expanded,
  }
}

export const expandToJsonSchema = (schema: ActionInputSchema): ToolJsonSchema =>
  expandProperties(schema)

export const validateActionInput = (
  schema: ActionInputSchema,
  value: unknown,
): Record<string, unknown> =>
  refusedWithShape(
    () => decodeActionProperties(schema, value),
    () => `This action now takes ${shapeHintOf(schema)}.`,
  )

const SHAPE_HINT_CAP = 600

const cappedHint = (hint: string): string =>
  hint.length <= SHAPE_HINT_CAP ? hint : `${hint.slice(0, SHAPE_HINT_CAP - 1)}…`

const quotedMember = (member: string | number | null): string =>
  typeof member === "string" ? `'${member}'` : String(member)

const renderObjectShape = (schema: ToolJsonSchema): string => {
  const required = schema.required ?? []
  const fields = Object.entries(schema.properties ?? {}).map(
    ([name, child]) => `${name}${required.includes(name) ? "" : "?"}: ${renderShape(child)}`,
  )
  if (typeof schema.additionalProperties === "object") {
    fields.push(`[key: string]: ${renderShape(schema.additionalProperties)}`)
  }
  return `{${fields.join(", ")}}`
}

const renderShape = (schema: ToolJsonSchema): string => {
  if (schema.enum !== undefined) return schema.enum.map(quotedMember).join("|")
  if (Array.isArray(schema.type)) {
    const [present] = schema.type
    return `${renderShape({ ...schema, type: present })}|null`
  }
  if (schema.type === "array") {
    return `[${schema.items === undefined ? "unknown" : renderShape(schema.items)}]`
  }
  if (schema.type === "object") return renderObjectShape(schema)
  return typeof schema.type === "string" ? schema.type : "unknown"
}

/** The input an action takes now, as one line of at most about 600 characters. */
export const shapeHintOf = (schema: ActionInputSchema): string =>
  cappedHint(renderShape(expandToJsonSchema(schema)))

const STALE_TOOL_LIST = " Your tool list may be older than this daemon; re-read it."

const refusedWithShape = <Decoded>(decode: () => Decoded, closing: () => string): Decoded => {
  try {
    return decode()
  } catch (error) {
    if (!(error instanceof Error)) throw error
    const stale = error instanceof UnknownKeyRefused ? STALE_TOOL_LIST : ""
    throw new InputShapeRefused(`${error.message} ${closing()}${stale}`)
  }
}

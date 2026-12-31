import { isRecord, type Json } from "../../protocol/src/decode";

type ScalarType = "string" | "number" | "boolean";

export type SchemaNode =
  | ScalarType
  | {
      readonly type: ScalarType;
      readonly optional?: boolean;
      readonly enum?: readonly (string | number)[];
      readonly description?: string;
    }
  | {
      readonly type: "array";
      readonly items: SchemaNode;
      readonly optional?: boolean;
      readonly description?: string;
    }
  | {
      readonly type: "object";
      readonly properties: { readonly [name: string]: SchemaNode };
      readonly optional?: boolean;
      readonly description?: string;
    }
  | {
      readonly type: "schema";
      readonly schema: Json;
      readonly optional?: boolean;
      readonly description?: string;
    };

export type ToolInputSchema = { readonly [name: string]: SchemaNode };

export class InputShapeRefused extends Error {
  readonly code = "input-shape";
  constructor(message: string) {
    super(message);
    this.name = "InputShapeRefused";
  }
}

class ShapeRefused extends Error {}

class UnknownKeyRefused extends ShapeRefused {}

class MissingField extends ShapeRefused {
  constructor(
    message: string,
    readonly path: string,
    readonly field: SchemaNode,
  ) {
    super(message);
  }
}

const refuse = (message: string): never => {
  throw new ShapeRefused(message);
};

const refuseUnknownKey = (message: string): never => {
  throw new UnknownKeyRefused(message);
};

export type InferToolInput<Schema extends ToolInputSchema> =
  InferProperties<Schema>;

type Flatten<T> = { [Key in keyof T]: T[Key] };

type InferProperties<Properties> = Flatten<
  { readonly [Key in RequiredKeys<Properties>]: InferNode<Properties[Key]> } & {
    readonly [Key in OptionalKeys<Properties>]?: InferNode<Properties[Key]>;
  }
>;

type OptionalKeys<Properties> = {
  [Key in keyof Properties]: Properties[Key] extends { readonly optional: true }
    ? Key
    : never;
}[keyof Properties];

type RequiredKeys<Properties> = Exclude<
  keyof Properties,
  OptionalKeys<Properties>
>;

type ScalarOf<Type extends ScalarType> = {
  string: string;
  number: number;
  boolean: boolean;
}[Type];

type InferNode<Node> = Node extends ScalarType
  ? ScalarOf<Node>
  : Node extends { readonly type: "array"; readonly items: infer Items }
    ? readonly InferNode<Items>[]
    : Node extends {
          readonly type: "object";
          readonly properties: infer Properties;
        }
      ? InferProperties<Properties>
      : Node extends { readonly type: "schema" }
        ? Json
        : Node extends {
              readonly type: ScalarType;
              readonly enum: readonly (infer Member)[];
            }
          ? Member
          : Node extends { readonly type: infer Type extends ScalarType }
            ? ScalarOf<Type>
            : never;

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

const SCALAR_TYPES = ["string", "number", "boolean"];

const SCALAR_NODE_KEYS = ["type", "optional", "enum", "description"];

const NODE_KEYS_BY_TYPE: Readonly<Record<string, readonly string[]>> = {
  string: SCALAR_NODE_KEYS,
  number: SCALAR_NODE_KEYS,
  boolean: SCALAR_NODE_KEYS,
  array: ["type", "items", "optional", "description"],
  object: ["type", "properties", "optional", "description"],
  schema: ["type", "schema", "optional", "description"],
};

const validateScalarEnum = (
  record: Record<string, unknown>,
  type: string,
  path: string,
): void => {
  if (record.enum === undefined) return;
  const wanted = type === "string" ? "string" : "number";
  const fits =
    type !== "boolean" &&
    Array.isArray(record.enum) &&
    record.enum.length > 0 &&
    record.enum.every((member) => typeof member === wanted);
  if (!fits)
    refuse(
      `${path}.enum fits strings and numbers, matching the declared type.`,
    );
};

const validateNode = (node: unknown, path: string): void => {
  if (typeof node === "string") {
    if (!SCALAR_TYPES.includes(node))
      refuse(
        `${path} declares "${node}" — the shorthand types are "string", "number", "boolean".`,
      );
    return;
  }
  if (!isRecord(node))
    refuse(`${path} must be a shorthand type or an object node.`);
  const record = node as Record<string, unknown>;
  const type = record.type;
  if (typeof type !== "string" || !Object.hasOwn(NODE_KEYS_BY_TYPE, type)) {
    refuse(
      `${path} declares type "${String(type)}" — the types are string, number, boolean, array, object, schema.`,
    );
  }
  const knownKeys = NODE_KEYS_BY_TYPE[type as string]!;
  const unknown = Object.keys(record).find((key) => !knownKeys.includes(key));
  if (unknown !== undefined)
    refuse(`${path} does not know the keyword "${unknown}".`);
  if (record.optional !== undefined && typeof record.optional !== "boolean")
    refuse(`${path}.optional must be a boolean.`);
  if (
    record.description !== undefined &&
    typeof record.description !== "string"
  )
    refuse(`${path}.description must be a string.`);
  if (type === "array") {
    if (record.items === undefined)
      refuse(`${path} is an array and needs its items node.`);
    validateNode(record.items, `${path}.items`);
    return;
  }
  if (type === "schema") {
    if (!isRecord(record.schema))
      refuse(`${path} is a schema and needs its JSON Schema.`);
    return;
  }
  if (type === "object") {
    if (!isRecord(record.properties))
      refuse(`${path} is an object and needs its properties map.`);
    Object.entries(record.properties as Record<string, unknown>).forEach(
      ([name, child]) => validateNode(child, `${path}.${name}`),
    );
    return;
  }
  validateScalarEnum(record, type as string, path);
};

export const validateInputSchema = (schema: unknown): void => {
  try {
    if (!isRecord(schema))
      refuse("The input schema must be an object of named fields.");
    Object.entries(schema as Record<string, unknown>).forEach(([name, node]) =>
      validateNode(node, `input.${name}`),
    );
  } catch (error) {
    if (error instanceof ShapeRefused)
      throw new InputShapeRefused(error.message);
    throw error;
  }
};

type NormalizedNode = Exclude<SchemaNode, string>;

const normalize = (node: SchemaNode): NormalizedNode =>
  typeof node === "string" ? { type: node } : node;

export const isRequiredNode = (node: SchemaNode): boolean =>
  normalize(node).optional !== true;

export type ToolJsonSchema = {
  readonly type:
    "object" | "array" | "string" | "number" | "boolean" | "null" | undefined;
  readonly anyOf?: readonly ToolJsonSchema[];
  readonly oneOf?: readonly ToolJsonSchema[];
  readonly const?: string | number;
  readonly description?: string;
  readonly enum?: readonly (string | number)[];
  readonly items?: ToolJsonSchema;
  readonly properties?: { readonly [name: string]: ToolJsonSchema };
  readonly required?: readonly string[];
  readonly additionalProperties?: false;
};

const decodeArrayItems = (
  value: unknown[],
  decode: (entry: unknown, index: number) => unknown,
): unknown[] => {
  const decoded: unknown[] = [];
  decoded.length = value.length;
  for (let index = 0; index < value.length; index += 1)
    decoded[index] = decode(value[index], index);
  return decoded;
};

const decodeToolNode = (
  node: SchemaNode,
  value: unknown,
  path: string,
): unknown => {
  const shape = normalize(node);
  if (shape.type === "array") {
    if (!Array.isArray(value)) refuse(`${path} must be an array.`);
    return decodeArrayItems(value as unknown[], (entry, index) =>
      decodeToolNode(shape.items, entry, `${path}[${index}]`),
    );
  }
  if (shape.type === "object")
    return decodeToolProperties(shape.properties, value, path);
  if (shape.type === "schema") return value;
  if (typeof value !== shape.type) refuse(`${path} must be a ${shape.type}.`);
  if (shape.enum !== undefined && !shape.enum.includes(value as never)) {
    refuse(
      `${path} must be one of ${shape.enum.map((member) => JSON.stringify(member)).join(", ")}.`,
    );
  }
  return value;
};

const refuseMissingField = (node: SchemaNode, propertyPath: string): never => {
  const shape = normalize(node);
  const choice =
    "enum" in shape && shape.enum !== undefined
      ? ` Choose one of ${shape.enum.map((member) => JSON.stringify(member)).join(" or ")}.`
      : "";
  const meaning =
    shape.description === undefined ? "" : ` ${shape.description}`;
  throw new MissingField(
    `The input is missing "${propertyPath}".${choice}${meaning}`,
    propertyPath,
    node,
  );
};

const decodeToolProperties = (
  schema: ToolInputSchema,
  value: unknown,
  path: string | null,
): Record<string, unknown> => {
  if (!isPlainRecord(value))
    refuse(
      path === null
        ? "The tool input must be a JSON object."
        : `${path} must be an object.`,
    );
  const record = value as Record<string, unknown>;
  const unknown = Object.keys(record).find(
    (key) => !Object.hasOwn(schema, key),
  );
  if (unknown !== undefined) {
    refuseUnknownKey(
      path === null
        ? `The input carries an unknown key "${unknown}".`
        : `${path} carries an unknown key "${unknown}".`,
    );
  }
  const decoded = Object.create(null) as Record<string, unknown>;
  Object.entries(schema).forEach(([key, node]) => {
    const propertyPath = path === null ? key : `${path}.${key}`;
    if (Object.hasOwn(record, key))
      decoded[key] = decodeToolNode(node, record[key], propertyPath);
    else if (isRequiredNode(node)) refuseMissingField(node, propertyPath);
  });
  return decoded;
};

const described = (shape: NormalizedNode): { readonly description?: string } =>
  shape.description === undefined ? {} : { description: shape.description };

const expandNode = (node: SchemaNode): ToolJsonSchema => {
  const shape = normalize(node);
  if (shape.type === "array")
    return {
      type: "array",
      items: expandNode(shape.items),
      ...described(shape),
    };
  if (shape.type === "object")
    return { ...expandProperties(shape.properties), ...described(shape) };
  if (shape.type === "schema")
    return { ...(shape.schema as ToolJsonSchema), ...described(shape) };
  return {
    type: shape.type,
    ...(shape.enum === undefined ? {} : { enum: [...shape.enum] }),
    ...described(shape),
  };
};

const expandProperties = (properties: ToolInputSchema): ToolJsonSchema => {
  const expanded = Object.create(null) as Record<string, ToolJsonSchema>;
  Object.entries(properties).forEach(([name, node]) => {
    expanded[name] = expandNode(node);
  });
  return {
    type: "object",
    additionalProperties: false,
    required: Object.entries(properties)
      .filter(([, node]) => isRequiredNode(node))
      .map(([name]) => name),
    properties: expanded,
  };
};

const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== "object" || value === null) return value;
  const record = value as { readonly [key: string]: unknown };
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, canonical(record[key])]),
  );
};

export const sameSchema = (a: ToolInputSchema, b: ToolInputSchema): boolean =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

export const expandToJsonSchema = (schema: ToolInputSchema): ToolJsonSchema =>
  expandProperties(schema);

const SHAPE_HINT_CAP = 600;

const cappedHint = (hint: string): string =>
  hint.length <= SHAPE_HINT_CAP
    ? hint
    : `${hint.slice(0, SHAPE_HINT_CAP - 1)}…`;

const quotedMember = (member: string | number): string =>
  typeof member === "string" ? `'${member}'` : String(member);

const renderObjectShape = (schema: ToolJsonSchema): string => {
  const required = schema.required ?? [];
  const fields = Object.entries(schema.properties ?? {}).map(
    ([name, child]) =>
      `${name}${required.includes(name) ? "" : "?"}: ${renderShape(child)}`,
  );
  return `{${fields.join(", ")}}`;
};

const renderShape = (schema: ToolJsonSchema): string => {
  const either = schema.anyOf ?? schema.oneOf;
  if (either !== undefined) return either.map(renderShape).join("|");
  if (schema.const !== undefined) return quotedMember(schema.const);
  if (schema.type === undefined) return "any JSON";
  if (schema.enum !== undefined) return schema.enum.map(quotedMember).join("|");
  if (schema.type === "array")
    return `[${schema.items === undefined ? "unknown" : renderShape(schema.items)}]`;
  if (schema.type === "object") return renderObjectShape(schema);
  return schema.type;
};

export const keyHintOf = (key: string, schema: Json): string => {
  const shape = schema as ToolJsonSchema;
  return `${key} takes ${renderShape(shape)}${shape.description === undefined ? "" : `: ${shape.description}`}`;
};

export const shapeHintOf = (schema: ToolInputSchema): string =>
  cappedHint(renderShape(expandToJsonSchema(schema)));

const STALE_TOOL_LIST =
  " Your tool list may be older than this daemon; re-read it.";

export const validateToolInput = (
  schema: ToolInputSchema,
  value: unknown,
): Record<string, unknown> => {
  try {
    return decodeToolProperties(schema, value, null);
  } catch (error) {
    if (!(error instanceof ShapeRefused)) throw error;
    if (
      error instanceof MissingField &&
      renderShape(expandToJsonSchema(schema)).length > SHAPE_HINT_CAP
    )
      throw new InputShapeRefused(
        cappedHint(
          `${error.message} ${error.path} takes ${renderShape(expandNode(error.field))}.`,
        ),
      );
    const stale = error instanceof UnknownKeyRefused ? STALE_TOOL_LIST : "";
    throw new InputShapeRefused(
      `${error.message} This tool now takes ${shapeHintOf(schema)}.${stale}`,
    );
  }
};

export type ToolInputRead =
  | { readonly kind: "fits"; readonly input: Record<string, unknown> }
  | { readonly kind: "refused"; readonly why: string };

export const readToolInput = (
  schema: ToolInputSchema,
  value: unknown,
): ToolInputRead => {
  try {
    return { kind: "fits", input: validateToolInput(schema, value) };
  } catch (error) {
    if (error instanceof InputShapeRefused)
      return { kind: "refused", why: error.message };
    throw error;
  }
};

// bun write-gen.ts <out-dir>: today's wire as Rust, from the TS code that defines it; tests/wire_gen.rs fails on any drift.
// A catalogue procedure takes its JSON schema; an app procedure (the app or the CLI's hook calls it, the catalogue does
// not list it) takes the keys the caller sends, held to the daemon's expectOnly keys. Answers are the daemon handlers'
// return types.
// Inputs and the health answer refuse a field they do not name (KI-28); other answers ignore one.
import ts from "typescript"
import { mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { TEND_TOOL_DEFINITIONS } from "../../../../../packages/tend/src/catalogue"

const refuse = (detail: string): never => {
  throw new Error(`write-gen: ${detail}`)
}
const ROOT = resolve(import.meta.dir, "../../../../..")
const out = process.argv[2] ?? refuse("usage: bun write-gen.ts <out-dir>")
const DAEMON = ["apps/daemon/src/transport/procedures.ts", "apps/daemon/src/transport/rpc-reads.ts"]
const SERVER = "apps/daemon/src/transport/daemon-server.ts"
const CLIENT = ["packages/renderer/src/client/shared-verbs.ts", "packages/renderer/src/client/installation-client.ts", "apps/cli/src/hook.ts"]

const config = ts.readConfigFile(join(ROOT, "tsconfig.json"), ts.sys.readFile)
const options = { ...ts.parseJsonConfigFileContent(config.config, ts.sys, ROOT).options, noEmit: true }
const program = ts.createProgram([...DAEMON, SERVER, ...CLIENT].map((file) => join(ROOT, file)), options)
const checker = program.getTypeChecker()
const sourceOf = (file: string) => program.getSourceFile(join(ROOT, file)) ?? refuse(`${file} is missing`)
const isOwnSource = (file: ts.SourceFile) => !file.isDeclarationFile && !file.fileName.includes("/node_modules/")
const unresolved = program
  .getSourceFiles()
  .filter(isOwnSource)
  .flatMap((file) =>
    file.statements
      .filter(ts.isImportDeclaration)
      .filter((statement) => checker.getSymbolAtLocation(statement.moduleSpecifier) === undefined)
      .map((statement) => `${file.fileName} imports ${statement.moduleSpecifier.getText(file)}`),
  )
if (unresolved.length > 0) refuse(`an unresolved import would read as any: ${unresolved.join("; ")}`)

// ---- the type model every source lowers to, and its Rust ----

type Ty =
  | { k: "value" | "string" | "number" | "bool" }
  | { k: "vec" | "map" | "option" | "box"; of: Ty }
  | { k: "tuple"; of: Ty[] }
  | { k: "item"; name: string }
type Field = { wire: string; ty: Ty; optional: boolean; nullable: boolean }
type Item =
  | { k: "struct"; name: string; strict: boolean; fields: Field[] }
  | { k: "strings"; name: string; values: string[] }
  | { k: "tagged"; name: string; strict: boolean; tag: string; variants: { value: string; fields: Field[] }[] }
  | { k: "untagged"; name: string; variants: { name: string; ty: Ty }[] }
  | { k: "never"; name: string }

const VALUE: Ty = { k: "value" }
const STRING: Ty = { k: "string" }
const NUMBER: Ty = { k: "number" }
const BOOL: Ty = { k: "bool" }
const items: Item[] = []
const taken = new Set<string>()
const keyed = new Map<unknown, string>()
const building: string[] = []

const claim = (base: string): string => {
  let name = base
  for (let n = 2; taken.has(name); n++) name = `${base}${n}`
  taken.add(name)
  return name
}
const segments = (text: string) => text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(/[^A-Za-z0-9]+/).filter(Boolean)
const pascal = (text: string) => {
  const name = segments(text).map((segment) => segment[0]!.toUpperCase() + segment.slice(1).toLowerCase()).join("")
  if (name === "") return "Empty"
  return /^[0-9]/.test(name) ? `V${name}` : name
}
const KEYWORDS = new Set("as async await box break const continue crate do dyn else enum extern false final fn for gen if impl in let loop macro match mod move mut override priv pub ref return self static struct super trait true try type typeof unsafe unsized use virtual where while yield abstract become".split(" "))
const snake = (text: string) => {
  const joined = segments(text).map((segment) => segment.toLowerCase()).join("_") || "field"
  const name = /^[0-9]/.test(joined) ? `n_${joined}` : joined
  if (["self", "super", "crate"].includes(name)) return `${name}_`
  return KEYWORDS.has(name) ? `r#${name}` : name
}

/** Registers an item under `key` once; a reference made while it is still being built is boxed. */
const itemFor = (key: unknown, base: string, build: (name: string) => Item): Ty => {
  const known = keyed.get(key)
  if (known !== undefined) return { k: "item", name: known }
  const name = claim(base)
  keyed.set(key, name)
  building.push(name)
  const at = items.push({ k: "never", name }) - 1
  items[at] = build(name)
  building.pop()
  return { k: "item", name }
}
const field = (wire: string, ty: Ty, optional: boolean): Field =>
  ty.k === "option" ? { wire, ty: ty.of, optional, nullable: true } : { wire, ty, optional, nullable: false }
const boxed = (ty: Ty, direct: boolean): Ty => (direct && ty.k === "item" && building.includes(ty.name) ? { k: "box", of: ty } : ty)
const strings = (key: unknown, base: string, values: readonly string[]): Ty =>
  itemFor(key, base, (name) => ({ k: "strings", name, values: [...new Set(values)].sort() }))

// ---- JSON schema (the catalogue's inputs) ----

type Schema = Record<string, unknown>
// Value constraints (lengths, patterns, counts) are the daemon's checks; the types carry the shape.
const KEYWORDS_READ = new Set(["type", "description", "enum", "items", "properties", "required", "additionalProperties", "minLength", "maxLength", "pattern", "minItems", "maxItems"])
const schemaTy = (schema: Schema | undefined, name: string, direct: boolean): Ty => {
  if (schema === undefined) return VALUE
  const unread = Object.keys(schema).filter((key) => !KEYWORDS_READ.has(key))
  if (unread.length > 0) refuse(`schema keyword ${unread.join(", ")} at ${name}`)
  const types = [schema.type ?? []].flat() as string[]
  const ty = schemaKind(schema, types.filter((type) => type !== "null"), name, direct)
  return types.includes("null") ? { k: "option", of: ty } : ty
}
const schemaKind = (schema: Schema, types: string[], name: string, direct: boolean): Ty => {
  const values = schema.enum as unknown[] | undefined
  if (values !== undefined) return values.every((value) => typeof value === "string") ? strings(schema, name, values as string[]) : VALUE
  if (types.length !== 1) return VALUE
  switch (types[0]) {
    case "string":
      return STRING
    case "number":
    case "integer":
      return NUMBER
    case "boolean":
      return BOOL
    case "array":
      return { k: "vec", of: schemaTy(schema.items as Schema | undefined, `${name}Item`, false) }
    case "object":
      return schemaObject(schema, name, direct)
  }
  return refuse(`schema type ${types[0]} at ${name}`)
}
const schemaObject = (schema: Schema, name: string, direct: boolean): Ty => {
  const properties = Object.entries((schema.properties ?? {}) as Record<string, Schema>)
  const extra = schema.additionalProperties
  if (properties.length === 0 && extra === false) return empty(true)
  if (properties.length === 0) return { k: "map", of: typeof extra === "object" && extra !== null ? schemaTy(extra as Schema, `${name}Value`, false) : VALUE }
  if (typeof extra === "object") refuse(`properties beside additionalProperties at ${name}`)
  const required = new Set((schema.required ?? []) as string[])
  const ty = itemFor(schema, name, (item) => ({
    k: "struct",
    name: item,
    strict: extra === false,
    fields: properties.map(([wire, child]) => field(wire, schemaTy(child, `${item}${pascal(wire)}`, true), !required.has(wire))),
  }))
  return boxed(ty, direct)
}

// ---- TS types (answers, app inputs, health) ----

const F = ts.TypeFlags
const idOf = (type: ts.Type) => (type as unknown as { id: number }).id
const isLib = (symbol: ts.Symbol) => (symbol.declarations ?? []).some((node) => program.isSourceFileDefaultLibrary(node.getSourceFile()))
const nameOf = (type: ts.Type): string | undefined => {
  if (!(type.flags & (F.Object | F.Union | F.Intersection))) return undefined
  const alias = type.aliasSymbol
  if (alias !== undefined && !isLib(alias) && (type.aliasTypeArguments ?? []).length === 0) return alias.name
  const symbol = type.getSymbol()
  return symbol !== undefined && !isLib(symbol) && !symbol.name.startsWith("__") ? symbol.name : undefined
}
const tsNames = new Set<string>()
/** A TS type's own name, remembered so an input's strict copy of it can be told from the answer's. */
const tsName = (type: ts.Type | undefined): string | undefined => {
  const name = type === undefined ? undefined : nameOf(type)
  if (name !== undefined) tsNames.add(name)
  return name
}
const itemName = (name: string, strict: boolean) => (strict && tsNames.has(name) ? `${name}Input` : name)
const isNullish = (type: ts.Type) => (type.flags & (F.Null | F.Undefined | F.Void)) !== 0
const isBoolean = (type: ts.Type) => (type.flags & F.BooleanLiteral) !== 0
const unique = (types: readonly ts.Type[]) => types.filter((type, at) => types.findIndex((other) => idOf(other) === idOf(type)) === at)
const partsOf = (type: ts.Type): readonly ts.Type[] => (type.isUnion() ? type.types : [type])
/** An object with fields, not an array, map, date or function: the members a union tags or merges. */
const isStruct = (type: ts.Type): boolean =>
  type.isIntersection()
    ? type.types.every(isStruct)
    : (type.flags & F.Object) !== 0 &&
      !checker.isArrayType(type) &&
      !checker.isTupleType(type) &&
      type.getCallSignatures().length === 0 &&
      type.getSymbol()?.name !== "Date" &&
      checker.getIndexInfosOfType(type).length === 0
/** Data fields only; a field that can only be absent (`x?: never`) is left out. */
const propsOf = (type: ts.Type) =>
  checker.getPropertiesOfType(type).filter((symbol) => {
    const propType = checker.getTypeOfSymbol(symbol)
    return !(symbol.flags & ts.SymbolFlags.Method) && propType.getCallSignatures().length === 0 && !(propType.flags & (F.Never | F.Undefined))
  })
const annotatedName = (symbol: ts.Symbol): string | undefined => {
  const declared = symbol.valueDeclaration
  const annotation = declared !== undefined && (ts.isPropertySignature(declared) || ts.isPropertyDeclaration(declared)) ? declared.type : undefined
  return annotation === undefined ? undefined : tsName(checker.getTypeFromTypeNode(annotation))
}
/** The fields of objects merged into one: a field some object lacks is optional, and its types are the union of everyone's. */
const fieldsOf = (objects: ts.Type[], owner: string, strict: boolean, tag?: string): Field[] => {
  const each = objects.map(propsOf)
  const wires = [...new Set(each.flat().map((symbol) => symbol.name))].filter((wire) => wire !== tag)
  return wires.map((wire) => {
    const symbols = each.map((props) => props.find((symbol) => symbol.name === wire))
    const found = symbols.filter((symbol) => symbol !== undefined)
    const parts = unique(found.flatMap((symbol) => partsOf(checker.getTypeOfSymbol(symbol))))
    const optional = symbols.some((symbol) => symbol === undefined || (symbol.flags & ts.SymbolFlags.Optional) !== 0) || parts.some((part) => (part.flags & (F.Undefined | F.Void)) !== 0)
    const nullable = parts.some((part) => (part.flags & F.Null) !== 0)
    const names = new Set(found.map(annotatedName))
    const named = names.size === 1 ? [...names][0] : undefined
    const ty = members(parts.filter((part) => !isNullish(part)), named ?? `${owner}${pascal(wire)}`, strict, true)
    return { ...field(wire, ty, optional), nullable: nullable || ty.k === "option" }
  })
}
const tsTy = (type: ts.Type, name: string, strict: boolean, direct: boolean): Ty => {
  if (type.flags & (F.Any | F.Unknown | F.Never | F.Null | F.Undefined | F.Void | F.NonPrimitive)) return VALUE
  if (type.flags & (F.String | F.TemplateLiteral | F.StringMapping)) return STRING
  if (type.flags & (F.Number | F.NumberLiteral)) return NUMBER
  if (type.flags & (F.Boolean | F.BooleanLiteral)) return BOOL
  if (type.isStringLiteral()) return strings(idOf(type), name, [type.value])
  if (type.isUnion()) {
    const ty = members(type.types.filter((part) => !isNullish(part)), tsName(type) ?? name, strict, direct)
    return type.types.some((part) => (part.flags & F.Null) !== 0) && ty.k !== "option" ? { k: "option", of: ty } : ty
  }
  if (type.isIntersection()) {
    const primitive = type.types.find((part) => !(part.flags & F.Object))
    if (primitive !== undefined) return tsTy(primitive, name, strict, direct)
  }
  if (checker.isTupleType(type)) {
    return { k: "tuple", of: checker.getTypeArguments(type as ts.TypeReference).map((part, at) => tsTy(part, `${name}${at}`, strict, false)) }
  }
  if (checker.isArrayType(type)) return { k: "vec", of: tsTy(checker.getTypeArguments(type as ts.TypeReference)[0]!, `${name}Item`, strict, false) }
  if (type.flags & (F.Object | F.Intersection)) return tsObject(type, name, strict, direct)
  return refuse(`cannot express ${checker.typeToString(type)} at ${name}`)
}
const tsObject = (type: ts.Type, name: string, strict: boolean, direct: boolean): Ty => {
  if (type.getCallSignatures().length > 0 || type.getConstructSignatures().length > 0) refuse(`a function at ${name}`)
  if (type.getSymbol()?.name === "Date") return STRING
  const index = checker.getIndexInfosOfType(type).find((info) => (info.keyType.flags & F.String) !== 0)
  if (propsOf(type).length === 0) return index === undefined ? empty(strict) : { k: "map", of: tsTy(index.type, `${name}Value`, strict, false) }
  const ty = itemFor(`ts:${idOf(type)}:${strict}`, itemName(tsName(type) ?? name, strict), (item) => ({ k: "struct", name: item, strict, fields: fieldsOf([type], item, strict) }))
  return boxed(ty, direct)
}
const empty = (strict: boolean): Ty =>
  itemFor(`empty:${strict}`, strict ? "NoInput" : "Empty", (name) => ({ k: "struct", name, strict, fields: [] }))
/**
 * The non-nullish members of a union, as one type. Objects that share a string-literal field become an enum tagged by
 * it, each variant merging the objects with that literal; objects with none merge into one struct. Only members of
 * different JSON kinds (an object, a string, a number) stay an untagged enum, so a decode never picks a wrong variant.
 */
const members = (parts: readonly ts.Type[], name: string, strict: boolean, direct: boolean): Ty => {
  if (parts.length === 0) return VALUE
  if (parts.length === 1) return tsTy(parts[0]!, name, strict, direct)
  if (parts.every(isBoolean)) return BOOL
  const literals = parts.filter((part) => part.isStringLiteral())
  if (literals.length === parts.length) return strings(literals.map(idOf).sort().join("|"), name, literals.map((part) => (part as ts.StringLiteralType).value))
  const objects = parts.filter(isStruct)
  const ty = itemFor(`union:${parts.map(idOf).sort().join("|")}:${strict}`, itemName(name, strict), (item): Item => {
    if (objects.length === parts.length) {
      const tag = discriminant(objects)
      if (tag === undefined) return { k: "struct", name: item, strict, fields: fieldsOf(objects, item, strict) }
      const groups = new Map<string, ts.Type[]>()
      for (const object of objects) for (const value of tagValues(object, tag)!) groups.set(value, [...(groups.get(value) ?? []), object])
      const variants = [...groups].map(([value, group]) => ({ value, fields: fieldsOf(group, `${item}${pascal(value)}`, strict, tag) }))
      return { k: "tagged", name: item, strict, tag, variants: variants.sort((left, right) => left.value.localeCompare(right.value)) }
    }
    const others = parts.filter((part) => !isStruct(part) && !isBoolean(part) && !part.isStringLiteral())
    const choices = [
      ...(objects.length > 0 ? [members(objects, `${item}Object`, strict, false)] : []),
      ...(parts.some(isBoolean) ? [BOOL] : []),
      ...(literals.length > 0 ? [members(literals, `${name}Literal`, strict, false)] : []),
      ...others.map((part, at) => tsTy(part, `${item}${at + 1}`, strict, false)),
    ]
    return { k: "untagged", name: item, variants: untaggedOrder(choices) }
  })
  return boxed(ty, direct)
}
/** The string literals an object's required `tag` field takes, when it takes nothing else. */
const tagValues = (object: ts.Type, tag: string): string[] | undefined => {
  const symbol = object.getProperty(tag)
  const type = symbol === undefined || symbol.flags & ts.SymbolFlags.Optional ? undefined : checker.getTypeOfSymbol(symbol)
  const parts = type === undefined ? [] : partsOf(type)
  return parts.length > 0 && parts.every((part) => part.isStringLiteral()) ? parts.map((part) => (part as ts.StringLiteralType).value) : undefined
}
/** The field every object gives string literals, two different ones at least. */
const discriminant = (objects: ts.Type[]): string | undefined => {
  const tags = propsOf(objects[0]!)
    .map((symbol) => symbol.name)
    .filter((tag) => {
      const values = objects.map((object) => tagValues(object, tag))
      return values.every((value) => value !== undefined) && new Set(values.flat()).size > 1
    })
  return ["kind", "type", "status", "state", "outcome", "read"].find((tag) => tags.includes(tag)) ?? tags[0]
}
/** An untagged enum takes its first variant that decodes, so the one naming the most fields comes first. */
const untaggedOrder = (choices: Ty[]): { name: string; ty: Ty }[] => {
  const weight = (ty: Ty): number => {
    if (ty.k !== "item") return ty.k === "map" || ty.k === "value" ? -2 : -1
    const item = items.find((candidate) => candidate.name === ty.name)
    return item?.k === "struct" ? item.fields.length : 0
  }
  const label = (ty: Ty): string => {
    switch (ty.k) {
      case "item":
        return ty.name
      case "string":
        return "Text"
      case "vec":
        return "List"
      case "option":
        return label(ty.of)
      default:
        return pascal(ty.k)
    }
  }
  const used = new Set<string>()
  return choices
    .filter((ty, at) => choices.findIndex((other) => JSON.stringify(other) === JSON.stringify(ty)) === at)
    .sort((left, right) => weight(right) - weight(left) || label(left).localeCompare(label(right)))
    .map((ty) => {
      let name = label(ty)
      for (let n = 2; used.has(name); n++) name = `${label(ty)}${n}`
      used.add(name)
      return { name, ty }
    })
}

// ---- where today's wire is defined ----

const literalOf = (node: ts.Node): string | undefined => {
  if (ts.isStringLiteralLike(node)) return node.text
  const type = checker.getTypeAtLocation(node)
  return type.isStringLiteral() ? type.value : undefined
}
const catalogue = new Map(TEND_TOOL_DEFINITIONS.map((tool) => [tool.name as string, tool]))
const isProcedureName = (name: string) => catalogue.has(name) || /^[a-z][a-zA-Z]*(\.[a-z][a-zA-Z]*)+$/.test(name)
const walk = (file: string, visit: (node: ts.Node) => void) => {
  const go = (node: ts.Node): void => {
    visit(node)
    ts.forEachChild(node, go)
  }
  go(sourceOf(file))
}

const answers = new Map<string, ts.Type[]>()
const signatureOf = (node: ts.Expression): ts.Signature | undefined => {
  const literal = ts.isCallExpression(node) ? node.arguments.find((argument) => ts.isArrowFunction(argument) || ts.isFunctionExpression(argument)) : node
  return checker.getTypeAtLocation(literal ?? node).getCallSignatures()[0]
}
const keyOf = (name: ts.PropertyName): string | undefined => {
  if (ts.isComputedPropertyName(name)) return literalOf(name.expression)
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined
}
/** A handler: an entry of a procedure table (`"name": handler`), or one set on the table after (`procedures["name"] = handler`). */
const handlerOf = (node: ts.Node): [string | undefined, ts.Expression] | undefined => {
  if (ts.isPropertyAssignment(node)) return [keyOf(node.name), node.initializer]
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isElementAccessExpression(node.left)) {
    return [literalOf(node.left.argumentExpression), node.right]
  }
  return undefined
}
for (const file of DAEMON) {
  walk(file, (node) => {
    const [name, handler] = handlerOf(node) ?? []
    if (name === undefined || handler === undefined || !isProcedureName(name)) return
    const signature = signatureOf(handler)
    if (signature !== undefined) answers.set(name, [...(answers.get(name) ?? []), checker.getAwaitedType(signature.getReturnType()) ?? signature.getReturnType()])
  })
}

const expectedKeys = new Map<string, Set<string>>()
for (const file of DAEMON) {
  walk(file, (node) => {
    if (!ts.isCallExpression(node) || node.expression.getText() !== "expectOnly" || node.arguments.length < 3) return
    const name = literalOf(node.arguments[1]!)
    const keys = node.arguments[2]!
    if (name === undefined || !ts.isArrayLiteralExpression(keys)) return
    const known = expectedKeys.get(name) ?? new Set<string>()
    for (const key of keys.elements) known.add(literalOf(key) ?? refuse(`a computed expectOnly key for ${name}`))
    expectedKeys.set(name, known)
  })
}

const sent = new Map<string, ts.Type[]>()
/** What a call sends: its input, or what the function it hands over per machine returns. */
const sentOf = (input: ts.Expression): ts.Type => {
  const type = checker.getTypeAtLocation(input)
  return type.getCallSignatures()[0]?.getReturnType() ?? type
}
for (const file of CLIENT) {
  walk(file, (node) => {
    if (!ts.isCallExpression(node) || node.arguments.length < 2) return
    const name = literalOf(node.arguments[0]!)
    if (name === undefined || !answers.has(name) || catalogue.has(name)) return
    sent.set(name, [...(sent.get(name) ?? []), sentOf(node.arguments[1]!)])
  })
}

// ---- the procedures ----

type Procedure = { name: string; doc: string; input: Ty; output: Ty }
const answerOf = (name: string): Ty => {
  const types = unique(answers.get(name) ?? refuse(`${name} has no handler in the daemon's procedure table`)).filter((type) => !(type.flags & F.Never))
  if (types.length === 0) return itemFor("never", "Never", (item) => ({ k: "never", name: item }))
  if (types.every((type) => type.flags & (F.Void | F.Undefined))) return empty(false)
  return members(types, `${pascal(name)}Answer`, false, false)
}
/** An app procedure's input: the fields the client sends, held to the keys the daemon takes. An input typed only
 * `object` names no fields, so the calls that do name them decide. */
const appInput = (name: string): Ty => {
  const calls = sent.get(name)!.flatMap(partsOf).filter((part) => !(part.flags & F.NonPrimitive))
  if (calls.length === 0) refuse(`the client sends ${name} only objects whose fields it does not name`)
  if (!calls.every(isStruct)) refuse(`the client sends ${name} something other than an object`)
  const base = `${pascal(name)}Input`
  const fields = fieldsOf(calls, base, true)
  const allowed = expectedKeys.get(name)
  if (allowed !== undefined) {
    const stray = fields.map((entry) => entry.wire).filter((key) => !allowed.has(key))
    if (stray.length > 0) refuse(`the client sends ${stray.join(", ")} to ${name}, which the daemon refuses`)
    for (const key of allowed) if (!fields.some((entry) => entry.wire === key)) fields.push({ wire: key, ty: VALUE, optional: true, nullable: false })
  }
  if (fields.length === 0) return empty(true)
  return itemFor(`app:${name}`, base, (item) => ({ k: "struct", name: item, strict: true, fields }))
}

const procedures: Procedure[] = []
for (const name of [...catalogue.keys(), ...sent.keys()].sort()) {
  const tool = catalogue.get(name)
  const input = tool !== undefined ? schemaTy(tool.input as Record<string, unknown>, `${pascal(name)}Input`, false) : appInput(name)
  procedures.push({ name, doc: tool?.description ?? "", input, output: answerOf(name) })
}

const healthLiteral = (() => {
  let found: ts.Node | undefined
  walk(SERVER, (node) => {
    if (found === undefined && ts.isVariableDeclaration(node) && node.name.getText() === "healthResponse" && node.initializer !== undefined) {
      const visit = (inner: ts.Node): void => {
        if (found === undefined && ts.isCallExpression(inner) && inner.expression.getText() === "Response.json") found = inner.arguments[0]
        ts.forEachChild(inner, visit)
      }
      visit(node.initializer)
    }
  })
  return found ?? refuse(`${SERVER} no longer answers /v1/health from healthResponse's Response.json literal`)
})()
tsObject(checker.getTypeAtLocation(healthLiteral), "Health", true, false)

// ---- Rust ----

/** A type's Rust spelling, its items named through `scope` (`types::` outside types.rs). */
const rust = (ty: Ty, scope: string): string => {
  switch (ty.k) {
    case "value":
      return "serde_json::Value"
    case "string":
      return "String"
    case "number":
      return "serde_json::Number"
    case "bool":
      return "bool"
    case "vec":
      return `Vec<${rust(ty.of, scope)}>`
    case "map":
      return `std::collections::BTreeMap<String, ${rust(ty.of, scope)}>`
    case "option":
      return `Option<${rust(ty.of, scope)}>`
    case "box":
      return `Box<${rust(ty.of, scope)}>`
    case "tuple":
      return `(${ty.of.map((part) => rust(part, scope)).join(", ")})`
    case "item":
      return `${scope}${ty.name}`
  }
}
const quote = (text: string) => JSON.stringify(text)
const fieldsRust = (fields: Field[], pub: string): string[] => {
  const seen = new Set<string>()
  return fields.flatMap((entry) => {
    const name = snake(entry.wire)
    if (seen.has(name)) refuse(`two fields named ${name}`)
    seen.add(name)
    const inner = entry.nullable ? `Option<${rust(entry.ty, "")}>` : rust(entry.ty, "")
    const attrs = [
      ...(name.replace(/^r#/, "") === entry.wire ? [] : [`rename = ${quote(entry.wire)}`]),
      ...(entry.optional ? [`default, skip_serializing_if = "Option::is_none"`] : []),
      ...(entry.optional && entry.nullable ? [`with = "super::double"`] : []),
    ]
    return [...(attrs.length > 0 ? [`#[serde(${attrs.join(", ")})]`] : []), `${pub}${name}: ${entry.optional ? `Option<${inner}>` : inner},`]
  })
}
const DERIVE = "#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]"
const itemRust = (item: Item): string => {
  switch (item.k) {
    case "struct":
      return [DERIVE, ...(item.strict ? ["#[serde(deny_unknown_fields)]"] : []), `pub struct ${item.name} {`, ...fieldsRust(item.fields, "pub "), "}"].join("\n")
    case "strings":
      return [DERIVE, `pub enum ${item.name} {`, ...variantNames(item.values).map(([value, name]) => `#[serde(rename = ${quote(value)})]\n${name},`), "}"].join("\n")
    case "tagged":
      return [
        DERIVE,
        `#[serde(tag = ${quote(item.tag)}${item.strict ? ", deny_unknown_fields" : ""})]`,
        `pub enum ${item.name} {`,
        ...variantNames(item.variants.map((variant) => variant.value)).map(([value, name]) => {
          const fields = item.variants.find((variant) => variant.value === value)!.fields
          return `#[serde(rename = ${quote(value)})]\n${name} {\n${fieldsRust(fields, "").join("\n")}\n},`
        }),
        "}",
      ].join("\n")
    case "untagged":
      return [DERIVE, "#[serde(untagged)]", `pub enum ${item.name} {`, ...item.variants.map((variant) => `${variant.name}(${rust(variant.ty, "")}),`), "}"].join("\n")
    case "never":
      return [`/// The answer of a procedure the wire always refuses: it has no value.`, DERIVE, `pub enum ${item.name} {}`].join("\n")
  }
}
const variantNames = (values: string[]): [string, string][] => {
  const used = new Set<string>()
  return values.map((value) => {
    let name = pascal(value)
    for (let n = 2; used.has(name); n++) name = `${pascal(value)}${n}`
    used.add(name)
    return [value, name]
  })
}

const HEADER = "// @generated by src/gen/write-gen.ts from the TS wire. Do not edit: tests/wire_gen.rs fails on any drift.\n"
const familyOf = (name: string) => snake(name.split(".")[0]!)
const markerOf = (name: string) => pascal(name.split(".").slice(name.includes(".") ? 1 : 0).join("."))
const families = new Map<string, Procedure[]>()
for (const procedure of procedures) families.set(familyOf(procedure.name), [...(families.get(familyOf(procedure.name)) ?? []), procedure])
const doc = (text: string) => (text === "" ? [] : [`/// ${text.replace(/\s+/g, " ").trim()}`])

const files = new Map<string, string>()
files.set(
  "mod.rs",
  [
    HEADER,
    ...[...families.keys()].map((family) => `pub mod ${family};`),
    "pub mod types;",
    "",
    "use crate::Procedure;",
    "",
    "/// A caller that reaches every generated procedure, as a server, a listing or a check does.",
    "pub trait Visit {",
    "fn visit<P: Procedure>(&mut self);",
    "}",
    "",
    "/// Hands `visit` every generated procedure, in name order.",
    "pub fn each(visit: &mut impl Visit) {",
    ...procedures.map((procedure) => `visit.visit::<${familyOf(procedure.name)}::${markerOf(procedure.name)}>();`),
    "}",
    "",
    "/// An optional field that may also be null: absent, null and a value stay three different things.",
    "mod double {",
    "use serde::{Deserialize, Deserializer, Serialize, Serializer};",
    "",
    "pub fn serialize<S: Serializer, T: Serialize>(value: &Option<Option<T>>, serializer: S) -> Result<S::Ok, S::Error> {",
    "match value {",
    "Some(inner) => inner.serialize(serializer),",
    "None => serializer.serialize_none(),",
    "}",
    "}",
    "",
    "pub fn deserialize<'de, D: Deserializer<'de>, T: Deserialize<'de>>(deserializer: D) -> Result<Option<Option<T>>, D::Error> {",
    "Option::<T>::deserialize(deserializer).map(Some)",
    "}",
    "}",
  ].join("\n"),
)
for (const [family, entries] of families) {
  files.set(
    `${family}.rs`,
    [
      HEADER,
      "use super::types;",
      "use crate::Procedure;",
      "",
      ...entries.flatMap((procedure) => [
        ...doc(procedure.doc),
        `pub struct ${markerOf(procedure.name)};`,
        "",
        `impl crate::sealed::Sealed for ${markerOf(procedure.name)} {}`,
        `impl Procedure for ${markerOf(procedure.name)} {`,
        `const NAME: &'static str = ${quote(procedure.name)};`,
        `type Input = ${rust(procedure.input, "types::")};`,
        `type Output = ${rust(procedure.output, "types::")};`,
        "}",
        "",
      ]),
    ].join("\n"),
  )
}
files.set(
  "types.rs",
  [
    HEADER,
    "",
    "use serde::{Deserialize, Serialize};",
    "",
    items.map(itemRust).join("\n\n"),
  ].join("\n"),
)

mkdirSync(out, { recursive: true })
for (const [name, text] of files) writeFileSync(join(out, name), `${text}\n`)
const format = Bun.spawnSync(["rustfmt", "--edition", "2024", "--config-path", join(ROOT, "dioxus/rustfmt.toml"), ...[...files.keys()].map((name) => join(out, name))])
if (format.exitCode !== 0) refuse(`rustfmt failed: ${format.stderr.toString()}`)

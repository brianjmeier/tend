import ts from "typescript"

export type Source = { readonly path: string; readonly text: string }
export type DirectoryLink = { readonly from: string; readonly to: string }
export type RuleReads = { name: string; at: string; via: string; reads: string[]; problems: string[]; impure: string[]; mutable: string[] }

export type AnalysisInput = { sources: readonly Source[]; libs: readonly Source[]; links: readonly DirectoryLink[]; entries: readonly string[] }
export type RuleFinding = { rule: string; via: string; finding: string }

type FunctionBody = ts.FunctionLikeDeclaration & { body: ts.ConciseBody }
type ReadPath = { path: string; terminal: boolean }
type Bindings = Map<ts.Symbol, ReadPath>
type Value = { expression: ts.Expression; values: Values }
type Values = Map<ts.Symbol, Value>
type Constructor = { name: number; holds: number }
type ConstructorKind = "check" | "value"

const rulesFile = "examples/stations/brian/lib/rules-engine/rules.ts"
const tableFile = "examples/stations/brian/lib/rules-engine/table.ts"
const methodOwners = new Set(["Array", "ReadonlyArray", "String", "Number", "Boolean", "Map", "ReadonlyMap", "Set", "ReadonlySet"])
const elementMethods = new Set(["map", "flatMap", "filter", "find", "findIndex", "some", "every", "forEach"])

const normalize = (path: string) => {
  const parts: string[] = []
  for (const part of path.replaceAll("\\", "/").split("/")) {
    if (part === "..") parts.pop()
    else if (part !== "" && part !== ".") parts.push(part)
  }
  return `/${parts.join("/")}`
}
const programOf = (sources: readonly Source[], libs: readonly Source[], links: readonly DirectoryLink[]) => {
  const aliases = links.map(({ from, to }) => ({ from: normalize(from), to: normalize(to) })).sort((a, b) => b.from.length - a.from.length)
  const canonical = (path: string): string => {
    let current = normalize(path)
    const seen = new Set<string>()
    while (!seen.has(current)) {
      seen.add(current)
      const alias = aliases.find(({ from }) => current === from || current.startsWith(`${from}/`))
      if (alias === undefined) return current
      current = normalize(`${alias.to}${current.slice(alias.from.length)}`)
    }
    throw new Error(`Directory alias cycle: ${path}`)
  }
  const files = new Map([...sources, ...libs].map((source) => [normalize(source.path), ts.createSourceFile(source.path, source.text, ts.ScriptTarget.Latest, true)]))
  const directories = new Set<string>()
  for (const path of files.keys()) {
    let directory = path.slice(0, path.lastIndexOf("/"))
    while (directory !== "") {
      directories.add(directory)
      directory = directory.slice(0, directory.lastIndexOf("/"))
    }
  }
  const firstLib = libs[0]
  const libDirectory = firstLib === undefined ? "/" : normalize(firstLib.path).slice(0, normalize(firstLib.path).lastIndexOf("/"))
  const host: ts.CompilerHost = {
    getSourceFile: (path) => files.get(canonical(path)),
    getDefaultLibFileName: () => `${libDirectory}/lib.es2022.d.ts`,
    getDefaultLibLocation: () => libDirectory,
    writeFile: () => {},
    getCurrentDirectory: () => "/",
    getDirectories: () => [],
    directoryExists: (path) => path === "/" || directories.has(canonical(path)),
    fileExists: (path) => files.has(canonical(path)),
    readFile: (path) => files.get(canonical(path))?.text,
    getCanonicalFileName: canonical,
    realpath: canonical,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
  }
  return ts.createProgram({ rootNames: sources.map((source) => normalize(source.path)), options: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true, lib: libs.map((source) => normalize(source.path)), types: [], noEmit: true }, host })
}
const unwrap = (expression: ts.Expression): ts.Expression => {
  if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isTypeAssertionExpression(expression) || ts.isNonNullExpression(expression) || ts.isSatisfiesExpression(expression)) return unwrap(expression.expression)
  return expression
}
const propertyName = (node: ts.Node): string | null => {
  if (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node)) return node.text
  return null
}
const access = (expression: ts.Expression): { base: ts.Expression; key: string | null } | null => {
  if (ts.isPropertyAccessExpression(expression)) return { base: expression.expression, key: expression.name.text }
  if (ts.isElementAccessExpression(expression)) {
    const key = expression.argumentExpression
    return { base: expression.expression, key: ts.isStringLiteral(key) || ts.isNumericLiteral(key) ? key.text : null }
  }
  return null
}
const append = (base: ReadPath, key: string, terminal: boolean): ReadPath => {
  if (base.terminal) return base
  return { path: base.path === "" ? key : `${base.path}.${key}`, terminal }
}

const analyzeRules = ({ sources, libs, links, entries }: AnalysisInput, root: "view" | "closure"): { rules: RuleReads[]; findings: RuleFinding[] } => {
  const findings: RuleFinding[] = []
  const paths = new Map(sources.map((source) => [normalize(source.path), source.path]))
  for (const entry of entries) {
    if (!paths.has(normalize(entry))) throw new Error(`Entry source not found: ${entry}`)
  }
  const program = programOf(sources, libs, links)
  const libPaths = new Set(libs.map((source) => normalize(source.path)))
  const checker = program.getTypeChecker()
  const position = (node: ts.Node) => {
    const source = node.getSourceFile()
    return `${paths.get(normalize(source.fileName)) ?? source.fileName}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
  }
  const symbolOf = (node: ts.Node) => {
    const symbol = ts.isIdentifier(node) && ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(node)
    if (symbol === undefined) return null
    return symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  }
  const isArray = (type: ts.Type): boolean => {
    if (type.isUnionOrIntersection()) return type.types.some(isArray)
    return checker.isArrayType(type) || checker.isTupleType(type)
  }
  const isPrimitive = (type: ts.Type): boolean => {
    if (type.isUnionOrIntersection()) return type.types.every(isPrimitive)
    return (type.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.BigIntLike | ts.TypeFlags.ESSymbolLike | ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0
  }
  const isOpaqueValue = (type: ts.Type): boolean => {
    if (type.isUnion()) return type.types.every(isOpaqueValue)
    return (type.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.BigIntLike | ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0
  }
  const terminalAt = (node: ts.Node) => {
    const type = checker.getTypeAtLocation(node)
    return isArray(type) || isPrimitive(type)
  }
  const functionOf = (expression: ts.Expression, seen: Set<ts.Symbol>): FunctionBody | null => {
    const value = unwrap(expression)
    if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) return value
    const symbol = symbolOf(value)
    if (symbol === null || seen.has(symbol)) return null
    const next = new Set([...seen, symbol])
    for (const declaration of symbol.declarations ?? []) {
      if (ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration)) {
        if (declaration.body !== undefined) return declaration as FunctionBody
      }
      if (ts.isVariableDeclaration(declaration) || ts.isPropertyAssignment(declaration)) {
        if (declaration.initializer !== undefined) {
          const body = functionOf(declaration.initializer, next)
          if (body !== null) return body
        }
      }
    }
    return null
  }
  const returned = (body: FunctionBody): ts.Expression | null => {
    if (!ts.isBlock(body.body)) return unwrap(body.body)
    const statement = body.body.statements.find(ts.isReturnStatement)
    return statement?.expression === undefined ? null : unwrap(statement.expression)
  }
  const memberOf = (value: Value, key: string, seen: Set<ts.Node>): Value | null => {
    const resolved = staticValue(value.expression, value.values, seen)
    const expression = resolved.expression
    if (ts.isObjectLiteralExpression(expression)) {
      for (const property of expression.properties) {
        if (ts.isPropertyAssignment(property) && propertyName(property.name) === key) return staticValue(property.initializer, resolved.values, seen)
        if (ts.isShorthandPropertyAssignment(property) && property.name.text === key) return staticValue(property.name, resolved.values, seen)
      }
    }
    if (ts.isCallExpression(expression)) {
      const body = calledBody(expression, resolved.values)
      if (body === null) return null
      const definition = constructorOf(body, new Set(), "check")
      if (definition !== null) {
        let index: number
        if (key === "name") index = definition.name
        else if (key === "holds") index = definition.holds
        else return null
        const argument = expression.arguments[index]
        if (argument !== undefined) return staticValue(argument, resolved.values, seen)
      } else {
        const result = returned(body)
        if (result !== null && !seen.has(body)) return memberOf({ expression: result, values: argumentsOf(body, expression, resolved.values) }, key, new Set([...seen, body]))
      }
    }
    return null
  }
  const staticValue = (expression: ts.Expression, values: Values, seen: Set<ts.Node>): Value => {
    const value = unwrap(expression)
    const unresolved = { expression: value, values }
    if (seen.has(value)) return unresolved
    const next = new Set([...seen, value])
    if (ts.isIdentifier(value)) {
      const symbol = symbolOf(value)
      if (symbol === null) return unresolved
      const bound = values.get(symbol)
      if (bound !== undefined) return staticValue(bound.expression, bound.values, next)
      for (const declaration of symbol.declarations ?? []) {
        if (ts.isVariableDeclaration(declaration) && declaration.initializer !== undefined && ts.isVariableDeclarationList(declaration.parent) && (declaration.parent.flags & ts.NodeFlags.Const)) return staticValue(declaration.initializer, values, next)
        if (ts.isBindingElement(declaration) && ts.isObjectBindingPattern(declaration.parent) && ts.isVariableDeclaration(declaration.parent.parent)) {
          const owner = declaration.parent.parent
          const key = propertyName(declaration.propertyName ?? declaration.name)
          if (owner.initializer !== undefined && key !== null && ts.isVariableDeclarationList(owner.parent) && (owner.parent.flags & ts.NodeFlags.Const)) return memberOf({ expression: owner.initializer, values }, key, next) ?? unresolved
        }
      }
    }
    const parts = access(value)
    if (parts !== null && parts.key !== null) return memberOf({ expression: parts.base, values }, parts.key, next) ?? unresolved
    return unresolved
  }
  const valueOf = (expression: ts.Expression, values: Values): ts.Expression => {
    const value = unwrap(expression)
    if (ts.isIdentifier(value)) {
      const symbol = symbolOf(value)
      const bound = symbol === null ? undefined : values.get(symbol)
      if (bound !== undefined) return staticValue(bound.expression, bound.values, new Set()).expression
    }
    if (access(value) !== null) return staticValue(value, values, new Set()).expression
    return value
  }
  const calledBody = (call: ts.CallExpression, values: Values): FunctionBody | null => {
    const expression = staticValue(call.expression, values, new Set()).expression
    const resolved = functionOf(expression, new Set())
    if (resolved !== null) return resolved
    const declaration = checker.getResolvedSignature(call)?.declaration
    if (declaration !== undefined && "body" in declaration && declaration.body !== undefined) return declaration as FunctionBody
    return functionOf(expression, new Set())
  }
  const argumentsOf = (body: FunctionBody, call: ts.CallExpression, values: Values): Values => {
    const local = new Map(values)
    for (let index = 0; index < body.parameters.length; index++) {
      const parameter = body.parameters[index]!
      const argument = call.arguments[index]
      const symbol = symbolOf(parameter.name)
      if (symbol !== null && argument !== undefined) local.set(symbol, staticValue(argument, values, new Set()))
    }
    return local
  }
  const builtinDeclaration = (call: ts.CallExpression | ts.NewExpression) => {
    const declaration = checker.getResolvedSignature(call)?.declaration
    if (declaration === undefined || !libPaths.has(normalize(declaration.getSourceFile().fileName))) return null
    if (!ts.isInterfaceDeclaration(declaration.parent)) return null
    return { owner: declaration.parent.name.text, name: "name" in declaration && declaration.name !== undefined ? propertyName(declaration.name) : null }
  }
  const builtinMethod = (call: ts.CallExpression) => {
    const declaration = builtinDeclaration(call)
    return declaration !== null && methodOwners.has(declaration.owner)
  }
  const pureBuiltin = (call: ts.CallExpression) => {
    const declaration = builtinDeclaration(call)
    if (declaration === null) return false
    const { owner, name } = declaration
    if (owner === "ObjectConstructor") return name !== null && ["keys", "values", "entries"].includes(name)
    if (owner === "JSON") return name === "stringify"
    if (owner === "DateConstructor") return name === "parse" || name === "UTC"
    if (["NumberConstructor", "StringConstructor", "BooleanConstructor"].includes(owner)) return true
    return owner === "Math" && name !== "random"
  }
  const impureBuiltin = (call: ts.CallExpression | ts.NewExpression): string | null => {
    const declaration = builtinDeclaration(call)
    if (declaration === null) return null
    if (declaration.owner === "Math" && declaration.name === "random") return "Math.random"
    if (declaration.owner === "Performance" && declaration.name === "now") return "performance.now"
    if (declaration.owner === "Crypto" && declaration.name === "randomUUID") return "crypto.randomUUID"
    if (declaration.owner !== "DateConstructor") return null
    if (ts.isNewExpression(call)) return "new Date"
    if (declaration.name === null) return "Date"
    return declaration.name === "now" ? "Date.now" : null
  }
  const argumentOf = (name: string) => {
    if (name === "refuse") return 3
    if (name === "otherwise") return 1
    return 2
  }
  const baseConstructor = (body: FunctionBody, kind: ConstructorKind): Constructor | null => {
    const path = normalize(body.getSourceFile().fileName)
    const owner = body.parent
    if (!ts.isVariableDeclaration(owner) || !ts.isIdentifier(owner.name)) return null
    const name = owner.name.text
    if (kind === "check" && path.endsWith(`/${rulesFile}`) && ["rule", "wait"].includes(name) && ts.isSourceFile(owner.parent.parent.parent)) return { name: 0, holds: 2 }
    const names = kind === "check" ? ["check", "wait", "refuse", "guard"] : ["branch", "otherwise"]
    if (!path.endsWith(`/${tableFile}`) || !names.includes(name)) return null
    let ancestor: ts.Node = owner
    while (!ts.isSourceFile(ancestor)) {
      if (ts.isVariableDeclaration(ancestor) && ts.isIdentifier(ancestor.name) && ancestor.name.text === "engineFor" && ts.isSourceFile(ancestor.parent.parent.parent)) return { name: 0, holds: argumentOf(name) }
      ancestor = ancestor.parent
    }
    return null
  }
  const constructors = { check: new Map<FunctionBody, Constructor | null>(), value: new Map<FunctionBody, Constructor | null>() }
  const constructorOf = (body: FunctionBody, stack: Set<FunctionBody>, kind: ConstructorKind): Constructor | null => {
    const base = baseConstructor(body, kind)
    if (base !== null) return base
    if (constructors[kind].has(body)) return constructors[kind].get(body)!
    if (stack.has(body)) return null
    let forwarded: ts.Expression | undefined
    if (!ts.isBlock(body.body)) forwarded = unwrap(body.body)
    else {
      const returned = body.body.statements.find(ts.isReturnStatement)
      if (returned !== undefined && returned.expression !== undefined) forwarded = unwrap(returned.expression)
    }
    let result: Constructor | null = null
    if (forwarded !== undefined && ts.isCallExpression(forwarded)) {
      const target = calledBody(forwarded, new Map())
      const definition = target === null ? null : constructorOf(target, new Set([...stack, body]), kind)
      if (definition !== null) {
        const indexOf = (index: number) => {
          const argument = forwarded.arguments[index]
          if (argument === undefined) return -1
          const symbol = symbolOf(unwrap(argument))
          return body.parameters.findIndex((parameter) => symbol !== null && symbolOf(parameter.name) === symbol)
        }
        const name = indexOf(definition.name)
        const holds = indexOf(definition.holds)
        if (name >= 0 && holds >= 0) result = { name, holds }
      }
    }
    constructors[kind].set(body, result)
    return result
  }
  const ruleDefinition = (call: ts.CallExpression, values: Values): Constructor | null => {
    const body = calledBody(call, values)
    return body === null ? null : constructorOf(body, new Set(), "check")
  }
  const rowDefinition = (call: ts.CallExpression, values: Values): Constructor | null => {
    const body = calledBody(call, values)
    return body === null ? null : constructorOf(body, new Set(), "value")
  }
  const isBoolean = (type: ts.Type): boolean => {
    if (type.isUnion()) return type.types.every(isBoolean)
    return (type.flags & ts.TypeFlags.BooleanLike) !== 0
  }
  const lintRow = (call: ts.CallExpression, definition: Constructor, values: Values, via: string): void => {
    const argument = call.arguments[definition.holds]
    const nameArgument = call.arguments[definition.name]
    const nameValue = nameArgument === undefined ? null : valueOf(nameArgument, values)
    const name = nameValue !== null && ts.isStringLiteral(nameValue) ? nameValue.text : nameArgument?.getText() ?? "row"
    const refuse = (node: ts.Node, decision: string) => findings.push({ rule: name, via, finding: `${position(node)}: row ${name} value must not contain ${decision}` })
    const inspect = (node: ts.Node): void => {
      if (ts.isTypeNode(node)) return
      if (ts.isConditionalExpression(node)) refuse(node, "conditional expressions")
      if (ts.isIfStatement(node)) refuse(node, "if statements")
      if (ts.isSwitchStatement(node)) refuse(node, "switch statements")
      if (ts.isBinaryExpression(node) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind) && !isBoolean(checker.getTypeAtLocation(node))) refuse(node, `value-picking ${node.operatorToken.getText()}`)
      ts.forEachChild(node, inspect)
    }
    const returnsOf = (body: FunctionBody): ts.Expression[] => {
      if (!ts.isBlock(body.body)) return [unwrap(body.body)]
      const expressions: ts.Expression[] = []
      const visit = (node: ts.Node): void => {
        if (ts.isFunctionLike(node)) return
        if (ts.isReturnStatement(node) && node.expression !== undefined) expressions.push(node.expression)
        else ts.forEachChild(node, visit)
      }
      visit(body.body)
      return expressions
    }
    const inspected = new Set<FunctionBody>()
    const resolveClosure = (expression: ts.Expression, values: Values, stack: Set<FunctionBody>): void => {
      const resolved = staticValue(expression, values, new Set())
      const value = unwrap(resolved.expression)
      const closure = functionOf(value, new Set())
      if (closure !== null) {
        if (inspected.has(closure)) return
        inspected.add(closure)
        inspect(closure.body)
        for (const result of returnsOf(closure)) resolveClosure(result, resolved.values, new Set([...stack, closure]))
        return
      }
      if (ts.isCallExpression(value)) {
        const body = calledBody(value, resolved.values)
        if (body === null || stack.has(body)) return
        for (const result of returnsOf(body)) resolveClosure(result, argumentsOf(body, value, resolved.values), new Set([...stack, body]))
        return
      }
      ts.forEachChild(value, child => { if (ts.isExpression(child)) resolveClosure(child, resolved.values, stack) })
    }
    if (argument !== undefined) resolveClosure(argument, values, new Set())
  }
  const bindValue = (name: ts.BindingName, value: Value, values: Values): void => {
    if (ts.isIdentifier(name)) {
      const symbol = symbolOf(name)
      if (symbol !== null) values.set(symbol, value)
      return
    }
    for (const element of name.elements) {
      if (ts.isOmittedExpression(element)) continue
      const key = propertyName(element.propertyName ?? element.name)
      if (key === null || element.dotDotDotToken !== undefined) continue
      const member = memberOf(value, key, new Set())
      if (member !== null) bindValue(element.name, member, values)
    }
  }
  const staticArray = (expression: ts.Expression, values: Values, seen: Set<ts.Node>): Value[] | null => {
    const resolved = staticValue(expression, values, new Set())
    const value = resolved.expression
    if (!ts.isArrayLiteralExpression(value) || seen.has(value)) return null
    const next = new Set([...seen, value])
    const elements: Value[] = []
    for (const element of value.elements) {
      if (ts.isSpreadElement(element)) {
        const spread = staticArray(element.expression, resolved.values, next)
        if (spread === null) return null
        elements.push(...spread)
      } else {
        elements.push(staticValue(element, resolved.values, new Set()))
      }
    }
    return elements
  }
  const possibleValues = (expression: ts.Expression, values: Values, seen: Set<ts.Node>): Value[] => {
    const resolved = staticValue(expression, values, new Set())
    const value = resolved.expression
    if (seen.has(value)) return [resolved]
    const next = new Set([...seen, value])
    if (ts.isConditionalExpression(value)) return [...possibleValues(value.whenTrue, resolved.values, next), ...possibleValues(value.whenFalse, resolved.values, next)]
    if (ts.isBinaryExpression(value) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken].includes(value.operatorToken.kind)) return [...possibleValues(value.left, resolved.values, next), ...possibleValues(value.right, resolved.values, next)]
    const parts = access(value)
    if (parts !== null) {
      const elements = staticArray(parts.base, resolved.values, new Set())
      if (elements !== null && ts.isElementAccessExpression(value)) return elements
      if (parts.key !== null) return possibleValues(parts.base, resolved.values, next).map(owner => memberOf(owner, parts.key!, new Set()) ?? resolved)
    }
    if (ts.isCallExpression(value)) {
      const method = access(value.expression)
      const builtin = builtinDeclaration(value)
      if (method !== null && builtin !== null && ["Array", "ReadonlyArray"].includes(builtin.owner) && builtin.name === "find") {
        const elements = staticArray(method.base, resolved.values, new Set())
        if (elements !== null) return elements
      }
      const body = calledBody(value, resolved.values)
      if (body !== null && !seen.has(body)) {
        const result = returned(body)
        if (result !== null) return possibleValues(result, argumentsOf(body, value, resolved.values), new Set([...next, body]))
      }
    }
    return [resolved]
  }
  const analyze = (call: ts.CallExpression, definition: Constructor, values: Values, via: string): RuleReads => {
    const nameArgument = call.arguments[definition.name]
    const name = nameArgument === undefined ? undefined : valueOf(nameArgument, values)
    const result: RuleReads = { name: name === undefined ? "" : name.getText(), at: position(call), via, reads: [], problems: [], impure: [], mutable: [] }
    if (name !== undefined && ts.isStringLiteral(name)) result.name = name.text
    else result.problems.push(`${position(name ?? call)}: rule name must be a string literal`)
    const reads = new Set<string>()
    const problems = new Set<string>()
    const impure = new Set<string>()
    const mutable = new Set<string>()
    const globals = new Set<ts.Symbol>()
    const holds = call.arguments[definition.holds]
    const held = holds === undefined ? null : staticValue(holds, values, new Set())
    let closure = held === null ? null : functionOf(held.expression, new Set())
    if (closure === null) {
      result.problems.push(`${position(holds ?? call)}: cannot see what ${holds?.getText() ?? "holds"} reads`)
      return result
    }
    const expressionBody = !ts.isBlock(closure.body) || (!ts.isArrowFunction(closure) && closure.body.statements.length === 1 && ts.isReturnStatement(closure.body.statements[0]!) && closure.body.statements[0]!.expression !== undefined)
    if (!expressionBody) findings.push({ rule: result.name, via, finding: `${position(closure)}: rule ${result.name} is one expression over its subject` })
    const checkClosure = (node: ts.Node): void => {
      if (ts.isTypeNode(node)) return
      if (ts.isIfStatement(node)) findings.push({ rule: result.name, via, finding: `${position(node)}: rule ${result.name} must not contain if statements` })
      if (ts.isSwitchStatement(node)) findings.push({ rule: result.name, via, finding: `${position(node)}: rule ${result.name} must not contain switch statements` })
      ts.forEachChild(node, checkClosure)
    }
    checkClosure(closure.body)
    let closureValues = new Map([...held!.values, ...values])
    if (root === "closure") {
      const nameSymbol = nameArgument === undefined ? null : symbolOf(unwrap(nameArgument))
      const forwardedName = nameSymbol !== null && values.has(nameSymbol) && (nameSymbol.declarations ?? []).some(ts.isParameter)
      const forwarded = new Set<FunctionBody>()
      while (!forwarded.has(closure)) {
        forwarded.add(closure)
        const call = returned(closure)
        if (call === null || !ts.isCallExpression(call)) break
        const callee = unwrap(call.expression)
        const symbol = symbolOf(callee)
        const bound = forwardedName && ts.isIdentifier(callee) && symbol !== null && closureValues.has(symbol) && (symbol.declarations ?? []).some(ts.isParameter)
        const member = access(callee)
        const owner = member === null ? null : staticValue(member.base, closureValues, new Set())
        const ruleHolds = member !== null && member.key === "holds" && owner !== null && ts.isCallExpression(owner.expression) && ruleDefinition(owner.expression, owner.values) !== null
        if (!bound && !ruleHolds) break
        const target = staticValue(callee, closureValues, new Set())
        const body = functionOf(target.expression, new Set())
        if (body === null || forwarded.has(body)) break
        closure = body
        closureValues = new Map([...closureValues, ...target.values])
      }
    }
    const pathWithin = (expression: ts.Expression, bindings: Bindings, stack: Set<FunctionBody>): ReadPath | null => {
      const value = unwrap(expression)
      if (ts.isIdentifier(value)) {
        const symbol = symbolOf(value)
        return symbol === null ? null : bindings.get(symbol) ?? null
      }
      const parts = access(value)
      if (parts !== null) {
        const base = pathWithin(parts.base, bindings, stack)
        if (base === null) return null
        if (base.terminal) return base
        return parts.key === null ? base : append(base, parts.key, terminalAt(value))
      }
      if (ts.isCallExpression(value)) {
        const method = access(value.expression)
        if (method !== null && builtinMethod(value)) return pathWithin(method.base, bindings, stack)
        const body = calledBody(value, new Map())
        if (body === null || stack.has(body)) return null
        const next = new Set([...stack, body])
        const local = new Map(bindings)
        for (let index = 0; index < body.parameters.length; index++) {
          const argument = value.arguments[index]
          if (argument === undefined) continue
          const path = pathWithin(argument, bindings, next)
          if (path !== null) bind(body.parameters[index]!.name, path, local)
        }
        const result = returned(body)
        if (result === null) return null
        if (ts.isObjectLiteralExpression(result)) {
          const spreads = result.properties.filter(ts.isSpreadAssignment)
          if (spreads.length !== 1 || result.properties[0] !== spreads[0]) return null
          return pathWithin(spreads[0]!.expression, local, next)
        }
        return pathWithin(result, local, next)
      }
      return null
    }
    const pathOf = (expression: ts.Expression, bindings: Bindings) => pathWithin(expression, bindings, new Set())
    const bind = (name: ts.BindingName, path: ReadPath, bindings: Bindings) => {
      if (ts.isIdentifier(name)) {
        const symbol = symbolOf(name)
        if (symbol !== null) bindings.set(symbol, path)
        return
      }
      for (let index = 0; index < name.elements.length; index++) {
        const element = name.elements[index]!
        if (ts.isOmittedExpression(element)) continue
        const key = ts.isArrayBindingPattern(name) ? String(index) : propertyName(element.propertyName ?? element.name)
        if (element.dotDotDotToken !== undefined) {
          reads.add(path.path)
          bind(element.name, path, bindings)
        } else if (key !== null) bind(element.name, append(path, key, terminalAt(element.name)), bindings)
      }
    }
    const visitOrigins = (expression: ts.Expression, bindings: Bindings, values: Values, stack: Set<FunctionBody>): void => {
      const value = unwrap(expression)
      const parts = access(value)
      if (parts !== null) {
        if ((ts.isPropertyAccessExpression(value) || ts.isElementAccessExpression(value)) && value.questionDotToken !== undefined) visit(parts.base, bindings, values, stack)
        else visitOrigins(parts.base, bindings, values, stack)
        if (ts.isElementAccessExpression(value) && parts.key === null) visit(value.argumentExpression, bindings, values, stack)
      } else if (ts.isCallExpression(value)) visit(value, bindings, values, stack)
    }
    const isProcess = (expression: ts.Expression, values: Values) => {
      const base = staticValue(expression, values, new Set()).expression
      if (!ts.isIdentifier(base) || base.text !== "process") return false
      const symbol = symbolOf(base)
      return symbol === null || (symbol.declarations ?? []).every((declaration) => declaration.getSourceFile().isDeclarationFile)
    }
    const visit = (node: ts.Node, bindings: Bindings, values: Values, stack: Set<FunctionBody>): void => {
      if (ts.isTypeNode(node)) return
      if (ts.isExpression(node)) {
        const parts = access(node)
        if (parts !== null && parts.key === "env" && isProcess(parts.base, values)) impure.add(`${position(node)}: process.env`)
      }
      if (ts.isNewExpression(node)) {
        const callee = impureBuiltin(node)
        if (callee !== null) impure.add(`${position(node)}: ${callee}`)
        ts.forEachChild(node, (child) => visit(child, bindings, values, stack))
        return
      }
      if (ts.isCallExpression(node)) {
        const callee = impureBuiltin(node)
        if (callee !== null) impure.add(`${position(node)}: ${callee}`)
        const body = calledBody(node, values)
        const method = access(node.expression)
        const receiver = method === null ? null : pathOf(method.base, bindings)
        const builtin = builtinDeclaration(node)
        const iterates = builtin !== null && ["Array", "ReadonlyArray"].includes(builtin.owner) && builtin.name !== null && elementMethods.has(builtin.name)
        const elements = method === null || !iterates ? null : staticArray(method.base, values, new Set())
        if (elements !== null) {
          for (const argument of node.arguments) {
            const callback = functionOf(argument, new Set())
            if (callback === null) visit(argument, bindings, values, stack)
            else for (const element of elements) {
              const local = new Map(values)
              const parameter = callback.parameters[0]
              if (parameter !== undefined) bindValue(parameter.name, element, local)
              if (!stack.has(callback)) visit(callback.body, new Map(bindings), local, new Set([...stack, callback]))
            }
          }
          return
        }
        let targets = possibleValues(node.expression, values, new Set()).map(target => ({ target, body: functionOf(target.expression, new Set()) }))
        if (body !== null && targets.every(target => target.body === null)) targets = [{ target: staticValue(node.expression, values, new Set()), body }]
        for (const { target, body } of targets) {
          if (body !== null) {
            const context = new Map([...target.values, ...values])
            const local = new Map(bindings)
            for (let index = 0; index < node.arguments.length; index++) {
              const argument = node.arguments[index]!
              const path = pathOf(argument, bindings)
              const parameter = body.parameters[index]
              if (path !== null && parameter !== undefined) {
                visitOrigins(argument, bindings, values, stack)
                bind(parameter.name, path, local)
              } else visit(argument, bindings, values, stack)
            }
            if (method !== null) visit(method.base, bindings, values, stack)
            else visit(node.expression, bindings, values, stack)
            if (!stack.has(body)) visit(body.body, local, argumentsOf(body, node, context), new Set([...stack, body]))
          } else {
            const derived = node.arguments.filter((argument) => pathOf(argument, bindings) !== null)
            if (method !== null && receiver !== null) derived.push(method.base)
            const hidden = derived.some((argument) => !isOpaqueValue(checker.getTypeAtLocation(argument)))
            const pure = pureBuiltin(node) || builtinMethod(node)
            if (hidden && !pure && callee === null) problems.add(`${position(node)}: cannot see what ${node.expression.getText()} reads`)
            if (method !== null) visit(method.base, bindings, values, stack)
            else visit(node.expression, bindings, values, stack)
            for (const argument of node.arguments) visit(argument, bindings, values, stack)
          }
        }
        return
      }
      if (ts.isVariableDeclaration(node)) {
        if (node.initializer === undefined) return
        if (ts.isObjectBindingPattern(node.name) && node.name.elements.some((element) => propertyName(element.propertyName ?? element.name) === "env") && isProcess(node.initializer, values)) impure.add(`${position(node)}: process.env`)
        const path = pathOf(node.initializer, bindings)
        if (path === null) {
          bindValue(node.name, staticValue(node.initializer, values, new Set()), values)
          visit(node.initializer, bindings, values, stack)
        }
        else {
          visitOrigins(node.initializer, bindings, values, stack)
          bind(node.name, path, bindings)
        }
        return
      }
      if (ts.isFunctionDeclaration(node)) return
      if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
        visit(node.body, new Map(bindings), values, stack)
        return
      }
      if (ts.isIdentifier(node) && !bindings.has(symbolOf(node)!)) {
        const symbol = symbolOf(node)
        if (symbol !== null && !globals.has(symbol)) {
          globals.add(symbol)
          for (const original of symbol.declarations ?? []) {
            let declaration: ts.Node = original
            while (ts.isBindingElement(declaration) || ts.isObjectBindingPattern(declaration) || ts.isArrayBindingPattern(declaration)) declaration = declaration.parent
            if (!ts.isVariableDeclaration(declaration) || !ts.isVariableDeclarationList(declaration.parent) || !ts.isVariableStatement(declaration.parent.parent) || !ts.isSourceFile(declaration.parent.parent.parent)) continue
            if (!libPaths.has(normalize(declaration.getSourceFile().fileName)) && !(declaration.parent.flags & ts.NodeFlags.Const)) {
              const kind = declaration.parent.flags & ts.NodeFlags.Let ? "let" : "var"
              mutable.add(`${position(declaration)}: reads module-level ${kind} ${declaration.name.getText()}`)
            }
            if (ts.isBindingElement(original) && propertyName(original.propertyName ?? original.name) === "env" && declaration.initializer !== undefined && isProcess(declaration.initializer, values)) impure.add(`${position(declaration)}: process.env`)
            if (declaration.initializer !== undefined && !ts.isArrowFunction(unwrap(declaration.initializer)) && !ts.isFunctionExpression(unwrap(declaration.initializer))) visit(declaration.initializer, bindings, values, stack)
          }
        }
      }
      if (ts.isExpression(node)) {
        const path = pathOf(node, bindings)
        if (path !== null) {
          reads.add(path.path)
          visitOrigins(node, bindings, values, stack)
          return
        }
      }
      ts.forEachChild(node, (child) => visit(child, bindings, values, stack))
    }
    const bindings: Bindings = new Map()
    const subject = closure.parameters[0]
    const input = closure.parameters[1]
    if (subject !== undefined) bind(subject.name, { path: "", terminal: terminalAt(subject) }, bindings)
    if (input !== undefined) bind(input.name, { path: "input", terminal: terminalAt(input) }, bindings)
    visit(closure.body, bindings, closureValues, new Set([closure]))
    result.reads = [...reads].sort()
    result.problems.push(...problems)
    result.impure = [...impure]
    result.mutable = [...mutable]
    return result
  }
  const factories = new Map<FunctionBody, boolean>()
  const isFactory = (body: FunctionBody, stack: Set<FunctionBody>): boolean => {
    if (constructorOf(body, new Set(), "check") !== null || stack.has(body)) return false
    if (factories.has(body)) return factories.get(body)!
    let found = false
    const visit = (node: ts.Node) => {
      if (found || ts.isTypeNode(node)) return
      if (ts.isCallExpression(node)) {
        if (ruleDefinition(node, new Map()) !== null || rowDefinition(node, new Map()) !== null) { found = true; return }
        const target = calledBody(node, new Map())
        if (target !== null && isFactory(target, new Set([...stack, body]))) { found = true; return }
      }
      ts.forEachChild(node, visit)
    }
    visit(body.body)
    factories.set(body, found)
    return found
  }
  const invoked = new Set<FunctionBody>()
  for (const entry of entries) {
    const source = program.getSourceFile(normalize(entry))!
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const body = calledBody(node, new Map())
        if (body !== null && isFactory(body, new Set())) invoked.add(body)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  const results: RuleReads[] = []
  const discover = (node: ts.Node, values: Values, via: string | null, stack: Set<FunctionBody>): void => {
    if (ts.isTypeNode(node)) return
    if (ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      if (node.body !== undefined && (constructorOf(node as FunctionBody, new Set(), "check") !== null || constructorOf(node as FunctionBody, new Set(), "value") !== null || invoked.has(node as FunctionBody))) return
    }
    if (ts.isCallExpression(node)) {
      const definition = ruleDefinition(node, values)
      if (definition !== null) {
        const rule = analyze(node, definition, values, via ?? position(node))
        results.push(rule)
        for (const finding of rule.problems) findings.push({ rule: rule.name, via: rule.via, finding })
        for (const impurity of rule.impure) {
          const separator = impurity.lastIndexOf(": ")
          const at = impurity.slice(0, separator)
          const name = impurity.slice(separator + 2)
          const action = name === "process.env" ? "read" : "call"
          findings.push({ rule: rule.name, via: rule.via, finding: `${at}: rule ${rule.name} must not ${action} ${name}` })
        }
        for (const finding of rule.mutable) findings.push({ rule: rule.name, via: rule.via, finding: finding.replace(": reads ", `: rule ${rule.name} reads `) })
        return
      }
      const row = rowDefinition(node, values)
      if (row !== null) {
        lintRow(node, row, values, via ?? position(node))
        ts.forEachChild(node, (child) => discover(child, values, via, stack))
        return
      }
      const body = calledBody(node, values)
      if (body !== null && !stack.has(body) && isFactory(body, new Set())) {
        discover(body.body, argumentsOf(body, node, values), via ?? position(node), new Set([...stack, body]))
        for (const argument of node.arguments) discover(argument, values, via, stack)
        return
      }
    }
    ts.forEachChild(node, (child) => discover(child, values, via, stack))
  }
  for (const entry of entries) {
    const source = program.getSourceFile(normalize(entry))
    if (source === undefined) throw new Error(`Entry source not found: ${entry}`)
    discover(source, new Map(), null, new Set())
  }
  return { rules: results, findings }
}

export const analyzeReads = (input: AnalysisInput): RuleReads[] => analyzeRules(input, "view").rules
export const analyzeClosureReads = (input: AnalysisInput): RuleReads[] => analyzeRules(input, "closure").rules
export const lintStationRules = (input: AnalysisInput): RuleFinding[] => {
  const unique = new Map<string, RuleFinding>()
  for (const finding of analyzeRules(input, "view").findings) unique.set(`${finding.via}\n${finding.rule}\n${finding.finding}`, finding)
  return [...unique.values()]
}

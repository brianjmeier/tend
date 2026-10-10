import ts from "typescript"

export type Source = { readonly path: string; readonly text: string }
export type DirectoryLink = { readonly from: string; readonly to: string }
export type RuleReads = { name: string; at: string; via: string; reads: string[]; problems: string[]; impure: string[]; mutable: string[] }

type FunctionBody = ts.FunctionLikeDeclaration & { body: ts.ConciseBody }
type ReadPath = { path: string; terminal: boolean }
type Bindings = Map<ts.Symbol, ReadPath>
type Values = Map<ts.Symbol, ts.Expression>
type Constructor = { name: number; holds: number }

const rulesFile = "examples/stations/brian/lib/rules-engine/rules.ts"
const tableFile = "examples/stations/brian/lib/rules-engine/table.ts"
const methodOwners = new Set(["Array", "ReadonlyArray", "String", "Number", "Boolean", "Map", "ReadonlyMap", "Set", "ReadonlySet"])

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

export const analyzeReads = ({ sources, libs, links, entries }: { sources: readonly Source[]; libs: readonly Source[]; links: readonly DirectoryLink[]; entries: readonly string[] }): RuleReads[] => {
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
    const symbol = checker.getSymbolAtLocation(node)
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
  const valueOf = (expression: ts.Expression, values: Values): ts.Expression => {
    let value = unwrap(expression)
    const seen = new Set<ts.Symbol>()
    while (ts.isIdentifier(value)) {
      const symbol = symbolOf(value)
      if (symbol === null || seen.has(symbol)) break
      seen.add(symbol)
      const bound = values.get(symbol)
      if (bound === undefined) break
      value = unwrap(bound)
    }
    return value
  }
  const calledBody = (call: ts.CallExpression, values: Values): FunctionBody | null => {
    const expression = valueOf(call.expression, values)
    if (expression !== unwrap(call.expression)) return functionOf(expression, new Set())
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
      if (symbol !== null && argument !== undefined) local.set(symbol, valueOf(argument, values))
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
    if (["NumberConstructor", "StringConstructor", "BooleanConstructor"].includes(owner)) return true
    return owner === "Math" && name !== "random"
  }
  const impureBuiltin = (call: ts.CallExpression | ts.NewExpression): string | null => {
    const declaration = builtinDeclaration(call)
    if (declaration === null) return null
    if (declaration.owner === "Math" && declaration.name === "random") return "Math.random"
    if (declaration.owner !== "DateConstructor") return null
    if (ts.isNewExpression(call)) return "new Date"
    if (declaration.name === null) return "Date"
    return `Date.${declaration.name}`
  }
  const baseConstructor = (body: FunctionBody): Constructor | null => {
    const path = normalize(body.getSourceFile().fileName)
    const owner = body.parent
    if (!ts.isVariableDeclaration(owner) || !ts.isIdentifier(owner.name)) return null
    const name = owner.name.text
    if (path.endsWith(`/${rulesFile}`) && ["rule", "wait"].includes(name) && ts.isSourceFile(owner.parent.parent.parent)) return { name: 0, holds: 2 }
    if (!path.endsWith(`/${tableFile}`) || !["check", "wait", "refuse", "guard"].includes(name)) return null
    let ancestor: ts.Node = owner
    while (!ts.isSourceFile(ancestor)) {
      if (ts.isVariableDeclaration(ancestor) && ts.isIdentifier(ancestor.name) && ancestor.name.text === "engineFor" && ts.isSourceFile(ancestor.parent.parent.parent)) return { name: 0, holds: name === "refuse" ? 3 : 2 }
      ancestor = ancestor.parent
    }
    return null
  }
  const constructors = new Map<FunctionBody, Constructor | null>()
  const constructorOf = (body: FunctionBody, stack: Set<FunctionBody>): Constructor | null => {
    const base = baseConstructor(body)
    if (base !== null) return base
    if (constructors.has(body)) return constructors.get(body)!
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
      const definition = target === null ? null : constructorOf(target, new Set([...stack, body]))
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
    constructors.set(body, result)
    return result
  }
  const ruleDefinition = (call: ts.CallExpression, values: Values): Constructor | null => {
    const body = calledBody(call, values)
    return body === null ? null : constructorOf(body, new Set())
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
    const closure = holds === undefined ? null : functionOf(valueOf(holds, values), new Set())
    if (closure === null) {
      result.problems.push(`${position(holds ?? call)}: cannot see what ${holds?.getText() ?? "holds"} reads`)
      return result
    }
    const pathOf = (expression: ts.Expression, bindings: Bindings): ReadPath | null => {
      const value = unwrap(expression)
      if (ts.isIdentifier(value)) {
        const symbol = symbolOf(value)
        return symbol === null ? null : bindings.get(symbol) ?? null
      }
      const parts = access(value)
      if (parts !== null) {
        const base = pathOf(parts.base, bindings)
        if (base === null) return null
        if (base.terminal) return base
        return parts.key === null ? base : append(base, parts.key, terminalAt(value))
      }
      if (ts.isCallExpression(value)) {
        const method = access(value.expression)
        if (method !== null && builtinMethod(value)) return pathOf(method.base, bindings)
      }
      return null
    }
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
    const visit = (node: ts.Node, bindings: Bindings, values: Values, stack: Set<FunctionBody>): void => {
      if (ts.isTypeNode(node)) return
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
        if (body !== null) {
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
          if (!stack.has(body)) visit(body.body, local, argumentsOf(body, node, values), new Set([...stack, body]))
        } else {
          const paths = node.arguments.map((argument) => pathOf(argument, bindings)).filter((path) => path !== null)
          const pure = pureBuiltin(node) || builtinMethod(node)
          if ((paths.length > 0 || receiver !== null) && !pure && callee === null) problems.add(`${position(node)}: cannot see what ${node.expression.getText()} reads`)
          if (method !== null) visit(method.base, bindings, values, stack)
          else visit(node.expression, bindings, values, stack)
          for (const argument of node.arguments) visit(argument, bindings, values, stack)
        }
        return
      }
      if (ts.isVariableDeclaration(node)) {
        if (node.initializer === undefined) return
        const path = pathOf(node.initializer, bindings)
        if (path === null) visit(node.initializer, bindings, values, stack)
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
          for (const declaration of symbol.declarations ?? []) {
            if (!ts.isVariableDeclaration(declaration) || !ts.isVariableDeclarationList(declaration.parent) || !ts.isVariableStatement(declaration.parent.parent) || !ts.isSourceFile(declaration.parent.parent.parent)) continue
            if (declaration.parent.flags & ts.NodeFlags.Let) mutable.add(`${position(declaration)}: reads module-level let ${declaration.name.getText()}`)
            if (declaration.initializer !== undefined && functionOf(declaration.initializer, new Set()) === null) visit(declaration.initializer, bindings, values, stack)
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
    visit(closure.body, bindings, values, new Set([closure]))
    result.reads = [...reads].sort()
    result.problems.push(...problems)
    result.impure = [...impure]
    result.mutable = [...mutable]
    return result
  }
  const factories = new Map<FunctionBody, boolean>()
  const isFactory = (body: FunctionBody, stack: Set<FunctionBody>): boolean => {
    if (constructorOf(body, new Set()) !== null || stack.has(body)) return false
    if (factories.has(body)) return factories.get(body)!
    let found = false
    const visit = (node: ts.Node) => {
      if (found || ts.isTypeNode(node)) return
      if (ts.isCallExpression(node)) {
        if (ruleDefinition(node, new Map()) !== null) { found = true; return }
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
      if (node.body !== undefined && (constructorOf(node as FunctionBody, new Set()) !== null || invoked.has(node as FunctionBody))) return
    }
    if (ts.isCallExpression(node)) {
      const definition = ruleDefinition(node, values)
      if (definition !== null) {
        results.push(analyze(node, definition, values, via ?? position(node)))
        return
      }
      const body = calledBody(node, values)
      if (body !== null && !stack.has(body) && isFactory(body, new Set())) {
        discover(body.body, argumentsOf(body, node, values), via ?? position(node), new Set([...stack, body]))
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
  return results
}

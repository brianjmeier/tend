import ts from "typescript"
import { normalize, programOf, type Source, type DirectoryLink } from "./program"
import { access, definitionsOf, propertyName, unwrap, type Constructor, type FunctionBody, type Values } from "./definitions"
import { immutableBindings } from "./immutable"
import { readFindings, rowLintOf, ruleShapeFindings } from "./findings"

export type { Source, DirectoryLink } from "./program"
export type RuleReads = { name: string; at: string; via: string; reads: string[]; problems: string[]; impure: string[]; mutable: string[] }

export type AnalysisInput = { sources: readonly Source[]; libs: readonly Source[]; links: readonly DirectoryLink[]; entries: readonly string[] }
export type RuleFinding = { rule: string; via: string; finding: string }

type ReadPath = { path: string; terminal: boolean }
type ReadBinding = ReadPath | { members: Map<string, ReadBinding>; spreads: ReadBinding[] }
type Bindings = Map<ts.Symbol, ReadBinding>

const elementMethods = new Set(["map", "flatMap", "filter", "find", "findIndex", "some", "every", "forEach"])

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
  const definitions = definitionsOf(checker, libPaths)
  const { symbolOf, terminalAt, isOpaqueValue, functionOf, returned, staticValue, valueOf, calledBody, argumentsOf, builtinDeclaration, builtinMethod, pureBuiltin, impureBuiltin, constructorOf, ruleDefinition, rowDefinition, bindValue, staticArray, possibleValues } = definitions
  const immutable = immutableBindings(checker, functionOf)
  const lintRow = rowLintOf(checker, definitions, position)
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
    const holds = call.arguments[definition.closure]
    const held = holds === undefined ? null : staticValue(holds, values, new Set())
    let closure = held === null ? null : functionOf(held.expression, new Set())
    if (closure === null) {
      result.problems.push(`${position(holds ?? call)}: cannot see what ${holds?.getText() ?? "holds"} reads`)
      return result
    }
    findings.push(...ruleShapeFindings(closure, result.name, via, position))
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
    const bindingWithin = (expression: ts.Expression, bindings: Bindings, stack: Set<FunctionBody>): ReadBinding | null => {
      const value = unwrap(expression)
      if (ts.isIdentifier(value)) {
        const symbol = symbolOf(value)
        return symbol === null ? null : bindings.get(symbol) ?? null
      }
      const parts = access(value)
      if (parts !== null) {
        const base = bindingWithin(parts.base, bindings, stack)
        if (base === null) return null
        if (parts.key === null) return base
        return memberBinding(base, parts.key, terminalAt(value))
      }
      if (ts.isObjectLiteralExpression(value) || ts.isArrayLiteralExpression(value)) {
        const members = new Map<string, ReadBinding>()
        const spreads: ReadBinding[] = []
        const items = ts.isObjectLiteralExpression(value) ? value.properties : value.elements
        for (let index = 0; index < items.length; index++) {
          const item = items[index]!
          let expression: ts.Expression
          let key: string | null
          if (ts.isSpreadAssignment(item) || ts.isSpreadElement(item)) { expression = item.expression; key = null }
          else if (ts.isPropertyAssignment(item)) { expression = item.initializer; key = propertyName(item.name) }
          else if (ts.isShorthandPropertyAssignment(item)) { expression = item.name; key = item.name.text }
          else if (ts.isExpression(item)) { expression = item; key = String(index) }
          else continue
          const binding = bindingWithin(expression, bindings, stack)
          if (binding === null) continue
          if (key === null) spreads.push(binding)
          else members.set(key, binding)
        }
        return members.size === 0 && spreads.length === 0 ? null : { members, spreads }
      }
      if (ts.isCallExpression(value)) {
        const method = access(value.expression)
        if (method !== null && builtinMethod(value)) return bindingWithin(method.base, bindings, stack)
        const body = calledBody(value, new Map())
        if (body === null || stack.has(body)) return null
        const next = new Set([...stack, body])
        const local = new Map(bindings)
        for (let index = 0; index < body.parameters.length; index++) {
          const argument = value.arguments[index]
          if (argument === undefined) continue
          const path = bindingWithin(argument, bindings, next)
          if (path !== null) bind(body.parameters[index]!.name, path, local)
        }
        const result = returned(body)
        if (result === null) return null
        return bindingWithin(result, local, next)
      }
      return null
    }
    const memberBinding = (base: ReadBinding, key: string, terminal: boolean): ReadBinding | null => {
      if ("path" in base) return append(base, key, terminal)
      const member = base.members.get(key)
      if (member !== undefined) return member
      for (const spread of [...base.spreads].reverse()) {
        const found = memberBinding(spread, key, terminal)
        if (found !== null) return found
      }
      return null
    }
    const bindingOf = (expression: ts.Expression, bindings: Bindings) => bindingWithin(expression, bindings, new Set())
    const pathOf = (expression: ts.Expression, bindings: Bindings): ReadPath | null => {
      const binding = bindingOf(expression, bindings)
      return binding !== null && "path" in binding ? binding : null
    }
    const recordBinding = (binding: ReadBinding): void => {
      if ("path" in binding) reads.add(binding.path)
      else { for (const member of binding.members.values()) recordBinding(member); for (const spread of binding.spreads) recordBinding(spread) }
    }
    const bind = (name: ts.BindingName, path: ReadBinding, bindings: Bindings) => {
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
          recordBinding(path)
          bind(element.name, path, bindings)
        } else if (key !== null) {
          const member = memberBinding(path, key, terminalAt(element.name))
          if (member !== null) bind(element.name, member, bindings)
        }
      }
    }
    const visitOrigins = (expression: ts.Expression, bindings: Bindings, values: Values, stack: Set<FunctionBody>): void => {
      const value = unwrap(expression)
      const parts = access(value)
      if (parts !== null) {
        if ((ts.isPropertyAccessExpression(value) || ts.isElementAccessExpression(value)) && value.questionDotToken !== undefined) visit(parts.base, bindings, values, stack)
        else visitOrigins(parts.base, bindings, values, stack)
        if (ts.isElementAccessExpression(value) && parts.key === null) visit(value.argumentExpression, bindings, values, stack)
      } else if (ts.isObjectLiteralExpression(value) || ts.isArrayLiteralExpression(value)) {
        ts.forEachChild(value, child => {
          if (ts.isPropertyAssignment(child)) visitOrigins(child.initializer, bindings, values, stack)
          else if (ts.isSpreadAssignment(child) || ts.isSpreadElement(child)) visitOrigins(child.expression, bindings, values, stack)
          else if (ts.isShorthandPropertyAssignment(child)) visitOrigins(child.name, bindings, values, stack)
          else if (ts.isExpression(child)) visitOrigins(child, bindings, values, stack)
        })
      } else if (ts.isCallExpression(value)) {
        const body = calledBody(value, values)
        const result = body === null ? null : returned(body)
        if (body !== null && result !== null && (ts.isObjectLiteralExpression(result) || ts.isArrayLiteralExpression(result)) && bindingOf(value, bindings) !== null && !stack.has(body)) {
          const local = new Map(bindings)
          for (let index = 0; index < body.parameters.length; index++) {
            const argument = value.arguments[index]
            if (argument === undefined) continue
            const binding = bindingOf(argument, bindings)
            if (binding !== null) bind(body.parameters[index]!.name, binding, local)
            visitOrigins(argument, bindings, values, stack)
          }
          visit(value.expression, bindings, values, stack)
          visitOrigins(result, local, argumentsOf(body, value, values), new Set([...stack, body]))
        } else visit(value, bindings, values, stack)
      }
      else if (bindingOf(value, bindings) === null) visit(value, bindings, values, stack)
    }
    const envOwner = (expression: ts.Expression, values: Values): string | null => {
      const base = staticValue(expression, values, new Set()).expression
      if (base.getText() === "import.meta") return "import.meta"
      const parts = access(base)
      if (parts !== null && parts.key === "process" && parts.base.getText() === "globalThis") return "globalThis.process"
      if (!ts.isIdentifier(base) || !["process", "Bun"].includes(base.text)) return null
      const symbol = symbolOf(base)
      return symbol === null || (symbol.declarations ?? []).every(declaration => declaration.getSourceFile().isDeclarationFile) ? base.text : null
    }
    const visit = (node: ts.Node, bindings: Bindings, values: Values, stack: Set<FunctionBody>): void => {
      if (ts.isTypeNode(node)) return
      if (ts.isExpression(node)) {
        const parts = access(node)
        if (parts !== null && parts.key === "env" && envOwner(parts.base, values) !== null) impure.add(`${position(node)}: ${envOwner(parts.base, values)}.env`)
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
          if (method !== null && bindingOf(method.base, bindings) === null) visit(method.base, bindings, values, stack)
          for (const argument of node.arguments) {
            const callback = functionOf(argument, new Set())
            if (callback === null) visit(argument, bindings, values, stack)
            else for (const element of elements) {
              const local = new Map(values)
              const localBindings = new Map(bindings)
              const parameter = callback.parameters[0]
              if (parameter !== undefined) {
                bindValue(parameter.name, element, local)
                const binding = bindingOf(element.expression, bindings)
                if (binding !== null) bind(parameter.name, binding, localBindings)
              }
              if (!stack.has(callback)) visit(callback.body, localBindings, local, new Set([...stack, callback]))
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
              const path = bindingOf(argument, bindings)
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
            const derived = node.arguments.filter((argument) => bindingOf(argument, bindings) !== null)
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
        if (ts.isObjectBindingPattern(node.name) && node.name.elements.some((element) => propertyName(element.propertyName ?? element.name) === "env") && envOwner(node.initializer, values) !== null) impure.add(`${position(node)}: ${envOwner(node.initializer, values)}.env`)
        const path = bindingOf(node.initializer, bindings)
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
            if (!libPaths.has(normalize(declaration.getSourceFile().fileName)) && !declaration.getSourceFile().isDeclarationFile && !immutable(declaration)) {
              mutable.add(`${position(declaration)}: reads mutable module-level binding ${declaration.name.getText()}`)
            }
            if (ts.isBindingElement(original) && propertyName(original.propertyName ?? original.name) === "env" && declaration.initializer !== undefined && envOwner(declaration.initializer, values) !== null) impure.add(`${position(declaration)}: ${envOwner(declaration.initializer, values)}.env`)
            if (declaration.initializer !== undefined && !ts.isArrowFunction(unwrap(declaration.initializer)) && !ts.isFunctionExpression(unwrap(declaration.initializer))) visit(declaration.initializer, bindings, values, stack)
          }
        }
      }
      if (ts.isExpression(node)) {
        const path = bindingOf(node, bindings)
        if (path !== null) {
          recordBinding(path)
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
  const entryPaths = new Set(entries.map(normalize))
  const reached = new Map<ts.Node, Set<string>>()
  const stationKey = (path: string) => normalize(path).match(/^(.*\/stations\/[^/]+\/stations\/[^/]+)\//)?.[1] ?? normalize(path)
  const discover = (node: ts.Node, values: Values, via: string | null, stack: Set<FunctionBody>): void => {
    if (ts.isTypeNode(node)) return
    if (ts.isIdentifier(node)) {
      const symbol = symbolOf(node)
      for (const declaration of symbol?.declarations ?? []) {
        if (!ts.isVariableDeclaration(declaration) || declaration.initializer === undefined || declaration.getSourceFile().isDeclarationFile) continue
        const origin = via ?? position(node)
        const station = stationKey(origin)
        const declaredAt = declaration.getSourceFile().fileName
        if (entryPaths.has(normalize(declaredAt)) && stationKey(declaredAt) === station) continue
        const stations = reached.get(declaration) ?? new Set<string>()
        if (stations.has(station)) continue
        stations.add(station)
        reached.set(declaration, stations)
        discover(declaration.initializer, values, origin, stack)
      }
    }
    if (ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      if (node.body !== undefined && (constructorOf(node as FunctionBody, new Set(), "check") !== null || constructorOf(node as FunctionBody, new Set(), "value") !== null || invoked.has(node as FunctionBody))) return
    }
    if (ts.isCallExpression(node)) {
      const definition = ruleDefinition(node, values)
      if (definition !== null) {
        const rule = analyze(node, definition, values, via ?? position(node))
        results.push(rule)
        findings.push(...readFindings(rule))
        return
      }
      const row = rowDefinition(node, values)
      if (row !== null) {
        findings.push(...lintRow(node, row, values, via ?? position(node)))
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

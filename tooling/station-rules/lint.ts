import ts from "typescript"
import { normalize, programOf, type Source, type DirectoryLink } from "./program"
import { access, definitionsOf, propertyName, unwrap, type FunctionBody, type Values } from "./definitions"
import { immutableBindings } from "./immutable"
import { purityFindings, rowLintOf, ruleShapeFindings } from "./findings"

export type { Source, DirectoryLink } from "./program"
export type AnalysisInput = { sources: readonly Source[]; libs: readonly Source[]; links: readonly DirectoryLink[]; entries: readonly string[] }
export type RuleFinding = { rule: string; via: string; finding: string }
export type RuleLint = { name: string; via: string; problems: string[]; impure: string[]; mutable: string[] }
type Bindings = Set<ts.Symbol>
type Value = { expression: ts.Expression; values: Values }
const elementMethods = new Set(["map", "flatMap", "filter", "find", "findIndex", "some", "every", "forEach"])

const analyzeRules = ({ sources, libs, links, entries }: AnalysisInput): RuleFinding[] => {
  const findings: RuleFinding[] = []
  const paths = new Map(sources.map(source => [normalize(source.path), source.path]))
  for (const entry of entries) if (!paths.has(normalize(entry))) throw new Error(`Entry source not found: ${entry}`)
  const program = programOf(sources, libs, links)
  const libPaths = new Set(libs.map(source => normalize(source.path)))
  const checker = program.getTypeChecker()
  const position = (node: ts.Node) => {
    const source = node.getSourceFile()
    return `${paths.get(normalize(source.fileName)) ?? source.fileName}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
  }
  const definitions = definitionsOf(checker, libPaths)
  const { symbolOf, isOpaqueValue, functionOf, returned, staticValue, memberOf, valueOf, calledBody, argumentsOf, builtinDeclaration, builtinMethod, pureBuiltin, impureBuiltin, constructorOf, ruleDefinition, rowDefinition, bindValue, staticArray, possibleValues } = definitions
  const immutable = immutableBindings(checker, functionOf)
  const lintRow = rowLintOf(checker, definitions, position)
  const analyze = (nameArgument: Value | null, holds: Value | null, site: ts.Node, via: string): RuleLint => {
    const name = nameArgument === null ? undefined : valueOf(nameArgument.expression, nameArgument.values)
    const result: RuleLint = { name: name === undefined ? "" : name.getText(), via, problems: [], impure: [], mutable: [] }
    if (name !== undefined && ts.isStringLiteral(name)) result.name = name.text
    else result.problems.push(`${position(name ?? site)}: rule name must be a string literal`)
    const held = holds === null ? null : staticValue(holds.expression, holds.values, new Set())
    const closure = held === null ? null : functionOf(held.expression, new Set())
    if (closure === null) {
      result.problems.push(`${position(holds?.expression ?? site)}: cannot see what ${holds?.expression.getText() ?? "holds"} reads`)
      return result
    }
    findings.push(...ruleShapeFindings(closure, result.name, via, position))
    const problems = new Set<string>()
    const impure = new Set<string>()
    const mutable = new Set<string>()
    const globals = new Set<ts.Symbol>()
    const bind = (name: ts.BindingName, bindings: Bindings): void => {
      if (ts.isIdentifier(name)) {
        const symbol = symbolOf(name)
        if (symbol !== null) bindings.add(symbol)
      } else for (const element of name.elements) if (!ts.isOmittedExpression(element)) bind(element.name, bindings)
    }
    const bindingWithin = (expression: ts.Expression, bindings: Bindings, stack: Set<FunctionBody>): boolean => {
      const value = unwrap(expression)
      if (ts.isIdentifier(value)) return bindings.has(symbolOf(value)!)
      const parts = access(value)
      if (parts !== null) return bindingWithin(parts.base, bindings, stack)
      if (ts.isObjectLiteralExpression(value)) return value.properties.some(property => {
        if (ts.isPropertyAssignment(property)) return bindingWithin(property.initializer, bindings, stack)
        if (ts.isSpreadAssignment(property)) return bindingWithin(property.expression, bindings, stack)
        return ts.isShorthandPropertyAssignment(property) && bindingWithin(property.name, bindings, stack)
      })
      if (ts.isArrayLiteralExpression(value)) return value.elements.some(element => ts.isSpreadElement(element) ? bindingWithin(element.expression, bindings, stack) : bindingWithin(element, bindings, stack))
      if (ts.isCallExpression(value)) {
        const method = access(value.expression)
        if (method !== null && builtinMethod(value)) return bindingWithin(method.base, bindings, stack)
        const body = calledBody(value, new Map())
        if (body === null || stack.has(body)) return false
        const next = new Set([...stack, body])
        const local = new Set(bindings)
        body.parameters.forEach((parameter, index) => {
          const argument = value.arguments[index]
          if (argument !== undefined && bindingWithin(argument, bindings, next)) bind(parameter.name, local)
        })
        const returnedValue = returned(body)
        return returnedValue !== null && bindingWithin(returnedValue, local, next)
      }
      return false
    }
    const bindingOf = (expression: ts.Expression, bindings: Bindings) => bindingWithin(expression, bindings, new Set())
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
        const owner = body?.parent
        const evaluatesRules = body !== null && normalize(body.getSourceFile().fileName).endsWith("/examples/stations/brian/lib/rules-engine/rules.ts") && owner !== undefined && ts.isVariableDeclaration(owner) && ts.isIdentifier(owner.name) && ["doesPass", "evaluateSnapshot"].includes(owner.name.text)
        if (evaluatesRules) {
          const checks = node.arguments[0]
          const elements = checks === undefined ? null : staticArray(checks, values, new Set())
          if (elements === null) problems.add(`${position(node)}: cannot see what ${node.expression.getText()} reads`)
          else for (const element of elements) {
            const held = memberOf(element, "holds", new Set())
            const skip = memberOf(element, "skip", new Set())
            const targets = [held]
            if (skip !== null && skip.expression.kind !== ts.SyntaxKind.NullKeyword) targets.push(memberOf(skip, "when", new Set()))
            for (const target of targets) {
              const closure = target === null ? null : functionOf(target.expression, new Set())
              if (closure === null) problems.add(`${position(node)}: cannot see what ${node.expression.getText()} reads`)
              else if (!stack.has(closure)) {
                const local = new Set(bindings)
                for (const parameter of closure.parameters) bind(parameter.name, local)
                visit(closure.body, local, target!.values, new Set([...stack, closure]))
              }
            }
          }
          visit(node.expression, bindings, values, stack)
          for (const argument of node.arguments) visit(argument, bindings, values, stack)
          return
        }
        const method = access(node.expression)
        const receiver = method !== null && bindingOf(method.base, bindings)
        const builtin = builtinDeclaration(node)
        const iterates = builtin !== null && ["Array", "ReadonlyArray"].includes(builtin.owner) && builtin.name !== null && elementMethods.has(builtin.name)
        const elements = method === null || !iterates ? null : staticArray(method.base, values, new Set())
        if (elements !== null) {
          if (method !== null && !bindingOf(method.base, bindings)) visit(method.base, bindings, values, stack)
          for (const argument of node.arguments) {
            const callback = functionOf(argument, new Set())
            if (callback === null) visit(argument, bindings, values, stack)
            else for (const element of elements) {
              const local = new Map(values)
              const localBindings = new Set(bindings)
              const parameter = callback.parameters[0]
              if (parameter !== undefined) {
                bindValue(parameter.name, element, local)
                if (bindingOf(element.expression, bindings)) bind(parameter.name, localBindings)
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
            const local = new Set(bindings)
            for (let index = 0; index < node.arguments.length; index++) {
              const argument = node.arguments[index]!
              const path = bindingOf(argument, bindings)
              const parameter = body.parameters[index]
              if (path && parameter !== undefined) {
                visit(argument, bindings, values, stack)
                bind(parameter.name, local)
              } else visit(argument, bindings, values, stack)
            }
            if (method !== null) visit(method.base, bindings, values, stack)
            else visit(node.expression, bindings, values, stack)
            if (!stack.has(body)) visit(body.body, local, argumentsOf(body, node, context), new Set([...stack, body]))
          } else {
            const derived = node.arguments.filter((argument) => bindingOf(argument, bindings))
            if (method !== null && receiver) derived.push(method.base)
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
        if (!path) {
          bindValue(node.name, staticValue(node.initializer, values, new Set()), values)
          visit(node.initializer, bindings, values, stack)
        }
        else {
          visit(node.initializer, bindings, values, stack)
          bind(node.name, bindings)
        }
        return
      }
      if (ts.isFunctionDeclaration(node)) return
      if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
        visit(node.body, new Set(bindings), values, stack)
        return
      }
      if (ts.isIdentifier(node) && !bindings.has(symbolOf(node)!)) {
        const symbol = symbolOf(node)
        if (symbol !== null && !globals.has(symbol)) {
          globals.add(symbol)
          for (const original of symbol.declarations ?? []) {
            let declaration: ts.Node = original
            while (ts.isBindingElement(declaration) || ts.isObjectBindingPattern(declaration) || ts.isArrayBindingPattern(declaration)) declaration = declaration.parent
            if (ts.isVariableDeclaration(declaration) && ts.isVariableDeclarationList(declaration.parent) && ts.isVariableStatement(declaration.parent.parent) && ts.isSourceFile(declaration.parent.parent.parent)) {
              if (!libPaths.has(normalize(declaration.getSourceFile().fileName)) && !declaration.getSourceFile().isDeclarationFile && !immutable(declaration)) {
                mutable.add(`${position(declaration)}: reads mutable module-level binding ${declaration.name.getText()}`)
              }
              if (ts.isBindingElement(original) && propertyName(original.propertyName ?? original.name) === "env" && declaration.initializer !== undefined && envOwner(declaration.initializer, values) !== null) impure.add(`${position(declaration)}: ${envOwner(declaration.initializer, values)}.env`)
              if (declaration.initializer !== undefined && !ts.isArrowFunction(unwrap(declaration.initializer)) && !ts.isFunctionExpression(unwrap(declaration.initializer))) visit(declaration.initializer, bindings, values, stack)
            }
          }
        }
      }
      ts.forEachChild(node, (child) => visit(child, bindings, values, stack))
    }
    const bindings: Bindings = new Set()
    for (const parameter of closure.parameters) bind(parameter.name, bindings)
    visit(closure.body, bindings, new Map(held!.values), new Set([closure]))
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

  const entryPaths = new Set(entries.map(normalize))
  const reached = new Map<ts.Node, Set<string>>()
  const stationKey = (path: string) => normalize(path).match(/^(.*\/stations\/[^/]+\/stations\/[^/]+)\//)?.[1] ?? normalize(path)
  const discover = (node: ts.Node, values: Values, via: string | null, stack: Set<FunctionBody>): void => {
    if (ts.isTypeNode(node)) return
    if (ts.isObjectLiteralExpression(node)) {
      const holds = checker.getTypeAtLocation(node).getProperty("holds")
      const isCheck = holds !== undefined && checker.getTypeOfSymbolAtLocation(holds, node).getCallSignatures().length > 0
      const skip = isCheck ? memberOf({ expression: node, values }, "skip", new Set()) : null
      if (skip !== null && skip.expression.kind !== ts.SyntaxKind.NullKeyword) {
        const reason = memberOf(skip, "reason", new Set())
        const when = memberOf(skip, "when", new Set())
        findings.push(...purityFindings(analyze(reason, when, node, via ?? position(node))))
      }
    }
    if (ts.isIdentifier(node)) {
      const symbol = symbolOf(node)
      for (const declaration of symbol?.declarations ?? []) {
        if (ts.isVariableDeclaration(declaration) && declaration.initializer !== undefined && !declaration.getSourceFile().isDeclarationFile) {
          const origin = via ?? position(node)
          const station = stationKey(origin)
          const declaredAt = declaration.getSourceFile().fileName
          if (!entryPaths.has(normalize(declaredAt)) || stationKey(declaredAt) !== station) {
            const stations = reached.get(declaration) ?? new Set<string>()
            if (!stations.has(station)) {
              stations.add(station)
              reached.set(declaration, stations)
              discover(declaration.initializer, values, origin, stack)
            }
          }
        }
      }
    }
    if (ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      if (node.body !== undefined && (constructorOf(node as FunctionBody, new Set(), "check") !== null || constructorOf(node as FunctionBody, new Set(), "value") !== null || invoked.has(node as FunctionBody))) return
    }
    if (ts.isCallExpression(node)) {
      const definition = ruleDefinition(node, values)
      if (definition !== null) {
        const name = node.arguments[definition.name]
        const holds = node.arguments[definition.closure]
        const rule = analyze(name === undefined ? null : { expression: name, values }, holds === undefined ? null : { expression: holds, values }, node, via ?? position(node))
        findings.push(...purityFindings(rule))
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
  return findings
}

export const lintStationRules = (input: AnalysisInput): RuleFinding[] => {
  const unique = new Map<string, RuleFinding>()
  for (const finding of analyzeRules(input)) unique.set(`${finding.via}\n${finding.rule}\n${finding.finding}`, finding)
  return [...unique.values()]
}

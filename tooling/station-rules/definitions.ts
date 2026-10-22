import ts from "typescript"
import { normalize } from "./program"

export type FunctionBody = ts.FunctionLikeDeclaration & { body: ts.ConciseBody }
type Value = { expression: ts.Expression; values: Values }
export type Values = Map<ts.Symbol, Value>
export type Constructor = { name: number; closure: number }
type ConstructorKind = "check" | "value"

const rulesFile = "examples/stations/brian/lib/rules-engine/rules.ts"
const tableFile = "examples/stations/brian/lib/rules-engine/table.ts"
const methodOwners = new Set(["Array", "ReadonlyArray", "String", "Number", "Boolean", "Map", "ReadonlyMap", "Set", "ReadonlySet"])

export const unwrap = (expression: ts.Expression): ts.Expression => {
  if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isTypeAssertionExpression(expression) || ts.isNonNullExpression(expression) || ts.isSatisfiesExpression(expression)) return unwrap(expression.expression)
  return expression
}
export const propertyName = (node: ts.Node): string | null => {
  if (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node)) return node.text
  if (ts.isComputedPropertyName(node) && (ts.isStringLiteral(node.expression) || ts.isNumericLiteral(node.expression))) return node.expression.text
  return null
}
export const access = (expression: ts.Expression): { base: ts.Expression; key: string | null } | null => {
  if (ts.isPropertyAccessExpression(expression)) return { base: expression.expression, key: expression.name.text }
  if (ts.isElementAccessExpression(expression)) {
    const key = expression.argumentExpression
    return { base: expression.expression, key: ts.isStringLiteral(key) || ts.isNumericLiteral(key) ? key.text : null }
  }
  return null
}

export const definitionsOf = (checker: ts.TypeChecker, libPaths: ReadonlySet<string>) => {
  const symbolOf = (node: ts.Node) => {
    const symbol = ts.isIdentifier(node) && ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(node)
    if (symbol === undefined) return null
    return symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  }
  const isOpaqueValue = (type: ts.Type): boolean => {
    if (type.isUnion()) return type.types.every(isOpaqueValue)
    return (type.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.BigIntLike | ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0
  }
  const mayHaveMember = (type: ts.Type, key: string): boolean => {
    if (type.isUnionOrIntersection()) return type.types.some(member => mayHaveMember(member, key))
    return (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 || type.getProperty(key) !== undefined || type.getStringIndexType() !== undefined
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
      for (const property of [...expression.properties].reverse()) {
        if ("name" in property && property.name !== undefined && ts.isComputedPropertyName(property.name) && propertyName(property.name) === null) return { expression: property.name.expression, values: resolved.values }
        if (ts.isPropertyAssignment(property) && propertyName(property.name) === key) return staticValue(property.initializer, resolved.values, seen)
        if (ts.isShorthandPropertyAssignment(property) && property.name.text === key) return staticValue(property.name, resolved.values, seen)
        if (ts.isSpreadAssignment(property)) {
          const member = memberOf({ expression: property.expression, values: resolved.values }, key, seen)
          if (member !== null) return member
          const type = checker.getTypeAtLocation(property.expression)
          if (mayHaveMember(type, key)) return { expression: property.expression, values: resolved.values }
        }
      }
    }
    if (ts.isCallExpression(expression)) {
      const body = calledBody(expression, resolved.values)
      if (body === null) return null
      const definition = constructorOf(body, new Set(), "check")
      if (definition !== null) {
        let index: number
        if (key === "name") index = definition.name
        else if (key === "holds") index = definition.closure
        else {
          const result = returned(body)
          return result === null || seen.has(body) ? null : memberOf({ expression: result, values: argumentsOf(body, expression, resolved.values) }, key, new Set([...seen, body]))
        }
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
    return null
  }
  const argumentsOf = (body: FunctionBody, call: ts.CallExpression, values: Values): Values => {
    const local = new Map([...staticValue(call.expression, values, new Set()).values, ...values])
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
  const closureIndex = (name: string) => {
    if (name === "refuse") return 3
    if (name === "otherwise") return 1
    return 2
  }
  const baseConstructor = (body: FunctionBody, kind: ConstructorKind): Constructor | null => {
    const path = normalize(body.getSourceFile().fileName)
    const owner = body.parent
    if (!ts.isVariableDeclaration(owner) || !ts.isIdentifier(owner.name)) return null
    const name = owner.name.text
    if (kind === "check" && path.endsWith(`/${rulesFile}`) && ["rule", "wait"].includes(name) && ts.isSourceFile(owner.parent.parent.parent)) return { name: 0, closure: 2 }
    const names = kind === "check" ? ["check", "wait", "refuse", "guard"] : ["branch", "otherwise"]
    if (!path.endsWith(`/${tableFile}`) || !names.includes(name)) return null
    let ancestor: ts.Node = owner
    while (!ts.isSourceFile(ancestor)) {
      if (ts.isVariableDeclaration(ancestor) && ts.isIdentifier(ancestor.name) && ancestor.name.text === "engineFor" && ts.isSourceFile(ancestor.parent.parent.parent)) return { name: 0, closure: closureIndex(name) }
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
    let forwarded = returned(body)
    if (forwarded !== null && ts.isObjectLiteralExpression(forwarded)) {
      const spread = forwarded.properties.find(ts.isSpreadAssignment)
      if (spread !== undefined) forwarded = unwrap(spread.expression)
    }
    let result: Constructor | null = null
    if (forwarded !== null && ts.isCallExpression(forwarded)) {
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
        const closure = indexOf(definition.closure)
        if (name >= 0 && closure >= 0) result = { name, closure }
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
  const bindValue = (name: ts.BindingName, value: Value, values: Values): void => {
    if (ts.isIdentifier(name)) {
      const symbol = symbolOf(name)
      if (symbol !== null) values.set(symbol, value)
      return
    }
    for (const element of name.elements) {
      if (!ts.isOmittedExpression(element)) {
        const key = propertyName(element.propertyName ?? element.name)
        if (key !== null && element.dotDotDotToken === undefined) {
          const member = memberOf(value, key, new Set())
          if (member !== null) bindValue(element.name, member, values)
        }
      }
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
  return { symbolOf, isOpaqueValue, functionOf, returned, staticValue, memberOf, valueOf, calledBody, argumentsOf, builtinDeclaration, builtinMethod, pureBuiltin, impureBuiltin, constructorOf, ruleDefinition, rowDefinition, bindValue, staticArray, possibleValues }
}

export type Definitions = ReturnType<typeof definitionsOf>

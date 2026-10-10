import ts from "typescript"
import { unwrap, type Constructor, type Definitions, type FunctionBody, type Values } from "./definitions"
import type { RuleFinding, RuleLint } from "./lint"

export const rowLintOf = (checker: ts.TypeChecker, definitions: Definitions, position: (node: ts.Node) => string) => {
  const { valueOf, staticValue, functionOf, calledBody, argumentsOf } = definitions
  const isBoolean = (type: ts.Type): boolean => {
    if (type.isUnion()) return type.types.every(isBoolean)
    return (type.flags & ts.TypeFlags.BooleanLike) !== 0
  }
  const lintRow = (call: ts.CallExpression, definition: Constructor, values: Values, via: string): RuleFinding[] => {
    const findings: RuleFinding[] = []
    const argument = call.arguments[definition.closure]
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
    return findings
  }
  return lintRow
}

export const ruleShapeFindings = (closure: FunctionBody, rule: string, via: string, position: (node: ts.Node) => string): RuleFinding[] => {
  const findings: RuleFinding[] = []
  const expressionBody = !ts.isBlock(closure.body) || (!ts.isArrowFunction(closure) && closure.body.statements.length === 1 && ts.isReturnStatement(closure.body.statements[0]!) && closure.body.statements[0]!.expression !== undefined)
  if (!expressionBody) findings.push({ rule, via, finding: `${position(closure)}: rule ${rule} must be one expression over its subject` })
  const inspect = (node: ts.Node): void => {
    if (ts.isTypeNode(node)) return
    if (ts.isCallExpression(node)) {
      const invoked = unwrap(node.expression)
      if ((ts.isArrowFunction(invoked) || ts.isFunctionExpression(invoked)) && ts.isBlock(invoked.body)) findings.push({ rule, via, finding: `${position(invoked)}: rule ${rule} must be one expression over its subject` })
    }
    if (ts.isIfStatement(node)) findings.push({ rule, via, finding: `${position(node)}: rule ${rule} must not contain if statements` })
    if (ts.isSwitchStatement(node)) findings.push({ rule, via, finding: `${position(node)}: rule ${rule} must not contain switch statements` })
    ts.forEachChild(node, inspect)
  }
  inspect(closure.body)
  return findings
}

export const purityFindings = (rule: RuleLint): RuleFinding[] => [
  ...rule.problems.map(finding => ({ rule: rule.name, via: rule.via, finding })),
  ...rule.impure.map(impurity => {
    const separator = impurity.lastIndexOf(": ")
    const at = impurity.slice(0, separator)
    const name = impurity.slice(separator + 2)
    const action = name.endsWith(".env") ? "read" : "call"
    return { rule: rule.name, via: rule.via, finding: `${at}: rule ${rule.name} must not ${action} ${name}` }
  }),
  ...rule.mutable.map(finding => ({ rule: rule.name, via: rule.via, finding: finding.replace(": reads ", `: rule ${rule.name} must not read `) })),
]

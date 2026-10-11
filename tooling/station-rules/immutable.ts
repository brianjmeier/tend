import ts from "typescript"
import { unwrap, type FunctionBody } from "./definitions"

const primitiveFlags = ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.BigIntLike | ts.TypeFlags.ESSymbolLike | ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Never | ts.TypeFlags.TemplateLiteral | ts.TypeFlags.StringMapping

export const immutableBindings = (checker: ts.TypeChecker, functionOf: (expression: ts.Expression, seen: Set<ts.Symbol>) => FunctionBody | null) => {
  const readonlyProperty = (symbol: ts.Symbol) => (symbol.declarations ?? []).some(declaration =>
    ts.canHaveModifiers(declaration) && (ts.getModifiers(declaration) ?? []).some(modifier => modifier.kind === ts.SyntaxKind.ReadonlyKeyword),
  )
  const immutableType = (type: ts.Type, at: ts.Node, seen: Set<ts.Type>): boolean => {
    if (type.isUnionOrIntersection()) return type.types.every(member => immutableType(member, at, seen))
    if (type.flags & primitiveFlags) return true
    if (type.getCallSignatures().length > 0) return true
    if (seen.has(type)) return true
    const next = new Set([...seen, type])
    if (type.symbol?.name === "ReadonlyArray") return checker.getTypeArguments(type as ts.TypeReference).every(member => immutableType(member, at, next))
    if (checker.isArrayType(type)) return false
    if (checker.isTupleType(type)) {
      const target = (type as ts.TypeReference).target as ts.TupleType
      return target.readonly && checker.getTypeArguments(type as ts.TypeReference).every(member => immutableType(member, at, next))
    }
    const shape = checker.typeToTypeNode(type, at, ts.NodeBuilderFlags.NoTruncation | ts.NodeBuilderFlags.InTypeAlias)
    const members = shape !== undefined && ts.isTypeLiteralNode(shape) ? shape.members : []
    const readonlyMembers = new Set(members.flatMap(member => {
      if (!ts.isPropertySignature(member) || !member.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ReadonlyKeyword)) return []
      if (!ts.isIdentifier(member.name) && !ts.isStringLiteral(member.name)) return []
      return [member.name.text]
    }))
    for (const index of checker.getIndexInfosOfType(type)) {
      if (!index.isReadonly || !immutableType(index.type, at, next)) return false
    }
    const properties = type.getProperties()
    if (properties.length === 0 && checker.getIndexInfosOfType(type).length === 0) return false
    return properties.every(property => (readonlyProperty(property) || readonlyMembers.has(property.name)) && immutableType(checker.getTypeOfSymbolAtLocation(property, at), at, next))
  }
  const immutableLiteral = (expression: ts.Expression, deep: boolean, top: boolean): boolean => {
    if (ts.isAsExpression(expression) && expression.type.getText() === "const") return immutableLiteral(expression.expression, true, true)
    const value = unwrap(expression)
    if (ts.isObjectLiteralExpression(value)) return top && value.properties.every(property => {
      if (ts.isPropertyAssignment(property)) return immutableLiteral(property.initializer, deep, deep)
      if (ts.isShorthandPropertyAssignment(property)) return immutableType(checker.getTypeAtLocation(property.name), property.name, new Set())
      if (ts.isSpreadAssignment(property)) return immutableType(checker.getTypeAtLocation(property.expression), property.expression, new Set())
      return ts.isMethodDeclaration(property)
    })
    if (ts.isArrayLiteralExpression(value)) return top && value.elements.every(element => {
      if (ts.isSpreadElement(element)) return immutableType(checker.getTypeAtLocation(element.expression), element.expression, new Set())
      return immutableLiteral(element, deep, deep)
    })
    if (ts.isCallExpression(value) && ts.isPropertyAccessExpression(value.expression) && value.expression.expression.getText() === "Object" && value.expression.name.text === "freeze") {
      const literal = value.arguments[0]
      return literal !== undefined && immutableLiteral(literal, false, true)
    }
    return immutableType(checker.getTypeAtLocation(expression), expression, new Set())
  }
  return (declaration: ts.VariableDeclaration): boolean => {
    if (!(declaration.parent.flags & ts.NodeFlags.Const) || declaration.initializer === undefined) return false
    const value = unwrap(declaration.initializer)
    if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) return true
    const type = checker.getTypeAtLocation(declaration.name)
    if (type.getCallSignatures().length > 0 || type.getConstructSignatures().length > 0) {
      if (functionOf(value, new Set()) !== null) return true
      let symbol = checker.getSymbolAtLocation(value)
      if (symbol !== undefined && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
      return symbol !== undefined && (symbol.declarations ?? []).every(declaration => declaration.getSourceFile().isDeclarationFile)
    }
    if (ts.isRegularExpressionLiteral(value)) return !/[gy]/.test(value.text.slice(value.text.lastIndexOf("/") + 1))
    if (ts.isNewExpression(value) && value.expression.getText() === "RegExp") {
      const flags = value.arguments?.[1]
      if (flags !== undefined) return ts.isStringLiteral(flags) && !/[gy]/.test(flags.text)
      const pattern = value.arguments?.[0]
      if (pattern === undefined || ts.isStringLiteral(pattern)) return true
      return ts.isRegularExpressionLiteral(pattern) && !/[gy]/.test(pattern.text.slice(pattern.text.lastIndexOf("/") + 1))
    }
    if (immutableType(type, declaration.name, new Set())) return true
    return immutableLiteral(declaration.initializer, false, false)
  }
}

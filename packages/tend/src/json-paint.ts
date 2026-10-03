
import {
  isBigIntObject,
  isBooleanObject,
  isBoxedPrimitive,
  isNumberObject,
  isStringObject,
} from "node:util/types"

const notBoxedPrimitive = Symbol("not a boxed JSON primitive")
const numberValueOf = Number.prototype.valueOf
const booleanValueOf = Boolean.prototype.valueOf
const stringValueOf = String.prototype.valueOf
const bigintValueOf = BigInt.prototype.valueOf

const boxedPrimitiveOf = (
  value: object,
): string | number | boolean | bigint | typeof notBoxedPrimitive => {
  if (!isBoxedPrimitive(value)) return notBoxedPrimitive
  if (isNumberObject(value)) return numberValueOf.call(value)
  if (isBooleanObject(value)) return booleanValueOf.call(value)
  if (isStringObject(value)) return stringValueOf.call(value)
  if (isBigIntObject(value)) return bigintValueOf.call(value)
  return notBoxedPrimitive
}

export const toJsonPaint = (value: unknown, path: string): unknown => {
  const ancestors = new Set<object>()
  const copy = (
    current: unknown,
    currentPath: string,
    propertyKey: string,
    invokeToJson = true,
  ): unknown => {
    if (current === null) return null
    switch (typeof current) {
      case "string":
      case "boolean":
        return current
      case "number":
        if (!Number.isFinite(current)) {
          throw new Error(
            `${currentPath} is ${current}, which JSON cannot carry.`,
          )
        }
        return current
      case "object":
        break
      default:
        throw new Error(
          `${currentPath} is a ${typeof current}, which JSON cannot carry.`,
        )
    }
    if (ancestors.has(current)) {
      throw new Error(
        `${path} cannot be carried as JSON — it contains a cycle.`,
      )
    }
    ancestors.add(current)
    try {
      let serializedItself = false
      if (invokeToJson) {
        const asJson = (current as { toJSON?: (key: string) => unknown })
          .toJSON
        if (typeof asJson === "function") {
          const replacement = asJson.call(current, propertyKey)
          if (replacement !== current) {
            return copy(replacement, currentPath, propertyKey, false)
          }
          serializedItself = true
        }
      }
      const boxedPrimitive = boxedPrimitiveOf(current)
      if (boxedPrimitive !== notBoxedPrimitive) {
        return copy(boxedPrimitive, currentPath, propertyKey, false)
      }
      if (Array.isArray(current)) {
        const length = current.length
        const copied: unknown[] = []
        copied.length = length
        for (let index = 0; index < length; index += 1) {
          const entry = current[index]
          if (entry !== undefined || index in current) {
            copied[index] = copy(
              entry,
              `${currentPath}[${index}]`,
              String(index),
            )
          }
        }
        return copied
      }
      const copied = Object.create(null) as Record<string, unknown>
      const record = current as Record<string, unknown>
      for (const key of Object.keys(record)) {
        const entry = record[key]
        if (
          key === "toJSON" &&
          typeof entry === "function" &&
          (serializedItself || !invokeToJson)
        ) {
          continue
        }
        copied[key] = copy(entry, `${currentPath}.${key}`, key)
      }
      return copied
    } finally {
      ancestors.delete(current)
    }
  }

  return copy(value, path, "")
}

export const sameJsonPaint = (left: unknown, right: unknown): boolean => {
  if (left === right) return true
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length &&
      left.every((value, index) => sameJsonPaint(value, right[index]))
  }
  const keys = Object.keys(left)
  return keys.length === Object.keys(right).length && keys.every((key) =>
    Object.hasOwn(right, key) && sameJsonPaint((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]),
  )
}

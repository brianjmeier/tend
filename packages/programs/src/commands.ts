import type { CommandKind, ProgramCommand } from "../../protocol/src/index"
import { filledTextOf, isFields, type Fields } from "./fields"

export type KindOf = (fields: Fields) => CommandKind

export const UNSAID: KindOf = () => "unsaid"

export const commandOf = (value: unknown, kindOf: KindOf): ProgramCommand | null => {
  if (typeof value === "string") return value === "" ? null : { name: value, description: null, kind: kindOf({}) }
  if (!isFields(value)) return null
  const name = filledTextOf(value.name)
  return name === null ? null : { name, description: filledTextOf(value.description), kind: kindOf(value) }
}

export const commandsOf = (value: unknown, kindOf: KindOf): readonly ProgramCommand[] | null => (Array.isArray(value) ? value.flatMap((one) => commandOf(one, kindOf) ?? []) : null)

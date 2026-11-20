import type { CommandKind, ProgramCommand } from "../../protocol/src/index"

type Fields = { readonly [key: string]: unknown }

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value)

const named = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null)

export type KindOf = (fields: Fields) => CommandKind

export const UNSAID: KindOf = () => "unsaid"

export const commandOf = (value: unknown, kindOf: KindOf): ProgramCommand | null => {
  if (typeof value === "string") return value === "" ? null : { name: value, description: null, kind: kindOf({}) }
  if (!isFields(value)) return null
  const name = named(value.name)
  return name === null ? null : { name, description: named(value.description), kind: kindOf(value) }
}

export const commandsOf = (value: unknown, kindOf: KindOf): readonly ProgramCommand[] | null => (Array.isArray(value) ? value.flatMap((one) => commandOf(one, kindOf) ?? []) : null)

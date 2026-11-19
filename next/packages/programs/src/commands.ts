import type { ProgramCommand } from "../../protocol/src/index"

type Fields = { readonly [key: string]: unknown }

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value)

const named = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null)

export const commandOf = (value: unknown): ProgramCommand | null => {
  if (typeof value === "string") return value === "" ? null : { name: value, description: null }
  if (!isFields(value)) return null
  const name = named(value.name)
  return name === null ? null : { name, description: named(value.description) }
}

export const commandsOf = (value: unknown): readonly ProgramCommand[] | null => (Array.isArray(value) ? value.flatMap((one) => commandOf(one) ?? []) : null)

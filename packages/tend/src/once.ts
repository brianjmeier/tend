import type { Answer, TendyId } from "../../protocol/src/index"
import { done, refused } from "./answers"
import type { PartName, ToolkitId } from "./ids"
import type { Place } from "./tend"

export type Once = { readonly role: string; readonly name: string | null; readonly brief: string; readonly place: Place; readonly parts: readonly string[] }

export type StartedOnce = Once & { readonly tendy: TendyId }

export type HandedPart = { readonly toolkit: ToolkitId; readonly part: PartName }

export const onceOf = (role: string, name: string | null, brief: string, place: Place, parts: readonly HandedPart[]): Once => ({ role, name, brief, place, parts: parts.map((one) => `${one.toolkit}.${one.part}`).sort() })

const sameParts = (one: readonly string[], other: readonly string[]): boolean => one.length === other.length && one.every((part, at) => part === other[at])

const heldWords = (parts: readonly string[]): string => (parts.length === 0 ? "holding nothing" : `holding ${parts.join(", ")}`)

const refusedWords = (key: string, first: StartedOnce, asked: Once): string => {
  const started = `${key} already started ${first.tendy} wearing ${first.role} ${first.place}`
  if (first.parts.length === 0 && asked.parts.length === 0) return `${started}; another role, name, brief or place takes another key`
  return `${started} ${heldWords(first.parts)}; another role, name, brief, place or parts takes another key`
}

export const startedAgain = (key: string, first: StartedOnce, asked: Once): Answer => {
  const same = first.role === asked.role && first.name === asked.name && first.brief === asked.brief && first.place === asked.place && sameParts(first.parts, asked.parts)
  return same ? done("started", first.tendy) : refused("invalid", refusedWords(key, first, asked))
}

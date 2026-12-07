import type { Answer, Json, TendyId, TendyStart } from "../../protocol/src/index"
import { done, doneAll, refused } from "./answers"
import type { ReadingAt } from "../../world/src/index"
import type { PartName, ToolkitId } from "./ids"

export type Once = { readonly role: string; readonly parent: string; readonly name: string | null; readonly brief: string; readonly machine: string; readonly route: Json; readonly reads: ReadingAt; readonly parts: readonly string[] }

export type Before = { readonly role: string; readonly name: string | null; readonly brief: string; readonly parts: readonly string[] }

export type StartedOnce = { readonly kind: "asked"; readonly tendy: TendyId; readonly asked: Once } | { readonly kind: "before"; readonly tendy: TendyId; readonly before: Before }

export type HandedPart = { readonly toolkit: ToolkitId; readonly part: PartName }

export const onceOf = (start: TendyStart, here: string, parts: readonly HandedPart[]): Once => ({
  role: start.role,
  parent: start.parent,
  name: start.name,
  brief: start.brief,
  machine: start.machine ?? here,
  route: start.route,
  reads: start.reads,
  parts: parts.map((one) => `${one.toolkit}.${one.part}`).sort(),
})

const canonical = (value: Json): Json => {
  if (Array.isArray(value)) return value.map(canonical)
  if (value === null || typeof value !== "object") return value
  const record = value as Readonly<Record<string, Json>>
  return Object.fromEntries(Object.keys(record).sort().map((key) => [key, canonical(record[key]!)]))
}

const sameJson = (one: Json, other: Json): boolean => JSON.stringify(canonical(one)) === JSON.stringify(canonical(other))

const sameAsk = (first: StartedOnce, asked: Once): boolean => {
  if (first.kind === "asked") return sameJson(first.asked as unknown as Json, asked as unknown as Json)
  return first.before.role === asked.role && (first.before.name === null || first.before.name === asked.name) && first.before.brief === asked.brief && sameJson(first.before.parts, asked.parts)
}

const takenWords = (key: string, first: StartedOnce, asked: Once): string => {
  const handed = asked.parts.length > 0 || (first.kind === "asked" ? first.asked.parts : first.before.parts).length > 0
  return `the key ${key} already stands for another start: give this start a key of its own, or ask again with the same role, parent, name, brief, machine, route${handed ? ", reading and parts handed" : " and reading"}`
}

const answeredAgain = (key: string, first: StartedOnce, alive: boolean): Answer => (alive ? done("started", first.tendy) : doneAll({ started: first.tendy, ended: endedKeyWords(key) }))

export const startedAgain = (key: string, first: StartedOnce, asked: Once, alive: boolean): Answer => (sameAsk(first, asked) ? answeredAgain(key, first, alive) : refused("invalid", takenWords(key, first, asked)))

export const endedKeyWords = (key: string): string => `the Tendy the key ${key} started has ended, so this key starts nothing more: start it again under a new key`

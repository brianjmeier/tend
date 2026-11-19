import { decodeWith, flag, isRecord, list, ProgramName, struct, text, type Decoder, type Json } from "../../protocol/src/index"
import { parseMachineId, type MachineId } from "../../world/src/index"
import type { AdapterKind } from "./index"

type Listed = {
  readonly name: ProgramName
  readonly machine: MachineId
  readonly executable: string
  readonly on: boolean
}

export type ClaudeCodeEntry = { readonly kind: "claude-code" } & Listed

export type PiEntry = { readonly kind: "pi"; readonly passes: readonly string[] } & Listed

export type CodexEntry = { readonly kind: "codex"; readonly passes: readonly string[] } & Listed

export type OpencodeEntry = { readonly kind: "opencode"; readonly passes: readonly string[] } & Listed

export type ProgramEntry = ClaudeCodeEntry | PiEntry | CodexEntry | OpencodeEntry

const machine: Decoder<MachineId> = {
  decode: (value, where, refuse) => {
    const parsed = typeof value === "string" ? parseMachineId(value) : null
    return typeof parsed === "string" ? parsed : refuse(`${where} must be a machine's name: letters, digits, dots and dashes, at most 64`)
  },
}

const listed = { name: ProgramName, machine, executable: text, on: flag }

const DECODERS: { readonly [K in AdapterKind]: Decoder<Omit<Extract<ProgramEntry, { readonly kind: K }>, "kind">> } = {
  "claude-code": struct({ ...listed }),
  pi: struct({ ...listed, passes: list(text) }),
  codex: struct({ ...listed, passes: list(text) }),
  opencode: struct({ ...listed, passes: list(text) }),
}

export const KINDS = Object.keys(DECODERS) as readonly AdapterKind[]

const PASSING: { readonly [K in AdapterKind]: boolean } = { "claude-code": false, pi: true, codex: true, opencode: true }

export const takesPasses = (kind: string): boolean => KINDS.some((one) => one === kind && PASSING[one])

const KINDS_SAID = `${KINDS.slice(0, -1).join(", ")} and ${KINDS.at(-1)}`

const isKind = (value: unknown): value is AdapterKind => (KINDS as readonly unknown[]).includes(value)

export type ReadPrograms = { readonly kind: "read"; readonly entries: readonly ProgramEntry[] } | { readonly kind: "refused"; readonly why: string }

const SHAPE = "programs is a list of programs, each with its name, kind, machine, executable and on"

const entryOf = (value: Json, at: number): ProgramEntry | string => {
  if (!isRecord(value)) return `program ${at} is not a program: ${SHAPE}`
  const { kind, ...rest } = value as { readonly [key: string]: Json }
  if (!isKind(kind)) return `program ${at} is of the kind ${JSON.stringify(kind ?? null)}, and Tend has an adapter for ${KINDS_SAID} only`
  const read = decodeWith(DECODERS[kind] as Decoder<Omit<ProgramEntry, "kind">>, rest)
  if (read.kind === "refused") return `program ${at} does not read: ${read.why}`
  const entry = { kind, ...read.value } as ProgramEntry
  if (!entry.executable.startsWith("/")) return `the program ${entry.name}'s executable ${entry.executable} is not an absolute path`
  return entry
}

export const readPrograms = (value: Json): ReadPrograms => {
  if (!Array.isArray(value)) return { kind: "refused", why: SHAPE }
  const entries: ProgramEntry[] = []
  for (const [index, item] of value.entries()) {
    const read = entryOf(item, index + 1)
    if (typeof read === "string") return { kind: "refused", why: read }
    if (entries.some((one) => one.name === read.name)) return { kind: "refused", why: `two programs are named ${read.name}: give each its own name` }
    entries.push(read)
  }
  return { kind: "read", entries }
}

export const programsRefusal = (value: Json): string | null => {
  const read = readPrograms(value)
  return read.kind === "refused" ? read.why : null
}

export const entriesIn = (value: Json): readonly ProgramEntry[] => {
  const items = Array.isArray(value) ? value : []
  const entries = items.map((item, index) => entryOf(item, index + 1)).filter((read): read is ProgramEntry => typeof read !== "string")
  return entries.filter((entry, index) => entries.findIndex((one) => one.name === entry.name) === index)
}

export type Chosen =
  | { readonly kind: "chosen"; readonly entry: ProgramEntry }
  | { readonly kind: "elsewhere"; readonly why: string }
  | { readonly kind: "refused"; readonly why: string }

export const chosenEntry = (entries: readonly ProgramEntry[], here: MachineId, name: ProgramName): Chosen => {
  const entry = entries.find((one) => one.name === name) ?? null
  if (entry === null) return { kind: "refused", why: `the program ${name} is not listed: list it under Programs in the garden's settings` }
  if (!entry.on) return { kind: "refused", why: `the program ${name} is turned off: turn it on under Programs in the garden's settings` }
  if (entry.machine !== here) return { kind: "elsewhere", why: `the program ${name} is listed for the machine ${entry.machine}, not for ${here}, where this Tendy runs` }
  return { kind: "chosen", entry }
}

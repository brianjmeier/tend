import { decodeWith, dict, list, struct, text, union, whole, type Decoder } from "./decode"

export type Lists = { readonly [part: string]: readonly unknown[] }

export type ItemChange = { readonly at: number; readonly item: unknown }

export type PartChange = { readonly part: string; readonly length: number; readonly items: readonly ItemChange[] }

export type DataLine =
  | { readonly kind: "whole"; readonly sequence: number; readonly data: Readonly<Record<string, readonly unknown[]>> }
  | { readonly kind: "changed"; readonly sequence: number; readonly parts: readonly PartChange[] }

const anything: Decoder<unknown> = { decode: (value) => value }

const itemChange = struct<ItemChange>({ at: whole, item: anything })

const partChange = struct<PartChange>({ part: text, length: whole, items: list(itemChange) })

export const dataLine: Decoder<DataLine> = union<DataLine>({
  whole: { sequence: whole, data: dict(text, list(anything)) },
  changed: { sequence: whole, parts: list(partChange) },
})

export type Texts = { readonly [part: string]: readonly string[] }

export const textsOf = (document: Lists): Texts => Object.fromEntries(Object.entries(document).map(([part, items]) => [part, items.map((item) => JSON.stringify(item))]))

const wholeText = (now: Texts, sequence: number): string => {
  const parts = Object.entries(now).map(([part, items]) => `${JSON.stringify(part)}:[${items.join(",")}]`)
  return `{"kind":"whole","sequence":${sequence},"data":{${parts.join(",")}}}`
}

const NOTHING: readonly string[] = []

const partText = (part: string, was: readonly string[], items: readonly string[]): string | null => {
  const changed = items.flatMap((item, at) => (was[at] === item ? [] : [`{"at":${at},"item":${item}}`]))
  if (changed.length === 0 && was.length === items.length) return null
  return `{"part":${JSON.stringify(part)},"length":${items.length},"items":[${changed.join(",")}]}`
}

export const lineBetween = (sent: Texts | null, now: Texts, sequence: number): string => {
  if (sent === null) return wholeText(now, sequence)
  const parts = Object.entries(now).flatMap(([part, items]) => {
    const said = partText(part, sent[part] ?? NOTHING, items)
    return said === null ? [] : [said]
  })
  return `{"kind":"changed","sequence":${sequence},"parts":[${parts.join(",")}]}`
}

export type Parts<D extends Lists> = { readonly [K in keyof D]: Decoder<D[K][number]> }

export type RefusalCause = "unknown-part" | "malformed"

export type Applied<D> = { readonly kind: "applied"; readonly document: D } | { readonly kind: "refused"; readonly cause: RefusalCause; readonly why: string }

class Refusal extends Error {
  constructor(
    why: string,
    readonly cause: RefusalCause,
  ) {
    super(why)
  }
}

const refuse = (cause: RefusalCause, why: string): never => {
  throw new Refusal(why, cause)
}

const decodedItem = <T>(decoder: Decoder<T>, part: string, at: number, item: unknown): T => {
  const read = decodeWith({ decode: (value, _where, inner) => decoder.decode(value, `${part}[${at}]`, inner) }, item)
  return read.kind === "decoded" ? read.value : refuse("malformed", `item ${at} of ${part} does not decode: ${read.why}`)
}

const decoderOf = <D extends Lists>(decoders: Parts<D>, part: string, where: string): Decoder<unknown> =>
  Object.hasOwn(decoders, part) ? (decoders[part] as Decoder<unknown>) : refuse("unknown-part", `${where} names a part, ${part}, that the document does not have`)

const wholeOf = <D extends Lists>(data: Readonly<Record<string, readonly unknown[]>>, decoders: Parts<D>): D => {
  Object.keys(data).forEach((part) => decoderOf(decoders, part, "the whole line"))
  const missing = Object.keys(decoders).find((part) => !Object.hasOwn(data, part))
  if (missing !== undefined) refuse("malformed", `the whole line is missing the part ${missing}`)
  return Object.fromEntries(Object.keys(decoders).map((part) => [part, data[part]!.map((item, at) => decodedItem(decoderOf(decoders, part, "the whole line"), part, at, item))])) as unknown as D
}

const changedPart = (held: readonly unknown[], change: PartChange, decoder: Decoder<unknown>): readonly unknown[] => {
  const { part, length } = change
  const named = new Map<number, unknown>()
  change.items.forEach(({ at }) => {
    if (at >= length) refuse("malformed", `item ${at} of ${part} is past its length, ${length}`)
  })
  change.items.forEach(({ at, item }) => named.set(at, decodedItem(decoder, part, at, item)))
  const gap = Array.from({ length }, (_, at) => at).find((at) => at >= held.length && !named.has(at))
  if (gap !== undefined) refuse("malformed", `item ${gap} of ${part} is neither held nor sent, so ${part} would have a gap`)
  return Array.from({ length }, (_, at) => (named.has(at) ? named.get(at) : held[at]))
}

const changedOf = <D extends Lists>(held: D, parts: readonly PartChange[], decoders: Parts<D>): D => {
  const changed = new Map(parts.map((change) => [change.part, changedPart(held[change.part] ?? [], change, decoderOf(decoders, change.part, "a changed line"))]))
  return Object.fromEntries(Object.keys(held).map((part) => [part, changed.get(part) ?? held[part]])) as D
}

export const appliedTo = <D extends Lists>(held: D | null, line: DataLine, decoders: Parts<D>): Applied<D> => {
  try {
    if (line.kind === "whole") return { kind: "applied", document: wholeOf(line.data, decoders) }
    if (held === null) return { kind: "refused", cause: "malformed", why: "a changed line came before any whole line, so there is nothing to change" }
    return { kind: "applied", document: changedOf(held, line.parts, decoders) }
  } catch (error) {
    if (error instanceof Refusal) return { kind: "refused", cause: error.cause, why: error.message }
    throw error
  }
}

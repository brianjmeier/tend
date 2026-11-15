import {
  addRegion,
  closest,
  decodeTemplate,
  decodeWith,
  done,
  expectExactRecord,
  TendyId,
  whole,
  type Answer,
  type Decoder,
  type Hand,
  type Json,
  type Parsed,
  type RefusalKind,
  type SourceCatalogue,
  type Template,
} from "../../../../packages/protocol/src/index"
import { parsePartKey, type Doc, type PartKey, type Writer } from "../state/index"
import { SHIPPED } from "./shipped"

export { SHIPPED } from "./shipped"

export type TemplatesOptions = {
  readonly writer: Writer
  readonly catalogue: SourceCatalogue
}

export type Templates = {
  list(): readonly Template[]
  named(id: string): Template | null
  savedFrom(id: string): TendyId | null
  write(template: Template, by: Hand): Promise<Answer>
  saved(template: Template, from: TendyId, by: Hand): Promise<Answer>
  remove(id: string, by: Hand): Promise<Answer>
}

type Kept = { readonly template: Template; readonly from: TendyId | null; readonly first: number }

const FOLDER = "templates"

const keptCodec: Decoder<Kept> = {
  decode: (value, where, refuse) => {
    const record = expectExactRecord(value, ["template", "from", "first"], where, refuse)
    return {
      template: decodeTemplate(record.template, `${where}.template`, refuse),
      from: record.from === null ? null : TendyId.decode(record.from, `${where}.from`, refuse),
      first: whole.decode(record.first, `${where}.first`, refuse),
    }
  },
}

const keyOf = (id: string): PartKey | null => {
  const key = parsePartKey(`${FOLDER}/${id}`)
  return typeof key === "string" && key.split("/").length === 2 ? key : null
}

const keptIn = (doc: Doc): readonly Kept[] =>
  doc
    .keys()
    .filter((key) => key.startsWith(`${FOLDER}/`))
    .flatMap((key) => {
      const read = decodeWith(keptCodec, doc.part(key))
      return read.kind === "decoded" ? [read.value] : []
    })
    .sort((left, right) => left.first - right.first)

type Held = { readonly kind: "none" } | { readonly kind: "kept"; readonly kept: Kept } | { readonly kind: "unread" }

const heldAt = (doc: Doc, key: PartKey): Held => {
  const part = doc.part(key)
  if (part === null) return { kind: "none" }
  const read = decodeWith(keptCodec, part)
  return read.kind === "decoded" ? { kind: "kept", kept: read.value } : { kind: "unread" }
}

const unread = (id: string): Answer => refused({ kind: "invalid" }, `${id} is kept in a shape this version cannot read, so it is left as it is: use another name.`)

const encoded = (kept: Kept): Json => ({ template: kept.template as unknown as Json, from: kept.from, first: kept.first })

const refused = (kind: RefusalKind, why: string): Answer => ({ kind: "refused", refusal: { kind, why } })

const isShipped = (id: string): boolean => SHIPPED.some((template) => template.id === id)

const checked = (template: Template, catalogue: SourceCatalogue): Parsed =>
  template.regions.reduce<Parsed>(
    (built, region) => (built.kind === "refused" ? built : addRegion(built.template, region, catalogue)),
    { kind: "template", template: { id: template.id, regions: [] } },
  )

type Placed = (doc: Doc, key: PartKey) => { readonly kept: Kept; readonly answer: Answer } | { readonly kept: null; readonly answer: Answer }

export const templates = ({ writer, catalogue }: TemplatesOptions): Templates => {
  const all = (): readonly Template[] => [...SHIPPED, ...keptIn(writer.doc()).map((kept) => kept.template)]

  const committed = async (key: PartKey, place: Placed): Promise<Answer> => {
    let answer: Answer = refused({ kind: "unreachable" }, "the templates were not written")
    try {
      await writer.commit((doc) => {
        const placed = place(doc, key)
        answer = placed.answer
        if (placed.answer.kind !== "done") return new Map()
        return new Map([[key, placed.kept === null ? null : encoded(placed.kept)]])
      })
    } catch (error) {
      return refused({ kind: "unreachable" }, `the templates could not be written: ${error instanceof Error ? error.message : String(error)}`)
    }
    return answer
  }

  const keeping = async (template: Template, from: (held: Kept | null) => { readonly from: TendyId | null } | Answer): Promise<Answer> => {
    if (isShipped(template.id)) return refused({ kind: "denied" }, `${template.id} is a template Tend ships: it cannot be written over. Save it under another name.`)
    const key = keyOf(template.id)
    if (key === null) return refused({ kind: "invalid" }, `"${template.id}" cannot name a template: use lowercase letters, digits, '.', '_' or '-'.`)
    const parsed = checked(template, catalogue)
    if (parsed.kind === "refused") return refused({ kind: "invalid" }, parsed.reasons.join(" "))
    return committed(key, (doc) => {
      const at = heldAt(doc, key)
      if (at.kind === "unread") return { kept: null, answer: unread(template.id) }
      const held = at.kind === "kept" ? at.kept : null
      const origin = from(held)
      if ("kind" in origin) return { kept: null, answer: origin }
      const first = held === null ? Math.max(-1, ...keptIn(doc).map((kept) => kept.first)) + 1 : held.first
      return { kept: { template: parsed.template, from: origin.from, first }, answer: { kind: "done", done: done("template", template.id) } }
    })
  }

  return {
    list: all,
    named: (id) => all().find((template) => template.id === id) ?? null,
    savedFrom: (id) => keptIn(writer.doc()).find((kept) => kept.template.id === id)?.from ?? null,
    write: (template, by) => {
      if (by.kind !== "person") return Promise.resolve(refused({ kind: "denied" }, "Only the person writes a template."))
      return keeping(template, (held) => ({ from: held === null ? null : held.from }))
    },
    saved: (template, from, by) => {
      if (by.kind !== "person" && !(by.kind === "tendy" && by.tendy === from)) {
        return Promise.resolve(refused({ kind: "denied" }, `A board is saved as a template by the person or by ${from} itself.`))
      }
      return keeping(template, (held) =>
        held === null ? { from } : refused({ kind: "invalid" }, `A template is already called ${template.id}: save it under another name.`),
      )
    },
    remove: (id, by) => {
      if (by.kind !== "person") return Promise.resolve(refused({ kind: "denied" }, "Only the person removes a template."))
      if (isShipped(id)) return Promise.resolve(refused({ kind: "denied" }, `${id} is a template Tend ships: it cannot be removed.`))
      const key = keyOf(id)
      const unknown = (): Answer => refused({ kind: "unknown", closest: closest(id, all().map((template) => template.id)) }, `There is no template called ${id}.`)
      if (key === null) return Promise.resolve(unknown())
      return committed(key, (doc) => {
        const at = heldAt(doc, key)
        if (at.kind === "unread") return { kept: null, answer: unread(id) }
        return { kept: null, answer: at.kind === "none" ? unknown() : { kind: "done", done: done("removed", id) } }
      })
    },
  }
}

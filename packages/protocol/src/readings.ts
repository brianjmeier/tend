import { dict, isRecord, json, list, nullable, struct, text, union, words, type Decoder, type Json } from "./decode"
import { shownRegions, troublesOf, type GardenBoard } from "./garden-board"
import { coreSourceOf } from "./garden-starter-boards"
import { TendyId } from "./ids"
import { press, type Press } from "./view"
import { bindsSource, declaredComponentOf, expandedBoard, givenIn, givenTo, sourceKey, type Catalogue, type Params, type Region, type SourceBinding } from "./garden-template"

export type SourceRead = { readonly kind: "read"; readonly value: Json } | { readonly kind: "kept"; readonly value: Json; readonly why: string } | { readonly kind: "failed"; readonly why: string }

export type Reading = { readonly source: SourceBinding; readonly read: SourceRead }

const sourceBinding = struct<SourceBinding>({ name: text, params: dict(text, text) })

const sourceRead: Decoder<SourceRead> = union<SourceRead>({ read: { value: json }, kept: { value: json, why: text }, failed: { why: text } })

export const reading = struct<Reading>({ source: sourceBinding, read: sourceRead })

const boundIn = (regions: readonly Region[], given: Params, catalogue: Catalogue, path: readonly string[]): readonly SourceBinding[] =>
  regions.flatMap((region) => {
    if (bindsSource(region)) return coreSourceOf(region.source.name) === null ? [{ name: region.source.name, params: givenTo(region.source.params, given) }] : []
    if (path.includes(region.component)) return []
    return boundIn(declaredComponentOf(catalogue, region.component)?.regions ?? [], givenTo(givenIn(region), given), catalogue, [...path, region.component])
  })

export const readsOf = (board: GardenBoard, catalogue: Catalogue): readonly SourceBinding[] => {
  const troubled = new Set(troublesOf(board, catalogue).map((one) => one.region))
  const drawn = expandedBoard(shownRegions(board), catalogue.components).regions.flatMap(({ region }) => (troubled.has(region.id) ? [] : [region]))
  const bound = boundIn(drawn, {}, catalogue, [])
  return bound.filter((binding, index) => bound.findIndex((other) => sourceKey(other) === sourceKey(binding)) === index)
}

export const readingOf = (readings: readonly Reading[], source: SourceBinding): SourceRead | null => readings.find((one) => sourceKey(one.source) === sourceKey(source))?.read ?? null

export type RowTone = "plain" | "ok" | "warn" | "waits"

export type RowAsks = { readonly question: string; readonly says: string }

export type ListedRow = {
  readonly id: string
  readonly title: string
  readonly end: string
  readonly word: string | null
  readonly tone: RowTone
  readonly press: Press | null
  readonly also: Press | null
  readonly address: string | null
  readonly opens: TendyId | null
  readonly asks: RowAsks | null
}

export type ListedRows = { readonly from: string; readonly items: readonly ListedRow[] }

export type Listed = ListedRows | { readonly from: string; readonly kind: "not here" }

const rowAsks = struct<RowAsks>({ question: text, says: text })

const rowStruct = struct<ListedRow>({ id: text, title: text, end: text, word: nullable(text), tone: words<RowTone>(["plain", "ok", "warn", "waits"]), press: nullable(press), also: nullable(press), address: nullable(text), opens: nullable(TendyId), asks: nullable(rowAsks) })

const LEFT_OUT = ["press", "also", "address", "opens", "asks"] as const

const withNoneLeftOut = (value: unknown): unknown => (isRecord(value) ? { ...Object.fromEntries(LEFT_OUT.map((key) => [key, null])), ...value } : value)

const listedRow: Decoder<ListedRow> = { decode: (value, where, refuse) => rowStruct.decode(withNoneLeftOut(value), where, refuse) }

const listedRows = struct<ListedRows>({ from: text, items: list(listedRow) })

const notHere = struct<Extract<Listed, { readonly kind: "not here" }>>({ from: text, kind: words(["not here"]) })

export const listed: Decoder<Listed> = { decode: (value, where, refuse) => (isRecord(value) && value.kind === "not here" ? notHere.decode(value, where, refuse) : listedRows.decode(value, where, refuse)) }

export const rowsOf = (value: Listed): readonly ListedRow[] | null => ("items" in value ? value.items : null)

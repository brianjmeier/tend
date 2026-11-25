import { decodeWith, dict, isRecord, json, list, nullable, struct, text, union, words, type Decoder, type Json } from "./decode"
import { shownRegions, troublesOf, type GardenBoard } from "./garden-board"
import { coreSourceOf } from "./garden-starter-boards"
import { press, type Press } from "./view"
import { bindsSource, declaredComponentOf, expandedBoard, givenIn, givenTo, sourceKey, type Catalogue, type Params, type Region, type SourceBinding } from "./garden-template"

export type SourceRead = { readonly kind: "read"; readonly value: Json } | { readonly kind: "failed"; readonly why: string }

export type Reading = { readonly source: SourceBinding; readonly read: SourceRead }

const sourceBinding = struct<SourceBinding>({ name: text, params: dict(text, text) })

const sourceRead: Decoder<SourceRead> = union<SourceRead>({ read: { value: json }, failed: { why: text } })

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

export type RowTone = "plain" | "ok" | "warn"

export type ListedRow = { readonly id: string; readonly title: string; readonly end: string; readonly word: string | null; readonly tone: RowTone; readonly press: Press | null }

export type Listed = { readonly from: string; readonly items: readonly ListedRow[] }

const rowStruct = struct<ListedRow>({ id: text, title: text, end: text, word: nullable(text), tone: words<RowTone>(["plain", "ok", "warn"]), press: nullable(press) })

const listedRow: Decoder<ListedRow> = { decode: (value, where, refuse) => rowStruct.decode(isRecord(value) && !Object.hasOwn(value, "press") ? { ...value, press: null } : value, where, refuse) }

export const listed: Decoder<Listed> = struct<Listed>({ from: text, items: list(listedRow) })

export const rowPressesIn = (read: SourceRead | null): readonly Press[] | null => {
  if (read === null || read.kind === "failed") return null
  const rows = decodeWith(listed, read.value)
  return rows.kind === "decoded" ? rows.value.items.flatMap((row) => (row.press === null ? [] : [row.press])) : null
}

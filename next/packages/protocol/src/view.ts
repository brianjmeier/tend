import { at, decodeWith, dict, external, fields, inner, isRecord, json, lazy, list, nullable, struct, text, unit, whole, words, type At, type Codec, type Json } from "./decode"
import { asker, type Asker } from "./ask"
import type { SourceBinding } from "./garden-template"
import { ActionId, AskId, BoardId, ComponentId, GardenId, PageId, SessionId, TendyId, sessionOfGarden } from "./ids"
import { settingFields, type Setting } from "./settings"
import { workState, type WorkState } from "./state"

export type Tone = "calm" | "amber" | "red"

export type PressGlyph = "trash" | "play" | "on" | "off"

export type Press = { readonly label: string; readonly action: ActionId; readonly input: Json; readonly glyph: PressGlyph | null }

const pressFields = { label: text, action: ActionId, input: json, glyph: nullable(words<PressGlyph>(["trash", "play", "on", "off"])) }

export const press = struct<Press>(pressFields)

export type Subject =
  | { readonly kind: "home" }
  | { readonly kind: "garden"; readonly garden: GardenId }
  | { readonly kind: "agent"; readonly session: SessionId }
  | { readonly kind: "codeTendy"; readonly tendy: TendyId }
  | { readonly kind: "settings" }

export const subject = external<Subject>({
  home: unit,
  garden: inner("garden", GardenId),
  agent: inner("session", SessionId),
  codeTendy: inner("tendy", TendyId),
  settings: unit,
})

export const HOME = GardenId.spelled("home")

export const subjectOfGarden = (garden: GardenId): Subject => {
  const session = sessionOfGarden(garden)
  if (session !== null) return { kind: "agent", session }
  return garden === HOME ? { kind: "home" } : { kind: "garden", garden }
}

export const sourceBinding = struct<SourceBinding>({ name: text, params: dict(text, text) })

export type GridColumn = { readonly label: string; readonly beside: readonly View[] }

export type GridRow = {
  readonly header: string
  readonly beside: readonly View[]
  readonly cells: readonly View[]
  readonly press: Press | null
  readonly menu: readonly Press[]
}

export type View =
  | { readonly kind: "stack"; readonly items: readonly View[] }
  | { readonly kind: "row"; readonly items: readonly View[] }
  | { readonly kind: "card"; readonly items: readonly View[] }
  | { readonly kind: "heading"; readonly text: string; readonly level: number }
  | { readonly kind: "prose"; readonly markdown: string }
  | { readonly kind: "list"; readonly items: readonly View[] }
  | { readonly kind: "chip"; readonly state: WorkState }
  | { readonly kind: "face"; readonly session: SessionId }
  | { readonly kind: "grid"; readonly columns: readonly GridColumn[]; readonly rows: readonly GridRow[] }
  | { readonly kind: "ask"; readonly from: Asker; readonly ask: AskId }
  | { readonly kind: "note"; readonly by: string; readonly at: At; readonly text: string }
  | { readonly kind: "progress"; readonly value: number; readonly max: number }
  | { readonly kind: "board"; readonly session: SessionId; readonly board: BoardId }
  | { readonly kind: "conversation"; readonly session: SessionId }
  | { readonly kind: "desk"; readonly session: SessionId }
  | ({ readonly kind: "setting" } & Setting)
  | ({ readonly kind: "press" } & Press)
  | { readonly kind: "timeLeft"; readonly startedAt: At; readonly ms: number }
  | { readonly kind: "opens"; readonly label: string; readonly subject: Subject }
  | { readonly kind: "page"; readonly session: SessionId; readonly page: PageId }
  | { readonly kind: "word"; readonly words: string; readonly tone: Tone }
  | { readonly kind: "placed"; readonly component: ComponentId; readonly source: SourceBinding }
  | { readonly kind: "unknown"; readonly value: Json }

type Known = Exclude<View, { readonly kind: "unknown" }>

type Entry<K extends Known["kind"]> = Omit<Extract<Known, { readonly kind: K }>, "kind">

const views = lazy(() => list(view))

const ENTRIES: { readonly [K in Known["kind"]]: Codec<Entry<K>> } = {
  stack: struct({ items: views }),
  row: struct({ items: views }),
  card: struct({ items: views }),
  heading: struct({ text, level: whole }),
  prose: struct({ markdown: text }),
  list: struct({ items: views }),
  chip: struct({ state: workState }),
  face: struct({ session: SessionId }),
  grid: struct({
    columns: list(struct<GridColumn>({ label: text, beside: views })),
    rows: list(struct<GridRow>({ header: text, beside: views, cells: views, press: nullable(press), menu: list(press) })),
  }),
  ask: struct({ from: asker, ask: AskId }),
  note: struct({ by: text, at, text }),
  progress: struct({ value: whole, max: whole }),
  board: struct({ session: SessionId, board: BoardId }),
  conversation: struct({ session: SessionId }),
  desk: struct({ session: SessionId }),
  setting: struct(settingFields),
  press: struct(pressFields),
  timeLeft: struct({ startedAt: at, ms: whole }),
  opens: struct({ label: text, subject }),
  page: struct({ session: SessionId, page: PageId }),
  word: struct({ words: text, tone: words<Tone>(["calm", "amber", "red"]) }),
  placed: struct({ component: ComponentId, source: sourceBinding }),
}

const isKnown = (kind: unknown): kind is Known["kind"] => typeof kind === "string" && Object.hasOwn(ENTRIES, kind)

export const decodeView = (value: unknown): View => {
  const raw: Json = decodeWith(json, value).kind === "decoded" ? (value as Json) : null
  const unknown: View = { kind: "unknown", value: raw }
  if (!isRecord(value) || !isKnown(value.kind)) return unknown
  const { kind, ...rest } = value
  const entry = decodeWith(ENTRIES[kind] as Codec<object>, rest)
  return entry.kind === "decoded" ? ({ kind, ...entry.value } as View) : unknown
}

export const encodeView = (entry: View): Json => {
  if (entry.kind === "unknown") return entry.value
  const { kind, ...rest } = entry
  return { kind, ...(ENTRIES[kind].encode(rest as never) as object) }
}

export const view: Codec<View> = { decode: (value) => decodeView(value), encode: encodeView }

export type PageBody = { readonly kind: "html"; readonly html: string } | { readonly kind: "markdown"; readonly markdown: string }

export const pageBody = external<PageBody>({ html: inner("html", text), markdown: inner("markdown", text) })

export type Fill = { readonly kind: "view"; readonly view: View } | { readonly kind: "page"; readonly page: PageId; readonly body: PageBody }

export const fill = external<Fill>({ view: inner("view", view), page: fields({ page: PageId, body: pageBody }) })

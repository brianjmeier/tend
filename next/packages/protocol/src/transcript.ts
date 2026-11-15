import { at, json, list, nullable, struct, text, union, whole, words, type At, type Json } from "./decode"
import { hand, type Hand } from "./answer"
import { TendyId } from "./ids"

export type ToolOutcome = "done" | "failed" | "blocked"

export type TranscriptRow =
  | { readonly kind: "person"; readonly words: string }
  | { readonly kind: "agent"; readonly words: string }
  | { readonly kind: "tool"; readonly tool: string; readonly outcome: ToolOutcome }
  | { readonly kind: "mail"; readonly from: Hand; readonly words: string }
  | { readonly kind: "note"; readonly words: string; readonly detail: Json }

export const transcriptRow = union<TranscriptRow>({
  person: { words: text },
  agent: { words: text },
  tool: { tool: text, outcome: words<ToolOutcome>(["done", "failed", "blocked"]) },
  mail: { from: hand, words: text },
  note: { words: text, detail: json },
})

export type Cursor = { readonly kind: "before"; readonly row: number } | { readonly kind: "after"; readonly row: number }

export const cursor = union<Cursor>({ before: { row: whole }, after: { row: whole } })

export type Row = { readonly n: number; readonly at: At; readonly row: TranscriptRow }

export const row = struct<Row>({ n: whole, at, row: transcriptRow })

export type TranscriptPage = { readonly rows: readonly Row[]; readonly older: Cursor | null; readonly newer: Cursor | null }

export const transcriptPage = struct<TranscriptPage>({ rows: list(row), older: nullable(cursor), newer: nullable(cursor) })

export type PersonLine = { readonly line: string; readonly answered: string | null; readonly at: At }

export const personLine = struct<PersonLine>({ line: text, answered: nullable(text), at })

export type TranscriptAt = { readonly tendy: TendyId; readonly at: Cursor | null }

export const transcriptAt = struct<TranscriptAt>({ tendy: TendyId, at: nullable(cursor) })

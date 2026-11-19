import { at, json, list, nullable, struct, text, union, whole, type At, type Json } from "./decode"
import { hand, type Hand } from "./answer"
import { SayId, TendyId } from "./ids"

export type Cut = { readonly kind: "whole" } | { readonly kind: "cut"; readonly bytes: number; readonly lines: number }

export const cut = union<Cut>({ whole: {}, cut: { bytes: whole, lines: whole } })

export type ToolInput = { readonly kind: "unsaid" } | { readonly kind: "said"; readonly input: Json }

export const toolInput = union<ToolInput>({ unsaid: {}, said: { input: json } })

export type ToolOutcome =
  | { readonly kind: "done" }
  | { readonly kind: "failed"; readonly why: string }
  | { readonly kind: "blocked"; readonly why: string }
  | { readonly kind: "stopped" }

export const toolOutcome = union<ToolOutcome>({ done: {}, failed: { why: text }, blocked: { why: text }, stopped: {} })

export type Ended = { readonly kind: "whole" } | { readonly kind: "stopped" } | { readonly kind: "failed"; readonly why: string }

export const ended = union<Ended>({ whole: {}, stopped: {}, failed: { why: text } })

export type TranscriptRow =
  | { readonly kind: "person"; readonly words: string; readonly id: SayId | null }
  | { readonly kind: "agent"; readonly words: string; readonly ended: Ended }
  | { readonly kind: "thinking"; readonly words: string; readonly cut: Cut }
  | { readonly kind: "tool"; readonly tool: string; readonly input: ToolInput; readonly output: string; readonly outcome: ToolOutcome; readonly cut: Cut }
  | { readonly kind: "mail"; readonly from: Hand; readonly words: string }
  | { readonly kind: "note"; readonly words: string; readonly detail: Json }

export const transcriptRow = union<TranscriptRow>({
  person: { words: text, id: nullable(SayId) },
  agent: { words: text, ended },
  thinking: { words: text, cut },
  tool: { tool: text, input: toolInput, output: text, outcome: toolOutcome, cut },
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

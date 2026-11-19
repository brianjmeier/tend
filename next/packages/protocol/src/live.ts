import { json, list, nullable, struct, text, union, whole, words, type Json } from "./decode"
import { hand, type Hand } from "./answer"
import { SayId, TendyId } from "./ids"
import { fileFacts, type FileFacts } from "./files"
import { mailAbout, type MailAbout } from "./comments"
import { row, toolInput, transcriptPage, type Row, type ToolInput, type TranscriptPage } from "./transcript"

export type OpenItem =
  | { readonly kind: "message"; readonly item: string; readonly words: string }
  | { readonly kind: "thinking"; readonly item: string; readonly words: string }
  | { readonly kind: "tool"; readonly item: string; readonly tool: string; readonly input: ToolInput; readonly output: string }

export const openItem = union<OpenItem>({
  message: { item: text, words: text },
  thinking: { item: text, words: text },
  tool: { item: text, tool: text, input: toolInput, output: text },
})

export type Grown =
  | { readonly kind: "words"; readonly text: string }
  | { readonly kind: "input"; readonly input: Json }
  | { readonly kind: "output"; readonly text: string }
  | { readonly kind: "replaced"; readonly text: string }

export const grown = union<Grown>({ words: { text }, input: { input: json }, output: { text }, replaced: { text } })

export type SayWaits = "queued" | "steering"

export type QueuedSay = { readonly id: SayId; readonly from: Hand; readonly words: string; readonly about: MailAbout; readonly files: readonly FileFacts[]; readonly waits: SayWaits }

export const queuedSay = struct<QueuedSay>({ id: SayId, from: hand, words: text, about: mailAbout, files: list(fileFacts), waits: words<SayWaits>(["queued", "steering"]) })

export type LiveChange =
  | { readonly kind: "row"; readonly row: Row }
  | { readonly kind: "opened"; readonly open: OpenItem }
  | { readonly kind: "grew"; readonly item: string; readonly grown: Grown }
  | { readonly kind: "closed"; readonly item: string }
  | { readonly kind: "interrupted" }
  | { readonly kind: "queued"; readonly queued: readonly QueuedSay[] }

export const liveChange = union<LiveChange>({
  row: { row },
  opened: { open: openItem },
  grew: { item: text, grown },
  closed: { item: text },
  interrupted: {},
  queued: { queued: list(queuedSay) },
})

export type LiveLine =
  | { readonly kind: "stand"; readonly epoch: string; readonly n: number; readonly page: TranscriptPage; readonly open: readonly OpenItem[]; readonly queued: readonly QueuedSay[] }
  | { readonly kind: "change"; readonly n: number; readonly change: LiveChange }

export const liveLine = union<LiveLine>({
  stand: { epoch: text, n: whole, page: transcriptPage, open: list(openItem), queued: list(queuedSay) },
  change: { n: whole, change: liveChange },
})

export type Since = { readonly epoch: string; readonly n: number }

export const since = struct<Since>({ epoch: text, n: whole })

export type LiveAsk = { readonly tendy: TendyId; readonly since: Since | null }

export const liveAsk = struct<LiveAsk>({ tendy: TendyId, since: nullable(since) })

export const liveLines = list(liveLine)

export const LIVE_PREVIEW_BYTES = 8 * 1024

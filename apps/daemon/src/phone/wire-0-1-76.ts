import { above, dataLine, declaredIn, decodeWith, health, HEALTH_PATH, liveLine, transcriptPage, waitingCall, type Above, type Decoder, type Grown, type LiveChange, type LiveLine, type MailAbout, type OpenItem, type QueuedSay, type Row, type TranscriptPage, type TranscriptRow, type WaitingCall } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import type { Served } from "../../../../packages/world/src/index"
import type { PhoneWire } from "./wires"

export const MARK_0_1_76 = "36q4hnmhriyto"

// The wire these answers are worked out from. On any other, the door serves every phone its own wire, so an older phone is told it is out of date.
export const PROVEN_ON = "n6jqaehej3aug"

type ToolRow = Extract<TranscriptRow, { readonly kind: "tool" }>
type ToolRowThen = Omit<ToolRow, "called" | "edits"> & { readonly edits: Pick<ToolRow["edits"], "files" | "cut"> }
type AboutThen = Exclude<MailAbout, { readonly kind: "code" }>
type MailRow = Extract<TranscriptRow, { readonly kind: "mail" }>
type MailRowThen = Omit<MailRow, "about"> & { readonly about: AboutThen }
type RowThen = Omit<Row, "row"> & { readonly row: Exclude<TranscriptRow, ToolRow | MailRow> | ToolRowThen | MailRowThen }
type PageThen = Omit<TranscriptPage, "rows"> & { readonly rows: readonly RowThen[] }
type ReadAbove = Extract<Above, { readonly kind: "read" }>
type AboveThen = Exclude<Above, ReadAbove> | (Omit<ReadAbove, "rows"> & { readonly rows: readonly RowThen[] })
type ToolOpen = Extract<OpenItem, { readonly kind: "tool" }>
type OpenThen = Exclude<OpenItem, ToolOpen> | Omit<ToolOpen, "called">
type GrownThen = Exclude<Grown, { readonly kind: "called" }>
type SayThen = Omit<QueuedSay, "about"> & { readonly about: AboutThen }
type ChangeThen =
  | Exclude<LiveChange, { readonly kind: "row" | "opened" | "grew" | "queued" }>
  | { readonly kind: "queued"; readonly queued: readonly SayThen[] }
  | { readonly kind: "row"; readonly row: RowThen }
  | { readonly kind: "opened"; readonly open: OpenThen }
  | { readonly kind: "grew"; readonly item: string; readonly grown: GrownThen }
type Stand = Extract<LiveLine, { readonly kind: "stand" }>
type LineThen = (Omit<Stand, "page" | "open" | "queued"> & { readonly page: PageThen; readonly open: readonly OpenThen[]; readonly queued: readonly SayThen[] }) | { readonly kind: "change"; readonly n: number; readonly change: ChangeThen }

// 0.1.76 follows a line only while every number comes next, and a growth that adds no words changes no item it holds.
const NOTHING_GREW: GrownThen = { kind: "words", text: "" }

// 0.1.76 knows no mail from a Tendy's own code: it read such mail as plain mail or an fyi, sent by the Tendy itself.
const FYI_THEN: AboutThen = { kind: "fyi" }

const NOTHING_THEN: AboutThen = { kind: "nothing" }

const aboutThen = (about: MailAbout): AboutThen => (about.kind !== "code" ? about : about.told === "fyi" ? FYI_THEN : NOTHING_THEN)

const transcriptRowThen = (row: TranscriptRow): RowThen["row"] => {
  if (row.kind === "tool") return { kind: "tool", tool: row.tool, input: row.input, output: row.output, outcome: row.outcome, cut: row.cut, edits: { files: row.edits.files, cut: row.edits.cut } }
  if (row.kind === "mail") return { ...row, about: aboutThen(row.about) }
  return row
}

const sayThen = (say: QueuedSay): SayThen => ({ ...say, about: aboutThen(say.about) })

const rowThen = (row: Row): RowThen => ({ n: row.n, at: row.at, row: transcriptRowThen(row.row) })

const pageThen = (page: TranscriptPage): PageThen => ({ rows: page.rows.map(rowThen), older: page.older, newer: page.newer })

const aboveThen = (said: Above): AboveThen => (said.kind === "read" ? { ...said, rows: said.rows.map(rowThen) } : said)

const openThen = (open: OpenItem): OpenThen => (open.kind === "tool" ? { kind: "tool", item: open.item, tool: open.tool, input: open.input, output: open.output } : open)

const grownThen = (grown: Grown): GrownThen => (grown.kind === "called" ? NOTHING_GREW : grown)

const changeThen = (change: LiveChange): ChangeThen => {
  if (change.kind === "row") return { kind: "row", row: rowThen(change.row) }
  if (change.kind === "opened") return { kind: "opened", open: openThen(change.open) }
  if (change.kind === "grew") return { kind: "grew", item: change.item, grown: grownThen(change.grown) }
  if (change.kind === "queued") return { kind: "queued", queued: change.queued.map(sayThen) }
  return change
}

const lineThen = (line: LiveLine): LineThen => (line.kind === "stand" ? { ...line, page: pageThen(line.page), open: line.open.map(openThen), queued: line.queued.map(sayThen) } : { kind: "change", n: line.n, change: changeThen(line.change) })

const readAs = <T>(decoder: Decoder<T>, what: string, text: string): T => {
  const read = decodeWith(decoder, JSON.parse(text))
  if (read.kind === "refused") throw new Error(`${what} does not read as the wire 0.1.76's answers are worked out from: ${read.why}`)
  return read.value
}

const encoder = new TextEncoder()

const wholeThen =
  (adapt: (text: string) => unknown) =>
  (served: Served): Served => {
    if (served.kind !== "whole") throw new Error("an answer 0.1.76 reads whole came as lines")
    return { ...served, body: encoder.encode(JSON.stringify(adapt(new TextDecoder().decode(served.body)))) }
  }

const liveLineThen = (text: string): string => `${JSON.stringify(lineThen(readAs(liveLine, "a line of changes", text)))}\n`

const PARTS_SINCE: readonly (keyof Data)[] = ["snoozes", "backyards"]

const readThen = (part: string): boolean => !PARTS_SINCE.some((one) => one === part)

const waitingThen = (item: unknown): WaitingCall => {
  const call = readAs(waitingCall, "a call waiting on a link", JSON.stringify(item))
  return call.from.kind === "code" ? { ...call, from: call.hand } : call
}

const WAITING: keyof Data = "waiting"

const itemsThen = (part: string, items: readonly unknown[]): readonly unknown[] => (part === WAITING ? items.map(waitingThen) : items)

const dataLineThen = (text: string): string => {
  const line = readAs(dataLine, "a line of the data stream", text)
  const then =
    line.kind === "whole"
      ? { ...line, data: Object.fromEntries(Object.entries(line.data).flatMap(([part, items]) => (readThen(part) ? [[part, itemsThen(part, items)]] : []))) }
      : { ...line, parts: line.parts.flatMap((one) => (readThen(one.part) ? [{ ...one, items: one.items.map((change) => ({ ...change, item: itemsThen(one.part, [change.item])[0] })) }] : [])) }
  return `${JSON.stringify(then)}\n`
}

const linesThen = async function* (lines: AsyncIterable<Uint8Array>, lineAs: (text: string) => string): AsyncGenerator<Uint8Array> {
  const decoder = new TextDecoder()
  let held = ""
  for await (const bytes of lines) {
    const text = held + decoder.decode(bytes, { stream: true })
    const cut = text.lastIndexOf("\n") + 1
    held = text.slice(cut)
    if (cut > 0) yield encoder.encode(text.slice(0, cut - 1).split("\n").map(lineAs).join(""))
  }
  if (held + decoder.decode() !== "") throw new Error("a line of changes ended partway through a line")
}

const streamThen =
  (lineAs: (text: string) => string) =>
  (served: Served): Served => {
    if (served.kind !== "lines") throw new Error("a stream 0.1.76 reads line by line came whole")
    return { ...served, lines: linesThen(served.lines, lineAs) }
  }

const ANSWERED: Readonly<Record<string, (served: Served) => Served>> = {
  [HEALTH_PATH]: wholeThen((text) => ({ ...readAs(health, "the daemon's health", text), wire: MARK_0_1_76 })),
  "/v1/rpc/tendies.transcript": wholeThen((text) => pageThen(readAs(transcriptPage, "a page of a transcript", text))),
  "/v1/rpc/tendies.above": wholeThen((text) => aboveThen(readAs(above, "the rows above a fork", text))),
  "/v1/live": streamThen(liveLineThen),
  "/v1/data/stream": streamThen(dataLineThen),
}

export const WIRE_0_1_76: PhoneWire = {
  served: (path, served) => {
    const adapt = declaredIn(ANSWERED, path)
    return adapt === null || served.status !== 200 ? served : adapt(served)
  },
}

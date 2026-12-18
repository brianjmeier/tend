import { beforeCommentPanes, withSourceTones } from "../../../../packages/kit/src/language"
import { regionBeforeCalls, regionsBeforeCalls, type Region, ask, answeredAsk, beforeQuiet, beforeStalls, beforeWants, gardenDescription, thread, type KeptReply, type CommentAbout, above, appliedTo, shaped, tendyHosting, dataLine, declaredIn, decodeWith, health, isRecord, HEALTH_PATH, lineBetween, liveLine, textsOf, transcriptPage, waitingCall, type Above, type Called, type Decoder, type Fact, type Grown, type KeptName, type Lists, type LiveChange, type LimitShown, type LiveLine, type MailAbout, type OpenItem, type Parts, type QueuedSay, type Row, type RunsOn, type TendyHosting, type Texts, type TranscriptPage, type TranscriptRow, type WaitingCall } from "../../../../packages/protocol/src/index"
import { replyWords } from "../../../../packages/view/src/asks"
import type { Data } from "../../../../packages/view/src/index"
import type { Served } from "../../../../packages/world/src/index"
import type { PhoneWire } from "./wires"

export const MARK_0_1_76 = "36q4hnmhriyto"
export const MARK_0_1_77 = "cstacmnl6vuky"

// The wire these answers are worked out from. On any other, the door serves every phone its own wire, so an older phone is told it is out of date.
export const PROVEN_ON = "2sm73pn36e3n2"

type Reader = "0.1.76" | "0.1.77" | "before-snoozes" | "before-board" | "before-switches"

type SwitchedRow = Extract<TranscriptRow, { readonly kind: "switched" }>
type RunsOnThen = Omit<RunsOn, "modelShown">
type SwitchedThen = { readonly kind: "switched"; readonly from: RunsOnThen; readonly to: RunsOnThen; readonly caveats: readonly string[] }

type WarningShown = Extract<LimitShown, { readonly kind: "warning" }>
type LimitShownThen = Exclude<LimitShown, WarningShown> | Omit<WarningShown, "resets">
type HostingThen = Omit<TendyHosting, "steps" | "runsOn" | "facts" | "limit"> & { readonly runsOn: RunsOnThen | null; readonly facts: readonly Omit<Fact, "gauge">[]; readonly limit: LimitShownThen | null }
type ProgramCalled = Extract<Called, { readonly kind: "program" }>
type CalledThen = Exclude<Called, ProgramCalled> | Omit<ProgramCalled, "served">

type ToolRow = Extract<TranscriptRow, { readonly kind: "tool" }>
type ToolRowThen = Omit<ToolRow, "called" | "edits"> & { readonly edits: Pick<ToolRow["edits"], "files" | "cut"> }
type ToolRowUnserved = Omit<ToolRow, "called"> & { readonly called: CalledThen }
type RowThen = Omit<Row, "row"> & { readonly row: Exclude<TranscriptRow, ToolRow | SwitchedRow> | ToolRowThen | ToolRowUnserved | SwitchedThen }
type PageThen = Omit<TranscriptPage, "rows"> & { readonly rows: readonly RowThen[] }
type ReadAbove = Extract<Above, { readonly kind: "read" }>
type AboveThen = Exclude<Above, ReadAbove> | (Omit<ReadAbove, "rows"> & { readonly rows: readonly RowThen[] })
type ToolOpen = Extract<OpenItem, { readonly kind: "tool" }>
type OpenThen = Exclude<OpenItem, ToolOpen> | Omit<ToolOpen, "called"> | (Omit<ToolOpen, "called"> & { readonly called: CalledThen })
type GrownThen = Exclude<Grown, { readonly kind: "called" }> | { readonly kind: "called"; readonly called: CalledThen }
type ChangeThen =
  | Exclude<LiveChange, { readonly kind: "row" | "opened" | "grew" }>
  | { readonly kind: "row"; readonly row: RowThen }
  | { readonly kind: "opened"; readonly open: OpenThen }
  | { readonly kind: "grew"; readonly item: string; readonly grown: GrownThen }
type Stand = Extract<LiveLine, { readonly kind: "stand" }>
type LineThen = (Omit<Stand, "page" | "open"> & { readonly page: PageThen; readonly open: readonly OpenThen[] }) | { readonly kind: "change"; readonly n: number; readonly change: ChangeThen }

// 0.1.76 follows a line only while every number comes next, and a growth that adds no words changes no item it holds.
const NOTHING_GREW: GrownThen = { kind: "words", text: "" }

// 0.1.76 knows no mail from a Tendy's own code: it read such mail as plain mail or an fyi, sent by the Tendy itself.
const FYI_THEN: MailAbout = { kind: "fyi" }

const NOTHING_THEN: MailAbout = { kind: "nothing" }

const locationThen = (about: CommentAbout): CommentAbout =>
  about.kind === "board" ? { kind: "part", name: `Board at ${about.x}, ${about.y}`, on: about.on } : about

const aboutThen = (reader: Reader, about: MailAbout): MailAbout => {
  if (reader === "before-switches") return about
  if (about.kind === "shared") return NOTHING_THEN
  if (about.kind === "comments") return { ...about, threads: about.threads.map((one) => ({ ...one, about: locationThen(one.about) })) }
  if (about.kind === "reply") return { ...about, thread: { ...about.thread, about: locationThen(about.thread.about) } }
  if (about.kind === "code" && reader !== "before-board") return about.told === "fyi" ? FYI_THEN : NOTHING_THEN
  return about
}

const calledThen = (called: Called): CalledThen => {
  if (called.kind !== "program") return called
  const { served: _served, ...then } = called
  return then
}

const unservedRow = (row: ToolRow): ToolRowUnserved => ({ ...row, called: calledThen(row.called) })

const unservedOpen = (open: OpenItem): OpenThen => (open.kind === "tool" ? { ...open, called: calledThen(open.called) } : open)

const unservedGrown = (grown: Grown): GrownThen => (grown.kind === "called" ? { kind: "called", called: calledThen(grown.called) } : grown)

const runsOnThen = ({ modelShown: _shown, ...then }: RunsOn): RunsOnThen => then

const switchedThen = (row: SwitchedRow): SwitchedThen => ({ kind: "switched", from: runsOnThen(row.from), to: runsOnThen(row.to), caveats: [...(row.handed === null ? [] : [row.handed]), ...row.caveats] })

const transcriptRowThen = (reader: Reader, row: TranscriptRow): RowThen["row"] => {
  if (row.kind === "switched") return switchedThen(row)
  if (reader === "0.1.76" && row.kind === "tool") return { kind: "tool", tool: row.tool, input: row.input, output: row.output, outcome: row.outcome, cut: row.cut, edits: { files: row.edits.files, cut: row.edits.cut } }
  if (row.kind === "tool") return unservedRow(row)
  if (row.kind === "mail") return { ...row, about: aboutThen(reader, row.about) }
  return row
}

const sayThen = (reader: Reader) => (say: QueuedSay): QueuedSay => ({ ...say, about: aboutThen(reader, say.about) })

const rowThen = (reader: Reader, row: Row): RowThen => ({ n: row.n, at: row.at, row: transcriptRowThen(reader, row.row) })

const pageThen = (reader: Reader, page: TranscriptPage): PageThen => ({ rows: page.rows.map((row) => rowThen(reader, row)), older: page.older, newer: page.newer })

const aboveThen = (reader: Reader, said: Above): AboveThen => (said.kind === "read" ? { ...said, rows: said.rows.map((row) => rowThen(reader, row)) } : said)

const openThen = (open: OpenItem): OpenThen => (open.kind === "tool" ? { kind: "tool", item: open.item, tool: open.tool, input: open.input, output: open.output } : open)

const grownThen = (grown: Grown): GrownThen => (grown.kind === "called" ? NOTHING_GREW : grown)

const changeThen = (reader: Reader, change: LiveChange): ChangeThen => {
  if (change.kind === "row") return { kind: "row", row: rowThen(reader, change.row) }
  if (change.kind === "opened") return { kind: "opened", open: reader === "0.1.76" ? openThen(change.open) : unservedOpen(change.open) }
  if (change.kind === "grew") return { kind: "grew", item: change.item, grown: reader === "0.1.76" ? grownThen(change.grown) : unservedGrown(change.grown) }
  if (change.kind === "queued") return { kind: "queued", queued: change.queued.map(sayThen(reader)) }
  return change
}

const lineThen = (reader: Reader, line: LiveLine): LineThen | LiveLine => {
  if (line.kind === "stand") {
    const open = line.open.map(reader === "0.1.76" ? openThen : unservedOpen)
    return { ...line, page: pageThen(reader, line.page), open, queued: line.queued.map(sayThen(reader)) }
  }
  return { kind: "change", n: line.n, change: changeThen(reader, line.change) }
}

const decodedAs = <T>(decoder: Decoder<T>, what: string, value: unknown): T => {
  const read = decodeWith(decoder, value)
  if (read.kind === "refused") throw new Error(`${what} does not read as the wire 0.1.76's answers are worked out from: ${read.why}`)
  return read.value
}

const readAs = <T>(decoder: Decoder<T>, what: string, text: string): T => decodedAs(decoder, what, JSON.parse(text))

const encoder = new TextEncoder()

const wholeThen =
  (adapt: (text: string) => unknown) =>
  (served: Served): Served => {
    if (served.kind !== "whole") throw new Error("an answer 0.1.76 reads whole came as lines")
    return { ...served, body: encoder.encode(JSON.stringify(adapt(new TextDecoder().decode(served.body)))) }
  }

const liveLineThen = (reader: Reader) => (text: string): string => `${JSON.stringify(lineThen(reader, readAs(liveLine, "a line of changes", text)))}\n`

const PARTS_SINCE: readonly (keyof Data)[] = ["snoozes", "backyards"]

const readThen = (part: string): boolean => !PARTS_SINCE.some((one) => one === part)

const KEPT_THEN: readonly KeptName[] = ["settings.write", "boards.propose", "boards.drop", "boards.keep", "tendies.end", "tendies.say", "tendies.takeRole", "tendies.rename", "tendies.move", "tendies.answerMove", "tendies.order", "tendies.pin", "tendies.unpin", "asks.answer", "asks.dismiss", "comments.send", "comments.reply", "comments.resolve", "comments.delete", "comments.clear", "mail.deliver"]

const waitingThen = (reader: Reader) => (item: unknown): readonly WaitingCall[] => {
  const call = decodedAs(waitingCall, "a call waiting on a link", item)
  if (!KEPT_THEN.includes(call.procedure) && !(reader !== "0.1.76" && call.procedure === "tendies.snooze")) return []
  return [call.from.kind === "code" ? { ...call, from: call.hand } : call]
}

const threadThen = (item: unknown) => {
  const one = decodedAs(thread, "a comment thread", item)
  return { ...one, about: locationThen(one.about) }
}

const descriptionThen = (reader: Reader) => (item: unknown) => {
  const one = decodedAs(gardenDescription, "a board description", item)
  const withoutPanes = beforeCommentPanes(one.text)
  const text = reader === "0.1.77" ? withSourceTones(withoutPanes) : withoutPanes
  if (text === one.text) return one
  return { ...one, text, kit: withoutPanes === one.text ? one.kit : 6 }
}

const replyThen = (reply: KeptReply): KeptReply => (reply.kind === "skipped" ? { kind: "words", words: replyWords(reply) } : reply)

const answeredThen = (item: unknown) => {
  const one = decodedAs(answeredAsk, "an answered ask", item)
  return one.replies.some((reply) => reply.kind === "skipped") ? { ...one, replies: one.replies.map(replyThen) } : one
}

const itemsThen = (reader: Reader, part: string, items: readonly unknown[]): readonly unknown[] => {
  if (part === "answered") return items.map(answeredThen)
  if (part === "threads") return items.map(threadThen)
  if (part === "descriptions") return items.map(descriptionThen(reader))
  if (part === "waiting" && reader !== "before-board") return items.flatMap(waitingThen(reader))
  return items
}

const stateThen = (then: (state: unknown) => unknown) => (item: unknown): unknown => (isRecord(item) && isRecord(item.state) ? { ...item, state: then(item.state) } : item)

const stalledThen = stateThen((state) => beforeStalls(beforeQuiet(state)))

const quietThen = stateThen(beforeQuiet)

// Before notes held live facts, a Tendy's line carried no notes.
const unnoted = (item: unknown): unknown => {
  if (!isRecord(item)) return item
  const { notes: _notes, ...then } = item
  return then
}

const tendiesThen = (now: Lists, then: (item: unknown) => unknown): Lists => Object.fromEntries(Object.entries(now).map(([part, items]) => [part, part === "tendies" ? items.map(then) : items]))

const notesThen = (now: Lists): Lists => tendiesThen(now, (item) => quietThen(unnoted(item)))

const quietsThen = (now: Lists): Lists => tendiesThen(now, quietThen)

const stallsThen = (now: Lists): Lists => tendiesThen(now, (item) => stalledThen(unnoted(item)))

const dataThen = (reader: Reader, now: Lists): Lists =>
  stallsThen(Object.fromEntries(Object.entries(now).filter(([part]) => reader === "before-board" || readThen(part)).map(([part, items]) => [part, itemsThen(reader, part, items)])))

const anything: Decoder<unknown> = shaped("anything", (value) => value)

const partsOf = (parts: readonly string[]): Parts<Lists> => Object.fromEntries(parts.map((part) => [part, anything]))

const skipsThen = (now: Lists): Lists => stallsThen(Object.fromEntries(Object.entries(now).map(([part, items]) => [part, part === "answered" ? items.map(answeredThen) : items])))

const wantsOf = (item: unknown): unknown => beforeWants(decodedAs(ask, "a call on the person", item))

const answeredWantsOf = (item: unknown): unknown => {
  const one = decodedAs(answeredAsk, "an answered ask", item)
  return { ...one, ask: beforeWants(one.ask) }
}

const regionsThen = (regions: unknown): unknown => (Array.isArray(regions) ? regionsBeforeCalls(regions as readonly Region[]) : regions)

const proposalsThen = (proposals: unknown): unknown =>
  Array.isArray(proposals)
    ? proposals.flatMap((one: unknown) => {
        if (!isRecord(one) || !isRecord(one.edit) || one.edit.kind !== "add") return [one]
        const region = regionBeforeCalls(one.edit.region as Region)
        return region === null ? [] : [{ ...one, edit: { ...one.edit, region } }]
      })
    : proposals

const boardThen = (board: unknown): unknown => {
  if (!isRecord(board) || !isRecord(board.template)) return board
  return { ...board, template: { ...board.template, regions: regionsThen(board.template.regions) }, proposals: proposalsThen(board.proposals) }
}

const callRegionsThen = (item: unknown): unknown => {
  if (!isRecord(item)) return item
  const components = Array.isArray(item.components) ? item.components.map((one: unknown) => (isRecord(one) ? { ...one, regions: regionsThen(one.regions) } : one)) : item.components
  return { ...item, board: boardThen(item.board), components }
}

const wantsThen = (now: Lists): Lists =>
  Object.fromEntries(Object.entries(now).map(([part, items]) => [part, part === "asks" ? items.map(wantsOf) : part === "answered" ? items.map(answeredWantsOf) : part === "tendies" ? items.map(callRegionsThen) : items]))

const dataLinesThen = (listsThen: (now: Lists) => Lists) => (): ((text: string) => string) => {
  let held: Lists | null = null
  let sent: Texts | null = null
  return (text) => {
    const line = readAs(dataLine, "a line of the data stream", text)
    const applied = appliedTo(held, line, partsOf(Object.keys(line.kind === "whole" ? line.data : (held ?? {}))))
    if (applied.kind === "refused") throw new Error(`a line of the data stream does not apply to what it changes: ${applied.why}`)
    const then = textsOf(wantsThen(listsThen(applied.document)))
    const said = lineBetween(line.kind === "whole" ? null : sent, then, line.sequence)
    held = applied.document
    sent = then
    return `${said}\n`
  }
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
  (linesAs: () => (text: string) => string) =>
  (served: Served): Served => {
    if (served.kind !== "lines") throw new Error("a stream 0.1.76 reads line by line came whole")
    return { ...served, lines: linesThen(served.lines, linesAs()) }
  }

const healthFor = (mark: string) => wholeThen((text) => ({ ...readAs(health, "the daemon's health", text), wire: mark }))

const STATE_PATH = "/v1/rpc/tendies.state"

const stateAnswerThen = wholeThen((text) => beforeStalls(beforeQuiet(JSON.parse(text))))

const quietAnswerThen = wholeThen((text) => beforeQuiet(JSON.parse(text)))

const LIST_PATH = "/v1/rpc/tendies.list"

const linesAnswerThen = (then: (item: unknown) => unknown) => wholeThen((text) => (JSON.parse(text) as readonly unknown[]).map(then))

const ASKS_PATH = "/v1/rpc/asks.list"

const asksAnswerThen = linesAnswerThen(wantsOf)

const transcriptsThen = (reader: Reader, mark: string): Readonly<Record<string, (served: Served) => Served>> => ({
  [HEALTH_PATH]: healthFor(mark),
  "/v1/rpc/tendies.transcript": wholeThen((text) => pageThen(reader, readAs(transcriptPage, "a page of a transcript", text))),
  "/v1/rpc/tendies.above": wholeThen((text) => aboveThen(reader, readAs(above, "the rows above a fork", text))),
  "/v1/live": streamThen(() => liveLineThen(reader)),
  [STATE_PATH]: stateAnswerThen,
  [LIST_PATH]: linesAnswerThen(stalledThen),
  [ASKS_PATH]: asksAnswerThen,
})

const priorWire = (reader: Reader, mark: string): PhoneWire => wireOf({ ...transcriptsThen(reader, mark), "/v1/data/stream": streamThen(dataLinesThen((now) => dataThen(reader, now))) })

const wireOf = (answers: Readonly<Record<string, (served: Served) => Served>>): PhoneWire => ({
  served: (path, served) => {
    const adapt = declaredIn(answers, path)
    return adapt === null || served.status !== 200 ? served : adapt(served)
  },
})

export const WIRE_0_1_76 = priorWire("0.1.76", MARK_0_1_76)

export const preSnoozeWire = (mark: string): PhoneWire => priorWire(mark === MARK_0_1_77 ? "0.1.77" : "before-snoozes", mark)

export const preBoardWire = (mark: string): PhoneWire => priorWire("before-board", mark)

const limitShownThen = (limit: LimitShown): LimitShownThen => {
  if (limit.kind !== "warning") return limit
  const { resets: _resets, ...then } = limit
  return then
}

const hostingThen = ({ steps: _steps, ...hosting }: TendyHosting): HostingThen => ({
  ...hosting,
  runsOn: hosting.runsOn === null ? null : runsOnThen(hosting.runsOn),
  facts: hosting.facts.map(({ gauge: _gauge, ...fact }) => fact),
  limit: hosting.limit === null ? null : limitShownThen(hosting.limit),
})

export const preSkipWire = (mark: string): PhoneWire => wireOf({ ...transcriptsThen("before-switches", mark), "/v1/data/stream": streamThen(dataLinesThen(skipsThen)) })

export const preSwitchWire = (mark: string): PhoneWire => wireOf({ ...transcriptsThen("before-switches", mark), "/v1/rpc/tendies.hosting": wholeThen((text) => hostingThen(readAs(tendyHosting, "a Tendy's hosting", text))), "/v1/data/stream": streamThen(dataLinesThen(stallsThen)) })

export const preNotesWire = (mark: string): PhoneWire => wireOf({ [HEALTH_PATH]: healthFor(mark), "/v1/data/stream": streamThen(dataLinesThen(notesThen)), [STATE_PATH]: quietAnswerThen, [LIST_PATH]: linesAnswerThen(quietThen), [ASKS_PATH]: asksAnswerThen })

export const preStallWire = (mark: string): PhoneWire => wireOf({ [HEALTH_PATH]: healthFor(mark), "/v1/data/stream": streamThen(dataLinesThen(stallsThen)), [STATE_PATH]: stateAnswerThen, [LIST_PATH]: linesAnswerThen(stalledThen), [ASKS_PATH]: asksAnswerThen })

// Before a quiet turn read as working, a phone read it stalled, and a working turn said no silence.
export const preQuietWire = (mark: string): PhoneWire => wireOf({ [HEALTH_PATH]: healthFor(mark), "/v1/data/stream": streamThen(dataLinesThen(quietsThen)), [STATE_PATH]: quietAnswerThen, [LIST_PATH]: linesAnswerThen(quietThen), [ASKS_PATH]: asksAnswerThen })

export const preWantsWire = (mark: string): PhoneWire => wireOf({ [HEALTH_PATH]: healthFor(mark), "/v1/data/stream": streamThen(dataLinesThen((now) => now)), [ASKS_PATH]: asksAnswerThen })

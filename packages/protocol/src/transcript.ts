import { at, filledSince, isRecord, json, kindFilledSince, list, nullable, struct, text, union, whole, words, type At, type Decoder, type Json } from "./decode"
import { hand, type Hand } from "./answer"
import { pickedCredential, type PickedCredential } from "./picks"
import { AskId, ProgramName, RegionId, SayId, TendyId } from "./ids"
import { fileFacts, type FileFacts } from "./files"
import { mailAbout, type MailAbout } from "./comments"
import { pressed, type Pressed } from "./view"

export type Rest = { readonly kind: "kept"; readonly bytes: number } | { readonly kind: "lost"; readonly why: string }

export const rest = union<Rest>({ kept: { bytes: whole }, lost: { why: text } })

export type Cut = { readonly kind: "whole" } | { readonly kind: "cut"; readonly bytes: number; readonly lines: number; readonly rest: Rest }

export const cut = union<Cut>({ whole: {}, cut: { bytes: whole, lines: whole, rest } })

export type RunsOn = { readonly program: ProgramName; readonly credential: PickedCredential | null; readonly model: string | null; readonly effort: string | null }

const BEFORE_CREDENTIAL: Pick<RunsOn, "credential"> = { credential: null }

export const runsOn = filledSince(BEFORE_CREDENTIAL, struct<RunsOn>({ program: ProgramName, credential: nullable(pickedCredential), model: nullable(text), effort: nullable(text) }))

export type Summary = { readonly kind: "said"; readonly words: string; readonly cut: Cut } | { readonly kind: "unsaid" }

export const summary = union<Summary>({ said: { words: text, cut }, unsaid: {} })

export type ToolInput = { readonly kind: "unsaid" } | { readonly kind: "said"; readonly input: Json }

export const toolInput = union<ToolInput>({ unsaid: {}, said: { input: json } })

export type ToolKind = "shell" | "read" | "write" | "edit" | "search" | "web" | "skill" | "mcp" | "codemode" | "other"

export const TOOL_KINDS: readonly ToolKind[] = ["shell", "read", "write", "edit", "search", "web", "skill", "mcp", "codemode", "other"]

export type InnerCall = { readonly tool: string; readonly times: number }

export const innerCall = struct<InnerCall>({ tool: text, times: whole })

export type Took = { readonly kind: "running" } | { readonly kind: "took"; readonly ms: number }

export const took = union<Took>({ running: {}, took: { ms: whole } })

export type Called =
  | { readonly kind: "tend" }
  | { readonly kind: "agent" }
  | { readonly kind: "asked" }
  | { readonly kind: "program"; readonly does: ToolKind; readonly gist: string }
  | { readonly kind: "code"; readonly calls: readonly InnerCall[]; readonly took: Took }

export const called = union<Called>({ tend: {}, agent: {}, asked: {}, program: { does: words(TOOL_KINDS), gist: text }, code: { calls: list(innerCall), took } })

export const UNNAMED_CALLED: Called = { kind: "program", does: "other", gist: "" }

export type ToolOutcome =
  | { readonly kind: "done" }
  | { readonly kind: "failed"; readonly why: string }
  | { readonly kind: "blocked"; readonly why: string }
  | { readonly kind: "stopped" }

export const toolOutcome = union<ToolOutcome>({ done: {}, failed: { why: text }, blocked: { why: text }, stopped: {} })

export type FileEdit =
  | { readonly kind: "numbered"; readonly path: string; readonly diff: string }
  | { readonly kind: "unnumbered"; readonly path: string; readonly diff: string }

export const fileEdit = union<FileEdit>({ numbered: { path: text, diff: text }, unnumbered: { path: text, diff: text } })

export const fileEdits = list(fileEdit)

export type Edits = { readonly files: readonly FileEdit[]; readonly cut: Cut }

export const edits = struct<Edits>({ files: fileEdits, cut })

export const NO_EDITS: Edits = { files: [], cut: { kind: "whole" } }

export type Ended = { readonly kind: "whole" } | { readonly kind: "stopped" } | { readonly kind: "failed"; readonly why: string }

export const ended = union<Ended>({ whole: {}, stopped: {}, failed: { why: text } })

export type PickedOption = { readonly label: string; readonly consequence: string }

export type PickPage = { readonly kind: "none" } | { readonly kind: "shown"; readonly words: string } | { readonly kind: "unkept"; readonly region: RegionId }

export const pickPage = union<PickPage>({ none: {}, shown: { words: text }, unkept: { region: RegionId } })

export type PickedHow = { readonly kind: "answered"; readonly ask: AskId; readonly context: string; readonly question: string; readonly options: readonly PickedOption[]; readonly picked: readonly string[]; readonly words: string; readonly page: PickPage }

export type HowSaid = { readonly kind: "typed" } | { readonly kind: "pressed"; readonly pressed: Pressed } | PickedHow

const pickedFields = { ask: AskId, context: text, question: text, options: list(struct<PickedOption>({ label: text, consequence: text })), picked: list(text), words: text, page: pickPage }

const howSaidKinds = union<HowSaid>({ typed: {}, pressed: { pressed }, answered: pickedFields })

export const howSaid: Decoder<HowSaid> = kindFilledSince("answered", { words: "" }, howSaidKinds)

export type AnswerPick = { readonly line: string; readonly how: PickedHow }

const answerPick = struct<AnswerPick>({ line: text, how: union<PickedHow>({ answered: pickedFields }) })

export const TYPED: HowSaid = { kind: "typed" }

export const typedWhenUnsaid = <T>(codec: Decoder<T>, kept: (value: Record<string, unknown>) => boolean): Decoder<T> => ({
  decode: (value, where, refuse) => codec.decode(isRecord(value) && kept(value) && !Object.hasOwn(value, "how") ? { ...value, how: TYPED } : value, where, refuse),
})

export type TurnEdge = "opened" | "ended" | "stopped"

export type TranscriptRow =
  | { readonly kind: "turn"; readonly edge: TurnEdge }
  | { readonly kind: "person"; readonly words: string; readonly id: SayId | null; readonly files: readonly FileFacts[]; readonly pointed: readonly string[]; readonly how: HowSaid }
  | { readonly kind: "answer"; readonly picks: readonly AnswerPick[] }
  | { readonly kind: "agent"; readonly words: string; readonly ended: Ended }
  | { readonly kind: "thinking"; readonly words: string; readonly cut: Cut }
  | { readonly kind: "tool"; readonly tool: string; readonly called: Called; readonly input: ToolInput; readonly output: string; readonly outcome: ToolOutcome; readonly cut: Cut; readonly edits: Edits }
  | { readonly kind: "mail"; readonly from: Hand; readonly words: string; readonly about: MailAbout }
  | { readonly kind: "note"; readonly words: string; readonly detail: Json }
  | { readonly kind: "startedOver" }
  | { readonly kind: "wentBack"; readonly before: number }
  | { readonly kind: "switched"; readonly from: RunsOn; readonly to: RunsOn; readonly caveats: readonly string[] }
  | { readonly kind: "compacted"; readonly summary: Summary }

const rowKinds = union<TranscriptRow>({
  turn: { edge: words<TurnEdge>(["opened", "ended", "stopped"]) },
  person: { words: text, id: nullable(SayId), files: list(fileFacts), pointed: list(text), how: howSaid },
  answer: { picks: list(answerPick) },
  agent: { words: text, ended },
  thinking: { words: text, cut },
  tool: { tool: text, called, input: toolInput, output: text, outcome: toolOutcome, cut, edits },
  mail: { from: hand, words: text, about: mailAbout },
  note: { words: text, detail: json },
  startedOver: {},
  wentBack: { before: whole },
  switched: { from: runsOn, to: runsOn, caveats: list(text) },
  compacted: { summary },
})

export const transcriptRow: Decoder<TranscriptRow> = kindFilledSince("person", { pointed: [] }, kindFilledSince("tool", { called: UNNAMED_CALLED }, typedWhenUnsaid(rowKinds, (value) => value.kind === "person")))

export type Cursor = { readonly kind: "before"; readonly row: number } | { readonly kind: "after"; readonly row: number }

export const cursor = union<Cursor>({ before: { row: whole }, after: { row: whole } })

export type Row = { readonly n: number; readonly at: At; readonly row: TranscriptRow }

export const row = struct<Row>({ n: whole, at, row: transcriptRow })

export type TranscriptPage = { readonly rows: readonly Row[]; readonly older: Cursor | null; readonly newer: Cursor | null }

export const transcriptPage = struct<TranscriptPage>({ rows: list(row), older: nullable(cursor), newer: nullable(cursor) })

export type PersonLine = { readonly line: string; readonly answered: string | null; readonly at: At; readonly how: HowSaid }

export const personLine = typedWhenUnsaid(struct<PersonLine>({ line: text, answered: nullable(text), at, how: howSaid }), () => true)

export type TranscriptAt = { readonly tendy: TendyId; readonly at: Cursor | null }

export const transcriptAt = struct<TranscriptAt>({ tendy: TendyId, at: nullable(cursor) })

export type AboveAt = { readonly fork: TendyId; readonly row: number }

export const aboveAt = struct<AboveAt>({ fork: TendyId, row: whole })

export type AboveRead = { readonly tendy: TendyId; readonly at: AboveAt | null }

export const aboveRead = struct<AboveRead>({ tendy: TendyId, at: nullable(aboveAt) })

export type Above =
  | { readonly kind: "none" }
  | { readonly kind: "read"; readonly starter: TendyId; readonly name: string; readonly at: At; readonly rows: readonly Row[]; readonly older: AboveAt | null }
  | { readonly kind: "unreadable"; readonly why: string }

export const above = union<Above>({ none: {}, read: { starter: TendyId, name: text, at, rows: list(row), older: nullable(aboveAt) }, unreadable: { why: text } })

export type WholePart = "words" | "output" | "summary" | "edits"

export const WHOLE_PARTS: readonly WholePart[] = ["words", "output", "summary", "edits"]

export const SEGMENT_BYTES = 64 * 1024

export type WholeAt = { readonly tendy: TendyId; readonly row: number; readonly part: WholePart; readonly from: number }

export const wholeAt = struct<WholeAt>({ tendy: TendyId, row: whole, part: words(WHOLE_PARTS), from: whole })

export type WholeSegment = { readonly text: string; readonly next: number | null }

export const wholeSegment = struct<WholeSegment>({ text: text, next: nullable(whole) })

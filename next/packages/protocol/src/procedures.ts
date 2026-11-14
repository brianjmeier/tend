import { at, dict, empty, flag, json, list, nullable, struct, text, union, whole, words, type At, type Decoder, type Json } from "./decode"
import { answer, doneCodec, hand, refusal, refusalRecord, type Hand, type Refusal } from "./answer"
import { answered, answering, ask } from "./ask"
import { letter, thread, type Letter } from "./comments"
import { filter, boardFilter } from "./filters"
import { decodeEdit, decodeTemplate } from "./garden-board"
import type { BoardEdit, Template } from "./garden-template"
import { codeTendy, gardenSuggestion, garden, newGarden, roleInfo, safetySetting, type NewGarden, type SafetySetting } from "./gardens"
import { ActionId, AskId, CheckId, GardenId, PageId, RegionId, RoleId, SessionId, TemplateId, TendyId, ThreadId } from "./ids"
import { landing } from "./landing"
import { machineLink, machinePress, machineReports, memoryFloor, storageLine } from "./machines"
import { listedSetting, settingChoice } from "./settings"
import { workState } from "./state"
import { pageBody, subject, view, type Subject } from "./view"
import { runLine, runOf, workflowRun, workflowShape } from "./workflows"

export type NoInput = {}

export const noInput: Decoder<NoInput> = empty

export type SessionOf = { readonly session: SessionId }
export const sessionOf = struct<SessionOf>({ session: SessionId })

export type BoardOf = { readonly board: Subject }
export const boardOf = struct<BoardOf>({ board: subject })

export type FilterOf = BoardOf
export const filterOf = boardOf

export type GardenOf = { readonly garden: GardenId }
export const gardenOf = struct<GardenOf>({ garden: GardenId })

export type TendyOf = { readonly tendy: TendyId }
export const tendyOf = struct<TendyOf>({ tendy: TendyId })

export type RoleOf = { readonly role: RoleId }
export const roleOf = struct<RoleOf>({ role: RoleId })

export type CheckOf = { readonly check: CheckId }
export const checkOf = struct<CheckOf>({ check: CheckId })

export type ThreadOf = { readonly thread: ThreadId }
export const threadOf = struct<ThreadOf>({ thread: ThreadId })

export type UndoOf = { readonly ask: AskId }
export const undoOf = struct<UndoOf>({ ask: AskId })

export type HoldingsOf = SessionOf
export const holdingsOf = sessionOf

export type Holdings = { readonly fills: number; readonly files: number }
export const holdings = struct<Holdings>({ fills: whole, files: whole })

export type SessionHosting = {
  readonly displayName: string
  readonly identityRevision: number
  readonly alive: boolean
  readonly role: RoleId
  readonly pinned: string | null
  readonly ladders: readonly string[]
  readonly worktree: boolean
  readonly gated: boolean
}

export const sessionHosting = struct<SessionHosting>({
  displayName: text,
  identityRevision: whole,
  alive: flag,
  role: RoleId,
  pinned: nullable(text),
  ladders: list(text),
  worktree: flag,
  gated: flag,
})

export type CaptureAsk = { readonly ask: string }
export const captureAsk = struct<CaptureAsk>({ ask: text })

export type Shot = { readonly kind: "png"; readonly png: string } | { readonly kind: "refused"; readonly why: string }

export type Capture = { readonly ask: string; readonly shot: Shot }
export const capture = struct<Capture>({ ask: text, shot: union<Shot>({ png: { png: text }, refused: { why: text } }) })

export type TendyStart = { readonly role: RoleId; readonly garden: GardenId; readonly machine: string }
export const tendyStart = struct<TendyStart>({ role: RoleId, garden: GardenId, machine: text })

export type TendyLogKind = "did" | "warning" | "fault"

export type TendyLogLine = { readonly at: At; readonly kind: TendyLogKind; readonly words: string }
export const tendyLogLine = struct<TendyLogLine>({ at, kind: words<TendyLogKind>(["did", "warning", "fault"]), words: text })

export type RoleWords = { readonly tools: readonly string[]; readonly rules: readonly string[] }
export const roleWords = struct<RoleWords>({ tools: list(text), rules: list(text) })

export type TendyPress = { readonly tendy: TendyId; readonly action: ActionId; readonly input: Json }
export const tendyPress = struct<TendyPress>({ tendy: TendyId, action: ActionId, input: json })

export type GardenPress = { readonly garden: GardenId; readonly action: ActionId; readonly input: Json }
export const gardenPress = struct<GardenPress>({ garden: GardenId, action: ActionId, input: json })

export type FileWrite = { readonly session: SessionId; readonly path: string; readonly text: string }
export const fileWrite = struct<FileWrite>({ session: SessionId, path: text, text })

export type Sending = { readonly letter: Letter }
export const sending = struct<Sending>({ letter })

export type ReplyOn = { readonly thread: ThreadId; readonly body: string }
export const replyOn = struct<ReplyOn>({ thread: ThreadId, body: text })

const template: Decoder<Template> = { decode: decodeTemplate }

export type TemplateWriting = { readonly template: Template }
export const templateWriting = struct<TemplateWriting>({ template })

export type GardenStart = { readonly new: NewGarden; readonly safety: SafetySetting; readonly template: TemplateId }
export const gardenStart = struct<GardenStart>({ new: newGarden, safety: safetySetting, template: TemplateId })

export type GardenSafety = { readonly garden: GardenId; readonly safety: SafetySetting; readonly carries: readonly GardenId[] }
export const gardenSafety = struct<GardenSafety>({ garden: GardenId, safety: safetySetting, carries: list(GardenId) })

export type NewGardenOn = { readonly machine: string; readonly new: NewGarden }
export const newGardenOn = struct<NewGardenOn>({ machine: text, new: newGarden })

export type GardenEnding = { readonly garden: GardenId; readonly why: string }
export const gardenEnding = struct<GardenEnding>({ garden: GardenId, why: text })

export type TendySpawn = { readonly role: RoleId; readonly garden: GardenId; readonly brief: string }
export const tendySpawn = struct<TendySpawn>({ role: RoleId, garden: GardenId, brief: text })

export type Spawned = { readonly kind: "spawned"; readonly session: SessionId } | { readonly kind: "refused"; readonly refusal: Refusal }
export const spawned = union<Spawned>({ spawned: { session: SessionId }, refused: { refusal } })

export type Saying = { readonly session: SessionId; readonly words: string }
export const saying = struct<Saying>({ session: SessionId, words: text })

export type ToolOutcome = "done" | "blocked"

export type TranscriptRow =
  | { readonly kind: "person"; readonly words: string }
  | { readonly kind: "agent"; readonly words: string }
  | { readonly kind: "tool"; readonly tool: string; readonly outcome: ToolOutcome }
  | { readonly kind: "mail"; readonly from: Hand; readonly words: string }

export const transcriptRow = union<TranscriptRow>({
  person: { words: text },
  agent: { words: text },
  tool: { tool: text, outcome: words<ToolOutcome>(["done", "blocked"]) },
  mail: { from: hand, words: text },
})

export type RoleTaking = { readonly session: SessionId; readonly role: RoleId }
export const roleTaking = struct<RoleTaking>({ session: SessionId, role: RoleId })

export type ToolCall = { readonly tool: string; readonly input: Json }
export const toolCall = struct<ToolCall>({ tool: text, input: json })

const boardEdit: Decoder<BoardEdit> = { decode: decodeEdit }

export type Proposing = { readonly board: Subject; readonly edit: BoardEdit }
export const proposing = struct<Proposing>({ board: subject, edit: boardEdit })

export type Proposed = { readonly kind: "proposed"; readonly proposal: string } | { readonly kind: "refused"; readonly reasons: readonly string[] }
export const proposed = union<Proposed>({ proposed: { proposal: text }, refused: { reasons: list(text) } })

export type Keeping = { readonly board: Subject; readonly proposal: string }
export const keeping = struct<Keeping>({ board: subject, proposal: text })

export type Kept = { readonly kind: "kept" } | { readonly kind: "refused"; readonly reasons: readonly string[] }
export const kept = union<Kept>({ kept: {}, refused: { reasons: list(text) } })

export type Procedure<I, A> = { readonly input: Decoder<I>; readonly answer: Decoder<A> }

const procedure = <I, A>(input: Decoder<I>, answer: Decoder<A>): Procedure<I, A> => ({ input, answer })

export const PROCEDURES = {
  "settings.list": procedure(noInput, list(listedSetting)),
  "machines.links": procedure(noInput, list(machineLink)),
  "sessions.storage": procedure(noInput, list(storageLine)),
  "memory.configure": procedure(memoryFloor, doneCodec),
  "boards.saveFilter": procedure(boardFilter, doneCodec),
  "boards.filter": procedure(filterOf, nullable(filter)),
  "asks.undo": procedure(undoOf, doneCodec),
  "sessions.holdings": procedure(holdingsOf, holdings),
  "templates.list": procedure(noInput, list(template)),
  "templates.write": procedure(templateWriting, doneCodec),
  "gardens.start": procedure(gardenStart, doneCodec),
  "gardens.list": procedure(noInput, list(garden)),
  "gardens.create": procedure(newGarden, doneCodec),
  "gardens.createOn": procedure(newGardenOn, doneCodec),
  "gardens.end": procedure(gardenEnding, doneCodec),
  "gardens.settings": procedure(gardenOf, list(listedSetting)),
  "settings.write": procedure(settingChoice, doneCodec),
  "gardens.safety": procedure(gardenSafety, doneCodec),
  "gardens.keepOpen": procedure(gardenOf, doneCodec),
  "gardens.press": procedure(gardenPress, answer),
  "gardens.suggestions": procedure(noInput, list(gardenSuggestion)),
  "gardens.accept": procedure(gardenOf, doneCodec),
  "gardens.dismiss": procedure(gardenOf, doneCodec),
  "roles.list": procedure(noInput, list(roleInfo)),
  "roles.words": procedure(roleOf, roleWords),
  "tendies.list": procedure(noInput, list(codeTendy)),
  "tendies.start": procedure(tendyStart, answer),
  "tendies.drawn": procedure(noInput, dict(TendyId, dict(RegionId, view))),
  "tendies.press": procedure(tendyPress, answer),
  "tendies.log": procedure(tendyOf, list(tendyLogLine)),
  "tendies.stop": procedure(tendyOf, answer),
  "home.tendy": procedure(noInput, nullable(SessionId)),
  "machines.press": procedure(machinePress, answer),
  "sessions.state": procedure(sessionOf, workState),
  "sessions.landed": procedure(sessionOf, landing),
  "sessions.hosting": procedure(sessionOf, sessionHosting),
  "sessions.revealed": procedure(sessionOf, nullable(text)),
  "boards.drawn": procedure(boardOf, dict(RegionId, view)),
  "boards.presence": procedure(boardOf, list(hand)),
  "boards.look": procedure(boardOf, doneCodec),
  "boards.captureListen": procedure(boardOf, nullable(captureAsk)),
  "boards.captureAnswer": procedure(capture, doneCodec),
  "boards.pages": procedure(boardOf, dict(PageId, pageBody)),
  "reports.kept": procedure(noInput, list(machineReports)),
  "asks.list": procedure(noInput, list(ask)),
  "asks.answer": procedure(answering, answered),
  "refusals.list": procedure(noInput, list(refusalRecord)),
  "refusals.dismiss": procedure(checkOf, doneCodec),
  "files.write": procedure(fileWrite, doneCodec),
  "runs.list": procedure(noInput, list(runLine)),
  "runs.cancel": procedure(runOf, doneCodec),
  "workflows.run": procedure(workflowRun, answer),
  "workflows.view": procedure(runOf, workflowShape),
  "comments.send": procedure(sending, doneCodec),
  "comments.reply": procedure(replyOn, doneCodec),
  "comments.resolve": procedure(threadOf, doneCodec),
  "comments.threads": procedure(boardOf, list(thread)),
  "sessions.spawn": procedure(tendySpawn, spawned),
  "sessions.say": procedure(saying, answer),
  "sessions.transcript": procedure(sessionOf, list(transcriptRow)),
  "sessions.takeRole": procedure(roleTaking, answer),
  "tools.call": procedure(toolCall, answer),
  "boards.propose": procedure(proposing, proposed),
  "boards.keep": procedure(keeping, kept),
} as const

export type ProcedureName = keyof typeof PROCEDURES

export type InputOf<N extends ProcedureName> = (typeof PROCEDURES)[N] extends { readonly input: Decoder<infer I> } ? I : never

export type AnswerOf<N extends ProcedureName> = (typeof PROCEDURES)[N] extends { readonly answer: Decoder<infer A> } ? A : never

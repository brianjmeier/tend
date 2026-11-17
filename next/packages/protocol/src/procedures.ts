import { at, decodeWith, dict, empty, flag, json, list, nullable, refined, struct, text, union, whole, words, type At, type Decoder, type Json } from "./decode"
import { answer, doneCodec, hand, refusal, refusalRecord, type Answer, type Hand, type Refusal } from "./answer"
import { answered, answering, ask } from "./ask"
import { letter, type Letter } from "./comments"
import { filter, boardFilter } from "./filters"
import { decodeEdit, decodeTemplate } from "./garden-board"
import type { BoardEdit, Template } from "./garden-template"
import { ActionId, AskId, CheckId, PageId, RegionId, RoleId, ThreadId, TendyId } from "./ids"
import { daemonReport } from "./health"
import { landing } from "./landing"
import { machineLink, machinePress, machineReports, memoryFloor, storageLine } from "./machines"
import { listedSetting, secretGiving, settingChoice } from "./settings"
import { workState } from "./state"
import { archivedLine, roleInfo, tendyLine } from "./tendies"
import { pageBody, subject, view, type PageBody, type Subject } from "./view"
import { transcriptAt, transcriptPage } from "./transcript"
import { runLine, runOf, workflowRun, workflowShape } from "./workflows"

export type NoInput = {}

export const noInput: Decoder<NoInput> = empty

export type TendyOf = { readonly tendy: TendyId }
export const tendyOf = struct<TendyOf>({ tendy: TendyId })

export type BoardOf = { readonly board: Subject }
export const boardOf = struct<BoardOf>({ board: subject })

export type RoleOf = { readonly role: RoleId }
export const roleOf = struct<RoleOf>({ role: RoleId })

export type CheckOf = { readonly check: CheckId }
export const checkOf = struct<CheckOf>({ check: CheckId })

export type UndoOf = { readonly ask: AskId }
export const undoOf = struct<UndoOf>({ ask: AskId })

export type PageAsked = { readonly tendy: TendyId; readonly page: PageId }
export const pageAsked = struct<PageAsked>({ tendy: TendyId, page: PageId })

export type PageRead = { readonly revision: number; readonly body: PageBody }
export const pageRead = struct<PageRead>({ revision: whole, body: pageBody })

export type Holdings = { readonly fills: number; readonly files: number }
export const holdings = struct<Holdings>({ fills: whole, files: whole })

export type TendyHosting = {
  readonly displayName: string
  readonly alive: boolean
  readonly role: RoleId
  readonly pinned: string | null
  readonly ladders: readonly string[]
  readonly worktree: boolean
  readonly supervised: boolean
  readonly model: string | null
  readonly effort: string | null
}

export const tendyHosting = struct<TendyHosting>({
  displayName: text,
  alive: flag,
  role: RoleId,
  pinned: nullable(text),
  ladders: list(text),
  worktree: flag,
  supervised: flag,
  model: nullable(text),
  effort: nullable(text),
})

export type Stopping = { readonly kind: "stopped"; readonly stopping: boolean; readonly withdrawn: readonly string[] } | { readonly kind: "refused"; readonly refusal: Refusal }
export const stopping = union<Stopping>({ stopped: { stopping: flag, withdrawn: list(text) }, refused: { refusal } })

export type CaptureAsk = { readonly ask: string }
export const captureAsk = struct<CaptureAsk>({ ask: text })

export type Shot = { readonly kind: "png"; readonly png: string } | { readonly kind: "refused"; readonly why: string }

export type Capture = { readonly ask: string; readonly shot: Shot }
export const capture = struct<Capture>({ ask: text, shot: union<Shot>({ png: { png: text }, refused: { why: text } }) })

export type TendyStart = { readonly role: RoleId; readonly parent: TendyId; readonly name: string | null; readonly brief: string; readonly machine: string }
export const tendyStart = struct<TendyStart>({ role: RoleId, parent: TendyId, name: nullable(text), brief: text, machine: text })

export const startedBy = (answer: Answer): TendyId | null => {
  if (answer.kind !== "done") return null
  const read = decodeWith(TendyId, answer.done.started)
  return read.kind === "decoded" ? read.value : null
}

export type TendyEnding = { readonly tendy: TendyId; readonly why: string }
export const tendyEnding = struct<TendyEnding>({ tendy: TendyId, why: text })

export type Supervising = { readonly tendy: TendyId; readonly supervisors: readonly RoleId[] }
export const supervising = struct<Supervising>({ tendy: TendyId, supervisors: list(RoleId) })

export type Renaming = { readonly tendy: TendyId; readonly name: string }
export const renaming = struct<Renaming>({ tendy: TendyId, name: text })

export type Adopting = { readonly tendy: TendyId; readonly parent: TendyId }
export const adopting = struct<Adopting>({ tendy: TendyId, parent: TendyId })

export type Pinning = { readonly tendy: TendyId; readonly ladder: string }
export const pinning = struct<Pinning>({ tendy: TendyId, ladder: text })

export type RoleWords = { readonly tools: readonly string[]; readonly listens: readonly string[]; readonly supervises: readonly string[] }
export const roleWords = struct<RoleWords>({ tools: list(text), listens: list(text), supervises: list(text) })

export type BoardPress = { readonly board: Subject; readonly action: ActionId; readonly input: Json }
export const boardPress = struct<BoardPress>({ board: subject, action: ActionId, input: json })

export type FileWrite = { readonly tendy: TendyId; readonly path: string; readonly text: string }
export const fileWrite = struct<FileWrite>({ tendy: TendyId, path: text, text })

export const SEND_KEY_CHARS = 128

const sendKey = refined(text, (key) => (key.trim() === "" || key.length > SEND_KEY_CHARS ? `a send's key is the page's own, 1 to ${SEND_KEY_CHARS} characters that are not all blank` : null))

export type Sending = { readonly letter: Letter; readonly key: string }
export const sending = struct<Sending>({ letter, key: sendKey })

export type Resolving = { readonly thread: ThreadId; readonly resolved: boolean }
export const resolving = struct<Resolving>({ thread: ThreadId, resolved: flag })

export type ReplyOn = { readonly thread: ThreadId; readonly body: string }
export const replyOn = struct<ReplyOn>({ thread: ThreadId, body: text })

const template: Decoder<Template> = { decode: decodeTemplate }

export type TemplateWriting = { readonly template: Template }
export const templateWriting = struct<TemplateWriting>({ template })

export type Saying = { readonly tendy: TendyId; readonly words: string }
export const saying = struct<Saying>({ tendy: TendyId, words: text })

export type RoleTaking = { readonly tendy: TendyId; readonly role: RoleId }
export const roleTaking = struct<RoleTaking>({ tendy: TendyId, role: RoleId })

export type ToolCall = { readonly call: string; readonly input: Json }
export const toolCall = struct<ToolCall>({ call: text, input: json })

const boardEdit: Decoder<BoardEdit> = { decode: decodeEdit }

export type Proposing = { readonly board: Subject; readonly edit: BoardEdit }
export const proposing = struct<Proposing>({ board: subject, edit: boardEdit })

export type Proposed = { readonly kind: "proposed"; readonly proposal: string } | { readonly kind: "refused"; readonly reasons: readonly string[] }
export const proposed = union<Proposed>({ proposed: { proposal: text }, refused: { reasons: list(text) } })

export type Dropping = { readonly board: Subject; readonly proposal: string }
export const dropping = struct<Dropping>({ board: subject, proposal: text })

export type BoardChanged = { readonly kind: "changed" } | { readonly kind: "refused"; readonly reasons: readonly string[] }
export const boardChanged = union<BoardChanged>({ changed: {}, refused: { reasons: list(text) } })

export type ProgramCallKind = "command" | "edit" | "read" | "mcp" | "web" | "other"

export type ProgramCall = { readonly tool: string; readonly input: Json; readonly call: ProgramCallKind; readonly subject: string | null; readonly cwd: string }
export const programCall = struct<ProgramCall>({ tool: text, input: json, call: words<ProgramCallKind>(["command", "edit", "read", "mcp", "web", "other"]), subject: nullable(text), cwd: text })

export type GateAnswer = { readonly kind: "allow" } | { readonly kind: "refuse"; readonly reason: string }
export const gateAnswer = union<GateAnswer>({ allow: {}, refuse: { reason: text } })

export type Published = { readonly name: string; readonly value: Json; readonly at: At }
export const published = struct<Published>({ name: text, value: json, at })

export type Procedure<I, A> = { readonly input: Decoder<I>; readonly answer: Decoder<A> }

const procedure = <I, A>(input: Decoder<I>, answer: Decoder<A>): Procedure<I, A> => ({ input, answer })

export const PROCEDURES = {
  "settings.list": procedure(noInput, list(listedSetting)),
  "settings.write": procedure(settingChoice, answer),
  "settings.secret": procedure(secretGiving, answer),
  "machines.links": procedure(noInput, list(machineLink)),
  "machines.press": procedure(machinePress, answer),
  "memory.configure": procedure(memoryFloor, doneCodec),
  "boards.saveFilter": procedure(boardFilter, doneCodec),
  "boards.filter": procedure(boardOf, nullable(filter)),
  "boards.drawn": procedure(boardOf, dict(RegionId, view)),
  "boards.presence": procedure(boardOf, list(hand)),
  "boards.look": procedure(boardOf, doneCodec),
  "boards.captureListen": procedure(boardOf, nullable(captureAsk)),
  "boards.captureAnswer": procedure(capture, doneCodec),
  "boards.page": procedure(pageAsked, pageRead),
  "boards.press": procedure(boardPress, answer),
  "boards.propose": procedure(proposing, proposed),
  "boards.drop": procedure(dropping, boardChanged),
  "boards.discard": procedure(boardOf, boardChanged),
  "boards.lock": procedure(boardOf, boardChanged),
  "templates.list": procedure(noInput, list(template)),
  "templates.write": procedure(templateWriting, answer),
  "roles.list": procedure(noInput, list(roleInfo)),
  "roles.words": procedure(roleOf, roleWords),
  "tendies.list": procedure(noInput, list(tendyLine)),
  "tendies.archived": procedure(noInput, list(archivedLine)),
  "tendies.restore": procedure(tendyOf, answer),
  "tendies.forget": procedure(tendyOf, answer),
  "tendies.start": procedure(tendyStart, answer),
  "tendies.end": procedure(tendyEnding, answer),
  "tendies.say": procedure(saying, answer),
  "tendies.transcript": procedure(transcriptAt, transcriptPage),
  "tendies.takeRole": procedure(roleTaking, answer),
  "tendies.rename": procedure(renaming, answer),
  "tendies.keepName": procedure(tendyOf, answer),
  "tendies.dropName": procedure(tendyOf, answer),
  "tendies.adopt": procedure(adopting, answer),
  "tendies.startOver": procedure(tendyOf, answer),
  "tendies.supervise": procedure(supervising, answer),
  "tendies.pin": procedure(pinning, answer),
  "tendies.unpin": procedure(tendyOf, answer),
  "tendies.stop": procedure(tendyOf, stopping),
  "tendies.resume": procedure(tendyOf, answer),
  "tendies.state": procedure(tendyOf, workState),
  "tendies.landed": procedure(tendyOf, landing),
  "tendies.hosting": procedure(tendyOf, tendyHosting),
  "tendies.revealed": procedure(tendyOf, nullable(text)),
  "tendies.holdings": procedure(tendyOf, holdings),
  "tendies.settings": procedure(tendyOf, list(listedSetting)),
  "tendies.storage": procedure(noInput, list(storageLine)),
  "reports.kept": procedure(noInput, list(machineReports)),
  "asks.list": procedure(noInput, list(ask)),
  "asks.answer": procedure(answering, answered),
  "asks.undo": procedure(undoOf, doneCodec),
  "refusals.list": procedure(noInput, list(refusalRecord)),
  "refusals.dismiss": procedure(checkOf, doneCodec),
  "files.write": procedure(fileWrite, doneCodec),
  "runs.list": procedure(noInput, list(runLine)),
  "runs.cancel": procedure(runOf, doneCodec),
  "workflows.run": procedure(workflowRun, answer),
  "workflows.view": procedure(runOf, workflowShape),
  "comments.send": procedure(sending, doneCodec),
  "comments.reply": procedure(replyOn, doneCodec),
  "comments.resolve": procedure(resolving, doneCodec),
  "tools.call": procedure(toolCall, answer),
  "gate.judge": procedure(programCall, gateAnswer),
  "tools.published": procedure(noInput, list(published)),
  "daemon.report": procedure(noInput, daemonReport),
} as const

export type ProcedureName = keyof typeof PROCEDURES

export type InputOf<N extends ProcedureName> = (typeof PROCEDURES)[N] extends { readonly input: Decoder<infer I> } ? I : never

export type AnswerOf<N extends ProcedureName> = (typeof PROCEDURES)[N] extends { readonly answer: Decoder<infer A> } ? A : never

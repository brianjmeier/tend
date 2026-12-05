import type { AgainAnswer, ArchivedLine, BoardView, DaemonReport, Json, MachineLink, SayId, SourceBinding, TendyId, ThreadId } from "../../../../packages/protocol/src/index"
import type { Ids } from "../../../../packages/world/src/index"
import type { FolderAnswer } from "../../../../packages/view/src/folder-picker"
import type { Act, OpenFields, PressedOn, PressShown } from "../../../../packages/view/src/index"

export type PressAnswer = { readonly kind: "ran" } | { readonly kind: "waits"; readonly waitsFor: string } | { readonly kind: "refused"; readonly words: string }

export type TellAnswer = { readonly kind: "sent"; readonly words: string } | { readonly kind: "waiting"; readonly words: string; readonly waitsFor: string } | { readonly kind: "refused"; readonly why: string }

export type RepositoryAnswer = { readonly kind: "set" } | { readonly kind: "waits"; readonly machine: string } | { readonly kind: "queued"; readonly waitsFor: string } | { readonly kind: "refused"; readonly why: string }

export type SayAnswer = { readonly kind: "sent" } | { readonly kind: "waits"; readonly waitsFor: string } | { readonly kind: "refused"; readonly why: string }

export type CommentAnswer = { readonly kind: "done" } | { readonly kind: "refused"; readonly why: string }

export type LinksAnswer = { readonly kind: "read"; readonly links: readonly MachineLink[] } | { readonly kind: "unread" }

export type ArchiveAnswer = { readonly kind: "read"; readonly lines: readonly ArchivedLine[] } | { readonly kind: "refused"; readonly why: string }

export type ArchivedAnswer = { readonly kind: "done" } | { readonly kind: "refused"; readonly why: string }

export type ReportAnswer = { readonly kind: "read"; readonly report: DaemonReport } | { readonly kind: "refused"; readonly why: string }

export type Answers = {
  readonly pressBoard: PressAnswer
  readonly readFields: OpenFields
  readonly tellBoard: TellAnswer
  readonly setRepository: RepositoryAnswer
  readonly browseFolders: FolderAnswer
  readonly replyComment: CommentAnswer
  readonly resolveComment: CommentAnswer
  readonly deleteComment: CommentAnswer
  readonly clearComments: CommentAnswer
  readonly sayTo: SayAnswer
  readonly readLinks: LinksAnswer
  readonly readReport: ReportAnswer
  readonly giveUpWorktree: ArchivedAnswer
  readonly readArchive: ArchiveAnswer
  readonly restoreTendy: ArchivedAnswer
  readonly forgetTendy: ArchivedAnswer
  readonly readAgain: AgainAnswer
  readonly viewBoard: CommentAnswer
}

type Asks = {
  readonly pressBoard: { readonly on: PressedOn; readonly press: PressShown; readonly input: Json }
  readonly readFields: { readonly on: PressedOn; readonly press: PressShown }
  readonly tellBoard: { readonly on: PressedOn; readonly words: string }
  readonly setRepository: { readonly garden: TendyId; readonly value: string | null }
  readonly browseFolders: { readonly garden: TendyId; readonly at: string | null }
  readonly replyComment: { readonly thread: ThreadId; readonly body: string }
  readonly resolveComment: { readonly thread: ThreadId; readonly resolved: boolean }
  readonly deleteComment: { readonly thread: ThreadId }
  readonly clearComments: { readonly tendy: TendyId }
  readonly sayTo: { readonly tendy: TendyId; readonly words: string; readonly id: SayId }
  readonly readLinks: Record<never, never>
  readonly readReport: { readonly machine: string }
  readonly giveUpWorktree: { readonly machine: string; readonly owner: TendyId }
  readonly readArchive: Record<never, never>
  readonly restoreTendy: { readonly tendy: TendyId }
  readonly forgetTendy: { readonly tendy: TendyId }
  readonly readAgain: { readonly on: PressedOn; readonly source: SourceBinding }
  readonly viewBoard: { readonly garden: TendyId; readonly view: BoardView }
}

export type Question<K extends keyof Answers> = { readonly kind: K } & Asks[K]

export type AnyQuestion = { readonly [K in keyof Answers]: Question<K> }[keyof Answers]

export type Send = (act: Act) => Promise<void> | void

export type Ask = <K extends keyof Answers>(question: Question<K>) => Promise<Answers[K]>

export type Presses = { readonly send: Send; readonly ask: Ask; readonly ids: Ids }

export type Answering = { readonly [K in keyof Answers]: (question: Question<K>) => Promise<Answers[K]> }

export const pressesOf = (send: Send, answering: Answering, ids: Ids): Presses => ({ send, ids, ask: <K extends keyof Answers>(question: Question<K>) => answering[question.kind](question) })

export type { Act } from "../../../../packages/view/src/index"

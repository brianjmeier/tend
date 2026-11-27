import type { Json, TendyId, ThreadId } from "../../../../packages/protocol/src/index"
import type { FolderAnswer } from "../../../../packages/view/src/folder-picker"
import type { Act, OpenFields, PressedOn, PressShown } from "../../../../packages/view/src/index"

export type PressAnswer = { readonly kind: "ran" } | { readonly kind: "waits"; readonly waitsFor: string } | { readonly kind: "refused"; readonly words: string }

export type TellAnswer = { readonly kind: "sent"; readonly words: string } | { readonly kind: "waiting"; readonly words: string; readonly waitsFor: string } | { readonly kind: "refused"; readonly why: string }

export type RepositoryAnswer = { readonly kind: "set" } | { readonly kind: "waits"; readonly machine: string } | { readonly kind: "queued"; readonly waitsFor: string } | { readonly kind: "refused"; readonly why: string }

export type CommentAnswer = { readonly kind: "done" } | { readonly kind: "refused"; readonly why: string }

export type Answers = {
  readonly pressBoard: PressAnswer
  readonly readFields: OpenFields
  readonly tellBoard: TellAnswer
  readonly setRepository: RepositoryAnswer
  readonly browseFolders: FolderAnswer
  readonly replyComment: CommentAnswer
  readonly resolveComment: CommentAnswer
}

type Asks = {
  readonly pressBoard: { readonly on: PressedOn; readonly press: PressShown; readonly input: Json }
  readonly readFields: { readonly on: PressedOn; readonly press: PressShown }
  readonly tellBoard: { readonly on: PressedOn; readonly words: string }
  readonly setRepository: { readonly garden: TendyId; readonly value: string | null }
  readonly browseFolders: { readonly garden: TendyId; readonly at: string | null }
  readonly replyComment: { readonly thread: ThreadId; readonly body: string }
  readonly resolveComment: { readonly thread: ThreadId; readonly resolved: boolean }
}

export type Question<K extends keyof Answers> = { readonly kind: K } & Asks[K]

export type AnyQuestion = { readonly [K in keyof Answers]: Question<K> }[keyof Answers]

export type Send = (act: Act) => Promise<void> | void

export type Ask = <K extends keyof Answers>(question: Question<K>) => Promise<Answers[K]>

export type Presses = { readonly send: Send; readonly ask: Ask }

export type Answering = { readonly [K in keyof Answers]: (question: Question<K>) => Promise<Answers[K]> }

export const pressesOf = (send: Send, answering: Answering): Presses => ({ send, ask: <K extends keyof Answers>(question: Question<K>) => answering[question.kind](question) })

export const unreadWords = (tool: string, why: string): string => `The daemon that hosts this board could not say what ${tool}'s fields take, so this press cannot be filled in: ${why}`

export const failedWhy = (error: unknown): string => (error instanceof Error ? error.message : String(error))
export type { Act } from "../../../../packages/view/src/index"

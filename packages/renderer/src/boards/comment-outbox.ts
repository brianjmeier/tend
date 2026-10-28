import type { BoardComment } from "../../../boards/src/board-comments"
import type { TendBoardCommentsPort } from "../../../protocol/src/client"
import { refusalOf } from "../../../kit/src/intents"
import { SustainedAway } from "../../../protocol/src/ride-out"
import type {
  BoardAnswerDraft,
  BoardCommentDeleteInput,
  BoardCommentNewDraft,
  BoardCommentRewrite,
  BoardCommentReplyInput,
  BoardCommentResolveInput,
  BoardCommentsSendInput,
} from "../../../tend/src/index"

export type OutgoingPhase = { readonly phase: "going" } | { readonly phase: "failed"; readonly error: string }

type Add = { readonly kind: "add"; readonly input: BoardCommentNewDraft; readonly at: string; readonly revision: number }
type Rewrite = { readonly kind: "rewrite"; readonly input: BoardCommentRewrite }
type Answer = { readonly kind: "answer"; readonly input: BoardAnswerDraft }
type Reply = { readonly kind: "reply"; readonly input: BoardCommentReplyInput; readonly known: number; readonly ordinal: number; readonly at: string }
type Send = { readonly kind: "send"; readonly input: BoardCommentsSendInput & { comments: string[] }; readonly at: string }
type Resolve = { readonly kind: "resolve"; readonly input: BoardCommentResolveInput & { resolved: boolean } }
type Delete = { readonly kind: "delete"; readonly input: BoardCommentDeleteInput }

export type OutgoingWork = Add | Rewrite | Answer | Reply | Send | Resolve | Delete
export type Outgoing = OutgoingWork & { readonly key: string; readonly invocationId: string; readonly holder: string; readonly status: OutgoingPhase; readonly isAnswered: boolean }

export type OutgoingMark = OutgoingPhase & { readonly key: string; readonly kind: OutgoingWork["kind"] }

export type FailedMark = OutgoingMark & { readonly phase: "failed" }

export type ShownComments = {
  readonly comments: readonly BoardComment[]
  readonly marks: ReadonlyMap<string, OutgoingMark>
  readonly replyMarks: ReadonlyMap<string, readonly OutgoingMark[]>
  readonly sendFailure?: FailedMark
}

export type OutboxWatcher = {
  readonly changed: () => void
  readonly failed: (error: unknown) => void
}

export type CommentOutbox = {
  add(holder: string, input: Omit<Add["input"], "id">, revision: number, at: string): string
  rewrite(holder: string, input: Rewrite["input"]): string
  answer(holder: string, input: Answer["input"]): Promise<void>
  reply(holder: string, input: Reply["input"], standing: readonly BoardComment[], at: string): string
  send(holder: string, input: Send["input"], at: string): Promise<readonly string[]>
  resolve(holder: string, input: Resolve["input"]): string
  remove(holder: string, input: Delete["input"]): string
  retry(key: string): void
  discard(key: string): void
  reconcile(holder: string, comments: readonly BoardComment[]): void
  shown(holder: string, comments: readonly BoardComment[]): ShownComments
  subscribe(watcher: OutboxWatcher): () => void
}

const sameValues = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((value, index) => value === right[index])

const isLandedIn = (work: Outgoing, comments: readonly BoardComment[]): boolean => {
  const named = (id: string) => comments.find((comment) => comment.id === id)
  if (work.kind === "add") return named(work.input.id) !== undefined
  if (work.kind === "answer") {
    const answer = work.input.answer
    return comments.some((comment) => comment.state === "draft" && comment.answer?.ask === answer.ask && sameValues(comment.answer.values, answer.values))
  }
  if (work.kind === "reply") {
    const replies = named(work.input.comment)?.replies ?? []
    return replies.slice(work.known).filter((reply) => reply.author === "user" && reply.body === work.input.body).length > work.ordinal
  }
  if (work.kind === "rewrite") {
    const comment = named(work.input.comment)
    return comment === undefined || comment.state !== "draft" || comment.body === work.input.body
  }
  if (work.kind === "send") return work.input.comments.every((id) => named(id)?.state !== "draft")
  if (work.kind === "resolve") {
    const comment = named(work.input.comment)
    return comment === undefined || (comment.state === "resolved") === work.input.resolved
  }
  return named(work.input.comment) === undefined
}

const isOvertaken = (work: Outgoing): boolean => work.isAnswered && (work.kind === "rewrite" || work.kind === "resolve")

const markOf = (work: Outgoing): OutgoingMark => ({ ...work.status, key: work.key, kind: work.kind })

const strongerOf = (held: OutgoingMark | undefined, next: OutgoingMark): OutgoingMark =>
  held?.phase === "failed" ? held : next

const NO_MARKS: ReadonlyMap<string, OutgoingMark> = new Map()
const NO_REPLY_MARKS: ReadonlyMap<string, readonly OutgoingMark[]> = new Map()

export const createCommentOutbox = (io: {
  readonly port: TendBoardCommentsPort
  readonly mint: () => string
}): CommentOutbox => {
  let works: readonly Outgoing[] = []
  const latest = new Map<string, readonly BoardComment[]>()
  const watchers = new Set<OutboxWatcher>()
  const changed = (): void => { for (const watcher of watchers) watcher.changed() }
  const find = (key: string): Outgoing | undefined => works.find((work) => work.key === key)
  const replace = (key: string, next: (work: Outgoing) => Outgoing | undefined): void => {
    const standing = find(key)
    if (standing === undefined) return
    const replaced = next(standing)
    works = replaced === undefined ? works.filter((work) => work.key !== key) : works.map((work) => (work.key === key ? replaced : work))
    changed()
  }
  const settleLanded = (key: string): void =>
    replace(key, (work) => {
      const settled: Outgoing = { ...work, isAnswered: true, status: { phase: "going" } }
      const comments = latest.get(work.holder)
      if (comments !== undefined && isLandedIn(settled, comments)) return undefined
      return settled
    })
  const fail = (key: string, error: unknown): void =>
    replace(key, (work) => ({
      ...work,
      invocationId: error instanceof SustainedAway ? work.invocationId : io.mint(),
      status: { phase: "failed", error: refusalOf(error, "refused") },
    }))
  const answerOf = (work: Outgoing): Promise<unknown> => {
    if (work.kind === "add" || work.kind === "rewrite" || work.kind === "answer") return io.port.draft(work.input, work.invocationId)
    if (work.kind === "reply") return io.port.reply(work.input, work.invocationId)
    if (work.kind === "send") return io.port.send(work.input, work.invocationId)
    if (work.kind === "resolve") return io.port.resolve(work.input, work.invocationId)
    return io.port.delete(work.input, work.invocationId)
  }
  const attempt = (work: Outgoing): Promise<void> =>
    answerOf(work).then(
      () => settleLanded(work.key),
      (error: unknown) => fail(work.key, error),
    )
  const own = (running: Promise<void>): void => {
    running.catch((error: unknown) => { for (const watcher of watchers) watcher.failed(error) })
  }
  const start = (holder: string, workUnder: (key: string) => OutgoingWork): Outgoing => {
    const key = io.mint()
    const outgoing: Outgoing = { ...workUnder(key), key, invocationId: key, holder, status: { phase: "going" }, isAnswered: false }
    works = [...works, outgoing]
    changed()
    return outgoing
  }
  const fire = (holder: string, workUnder: (key: string) => OutgoingWork): string => {
    const outgoing = start(holder, workUnder)
    own(attempt(outgoing))
    return outgoing.key
  }
  return {
    add: (holder, input, revision, at) =>
      fire(holder, (key) => ({ kind: "add", input: { ...input, id: `bc-${key}` }, at, revision })),
    rewrite: (holder, input) => fire(holder, () => ({ kind: "rewrite", input })),
    answer: async (holder, input) => {
      const outgoing = start(holder, () => ({ kind: "answer", input }))
      try {
        await io.port.draft(input, outgoing.invocationId)
        settleLanded(outgoing.key)
      } catch (error) {
        replace(outgoing.key, () => undefined)
        throw error
      }
    },
    reply: (holder, input, standing, at) => {
      const known = standing.find((comment) => comment.id === input.comment)?.replies?.length ?? 0
      const ordinal = works.filter((work) => work.holder === holder && work.kind === "reply" && work.known === known &&
        work.input.comment === input.comment && work.input.body === input.body).length
      return fire(holder, () => ({ kind: "reply", input, known, ordinal, at }))
    },
    send: async (holder, input, at) => {
      const outgoing = start(holder, () => ({ kind: "send", input, at }))
      try {
        const answer = await io.port.send(input, outgoing.invocationId)
        if (answer.kept.length > 0) {
          const kept = answer.kept.flatMap((entry) => entry.comments)
          replace(outgoing.key, (work) => (work.kind === "send" ? { ...work, input: { ...work.input, comments: kept } } : work))
          fail(outgoing.key, new Error(answer.kept.map((entry) => entry.detail).join(" ")))
          return answer.sent
        }
        settleLanded(outgoing.key)
        return answer.sent
      } catch (error) {
        fail(outgoing.key, error)
        throw error
      }
    },
    resolve: (holder, input) => fire(holder, () => ({ kind: "resolve", input })),
    remove: (holder, input) => fire(holder, () => ({ kind: "delete", input })),
    retry: (key) => {
      const work = find(key)
      if (work === undefined || work.status.phase !== "failed") return
      replace(key, (held) => ({ ...held, status: { phase: "going" } }))
      own(attempt(work))
    },
    discard: (key) => replace(key, () => undefined),
    reconcile: (holder, comments) => {
      const kept = works.filter((work) => work.holder !== holder || (!isOvertaken(work) && !isLandedIn(work, comments)))
      if (kept.some((work) => work.holder === holder)) latest.set(holder, comments)
      else latest.delete(holder)
      if (kept.length === works.length) return
      works = kept
      changed()
    },
    shown: (holder, standing) => {
      const mine = works.filter((work) => work.holder === holder && !isLandedIn(work, standing))
      if (mine.length === 0) return { comments: standing, marks: NO_MARKS, replyMarks: NO_REPLY_MARKS }
      const marks = new Map<string, OutgoingMark>()
      const replyMarks = new Map<string, OutgoingMark[]>()
      const mark = (id: string, work: Outgoing) => {
        if (!work.isAnswered) marks.set(id, strongerOf(marks.get(id), markOf(work)))
      }
      let comments: BoardComment[] = standing.map((comment) => ({ ...comment }))
      let sendFailure: FailedMark | undefined
      for (const work of mine) {
        if (work.kind === "add") {
          comments.push({ id: work.input.id, target: work.input.target, author: "user", body: work.input.body, state: "draft", revision: work.revision, createdAt: work.at })
          mark(work.input.id, work)
        } else if (work.kind === "rewrite") {
          comments = comments.map((comment) => (comment.id === work.input.comment ? { ...comment, body: work.input.body } : comment))
          mark(work.input.comment, work)
        } else if (work.kind === "answer") {
          const answer = work.input.answer
          const drafted = comments.find((comment) => comment.answer?.ask === answer.ask)
          if (drafted !== undefined) {
            comments = comments.map((comment) => (comment === drafted ? { ...comment, answer: { ask: answer.ask, values: [...answer.values] } } : comment))
            mark(drafted.id, work)
          }
        } else if (work.kind === "reply") {
          comments = comments.map((comment) => (comment.id === work.input.comment ? { ...comment, replies: [...(comment.replies ?? []), { author: "user", body: work.input.body, at: work.at }] } : comment))
          if (!work.isAnswered) replyMarks.set(work.input.comment, [...(replyMarks.get(work.input.comment) ?? []), markOf(work)])
        } else if (work.kind === "send") {
          if (work.status.phase === "failed") sendFailure = { ...work.status, key: work.key, kind: work.kind }
          else comments = comments.flatMap((comment): BoardComment[] => {
            if (!work.input.comments.includes(comment.id) || comment.state !== "draft") return [comment]
            if (comment.answer !== undefined) return []
            return [{ ...comment, state: "sent", to: work.input.to ?? "", sentAt: work.at }]
          })
          for (const id of work.input.comments) mark(id, work)
        } else if (work.kind === "resolve") {
          const flipped = (comment: BoardComment): BoardComment => {
            if (work.input.resolved) return { ...comment, state: "resolved" }
            const { resolvedAt: _at, resolvedBy: _by, ...open } = comment
            return { ...open, state: "sent" }
          }
          comments = comments.map((comment) => (comment.id === work.input.comment && comment.state !== "draft" ? flipped(comment) : comment))
          mark(work.input.comment, work)
        } else {
          if (work.status.phase === "going") comments = comments.filter((comment) => comment.id !== work.input.comment)
          mark(work.input.comment, work)
        }
      }
      return { comments, marks, replyMarks, ...(sendFailure === undefined ? {} : { sendFailure }) }
    },
    subscribe: (watcher) => {
      watchers.add(watcher)
      return () => { watchers.delete(watcher) }
    },
  }
}

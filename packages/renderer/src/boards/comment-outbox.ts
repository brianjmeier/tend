import type { BoardComment, BoardCommentTarget } from "../../../boards/src/board-comments"
import type { TendBoardCommentsPort } from "../../../protocol/src/client"
import type {
  BoardCommentDeleteInput,
  BoardCommentDraftInput,
  BoardCommentReplyInput,
  BoardCommentResolveInput,
  BoardCommentsSendInput,
} from "../../../tend/src/index"

export type OutgoingPhase = { readonly phase: "going" } | { readonly phase: "failed"; readonly error: string }

type Add = { readonly kind: "add"; readonly input: BoardCommentDraftInput & { target: BoardCommentTarget }; readonly known: ReadonlySet<string>; readonly at: string; readonly revision: number }
type Rewrite = { readonly kind: "rewrite"; readonly input: BoardCommentDraftInput & { comment: string } }
type Reply = { readonly kind: "reply"; readonly input: BoardCommentReplyInput; readonly known: number; readonly at: string }
type Send = { readonly kind: "send"; readonly input: BoardCommentsSendInput & { comments: string[] }; readonly at: string }
type Resolve = { readonly kind: "resolve"; readonly input: BoardCommentResolveInput & { resolved: boolean } }
type Delete = { readonly kind: "delete"; readonly input: BoardCommentDeleteInput }

export type OutgoingWork = Add | Rewrite | Reply | Send | Resolve | Delete
export type Outgoing = OutgoingWork & { readonly key: string; readonly holder: string; readonly status: OutgoingPhase; readonly isAnswered: boolean; readonly landed?: string }

export type OutgoingMark = OutgoingPhase & { readonly key: string; readonly kind: OutgoingWork["kind"] }

export type ShownComments = {
  readonly comments: readonly BoardComment[]
  readonly marks: ReadonlyMap<string, OutgoingMark>
  readonly replyMarks: ReadonlyMap<string, readonly OutgoingMark[]>
  readonly sendFailure?: OutgoingMark
}

export type CommentOutbox = {
  add(holder: string, input: Add["input"], standing: readonly BoardComment[], revision: number): string
  rewrite(holder: string, input: Rewrite["input"]): string
  reply(holder: string, input: Reply["input"], standing: readonly BoardComment[]): string
  send(holder: string, input: Send["input"]): Promise<readonly string[]>
  resolve(holder: string, input: Resolve["input"]): string
  remove(holder: string, input: Delete["input"]): string
  retry(key: string): void
  discard(key: string): void
  reconcile(holder: string, comments: readonly BoardComment[]): void
  shown(holder: string, comments: readonly BoardComment[]): ShownComments
  subscribe(listener: () => void): () => void
}

const isLandedIn = (work: Outgoing, comments: readonly BoardComment[]): boolean => {
  const named = (id: string) => comments.find((comment) => comment.id === id)
  if (work.kind === "add") {
    if (work.landed !== undefined) return named(work.landed) !== undefined
    return comments.some((comment) => !work.known.has(comment.id) && comment.target.shape === work.input.target.shape && comment.body === work.input.body)
  }
  if (work.kind === "rewrite") {
    const comment = named(work.input.comment)
    return comment === undefined || comment.state !== "draft" || comment.body === work.input.body
  }
  if (work.kind === "reply") {
    const replies = named(work.input.comment)?.replies ?? []
    return replies.slice(work.known).some((reply) => reply.author === "user" && reply.body === work.input.body)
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

export const createCommentOutbox = (io: {
  readonly port: TendBoardCommentsPort
  readonly mintKey: () => string
  readonly now: () => string
  readonly report: (error: unknown) => void
}): CommentOutbox => {
  let works: readonly Outgoing[] = []
  const latest = new Map<string, readonly BoardComment[]>()
  const listeners = new Set<() => void>()
  const changed = (): void => { for (const listener of listeners) listener() }
  const find = (key: string): Outgoing | undefined => works.find((work) => work.key === key)
  const replace = (key: string, next: (work: Outgoing) => Outgoing | undefined): void => {
    const standing = find(key)
    if (standing === undefined) return
    const replaced = next(standing)
    works = replaced === undefined ? works.filter((work) => work.key !== key) : works.map((work) => (work.key === key ? replaced : work))
    changed()
  }
  const settleLanded = (key: string, landed?: string): void =>
    replace(key, (work) => {
      const settled: Outgoing = { ...work, isAnswered: true, status: { phase: "going" }, ...(landed === undefined ? {} : { landed }) }
      const comments = latest.get(work.holder)
      if (comments !== undefined && isLandedIn(settled, comments)) return undefined
      return settled
    })
  const fail = (key: string, error: unknown): void =>
    replace(key, (work) => ({ ...work, status: { phase: "failed", error: error instanceof Error && error.message.length > 0 ? error.message : "refused" } }))
  const answerOf = (work: Outgoing): Promise<string | undefined> => {
    if (work.kind === "add") return io.port.draft(work.input).then((answer) => answer.comment)
    if (work.kind === "rewrite") return io.port.draft(work.input).then(() => undefined)
    if (work.kind === "reply") return io.port.reply(work.input).then(() => undefined)
    if (work.kind === "send") return io.port.send(work.input).then(() => undefined)
    if (work.kind === "resolve") return io.port.resolve(work.input).then(() => undefined)
    return io.port.delete(work.input).then(() => undefined)
  }
  const attempt = (work: Outgoing): Promise<void> =>
    answerOf(work).then(
      (landed) => settleLanded(work.key, landed),
      (error: unknown) => fail(work.key, error),
    )
  const own = (running: Promise<void>): void => {
    running.catch(io.report)
  }
  const start = (holder: string, work: OutgoingWork): Outgoing => {
    const outgoing: Outgoing = { ...work, key: io.mintKey(), holder, status: { phase: "going" }, isAnswered: false }
    works = [...works, outgoing]
    changed()
    return outgoing
  }
  const fire = (holder: string, work: OutgoingWork): string => {
    const outgoing = start(holder, work)
    own(attempt(outgoing))
    return outgoing.key
  }
  return {
    add: (holder, input, standing, revision) =>
      fire(holder, { kind: "add", input, known: new Set(standing.map((comment) => comment.id)), at: io.now(), revision }),
    rewrite: (holder, input) => fire(holder, { kind: "rewrite", input }),
    reply: (holder, input, standing) =>
      fire(holder, { kind: "reply", input, known: standing.find((comment) => comment.id === input.comment)?.replies?.length ?? 0, at: io.now() }),
    send: async (holder, input) => {
      const outgoing = start(holder, { kind: "send", input, at: io.now() })
      try {
        const answer = await io.port.send(input)
        settleLanded(outgoing.key)
        return answer.sent
      } catch (error) {
        fail(outgoing.key, error)
        throw error
      }
    },
    resolve: (holder, input) => fire(holder, { kind: "resolve", input }),
    remove: (holder, input) => fire(holder, { kind: "delete", input }),
    retry: (key) => {
      const work = find(key)
      if (work === undefined || work.status.phase !== "failed") return
      replace(key, (held) => ({ ...held, status: { phase: "going" } }))
      own(attempt(work))
    },
    discard: (key) => replace(key, () => undefined),
    reconcile: (holder, comments) => {
      latest.set(holder, comments)
      const kept = works.filter((work) => work.holder !== holder || (!isOvertaken(work) && !isLandedIn(work, comments)))
      if (kept.length === works.length) return
      works = kept
      changed()
    },
    shown: (holder, standing) => {
      const mine = works.filter((work) => work.holder === holder && !isLandedIn(work, standing))
      const marks = new Map<string, OutgoingMark>()
      const replyMarks = new Map<string, OutgoingMark[]>()
      const mark = (id: string, work: Outgoing) => {
        if (!work.isAnswered) marks.set(id, strongerOf(marks.get(id), markOf(work)))
      }
      let comments: BoardComment[] = standing.map((comment) => ({ ...comment }))
      let sendFailure: OutgoingMark | undefined
      for (const work of mine) {
        if (work.kind === "add") {
          comments.push({ id: work.key, target: work.input.target, author: "user", body: work.input.body, state: "draft", revision: work.revision, createdAt: work.at })
          mark(work.key, work)
        } else if (work.kind === "rewrite") {
          comments = comments.map((comment) => (comment.id === work.input.comment ? { ...comment, body: work.input.body } : comment))
          mark(work.input.comment, work)
        } else if (work.kind === "reply") {
          comments = comments.map((comment) => (comment.id === work.input.comment ? { ...comment, replies: [...(comment.replies ?? []), { author: "user", body: work.input.body, at: work.at }] } : comment))
          if (!work.isAnswered) replyMarks.set(work.input.comment, [...(replyMarks.get(work.input.comment) ?? []), markOf(work)])
        } else if (work.kind === "send") {
          if (work.status.phase === "failed") sendFailure = markOf(work)
          else comments = comments.map((comment) => (work.input.comments.includes(comment.id) && comment.state === "draft" ? { ...comment, state: "sent", to: work.input.to, sentAt: work.at } : comment))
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
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

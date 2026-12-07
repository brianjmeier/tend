import { useContext, useState, type ReactNode } from "react"

import { onWords, type Hand, type Thread, type ThreadId } from "../../../../packages/protocol/src/index"
import { isAboutKept, isWaiting, procedureWords, waitsWords } from "../../../../packages/view/src/waiting"
import { cx, Icon } from "../kit/icons"
import { Loader } from "../kit/loader"
import { FIELD_LINE_FOCUS, iconButtonClass, pressClass, Press } from "../kit/primitives"
import { Tip } from "../kit/tip"
import { usePresses } from "../descriptions/presses"
import { Markdown } from "../transcript/markdown"
import { instantWords } from "../transcript/turn-time"
import { BoxedContext, TitledContext, useCommenting, useFramed, type Commenting } from "./context"
import { BoardCommentsContext } from "./context"
import { isCommit } from "./composer"

type Attempt = { readonly kind: "reply"; readonly body: string } | { readonly kind: "resolve"; readonly resolved: boolean } | { readonly kind: "delete" }

type Trying = { readonly kind: "idle" } | { readonly kind: "going"; readonly attempt: Attempt } | { readonly kind: "refused"; readonly attempt: Attempt; readonly why: string }

const IDLE: Trying = { kind: "idle" }

type Tried = { readonly trying: Trying; readonly run: (attempt: Attempt) => void; readonly retry: () => void; readonly going: boolean }

const useAttempt = (thread: ThreadId, done: () => void): Tried => {
  const { ask } = usePresses()
  const [trying, setTrying] = useState<Trying>(IDLE)
  const askedFor = (attempt: Attempt) => {
    if (attempt.kind === "reply") return ask({ kind: "replyComment", thread, body: attempt.body })
    if (attempt.kind === "resolve") return ask({ kind: "resolveComment", thread, resolved: attempt.resolved })
    return ask({ kind: "deleteComment", thread })
  }
  const run = (attempt: Attempt): void => {
    setTrying({ kind: "going", attempt })
    const answer = askedFor(attempt)
    void answer.then((answered) => {
      if (answered.kind === "refused") return setTrying({ kind: "refused", attempt, why: answered.why })
      setTrying(IDLE)
      done()
    })
  }
  const retry = (): void => {
    if (trying.kind === "refused") run(trying.attempt)
  }
  return { trying, run, retry, going: trying.kind === "going" }
}

export const timeOf = (commenting: Commenting, at: string): string => instantWords(Date.parse(at), commenting.now, commenting.viewer)

export const whoSaid = (commenting: Commenting, hand: Hand): string => (hand.kind === "person" ? "You" : commenting.whoOf(hand))

function Said({ hand, at, body }: { readonly hand: Hand; readonly at: string; readonly body: string }) {
  const commenting = useCommenting()
  const who = whoSaid(commenting, hand)
  return (
    <div data-said-by={who} className="flex flex-col gap-0.5">
      <div className="flex items-baseline gap-2 text-meta">
        <span className="font-medium text-ink">{who}</span>
        <span className="text-muted">{timeOf(commenting, at)}</span>
      </div>
      {hand.kind === "tendy" ? (
        <div data-said-words="" className="[&>div]:text-ui [&_p]:my-0 [&_p+p]:mt-1.5">
          <Markdown text={body} drawnIn="row" />
        </div>
      ) : (
        <p data-said-words="" className="m-0 whitespace-pre-wrap text-ui text-ink [overflow-wrap:anywhere]">
          {body}
        </p>
      )}
    </div>
  )
}

function Refused({ tried }: { readonly tried: Tried }) {
  const { trying } = tried
  if (trying.kind !== "refused") return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span role="alert" className="min-w-0 text-meta text-red">
        {trying.why}
      </span>
      <Press kind="quiet" icon="retry" onClick={tried.retry}>
        Try again
      </Press>
    </div>
  )
}

function ThreadWaits({ thread }: { readonly thread: Thread }) {
  const commenting = useCommenting()
  const to = commenting.whoOf({ kind: "tendy", tendy: thread.tendy })
  const calls = commenting.waiting.filter((call) => isWaiting(call) && (call.procedure === "comments.reply" || call.procedure === "comments.resolve" || call.procedure === "comments.delete") && isAboutKept(call, "thread", thread.id))
  return calls.map((call) => (
    <p key={call.id} role="status" className="m-0 flex items-center gap-[6px] text-meta text-muted">
      <span className="text-faint">
        <Icon name="clock" size={14} />
      </span>
      {waitsWords(procedureWords(call.procedure, to), call.machine)}.
    </p>
  ))
}

const DELETE_WORDS = "Delete this comment"

function Going({ going, icon, children, onClick }: { readonly going: boolean; readonly icon: "send" | "check" | "undo"; readonly children: ReactNode; readonly onClick: () => void }) {
  return (
    <button type="button" aria-busy={going || undefined} disabled={going} className={pressClass("quiet")} onClick={onClick}>
      {going ? <Loader /> : <Icon name={icon} size={14} />}
      {children}
    </button>
  )
}

export const onLine = (thread: Thread): string => {
  if (thread.about.kind === "page" || thread.about.on.kind !== "page") return `On ${onWords(thread.about.on)}`
  return thread.about.kind === "part" ? `On ${thread.about.name}` : "On the card as a whole"
}

export function ThreadShown(shown: { readonly thread: Thread; readonly named: string | null; readonly headed: boolean; readonly changed: string | null }) {
  const board = useContext(BoardCommentsContext)
  const boxed = useContext(BoxedContext)
  const titled = useContext(TitledContext)
  if (boxed && board?.inPanel === shown.thread.id) return null
  return <ThreadWhole {...shown} headed={shown.headed && titled !== shown.thread.id} />
}

function ThreadWhole({ thread, named, headed, changed }: { readonly thread: Thread; readonly named: string | null; readonly headed: boolean; readonly changed: string | null }) {
  const commenting = useCommenting()
  const unsent = `reply:${thread.id}`
  const [reply, setReply] = useState(() => commenting.drafting.book.unsent.get(unsent)?.words ?? "")
  const typed = (words: string): void => {
    setReply(words)
    commenting.drafting.keepUnsent(unsent, { tendy: thread.tendy, about: thread.about, words })
  }
  const replying = useAttempt(thread.id, () => typed(""))
  const resolving = useAttempt(thread.id, () => {})
  const deleting = useAttempt(thread.id, () => {})
  const remove = (
    <Tip text={DELETE_WORDS}>
      <button type="button" aria-label={DELETE_WORDS} aria-busy={deleting.going || undefined} disabled={deleting.going} className={iconButtonClass(false, "size-6 touch:size-11")} onClick={() => deleting.run({ kind: "delete" })}>
        {deleting.going ? <Loader /> : <Icon name="trash" size={14} />}
      </button>
    </Tip>
  )
  const frame = useFramed("rounded-card border border-line bg-card px-3 py-2")
  const sendReply = (): void => {
    if (reply.trim() === "") return
    replying.run({ kind: "reply", body: reply })
  }
  return (
    <article data-thread={thread.id} aria-label={named ?? onLine(thread)} className={`flex flex-col gap-3 ${frame}`}>
      {headed ? <p className="m-0 text-meta text-muted">{named ?? onLine(thread)}</p> : null}
      {changed === null ? null : <p className="m-0 text-meta text-amber">{changed}</p>}
      <Said hand={thread.from} at={thread.at} body={thread.body} />
      {thread.replies.map((one, index) => (
        <Said key={index} hand={one.from} at={one.at} body={one.body} />
      ))}
      {thread.resolved === null ? (
        <>
          <textarea
            aria-label="Reply"
            placeholder="Reply…"
            rows={1}
            value={reply}
            className={cx("max-h-40 w-full resize-none rounded-press border border-input-line bg-paper px-2 py-1 text-ui text-ink field-sizing-content touch:min-h-11 touch:text-touch", FIELD_LINE_FOCUS)}
            onChange={(event) => typed(event.target.value)}
            onKeyDown={(event) => {
              if (!isCommit(event)) return
              event.preventDefault()
              sendReply()
            }}
          />
          <div className="flex flex-wrap items-center gap-1">
            <Going going={replying.going} icon="send" onClick={sendReply}>
              Reply
            </Going>
            <Going going={resolving.going} icon="check" onClick={() => resolving.run({ kind: "resolve", resolved: true })}>
              Resolve
            </Going>
            <span className="flex-1" />
            {remove}
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-full text-meta text-muted">{`Resolved by ${commenting.whoOf(thread.resolved.by)} at ${timeOf(commenting, thread.resolved.at)}`}</span>
          <Going going={resolving.going} icon="undo" onClick={() => resolving.run({ kind: "resolve", resolved: false })}>
            Reopen
          </Going>
          <span className="flex-1" />
          {remove}
        </div>
      )}
      <ThreadWaits thread={thread} />
      <Refused tried={replying} />
      <Refused tried={resolving} />
      <Refused tried={deleting} />
    </article>
  )
}

export function ResolvedRow({ thread, line }: { readonly thread: Thread; readonly line: string }) {
  const commenting = useCommenting()
  const reopening = useAttempt(thread.id, () => {})
  const resolved = thread.resolved
  return (
    <div data-resolved-thread={thread.id} className="flex flex-col gap-1 border-t border-line py-2 first:border-t-0">
      <p className="m-0 text-meta text-muted [overflow-wrap:anywhere]">{line}</p>
      <p className="m-0 whitespace-pre-wrap text-ui text-ink">{thread.body}</p>
      <div className="flex flex-wrap items-center gap-2">
        {resolved === null ? null : (
          <span className="text-meta text-muted">
            Resolved by {commenting.whoOf(resolved.by)} at {timeOf(commenting, resolved.at)}
          </span>
        )}
        <span className="flex-1" />
        <Going going={reopening.going} icon="undo" onClick={() => reopening.run({ kind: "resolve", resolved: false })}>
          Reopen
        </Going>
      </div>
      <ThreadWaits thread={thread} />
      <Refused tried={reopening} />
    </div>
  )
}

export function ResolvedFold({ threads, lineOf }: { readonly threads: readonly Thread[]; readonly lineOf: (thread: Thread) => string }) {
  const [open, setOpen] = useState(false)
  if (threads.length === 0) return null
  return (
    <div data-resolved-fold="" className="flex-none">
      <button type="button" aria-expanded={open} className={cx(pressClass("ghost"), "-ml-2")} onClick={() => setOpen(!open)}>
        <Icon name={open ? "chevron_d" : "chevron_r"} size={14} />
        Resolved
        <span className="font-mono text-fact text-faint">{threads.length}</span>
      </button>
      {open ? (
        <div className="mb-2 rounded-card border border-line bg-paper px-3">
          {threads.map((thread) => (
            <ResolvedRow key={thread.id} thread={thread} line={lineOf(thread)} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

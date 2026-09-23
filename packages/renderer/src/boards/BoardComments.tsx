import { useEffect, useRef, useState } from "react"
import { Press, IconButton, FOCUS_RING } from "../../../kit/src/primitives"
import { Icon } from "../../../kit/src/icons"
import type { HtmlElementTarget } from "./HtmlShape"

export type CommentTarget = { shape: string; kind: string; revision: number; at?: { x: number; y: number }; element?: HtmlElementTarget }
export type BoardComment = { id: string; target: CommentTarget; body: string }
export function commentMessage(board: string, comments: readonly BoardComment[]): string {
  return `Board comments for ${JSON.stringify(board)}\n\n${comments.map((comment, index) =>
    `${index + 1}. Shape ${JSON.stringify(comment.target.shape)} (${comment.target.kind}), board revision ${comment.target.revision}${comment.target.element ? `\nElement: ${comment.target.element.selector}\nText: ${JSON.stringify(comment.target.element.text)}` : ""}\n${comment.body}`
  ).join("\n\n")}`
}

function readDrafts(key: string): BoardComment[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]")
    if (!Array.isArray(value)) return []
    return value.filter((c): c is BoardComment => typeof c?.id === "string" && typeof c?.body === "string" &&
      typeof c?.target?.shape === "string" && typeof c?.target?.kind === "string" && Number.isFinite(c?.target?.revision) &&
      (c.target.element === undefined || (typeof c.target.element?.selector === "string" && typeof c.target.element?.text === "string")))
  } catch { return [] }
}

export function BoardComments({ storageKey, board, open, target, onTarget, recipients, owner, send, onClose, shapes, onDrafts, position }: {
  open: boolean; storageKey: string; board: string; target: CommentTarget | undefined; onTarget: (target: CommentTarget | undefined) => void
  recipients: readonly { id: string; displayName: string }[]; owner?: string
  position?: { left: number; top: number }
  shapes?: readonly CommentTarget[]; onDrafts?: (comments: BoardComment[]) => void
  send: (id: string, body: string) => Promise<void>; onClose: () => void
}) {
  const [comments, setComments] = useState(() => readDrafts(storageKey))
  const [body, setBody] = useState("")
  const editor = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (open && target) editor.current?.focus() }, [open, target])
  const [recipient, setRecipient] = useState(owner ?? "")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string>()
  const [status, setStatus] = useState("")
  const busy = useRef(false)
  useEffect(() => {
    try { window.localStorage.setItem(storageKey, JSON.stringify(comments)) }
    catch { setError("Comments could not be saved on this device. Keep this board open until you send them.") }
  }, [comments, storageKey])
  useEffect(() => { onDrafts?.(comments) }, [comments, onDrafts])
  const submit = async () => {
    if (busy.current || !recipient || !comments.length || body.trim()) return
    const message = commentMessage(board, comments)
    if (new TextEncoder().encode(message).byteLength > 16384) { setError("These comments exceed the message limit. Shorten or remove comments before sending."); return }
    busy.current = true; setSending(true); setError(undefined); setStatus("")
    try {
      await send(recipient, message)
      // A board can close while mail commits. Clear the delivered ids in
      // storage too, so reopening it cannot offer the same batch again.
      const delivered = new Set(comments.map((comment) => comment.id))
      const remaining = readDrafts(storageKey).filter((comment) => !delivered.has(comment.id))
      try { window.localStorage.setItem(storageKey, JSON.stringify(remaining)) }
      catch { setError("Comments were sent, but their local drafts could not be cleared.") }
      setComments(remaining)
      setStatus("Comments sent")
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Comments could not be sent. Your drafts are kept.") }
    finally { busy.current = false; setSending(false) }
  }
  const addComment = () => {
    if (!target || !body.trim() || sending) return
    setComments((held) => [...held, { id: `comment-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`, target, body: body.trim() }])
    setBody("")
    onTarget(undefined)
    setStatus("")
  }
  const targetLabel = (value: CommentTarget) => value.element?.text || value.shape
  const selectClass = `h-8 w-full cursor-pointer appearance-none rounded-press border border-solid border-line-strong bg-surface py-1 pl-2 pr-7 font-sans text-ui text-ink ${FOCUS_RING}`
  return <aside hidden={!open} aria-label="Board comments" className={`${open ? "block" : "hidden"} pointer-events-none absolute inset-0 z-[7] text-ink`}
    onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") { if (target) onTarget(undefined); else onClose() } }}
    onPointerDown={(event) => event.stopPropagation()}>
    {target ? <section aria-label="New comment" style={position ?? { left: 14, top: 96 }}
      className="pointer-events-auto absolute flex w-[304px] max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-pane bg-surface shadow-pop">
      <div className="flex items-center gap-2 px-3 pt-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-wash font-mono text-fact text-accent-text">{comments.length + 1}</span>
        <span title={target.element?.selector ?? target.shape} className="min-w-0 flex-1 truncate text-meta text-muted">{targetLabel(target)}</span>
        <IconButton name="x" label="Cancel comment" size={14} box={24} onClick={() => onTarget(undefined)} />
      </div>
      <textarea ref={editor} aria-label="Comment" placeholder="Leave a comment…" value={body}
        onChange={(event) => setBody(event.target.value)} disabled={sending} maxLength={8000} rows={3}
        className={`m-0 box-border block min-h-[88px] w-full resize-none border-0 bg-transparent px-3 py-3 font-sans text-ui leading-relaxed text-ink outline-none placeholder:text-muted ${FOCUS_RING}`}
        onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); addComment() } }} />
      <div className="flex items-center justify-between gap-3 border-x-0 border-b-0 border-t border-solid border-line px-3 py-2">
        <span className="text-fact text-muted">Draft · not sent</span>
        <Press size="sm" kind="ghost" icon="plus" disabled={!body.trim() || sending} onClick={addComment}>Add comment</Press>
      </div>
    </section> : null}

    {target && comments.length > 0 ? <div className="pointer-events-auto absolute bottom-[64px] right-3 rounded-card bg-surface shadow-pop">
      <Press kind="ghost" size="sm" onClick={() => onTarget(undefined)}>{comments.length} draft{comments.length === 1 ? "" : "s"} · Review</Press>
    </div> : null}
    <section aria-label="Comment batch" className={`${target ? "hidden" : "flex"} pointer-events-auto absolute bottom-[64px] right-3 max-h-[calc(100%-150px)] w-[304px] max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-pane bg-surface shadow-pop`}>
      <div className="flex shrink-0 items-center gap-2 px-3 py-2">
        <span className="flex-1 text-ui font-medium">Comments</span>
        {comments.length ? <span className="rounded-chip bg-hover px-1.5 py-0.5 font-mono text-fact text-muted">{comments.length} draft{comments.length === 1 ? "" : "s"}</span> : null}
        <IconButton name="x" label="Close comments" size={14} box={24} onClick={onClose} />
      </div>
      <div className="min-h-0 overflow-y-auto px-3">
        {comments.length === 0 ? <p className="m-0 pb-3 pt-1 text-ui leading-relaxed text-muted">Click a shape or an HTML element<br />to leave a comment.</p> : null}
        <ol className="m-0 flex list-none flex-col gap-3 p-0 pb-3">{comments.map((comment, index) => <li key={comment.id} className="group flex items-start gap-2">
          <button type="button" aria-label={`Comment ${index + 1} on ${comment.target.shape}`} onClick={() => onTarget(comment.target)}
            className={`mt-0.5 flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-accent-wash p-0 font-mono text-fact text-accent-text hover:bg-selected ${FOCUS_RING}`}>{index + 1}</button>
          <div className="min-w-0 flex-1">
            <p title={comment.target.element?.selector} className="m-0 truncate text-fact text-muted">{targetLabel(comment.target)}</p>
            <p className="m-0 mt-1 whitespace-pre-wrap break-words text-ui leading-relaxed">{comment.body}</p>
          </div>
          <IconButton name="x" label={`Remove comment ${index + 1}`} size={12} box={24} tone="faint" disabled={sending}
            onClick={() => setComments((held) => held.filter((entry) => entry.id !== comment.id))} />
        </li>)}</ol>
        {shapes ? <details className="pb-3 text-meta text-muted">
          <summary className={`cursor-pointer rounded-chip ${FOCUS_RING}`}>Choose a shape</summary>
          <div className="relative mt-2">
            <select aria-label="Comment on shape" value={target?.shape ?? ""} onChange={(event) => onTarget(shapes.find((shape) => shape.shape === event.target.value))} className={selectClass}>
              <option value="">Pick a shape</option>{shapes.map((shape) => <option key={shape.shape} value={shape.shape}>{shape.shape} · {shape.kind}</option>)}
            </select><Icon name="chevron_d" size={12} className="pointer-events-none absolute right-2 top-2.5" />
          </div>
        </details> : null}
      </div>
      <div className="flex shrink-0 flex-col gap-2 border-x-0 border-b-0 border-t border-solid border-line p-3">
        {owner ? <span className="flex items-center gap-1.5 text-meta text-muted"><Icon name="send" size={12} />To {recipients.find((entry) => entry.id === owner)?.displayName ?? owner}</span> : <div className="relative">
          <select aria-label="Comment recipient" value={recipient} disabled={sending} onChange={(event) => setRecipient(event.target.value)} className={selectClass}>
            <option value="">Choose an agent</option>{recipients.map((entry) => <option key={entry.id} value={entry.id}>{entry.displayName}</option>)}
          </select><Icon name="chevron_d" size={12} className="pointer-events-none absolute right-2 top-2.5 text-muted" />
        </div>}
        <Press kind="primary" size="sm" icon="send" busy={sending} label={`Send comments (${comments.length})`}
          disabled={sending || !recipient || !comments.length || !!body.trim()} onClick={() => void submit()} className="self-end justify-center">
          {sending ? "Sending…" : "Send comments"}
        </Press>
        <p className="m-0 text-fact text-muted">{body.trim() ? "Add your comment to the batch first." : "All comments sent together."}</p>
        {error ? <p role="alert" className="m-0 text-meta text-red">{error}</p> : null}
        {status ? <p role="status" className="m-0 flex items-center gap-1.5 text-meta text-green"><Icon name="check" size={12} />{status}</p> : null}
      </div>
    </section>
  </aside>
}

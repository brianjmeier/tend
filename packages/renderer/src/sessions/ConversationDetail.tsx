import { useEffect, useRef, useState } from "react"
import { Press } from "../../../kit/src/primitives"
import { useOverlayFocus } from "../../../kit/src/use-dismiss"
import type { ConversationContentRef } from "../../../protocol/src/conversation-pages"
import type { ChatController } from "../chat/chat-session"

/** A single bounded segment is mounted at a time. Arbitrarily large original
 * JSON remains reachable without assembling it in the renderer. */
export function ConversationDetail({ controller, content, onClose }: { controller: ChatController; content: ConversationContentRef; onClose: () => void }) {
  const [offset, setOffset] = useState(0)
  const [previous, setPrevious] = useState<number[]>([])
  const [page, setPage] = useState<Awaited<ReturnType<ChatController["readContent"]>> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const trap = useOverlayFocus(root, { into: "button" })
  useEffect(() => {
    const abort = new AbortController()
    let active = true; setPage(null); setError(null)
    void controller.readContent(content, offset, abort.signal).then(answer => { if (active) setPage(answer) }, failure => { if (active) setError(failure instanceof Error ? failure.message : "Content could not be read") })
    return () => { active = false; abort.abort() }
  }, [controller, content.id, offset])
  return <div ref={root} tabIndex={-1} className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-scrim p-4" role="dialog" aria-modal="true" aria-label="Full conversation content" onKeyDown={event => {
    if (event.key === "Escape") { event.stopPropagation(); onClose(); return }
    trap(event)
  }}>
    <div className="flex max-h-[90vh] w-full max-w-[900px] flex-col rounded-palette border border-line bg-paper p-4 shadow-pop">
      <div className="mb-3 flex items-center justify-between gap-3"><strong>Full content</strong><Press size="comfortable" kind="quiet" onClick={onClose}>Close</Press></div>
      {error ? <p role="alert">{error}</p> : page ? <pre tabIndex={0} className="min-h-0 overflow-auto whitespace-pre-wrap break-words font-mono text-fact">{page.text}</pre> : <p role="status">Loading content…</p>}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-meta">
        <Press size="comfortable" kind="quiet" disabled={!previous.length || !page} onClick={() => { setOffset(previous.at(-1)!); setPrevious(previous.slice(0, -1)) }}>Previous segment</Press>
        <Press size="comfortable" kind="quiet" disabled={offset === 0 || !page} onClick={() => { setPrevious([]); setOffset(0) }}>First segment</Press>
        <span>{offset.toLocaleString()}–{page?.nextOffset ?? (page ? content.byteLength : offset)} of {content.byteLength.toLocaleString()} bytes</span>
        <Press size="comfortable" kind="quiet" disabled={!page || page.nextOffset === null} onClick={() => { if (page?.nextOffset !== null && page?.nextOffset !== undefined) { setPrevious([...previous.slice(-8191), offset]); setOffset(page.nextOffset) } }}>Next segment</Press>
      </div>
    </div>
  </div>
}

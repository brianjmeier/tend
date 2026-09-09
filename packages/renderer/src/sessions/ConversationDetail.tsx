import { useEffect, useRef, useState } from "react"
import type { ConversationContentRef } from "../../../protocol/src/conversation-pages"
import type { ChatController } from "../chat/chat-session"

/** A single bounded segment is mounted at a time. Arbitrarily large original
 * JSON remains reachable without assembling it in the renderer. */
export function ConversationDetail({ controller, content, onClose }: { controller: ChatController; content: ConversationContentRef; onClose: () => void }) {
  const [offset, setOffset] = useState(0)
  const [previous, setPrevious] = useState<number[]>([])
  const [page, setPage] = useState<Awaited<ReturnType<ChatController["readContent"]>> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => { const focused = document.activeElement; close.current?.focus(); return () => { if (focused instanceof HTMLElement) focused.focus() } }, [])
  useEffect(() => {
    const abort = new AbortController()
    let active = true; setPage(null); setError(null)
    void controller.readContent(content, offset, abort.signal).then(answer => { if (active) setPage(answer) }, failure => { if (active) setError(failure instanceof Error ? failure.message : "Content could not be read") })
    return () => { active = false; abort.abort() }
  }, [controller, content.id, offset])
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Full conversation content" onKeyDown={event => {
    if (event.key === "Escape") { event.stopPropagation(); onClose(); return }
    if (event.key !== "Tab") return
    const controls = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), [tabindex='0']")]
    const first = controls[0]; const last = controls.at(-1)
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
  }}>
    <div className="flex max-h-[90vh] w-full max-w-[900px] flex-col rounded-xl border border-line bg-paper p-4 shadow-xl">
      <div className="mb-3 flex items-center justify-between gap-3"><strong>Full content</strong><button ref={close} type="button" onClick={onClose}>Close</button></div>
      {error ? <p role="alert">{error}</p> : page ? <pre tabIndex={0} className="min-h-0 overflow-auto whitespace-pre-wrap break-words font-mono text-fact">{page.text}</pre> : <p role="status">Loading content…</p>}
      <div className="mt-3 flex items-center justify-between gap-3 text-meta">
        <button type="button" disabled={!previous.length || !page} onClick={() => { setOffset(previous.at(-1)!); setPrevious(previous.slice(0, -1)) }}>Previous segment</button>
        <button type="button" disabled={offset === 0 || !page} onClick={() => { setPrevious([]); setOffset(0) }}>First segment</button>
        <span>{offset.toLocaleString()}–{page?.nextOffset ?? (page ? content.byteLength : offset)} of {content.byteLength.toLocaleString()} bytes</span>
        <button type="button" disabled={!page || page.nextOffset === null} onClick={() => { if (page?.nextOffset !== null && page?.nextOffset !== undefined) { setPrevious([...previous.slice(-8191), offset]); setOffset(page.nextOffset) } }}>Next segment</button>
      </div>
    </div>
  </div>
}

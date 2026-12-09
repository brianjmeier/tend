import { useContext, useEffect, useRef, useState, type RefObject } from "react"
import { createPortal } from "react-dom"

import { Icon } from "../kit/icons"
import { Kbd, pressClass } from "../kit/primitives"
import { ownsLetters } from "../shell/keys"
import { NoteForm, NotesContext } from "./diff"

type Picked = { readonly quote: string; readonly left: number; readonly top: number; readonly bottom: number }

export const QUOTE_KEY = "M"

const pickedIn = (log: HTMLElement): Picked | null => {
  const selection = log.ownerDocument.getSelection()
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return null
  if (!log.contains(selection.anchorNode) || !log.contains(selection.focusNode)) return null
  const quote = selection.toString().trim()
  if (quote === "") return null
  const box = selection.getRangeAt(0).getBoundingClientRect()
  return { quote, left: box.right, top: box.top, bottom: box.bottom }
}

export function Quoting({ log }: { readonly log: RefObject<HTMLElement | null> }) {
  const notes = useContext(NotesContext)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [noting, setNoting] = useState<Picked | null>(null)
  const held = useRef({ picked, noting })
  held.current = { picked, noting }
  useEffect(() => {
    const element = log.current
    if (element === null || notes === null) return
    const doc = element.ownerDocument
    const read = (): void => setPicked(pickedIn(element))
    const keyed = (event: KeyboardEvent): void => {
      const now = held.current
      if (now.picked === null || now.noting !== null || event.defaultPrevented || event.key.toLowerCase() !== QUOTE_KEY.toLowerCase()) return
      if (event.metaKey || event.ctrlKey || event.altKey || ownsLetters(event.target)) return
      event.preventDefault()
      setNoting(now.picked)
    }
    doc.addEventListener("selectionchange", read)
    element.addEventListener("scroll", read)
    doc.addEventListener("keydown", keyed)
    return () => {
      doc.removeEventListener("selectionchange", read)
      element.removeEventListener("scroll", read)
      doc.removeEventListener("keydown", keyed)
    }
  }, [log, notes])
  const element = log.current
  if (notes === null || element === null) return null
  const done = (): void => {
    setNoting(null)
    element.focus({ preventScroll: true })
  }
  if (noting !== null)
    return createPortal(
      <div className="fixed z-[var(--z-menu)] w-[min(360px,90vw)] [&>form]:m-0 [&>form]:shadow-pop" style={{ left: Math.max(noting.left - 360, 8), top: noting.bottom + 6 }} data-quote-note="">
        <NoteForm
          empty="quotes"
          onCancel={done}
          onCollect={(note) => {
            const taken = notes.collect({ on: { kind: "chat" }, quote: noting.quote, note })
            if (!taken) return false
            element.ownerDocument.getSelection()?.removeAllRanges()
            done()
            return true
          }}
        />
      </div>,
      element.ownerDocument.body,
    )
  if (picked === null) return null
  return createPortal(
    <button
      type="button"
      aria-label="Comment on the selection"
      aria-keyshortcuts={QUOTE_KEY}
      className={`${pressClass("quiet")} fixed z-[var(--z-menu)] select-none bg-surface shadow-pop`}
      style={{ left: picked.left + 6, top: Math.max(picked.top - 30, 8) }}
      data-quote-press=""
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => setNoting(picked)}
    >
      <Icon name="comment" size={14} />
      Comment
      <Kbd>{QUOTE_KEY}</Kbd>
    </button>,
    element.ownerDocument.body,
  )
}

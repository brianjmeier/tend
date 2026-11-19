import { useEffect, useRef, useState, type ReactNode } from "react"

import type { WholePart, WholeSegment } from "../../../../packages/protocol/src/index"
import { Icon, type IconName } from "../kit/icons"
import { ALWAYS_RETURNS_FOCUS, useOverlayFocus } from "../kit/intake"
import { pressClass } from "../kit/primitives"
import { useWholes } from "./wholes"

export type Detailed = { readonly row: number; readonly part: WholePart; readonly bytes: number }

const BACK_KEPT = 8_191

type Read = { readonly kind: "reading" } | { readonly kind: "read"; readonly segment: WholeSegment } | { readonly kind: "refused"; readonly why: string }

function Step({ icon, disabled, onPress, children }: { readonly icon: IconName; readonly disabled: boolean; readonly onPress: () => void; readonly children: ReactNode }) {
  return (
    <button type="button" className={pressClass("quiet")} disabled={disabled} onClick={onPress}>
      <Icon name={icon} size={14} />
      {children}
    </button>
  )
}

const shownOf = (read: Read): ReactNode => {
  if (read.kind === "reading") return <p role="status" className="m-0 text-meta text-muted">Loading content…</p>
  if (read.kind === "refused") return <p role="alert" className="m-0 text-meta text-red">{read.why}</p>
  return (
    <pre tabIndex={0} className="m-0 min-h-0 overflow-auto whitespace-pre-wrap break-words font-mono text-fact text-ink" data-detail-text="">
      {read.segment.text}
    </pre>
  )
}

const endOf = (read: Read, offset: number, bytes: number): number => {
  if (read.kind !== "read") return offset
  return read.segment.next ?? bytes
}

export function ConversationDetail({ detailed, onClose }: { readonly detailed: Detailed; readonly onClose: () => void }) {
  const wholes = useWholes()
  const [offset, setOffset] = useState(0)
  const [previous, setPrevious] = useState<readonly number[]>([])
  const [read, setRead] = useState<Read>({ kind: "reading" })
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, "button", ALWAYS_RETURNS_FOCUS)
  useEffect(() => {
    let active = true
    setRead({ kind: "reading" })
    void wholes.read(detailed.row, detailed.part, offset).then((answer) => {
      if (active) setRead(answer)
    })
    return () => {
      active = false
    }
  }, [wholes, detailed.row, detailed.part, offset])
  const next = read.kind === "read" ? read.segment.next : null
  return (
    <div
      ref={root}
      tabIndex={-1}
      className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-scrim p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Full conversation content"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation()
          onClose()
          return
        }
        trap(event)
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-[900px] flex-col rounded-palette bg-surface p-4 shadow-pop" data-detail="">
        <div className="mb-3 flex items-center justify-between gap-3">
          <strong className="text-pane-title text-ink">Full content</strong>
          <Step icon="x" disabled={false} onPress={onClose}>
            Close
          </Step>
        </div>
        {shownOf(read)}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-meta text-muted">
          <Step
            icon="up"
            disabled={previous.length === 0 || read.kind === "reading"}
            onPress={() => {
              setOffset(previous[previous.length - 1] ?? 0)
              setPrevious(previous.slice(0, -1))
            }}
          >
            Previous segment
          </Step>
          <Step
            icon="undo"
            disabled={offset === 0 || read.kind === "reading"}
            onPress={() => {
              setPrevious([])
              setOffset(0)
            }}
          >
            First segment
          </Step>
          <span className="font-mono text-fact" data-detail-span="">
            {offset.toLocaleString()}–{endOf(read, offset, detailed.bytes).toLocaleString()} of {detailed.bytes.toLocaleString()} bytes
          </span>
          <Step
            icon="down"
            disabled={next === null}
            onPress={() => {
              if (next === null) return
              setPrevious([...previous.slice(-BACK_KEPT), offset])
              setOffset(next)
            }}
          >
            Next segment
          </Step>
        </div>
      </div>
    </div>
  )
}

import { useRef, useState } from "react"

import { FOCUS_RING, Icon, Press, cx, useOverlayFocus } from "../../../kit/src/index"
import type { ReportReceipt } from "../../../tend/src/index"

export const reportedWords = (receipt: ReportReceipt): string =>
  receipt.joined === 0
    ? `Reported: ${receipt.title}`
    : `Reported, joining ${receipt.joined} ${receipt.joined === 1 ? "other" : "others"}: ${receipt.title}`

export function ReportProblemDialog({
  page,
  onReport,
  onCancel,
}: {
  readonly page: string
  readonly onReport: (words: string) => Promise<void>
  readonly onCancel: () => void
}) {
  const [words, setWords] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, { into: "textarea" })
  const report = () => {
    if (busy || words.trim().length === 0) return
    setBusy(true)
    setError(null)
    void onReport(words.trim()).then(onCancel, (reason: unknown) => {
      setError(reason instanceof Error && reason.message.length > 0 ? reason.message : "Tend refused, and did not say why.")
      setBusy(false)
    })
  }
  return (
    <div
      ref={root}
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
      onClick={() => { if (!busy) onCancel() }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          if (!busy) onCancel()
          return
        }
        trap(event)
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Report a problem with Tend"
        className="w-[min(480px,calc(100vw-32px))] rounded-palette bg-surface p-4 shadow-pop"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => { event.preventDefault(); report() }}
      >
        <div className="text-pane-title font-semibold text-ink">Report a problem with Tend</div>
        <label className="mt-3 flex flex-col gap-1.5">
          <span className="text-meta text-muted">What went wrong, in your words</span>
          <textarea
            value={words}
            rows={5}
            readOnly={busy}
            className={cx("w-full resize-y rounded-press border border-line-strong bg-paper px-3 py-2 text-ui text-ink outline-none", FOCUS_RING)}
            onChange={(event) => setWords(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter" && event.metaKey) { event.preventDefault(); report() } }}
          />
        </label>
        <div className="mt-3 flex flex-col gap-1 text-meta text-muted">
          <span className="font-medium text-ink">Tend attaches</span>
          <span className="flex items-center gap-1.5"><Icon name="file" size={13} />The page you are on: {page}</span>
          <span className="flex items-center gap-1.5"><Icon name="pointer" size={13} />Your last presses and what Tend answered</span>
        </div>
        {error === null ? null : <p role="alert" className="mt-2 text-meta text-red">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Press kind="quiet" icon="x" onClick={onCancel}>Cancel</Press>
          <Press kind="primary" icon="send" busy={busy} disabled={words.trim().length === 0} onClick={report}>Report</Press>
        </div>
      </form>
    </div>
  )
}

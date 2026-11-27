import { useState } from "react"

import { Press } from "./primitives"

const COPIED = "Copied."

const REFUSED = "The clipboard refused."

type Said = { readonly kind: "copied" } | { readonly kind: "refused" } | null

export function CodeLine({ code, word, copy }: { readonly code: string; readonly word: string; readonly copy: (text: string) => Promise<void> }) {
  const [said, setSaid] = useState<Said>(null)
  const copied = (): void => {
    copy(code).then(
      () => setSaid({ kind: "copied" }),
      () => setSaid({ kind: "refused" }),
    )
  }
  return (
    <div data-code-line="" className="flex min-w-0 max-w-full flex-col items-start gap-1.5">
      <code className="block w-full select-all break-all rounded-press bg-card px-2 py-1 font-mono text-meta text-ink">{code}</code>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Press kind="quiet" icon="copy" onClick={copied}>
          {word}
        </Press>
        {said?.kind === "copied" ? (
          <span role="status" className="break-words text-meta text-muted">
            {COPIED}
          </span>
        ) : null}
        {said?.kind === "refused" ? (
          <span role="alert" className="break-words text-meta text-red">
            {REFUSED}
          </span>
        ) : null}
      </div>
    </div>
  )
}

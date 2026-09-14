import { useState, type KeyboardEvent } from "react"

import { cx } from "./cx"

/**
 * The answer to a secret ask: one masked line, ⏎ sends, Esc clears. The
 * words never touch a composer or a draft — they go from this field to
 * `sessions.respond` and on to the tool that asked, which is the only
 * reader; the agent sees what that tool says back. The row's and the
 * desk's keys stop at this edge, as the row's reply field stops them.
 */
export function SecretField({
  label,
  busy,
  autoFocus,
  onSend,
}: {
  readonly label: string
  readonly busy: boolean
  readonly autoFocus?: boolean
  /** Answers whether the words were taken; a refusal keeps them. */
  readonly onSend: (words: string) => Promise<boolean>
}) {
  const [draft, setDraft] = useState("")
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation()
    if (event.key === "Escape") {
      event.preventDefault()
      setDraft("")
      return
    }
    if (event.key !== "Enter") return
    event.preventDefault()
    const words = draft.trim()
    if (words === "" || busy) return
    void onSend(words).then((sent) => {
      if (sent) setDraft("")
    })
  }
  return (
    <span
      data-secret-field=""
      className={cx(
        "flex h-6 w-[260px] min-w-0 max-w-full items-center gap-[6px] rounded-press border border-line-strong bg-card px-2 text-ui",
        busy && "opacity-60",
      )}
    >
      <input
        type="password"
        aria-label={label}
        autoComplete="off"
        autoFocus={autoFocus}
        placeholder="Paste…"
        value={draft}
        disabled={busy}
        className="block min-w-0 flex-1 border-0 bg-transparent p-0 font-mono text-fact leading-4 text-ink outline-none placeholder:font-sans placeholder:text-ui placeholder:text-faint"
        onInput={(event) => setDraft((event.target as HTMLInputElement).value)}
        onKeyDownCapture={onKeyDown}
      />
      <span className="shrink-0 whitespace-nowrap font-mono text-fact text-faint">⏎</span>
    </span>
  )
}

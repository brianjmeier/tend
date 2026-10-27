import { useState, type KeyboardEvent } from "react"

import { cx } from "./cx"
import { Press } from "./primitives"

/**
 * The answer to a secret ask: one masked line, ⏎ sends, Esc clears. The
 * words never touch a composer or a draft — they go from this field to
 * `sessions.respond` and on to the tool that asked, which is the only
 * reader; the agent sees what that tool says back. The row's and the
 * desk's keys stop at this edge, as the row's reply field stops them.
 */
export type SignInAddress = { readonly address: string; readonly onOpen: (address: string) => void }

const hostOf = (address: string): string => {
  try {
    return new URL(address).host
  } catch {
    return ""
  }
}

/** The way to a secret ask's sign-in page: pressed, it opens the address;
 *  beside it, only the page's host, never the address itself. */
export function SignInLink({
  address,
  className,
  onOpen,
}: {
  readonly address: string
  readonly className?: string
  readonly onOpen: (address: string) => void
}) {
  return (
    <span data-sign-in-link="" className="inline-flex min-w-0 items-center gap-[6px]">
      <Press kind="quiet" size="sm" icon="external" className={className} onClick={() => onOpen(address)}>
        Open sign-in page
      </Press>
      <span className="truncate text-meta text-muted">{hostOf(address)}</span>
    </span>
  )
}

export function SecretField({
  label,
  busy,
  autoFocus,
  open,
  onSend,
}: {
  readonly label: string
  readonly busy: boolean
  readonly autoFocus?: boolean
  readonly open?: SignInAddress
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
  const field = (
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
  if (open === undefined) return field
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      {field}
      <SignInLink address={open.address} onOpen={open.onOpen} />
    </span>
  )
}

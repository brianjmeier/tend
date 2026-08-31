/**
 * The phone's first screen (mobile §2): the wordmark, one code field, one
 * press. The code is the whole instruction — the desktop shows it beside a
 * QR, the phone types it. A refusal is one sentence, and only after one.
 */

import { Leaf } from "lucide-react"
import { useState } from "react"
import { TendLoader } from "./tend-ui"

import { formatPairingCode, isCompletePairingCode } from "./pairing"

export function PairingScreen({
  pending,
  refusal,
  onPair,
}: {
  readonly pending: boolean
  readonly refusal: string | null
  readonly onPair: (code: string) => void
}) {
  const [code, setCode] = useState("")
  const complete = isCompletePairingCode(code)
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-paper px-6 text-ink">
      <div className="brand" aria-label="Tend">
        <Leaf className="brand__mark" aria-hidden="true" />
        <span className="brand__name">Tend</span>
      </div>
      <form
        className="flex w-full max-w-[320px] flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (complete && !pending) onPair(code)
        }}
      >
        <input
          aria-label="Pairing code"
          className="h-14 w-full rounded-field border border-line bg-surface-strong px-4 text-center font-mono text-[24px] tracking-[0.18em] text-ink outline-none focus:border-accent"
          autoCapitalize="characters"
          autoComplete="one-time-code"
          autoCorrect="off"
          spellCheck={false}
          inputMode="text"
          placeholder="XXXX-XXXX"
          value={code}
          disabled={pending}
          onInput={(event) => setCode(formatPairingCode(event.currentTarget.value))}
        />
        <button
          type="submit"
          className="paper-button paper-button--accent h-12 justify-center"
          disabled={!complete || pending}
        >
          {pending ? <TendLoader label="Pairing…" /> : "Pair"}
        </button>
        {refusal === null ? null : (
          <p className="type-note text-center text-muted" role="alert">
            {refusal}
          </p>
        )}
      </form>
    </main>
  )
}

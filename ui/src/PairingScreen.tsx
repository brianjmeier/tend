/**
 * The phone's first screen (page 3 M1): the leaf and the wordmark, one
 * code field, one press; the Mac's Settings › Phone named under it. The
 * code is the whole instruction — the desktop shows it beside a QR, the
 * phone types it. A refusal is one sentence, and only after one. 'Scan the
 * code instead' is the launcher's (a camera the page has no port to) — it
 * prints only when a scan port stands (none in the browser; ledger).
 */

import { useState } from "react"

import { cx, FOCUS_RING, Icon, Loader } from "./kit"
import { formatPairingCode, isCompletePairingCode } from "./pairing"

export function PairingScreen({
  pending,
  refusal,
  onPair,
  onScan,
}: {
  readonly pending: boolean
  readonly refusal: string | null
  readonly onPair: (code: string) => void
  /** The launcher's scanner, when one stands. */
  readonly onScan?: () => void
}) {
  const [code, setCode] = useState("")
  const complete = isCompletePairingCode(code)
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-7 bg-paper px-7 text-ink" data-pairing="">
      <div className="flex items-center gap-2 text-ink" aria-label="Tend">
        <Icon name="leaf" size={26} stroke={1.6} />
        <span className="font-hand text-[34px] font-semibold leading-none">Tend</span>
      </div>
      <form
        className="flex w-full flex-col gap-[10px]"
        onSubmit={(event) => {
          event.preventDefault()
          if (complete && !pending) onPair(code)
        }}
      >
        <input
          aria-label="Pairing code"
          className={cx(
            "h-14 w-full rounded-[12px] border border-line-strong bg-surface text-center font-mono text-[24px] tracking-[0.18em] text-ink outline-none placeholder:text-faint focus:border-accent",
          )}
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
          className={cx(
            "inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] border-0 bg-ink text-[15px] font-semibold text-paper disabled:cursor-default disabled:opacity-40",
            FOCUS_RING,
          )}
          disabled={!complete || pending}
        >
          {pending ? <Loader size="sm" quiet /> : null}
          {pending ? "Pairing…" : "Pair"}
        </button>
        {onScan === undefined ? null : (
          <button
            type="button"
            className={cx("inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] border-0 bg-transparent text-[14px] text-muted", FOCUS_RING)}
            onClick={onScan}
          >
            <Icon name="kbd" size={16} />
            Scan the code instead
          </button>
        )}
        {refusal === null ? null : (
          <p className="text-center text-note text-muted" role="alert">
            {refusal}
          </p>
        )}
      </form>
      <div className="font-mono text-fact text-faint">Settings › Phone on your Mac</div>
    </main>
  )
}

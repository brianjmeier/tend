/** Scan and typed pairing are peer choices; native devices lead with the QR camera. */
import { useState } from "react"
import { cx, FOCUS_RING, Icon, Loader } from "../../../kit/src/index"
import { formatPairingCode, isCompletePairingCode } from "./pairing"

const button = "inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] text-[15px] font-semibold disabled:cursor-default disabled:opacity-40"

export function PairingScreen({ pending, refusal, onPair, onScan }: {
  readonly pending: boolean
  readonly refusal: string | null
  readonly onPair: (code: string) => void
  readonly onScan?: () => void
}) {
  const [code, setCode] = useState("")
  const [typing, setTyping] = useState(onScan === undefined)
  const complete = isCompletePairingCode(code)
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-7 bg-paper px-7 py-6 text-ink" data-pairing="">
      <div className="flex items-center gap-2 text-ink" aria-label="Tend">
        <Icon name="leaf" size={26} stroke={1.6} />
        <span className="font-hand text-[34px] font-semibold leading-none">Tend</span>
      </div>
      <div className="grid w-full max-w-[420px] gap-3">
        {!typing && onScan !== undefined ? <>
          <p className="m-0 text-center text-row-title text-muted">Scan the QR code to connect, or pair with a code.</p>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className={cx(button, "border-0 bg-ink text-paper", FOCUS_RING)} disabled={pending} onClick={onScan}>
              {pending ? <Loader size="sm" quiet /> : null}Scan
            </button>
            <button type="button" className={cx(button, "border border-line-strong bg-surface text-ink", FOCUS_RING)} disabled={pending} onClick={() => setTyping(true)}>Pair</button>
          </div>
        </> : <form className="grid gap-[10px]" onSubmit={event => {
          event.preventDefault()
          if (complete && !pending) onPair(code)
        }}>
          <input aria-label="Pairing code"
            className="h-14 w-full rounded-[12px] border border-line-strong bg-surface text-center font-mono text-[24px] tracking-[0.18em] text-ink outline-none placeholder:text-faint focus:border-accent"
            autoCapitalize="characters" autoComplete="one-time-code" autoCorrect="off" spellCheck={false}
            inputMode="text" placeholder="XXXX-XXXX" value={code} disabled={pending}
            onInput={event => setCode(formatPairingCode(event.currentTarget.value))} />
          <button type="submit" className={cx(button, "border-0 bg-ink text-paper", FOCUS_RING)} disabled={!complete || pending}>
            {pending ? <Loader size="sm" quiet /> : null}{pending ? "Pairing…" : "Pair"}
          </button>
          {onScan === undefined ? null : <button type="button" className={cx(button, "border border-line-strong bg-surface text-ink", FOCUS_RING)} disabled={pending} onClick={() => setTyping(false)}>Back</button>}
        </form>}
        {refusal === null ? null : <p className="m-0 text-center text-note text-muted" role="alert">{refusal}</p>}
      </div>
      <div className="font-mono text-fact text-faint">Settings › Connections on your Mac</div>
    </main>
  )
}

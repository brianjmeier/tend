import { useState } from "react"
import { cx, FOCUS_RING, Icon } from "../../../kit/src/index"
import { Wait } from "../../../kit/src/loader"
import { formatPairingCode, isCompletePairingCode } from "./pairing"

export function PairingScreen({ pending, refusal, onPair, onScan, initialCode = "", pendingLabel = "Connecting…", scanOnly = false }: {
  readonly pending: boolean
  readonly refusal: string | null
  readonly onPair: (code: string) => void
  readonly onScan?: (code: string) => void
  readonly initialCode?: string
  readonly pendingLabel?: string
  readonly scanOnly?: boolean
}) {
  const [code, setCode] = useState(() => formatPairingCode(initialCode))
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-7 bg-paper px-7 py-6 text-ink" data-pairing="">
      <div className="flex items-center gap-2 text-ink" aria-label="Tend">
        <Icon name="leaf" size={26} stroke={1.6} />
        <span className="font-hand text-[34px] font-semibold leading-none">Tend</span>
      </div>
      <form className="grid w-full max-w-[420px] gap-3" onSubmit={event => {
        event.preventDefault()
        if (!scanOnly && isCompletePairingCode(code) && !pending) onPair(code)
      }}>
        <p id="pairing-instructions" className="m-0 text-center text-row-title text-muted">{scanOnly ? "Scan the pairing QR from Tend on your computer." : onScan ? "Enter the code or scan the QR code." : "Enter the code to connect."}</p>
        <div className="flex min-w-0 items-center gap-3">
          {scanOnly ? null : <input aria-label="Pairing code" aria-describedby="pairing-instructions"
            className="h-14 min-w-0 flex-1 rounded-[12px] border border-line-strong bg-surface px-3 text-center font-mono text-[20px] tracking-[0.08em] text-ink outline-none placeholder:text-faint focus:border-ink"
            autoCapitalize="characters" autoComplete="one-time-code" autoCorrect="off" spellCheck={false}
            inputMode="text" enterKeyHint="go" placeholder="XXXX-XXXX" value={code} disabled={pending}
            onInput={event => {
              const next = formatPairingCode(event.currentTarget.value)
              setCode(next)
              if (next !== code && isCompletePairingCode(next) && !pending) onPair(next)
            }} />}
          {onScan === undefined ? null : <button type="button"
            className={cx("inline-flex h-14 shrink-0 cursor-pointer items-center justify-center rounded-[12px] border-0 bg-ink text-[15px] font-semibold text-paper disabled:cursor-default disabled:opacity-40", scanOnly ? "w-full" : "w-[88px]", FOCUS_RING)}
            disabled={pending} onClick={() => onScan(scanOnly ? "" : code)}>{scanOnly ? "Scan QR code" : "Scan"}</button>}
        </div>
        <p className="m-0 flex h-5 items-center justify-center text-meta text-muted"><Wait busy={pending} size="sm">{pendingLabel}</Wait></p>
        {refusal === null ? null : <p className="m-0 text-center text-meta text-muted" role="alert">{refusal}</p>}
      </form>
      <div className="font-mono text-fact text-faint">Settings › Connections on your Mac</div>
    </main>
  )
}

/** Phone pairing begins with the installed computer's QR and native camera. */
import { cx, FOCUS_RING, Icon } from "../../../kit/src/index"
import { Wait } from "../../../kit/src/loader"

export function PairingScreen({ pending, refusal, onScan, pendingLabel = "Connecting…" }: {
  readonly pending: boolean
  readonly refusal: string | null
  readonly onScan?: () => void
  readonly pendingLabel?: string
}) {
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-7 bg-paper px-7 py-6 text-ink" data-pairing="">
      <div className="flex items-center gap-2 text-ink" aria-label="Tend">
        <Icon name="leaf" size={26} stroke={1.6} />
        <span className="font-hand text-[34px] font-semibold leading-none">Tend</span>
      </div>
      <div className="grid w-full max-w-[420px] gap-3">
        <p className="m-0 text-center text-row-title text-muted">Scan the pairing QR shown by Tend on your computer.</p>
        {onScan === undefined ? null : <button type="button"
          className={cx("inline-flex h-14 w-full cursor-pointer items-center justify-center rounded-[12px] border-0 bg-ink text-[15px] font-semibold text-paper disabled:cursor-default disabled:opacity-40", FOCUS_RING)}
          disabled={pending} onClick={onScan}>Scan</button>}
        <p className="m-0 flex h-5 items-center justify-center text-meta text-muted"><Wait busy={pending} size="sm">{pendingLabel}</Wait></p>
        {refusal === null ? null : <p className="m-0 text-center text-meta text-muted" role="alert">{refusal}</p>}
      </div>
      <div className="font-mono text-fact text-faint">Settings › Connections on your computer</div>
    </main>
  )
}

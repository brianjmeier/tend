import { cx } from "./icons"
import { FOCUS_RING } from "./primitives"
import { Tip } from "./tip"

export type RingTone = "calm" | "near" | "out"

export type RingShown = { readonly kind: "context" | "usage"; readonly share: number; readonly tone: RingTone; readonly says: string; readonly detail: string }

const TONE: Readonly<Record<RingTone, string>> = { calm: "text-muted", near: "text-amber", out: "text-red" }

const RADIUS = 5.25

const ROUND = 2 * Math.PI * RADIUS

const LEAST_SHOWN = 0.04

export function UsageRing({ ring }: { readonly ring: RingShown }) {
  const shown = ring.share <= 0 ? 0 : Math.min(1, Math.max(ring.share, LEAST_SHOWN))
  return (
    <Tip text={ring.says} detail={ring.detail} keys={null}>
      <span tabIndex={0} role="img" aria-label={`${ring.says} ${ring.detail}.`} data-ring={ring.kind} data-tone={ring.tone} className={cx("inline-flex size-5 flex-none cursor-default items-center justify-center rounded-full hover:bg-hover touch:size-11", TONE[ring.tone], FOCUS_RING)}>
        <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="block">
          <circle cx={7} cy={7} r={RADIUS} fill="none" stroke="var(--color-line-strong)" strokeWidth={1.75} />
          {shown === 0 ? null : <circle cx={7} cy={7} r={RADIUS} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="butt" strokeDasharray={`${(ROUND * shown).toFixed(2)} ${ROUND.toFixed(2)}`} transform="rotate(-90 7 7)" />}
        </svg>
      </span>
    </Tip>
  )
}

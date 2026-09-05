/**
 * What the app wears while it waits (Brian, ledger 7b652f9b).
 *
 * `Loader` — the brand leaf swaying in the wind: an irregular rock about
 * its stem with a little sideways drift under a second, slower drift layer,
 * so it reads as weather and never as a spinner's clockwork. The unevenness
 * of the keyframes (design-system.css `tend-leaf-sway`) is what makes it a
 * leaf. Reduced motion: the leaf breathes instead. On the token colour.
 *
 * `ClockBusy` — the frames' busy clock: a still ring, the minute hand
 * sweeping and the hour hand slowly, both about the centre; still when the
 * frame is lost or motion is reduced. "Clocks don't move like that" — the
 * whole icon never turns.
 */

import { Leaf } from "lucide-react"

import { cx } from "./cx"

export type LoaderSize = "sm" | "md" | "lg"

/** The box and the leaf inside it: the old loader was 30 with a 15px leaf. */
const LOADER_SIZES: Readonly<Record<LoaderSize, { readonly box: number; readonly leaf: number }>> = {
  sm: { box: 20, leaf: 13 },
  md: { box: 30, leaf: 15 },
  lg: { box: 44, leaf: 24 },
}

export function Loader({
  size = "md",
  label = "Working…",
  quiet = false,
  className,
}: {
  readonly size?: LoaderSize
  readonly label?: string
  /** Inside something that already announces (a status row, a skeleton):
   *  paint only, no live region of its own. */
  readonly quiet?: boolean
  readonly className?: string
}) {
  const { box, leaf } = LOADER_SIZES[size]
  return (
    <span
      role={quiet ? undefined : "status"}
      aria-label={quiet ? undefined : label}
      aria-hidden={quiet ? "true" : undefined}
      title={quiet ? undefined : label}
      data-loader={size}
      className={cx("inline-flex flex-none items-center justify-center text-muted", className)}
      style={{ width: box, height: box }}
    >
      {/* The slow drift carries the sway: two layers, two periods, never a circle. */}
      <span aria-hidden="true" className="inline-flex motion-safe:animate-leaf-drift">
        <Leaf
          size={leaf}
          strokeWidth={1.75}
          className="origin-[25%_90%] motion-safe:animate-leaf-sway motion-reduce:animate-leaf-breathe"
        />
      </span>
    </span>
  )
}

export function ClockBusy({
  busy = true,
  size = 14,
  className,
}: {
  /** In motion (reconnecting, provisioning); still when lost. */
  readonly busy?: boolean
  readonly size?: number
  readonly className?: string
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-clock-busy={busy ? "" : undefined}
      className={className}
    >
      <circle cx="12" cy="12" r="10" />
      {/* The hands turn about the centre of the view box (12, 12). */}
      <path d="M12 12h3.5" className={busy ? "origin-center motion-safe:animate-clock-hour" : undefined} />
      <path d="M12 12V6.5" className={busy ? "origin-center motion-safe:animate-clock-minute" : undefined} />
    </svg>
  )
}

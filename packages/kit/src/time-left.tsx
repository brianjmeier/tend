/**
 * The time left on something that ends by itself — an act waiting on Undo,
 * a card that leaves on its own: a hairline along its container's foot
 * that shrinks from full to empty over the stand, never a number. The
 * shrink is paint (one CSS animation from the stand's start), so nothing
 * re-renders as it runs; the start is read off the kit's timers
 * (`clock.ts`), so a bar drawn mid-stand opens part-way down. Reduced
 * motion: it shrinks in one step a second. A screen reader hears a
 * progress bar with its label and the seconds left when it was drawn.
 *
 * The container is `relative overflow-hidden`; the bar lies on its foot.
 */

import { useState } from "react"

import { useTimers } from "./clock"
import { useWantsMotion } from "./screen"

/** When the stand began, on the kit's timers, and how long it lasts, ms. */
export type Stand = { readonly startedAt: number; readonly ms: number }

const SECOND_MS = 1_000

const secondsWord = (seconds: number): string => (seconds === 1 ? "1 second left" : `${seconds} seconds left`)

export function TimeLeft({ stand, isPaused, label }: {
  readonly stand: Stand
  /** Held still where it stands: the stand's own clock is held too. */
  readonly isPaused: boolean
  /** What runs out, to a screen reader. */
  readonly label: string
}) {
  return <Shrink key={`${stand.startedAt}:${stand.ms}`} stand={stand} isPaused={isPaused} label={label} />
}

function Shrink({ stand, isPaused, label }: { readonly stand: Stand; readonly isPaused: boolean; readonly label: string }) {
  const timers = useTimers()
  const wantsMotion = useWantsMotion()
  const [elapsed] = useState(() => Math.min(stand.ms, Math.max(0, timers.now() - stand.startedAt)))
  const leftMs = stand.ms - elapsed
  const steps = Math.max(1, Math.ceil(stand.ms / SECOND_MS))
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={stand.ms}
      aria-valuenow={leftMs}
      aria-valuetext={secondsWord(Math.ceil(leftMs / SECOND_MS))}
      data-time-left={isPaused ? "paused" : "running"}
      style={{
        animationDuration: `${stand.ms}ms`,
        animationDelay: `${-elapsed}ms`,
        animationPlayState: isPaused ? "paused" : "running",
        animationTimingFunction: wantsMotion ? "linear" : `steps(${steps}, end)`,
      }}
      className="pointer-events-none absolute bottom-0 left-0 h-[2px] w-full origin-left animate-time-left bg-accent"
    />
  )
}

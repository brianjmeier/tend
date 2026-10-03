
import { useState } from "react"

import { useTimers } from "./clock"
import { useWantsMotion } from "./screen"

/** When the stand began, on the kit's timers, and how long it lasts, ms. */
export type Stand = { readonly startedAt: number; readonly ms: number }

const SECOND_MS = 1_000

const secondsWord = (seconds: number): string => (seconds === 1 ? "1 second left" : `${seconds} seconds left`)

export function TimeLeft({ stand, isPaused, label }: {
  readonly stand: Stand
  readonly isPaused: boolean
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

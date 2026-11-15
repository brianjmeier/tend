import { useEffect, useRef, useState } from "react"

import { Icon } from "./icons"
import { useTimers } from "./tip"

export const TOAST_MS = 4_000

const SECOND_MS = 1_000

const secondsWord = (seconds: number): string => (seconds === 1 ? "1 second left" : `${seconds} seconds left`)

function TimeLeft({ startedAt, ms }: { readonly startedAt: number; readonly ms: number }) {
  const timers = useTimers()
  const [elapsed] = useState(() => Math.min(ms, Math.max(0, timers.now() - startedAt)))
  const leftMs = ms - elapsed
  return (
    <span
      role="progressbar"
      aria-label="Time left"
      aria-valuemin={0}
      aria-valuemax={ms}
      aria-valuenow={leftMs}
      aria-valuetext={secondsWord(Math.ceil(leftMs / SECOND_MS))}
      style={{ animationDuration: `${ms}ms`, animationDelay: `${-elapsed}ms`, animationTimingFunction: "linear" }}
      className="pointer-events-none absolute bottom-0 left-0 h-[2px] w-full origin-left animate-time-left bg-accent"
    />
  )
}

export type Tone = "error" | "info"

export type Notice = { readonly words: string; readonly tone: Tone }

const TONE_LOOK: Readonly<Record<Tone, string>> = { error: "text-red", info: "text-faint" }

function Toast({ notice, onPress }: { readonly notice: Notice; readonly onPress: () => void }) {
  const timers = useTimers()
  const [startedAt] = useState(() => timers.now())
  return (
    <div
      role="status"
      onClick={onPress}
      title="Close"
      className="relative flex w-max max-w-[calc(100%-32px)] min-h-8 cursor-pointer items-start gap-[10px] overflow-hidden rounded-card bg-surface px-3 py-[6px] text-ui leading-5 text-ink shadow-pop"
    >
      <span className={`flex h-5 flex-none items-center ${TONE_LOOK[notice.tone]}`} data-tone={notice.tone}>
        <Icon name={notice.tone === "error" ? "x" : "clock"} size={14} />
      </span>
      <span data-toast-words="" className="min-w-0 wrap-anywhere">
        {notice.words}
      </span>
      <TimeLeft startedAt={startedAt} ms={TOAST_MS} />
    </div>
  )
}

export function RefusalStrip({ notice, onGone }: { readonly notice: Notice | null; readonly onGone: () => void }) {
  const timers = useTimers()
  const gone = useRef(onGone)
  gone.current = onGone
  useEffect(() => {
    if (notice === null) return
    const expiry = timers.setTimeout(() => gone.current(), TOAST_MS)
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") gone.current()
    }
    window.addEventListener("keydown", closeOnEscape)
    return () => {
      timers.clearTimeout(expiry)
      window.removeEventListener("keydown", closeOnEscape)
    }
  }, [notice, timers])
  if (notice === null) return null
  return (
    <div data-board-refusal="" className="flex flex-none justify-center border-t border-line bg-surface py-1.5">
      <Toast key={notice.words} notice={notice} onPress={onGone} />
    </div>
  )
}

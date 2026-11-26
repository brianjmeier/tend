import { useEffect, useRef, useState } from "react"

import { Icon } from "./icons"
import { TimeLeft } from "./time-left"
import { useTimers } from "./timers"

export const TOAST_MS = 4_000

export type Tone = "error" | "info"

export type Notice = { readonly words: string; readonly tone: Tone }

const TONE_LOOK: Readonly<Record<Tone, string>> = { error: "text-red", info: "text-faint" }

export const NOTICE_LOOK: Readonly<Record<Tone, string>> = { error: "text-red", info: "text-muted" }

export const noticeRole = (tone: Tone): "alert" | "status" => (tone === "error" ? "alert" : "status")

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
      <TimeLeft stand={{ startedAt, ms: TOAST_MS }} paused={false} still={false} />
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

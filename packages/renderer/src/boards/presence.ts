
import { useEffect, useState } from "react"

import type {
  TendBoardPresencePort,
  TendBoardViewerFace,
  TendBoardViewerIdentity,
} from "../../../protocol/src/client"
import { RENDERER_HAND_ID } from "./hand"
import type { Timers } from "../../../protocol/src/timers"

export const BOARD_PRESENCE_HEARTBEAT_MS = 10_000

export type PresenceTimers = Timers

type PresencePage = EventTarget & { readonly visibilityState: DocumentVisibilityState }
type Heartbeat = { readonly kind: "paused" } | { readonly kind: "beating"; readonly handle: unknown }

export function useBoardPresence({
  presence,
  session,
  board,
  viewer,
  timers,
  visibility,
}: {
  readonly presence: TendBoardPresencePort
  readonly session: string
  readonly board: string | undefined
  readonly viewer: TendBoardViewerIdentity | undefined
  readonly timers: PresenceTimers
  readonly visibility: PresencePage
}): TendBoardViewerFace | undefined {
  const kind = viewer?.kind
  const id = viewer?.id ?? RENDERER_HAND_ID
  const [face, setFace] = useState<TendBoardViewerFace>()
  useEffect(() => {
    if (kind === undefined || board === undefined) return
    const input = { session, board, viewer: { kind, id } }
    let heartbeat: Heartbeat = { kind: "paused" }
    let hasLeft = false
    const beat = () => {
      void presence
        .present(input)
        .then((answered) => {
          if (!hasLeft) setFace((held) => (held?.name === answered.name && held.kind === answered.kind ? held : answered))
        })
        .catch(() => {})
    }
    const arm = () => {
      heartbeat = { kind: "beating", handle: timers.setTimeout(() => {
        if (hasLeft || heartbeat.kind === "paused") return
        beat()
        arm()
      }, BOARD_PRESENCE_HEARTBEAT_MS) }
    }
    const start = () => {
      if (hasLeft || heartbeat.kind === "beating") return
      beat()
      arm()
    }
    const pause = () => {
      if (heartbeat.kind === "beating") timers.clearTimeout(heartbeat.handle)
      heartbeat = { kind: "paused" }
      void presence.absent(input).catch(() => {})
    }
    const onVisibility = () => {
      if (visibility.visibilityState === "hidden") pause()
      else start()
    }
    visibility.addEventListener("visibilitychange", onVisibility)
    if (visibility.visibilityState !== "hidden") start()
    return () => {
      hasLeft = true
      visibility.removeEventListener("visibilitychange", onVisibility)
      pause()
      setFace(undefined)
    }
  }, [presence, session, board, kind, id, timers, visibility])
  return face
}

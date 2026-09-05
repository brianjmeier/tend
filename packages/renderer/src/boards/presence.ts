/**
 * A renderer's hand on a board: while a board is on this screen, the
 * daemon hears a heartbeat every `BOARD_PRESENCE_HEARTBEAT_MS` and every
 * other renderer sees this hand on the snapshot (`boardViewers`). Leaving
 * — unmount, another board, the tab hidden — says goodbye; a goodbye that
 * never arrives is swept by the daemon after its ttl, so nothing here
 * has to be reliable, only polite.
 *
 * The timers are a port so a test can beat the heart by hand.
 */

import { useEffect, useState } from "react"

import type {
  TendBoardPresencePort,
  TendBoardViewerFace,
  TendBoardViewerIdentity,
} from "../../../protocol/src/client"
import { RENDERER_HAND_ID } from "./hand"

export const BOARD_PRESENCE_HEARTBEAT_MS = 10_000

export type PresenceTimers = {
  readonly setInterval: (callback: () => void, ms: number) => unknown
  readonly clearInterval: (handle: unknown) => void
}

const windowTimers: PresenceTimers = {
  setInterval: (callback, ms) => setInterval(callback, ms),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
}

export function useBoardPresence({
  presence,
  session,
  board,
  viewer,
  timers = windowTimers,
  visibility,
}: {
  readonly presence: TendBoardPresencePort
  readonly session: string
  readonly board: string | undefined
  /** This renderer's hand; undefined announces nothing (a renderer whose
   *  hand another screen owns). */
  readonly viewer: TendBoardViewerIdentity | undefined
  readonly timers?: PresenceTimers
  /** The document whose visibility pauses the heart; the page's by default. */
  readonly visibility?: Document
}): TendBoardViewerFace | undefined {
  const kind = viewer?.kind
  const id = viewer?.id ?? RENDERER_HAND_ID
  /* The face the daemon answered — this hand as every other screen sees it. */
  const [face, setFace] = useState<TendBoardViewerFace>()
  useEffect(() => {
    if (kind === undefined || board === undefined) return
    /* The wire carries what the daemon cannot know: the kind and the page's
       handle. The name is the daemon's to give. */
    const input = { session, board, viewer: { kind, id } }
    let handle: unknown
    let gone = false
    const beat = () => {
      void presence
        .present(input)
        .then((answered) => {
          if (!gone) setFace((held) => (held?.name === answered.name && held.kind === answered.kind ? held : answered))
        })
        .catch(() => {})
    }
    const start = () => {
      if (gone || handle !== undefined) return
      beat()
      handle = timers.setInterval(beat, BOARD_PRESENCE_HEARTBEAT_MS)
    }
    const pause = () => {
      if (handle !== undefined) timers.clearInterval(handle)
      handle = undefined
      void presence.absent(input).catch(() => {})
    }
    const doc = visibility ?? (typeof document === "undefined" ? undefined : document)
    const onVisibility = () => {
      if (doc?.visibilityState === "hidden") pause()
      else start()
    }
    doc?.addEventListener("visibilitychange", onVisibility)
    if (doc?.visibilityState !== "hidden") start()
    return () => {
      gone = true
      doc?.removeEventListener("visibilitychange", onVisibility)
      pause()
      setFace(undefined)
    }
  }, [presence, session, board, kind, id, timers, visibility])
  return face
}

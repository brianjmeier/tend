/**
 * The board companion: one conversation's whiteboards alone, full-screen,
 * on a tablet or a phone (canvas "Board Companion"). Nothing here is new
 * machinery — it is the same BoardCanvas the desktop's stage splits beside
 * the chat, wearing the palette a finger can press, and the same
 * `board.patch` loop: what this hand draws rides the wire, and the next
 * snapshot brings it to every renderer of the daemon, the Mac included.
 *
 * The companion the sheet wears follows the frame: the phone under 720px,
 * a rail when the tablet stands in portrait, the foot palette otherwise —
 * measured off the screen's own box, so a rotation re-dresses it.
 */

import { useEffect, useRef, useState } from "react"

import type {
  TendBoardContext,
  TendBoardSession,
  TendBoardViewerFace,
  TendBoardViewerIdentity,
  TendClientPort,
} from "../client"
import { companionOf, type BoardCompanion } from "../screen"
import { titleOf } from "../tend-ui"
import { BoardCanvas } from "./BoardCanvas"
import type { PresenceTimers } from "./presence"

export function BoardScreen({
  client,
  session,
  resolveSession,
  contexts,
  onOpenSession,
  companion: fixed,
  boardId,
  viewer,
  onOwnFace,
  presenceTimers,
}: {
  readonly client: TendClientPort
  readonly session: TendBoardSession
  readonly resolveSession?: (id: string) => TendBoardSession | undefined
  readonly contexts?: readonly TendBoardContext[]
  readonly onOpenSession?: (id: string) => void
  /** Pinned for a test or a harness; absent, measured. */
  readonly companion?: BoardCompanion
  /** The board on the screen — the session's first when the route names
   *  none. Presence is announced for this one. */
  readonly boardId?: string
  /** This screen's hand as it announces itself (`phoneViewerNow`). The
   *  other hands are the app bar's to print, so the sheet wears no chips. */
  readonly viewer: TendBoardViewerIdentity
  /** This hand's face as the daemon answers it, for the bar's chips. */
  readonly onOwnFace?: (face: TendBoardViewerFace | undefined) => void
  /** Test seam: the heartbeat's timers. */
  readonly presenceTimers?: PresenceTimers
}) {
  const frame = useRef<HTMLElement>(null)
  const [measured, setMeasured] = useState<BoardCompanion>(() =>
    typeof window === "undefined" ? "tablet" : companionOf({ width: window.innerWidth, height: window.innerHeight }),
  )
  useEffect(() => {
    if (fixed !== undefined) return
    const element = frame.current
    if (element === null || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect
      if (box !== undefined && box.width > 0 && box.height > 0) {
        setMeasured(companionOf({ width: box.width, height: box.height }))
      }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [fixed])
  const companion = fixed ?? measured
  const name = titleOf(session)
  const boards = session.conversation?.boards ?? {}
  const shown =
    boardId !== undefined && boards[boardId] !== undefined
      ? boardId
      : Object.keys(boards)[0]
  return (
    <section
      ref={frame}
      className="stage relative"
      data-board-companion={companion}
      aria-label={`${name} — board`}
    >
      <BoardCanvas
        key={`board-${session.id}-${shown ?? ""}`}
        client={client}
        session={session}
        companion={companion}
        viewer={viewer}
        chips={false}
        {...(onOwnFace === undefined ? {} : { onOwnFace })}
        {...(presenceTimers === undefined ? {} : { presenceTimers })}
        {...(shown === undefined ? {} : { initialBoardId: shown })}
        {...(resolveSession === undefined ? {} : { resolveSession })}
        {...(contexts === undefined ? {} : { contexts })}
        {...(onOpenSession === undefined ? {} : { onOpenSession })}
      />
    </section>
  )
}

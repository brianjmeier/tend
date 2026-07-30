import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react"

import type { TendAppearance } from "./appearance"
import type {
  TendArtifactCanvasMarks,
  TendArtifactInteraction,
  TendCanvasSnapshot,
  TendClientPort,
  TendSessionRefView,
} from "./client"
import {
  boardSidebarWidth,
  maxBoardSidebarWidth,
  minBoardSidebarWidth,
  minSessionWindowHeight,
  minSessionWindowWidth,
  SessionAttachmentWindow,
  sessionWindowFitsBoard,
  type SessionAttachmentWindowModel,
  type SessionWindowArtifacts,
  type SessionWindowGeometry,
  type SessionWindowResizeEdge,
} from "./SessionAttachmentWindow"

export type AttachmentWindowRetention = "canvas" | "independent"

export type OpenAttachmentWindowInput = {
  readonly attachmentId: string
  readonly title: string
  readonly contextTitle?: string
  readonly retention: AttachmentWindowRetention
  /** Open with the board already showing — the canvas chip's route, where the
   * user asked for the board specifically rather than for the session. */
  readonly revealBoard?: boolean
}

export type AttachmentWindowManagerHandle = {
  readonly open: (input: OpenAttachmentWindowInput) => void
  readonly minimizeTopmost: () => boolean
}

export type AttachmentWindowClosed = {
  readonly attachmentId: string
  readonly retention: AttachmentWindowRetention
}

type ManagedAttachmentWindow = SessionAttachmentWindowModel & {
  readonly retention: AttachmentWindowRetention
}

type WindowDragCandidate = {
  readonly attachmentId: string
  readonly pointerId: number
  readonly startX: number
  readonly startY: number
  readonly originX: number
  readonly originY: number
}

type WindowResizeCandidate = {
  readonly attachmentId: string
  readonly pointerId: number
  readonly edge: SessionWindowResizeEdge
  readonly startX: number
  readonly startY: number
  readonly origin: WindowRect
}

type BoardResizeCandidate = {
  readonly attachmentId: string
  readonly pointerId: number
  readonly startX: number
  readonly originWidth: number
}

type WindowRect = Pick<SessionWindowGeometry, "x" | "y" | "width" | "height">

const minWindowWidth = minSessionWindowWidth
const minWindowHeight = minSessionWindowHeight

const clampWindowPosition = (
  x: number,
  y: number,
  width: number,
  height: number,
) => ({
  x: Math.max(12, Math.min(window.innerWidth - width - 12, x)),
  y: Math.max(68, Math.min(window.innerHeight - height - 12, y)),
})

/** Grows the dragged edges by the pointer delta while the opposite edge stays
 * where it was — the north and west edges therefore move the origin too. */
const resizeWindowRect = (
  origin: WindowRect,
  edge: SessionWindowResizeEdge,
  dx: number,
  dy: number,
): WindowRect => {
  const right = origin.x + origin.width
  const bottom = origin.y + origin.height
  const rect = { ...origin }
  if (edge.includes("w")) {
    rect.x = Math.max(12, Math.min(origin.x + dx, right - minWindowWidth))
    rect.width = right - rect.x
  }
  if (edge.includes("n")) {
    rect.y = Math.max(68, Math.min(origin.y + dy, bottom - minWindowHeight))
    rect.height = bottom - rect.y
  }
  if (edge.includes("e")) {
    rect.width = Math.max(
      minWindowWidth,
      Math.min(window.innerWidth - rect.x - 12, origin.width + dx),
    )
  }
  if (edge.includes("s")) {
    rect.height = Math.max(
      minWindowHeight,
      Math.min(window.innerHeight - rect.y - 12, origin.height + dy),
    )
  }
  return rect
}

const clampBoardWidth = (geometry: SessionWindowGeometry, width: number) =>
  Math.max(
    minBoardSidebarWidth,
    Math.min(maxBoardSidebarWidth(geometry), Math.round(width)),
  )

/** Grows a too-narrow window to hold the terminal and the board side by side,
 * as far as the viewport allows, keeping it on screen. */
const widenForBoard = (
  geometry: SessionWindowGeometry,
  boardWidth: number,
): SessionWindowGeometry => {
  const width = Math.max(
    geometry.width,
    Math.min(minWindowWidth + boardWidth, window.innerWidth - 24),
  )
  return {
    ...geometry,
    width,
    ...clampWindowPosition(geometry.x, geometry.y, width, geometry.height),
  }
}

export const AttachmentWindowManager = forwardRef<
  AttachmentWindowManagerHandle,
  {
    readonly client: TendClientPort
    readonly appearance: TendAppearance
    readonly appVisible: boolean
    readonly snapshot: TendCanvasSnapshot | undefined
    /** The board each session keeps, keyed by attachmentId. A window slides its
     * board in when it is calling on arrival or written to while open. */
    readonly sessionArtifacts?: Readonly<Record<string, SessionWindowArtifacts>>
    readonly onBoardInteract?: (
      sessionId: string,
      interaction: TendArtifactInteraction,
    ) => Promise<void>
    readonly onBoardMarks?: (
      sessionId: string,
      marks: TendArtifactCanvasMarks,
    ) => Promise<unknown>
    readonly onOpenSession?: (sessionId: string) => void
    readonly resolveSessionRef?: (
      sessionId: string,
    ) => TendSessionRefView | undefined
    readonly onClosed: (event: AttachmentWindowClosed) => void
    readonly onWindowCountChange?: (count: number) => void
    /** The attachment ids with an open window — the per-session engagement
     * signal the board attention model suppresses calls with. */
    readonly onOpenAttachmentsChange?: (
      attachmentIds: readonly string[],
    ) => void
  }
>(function AttachmentWindowManager(
  {
    client,
    appearance,
    appVisible,
    snapshot,
    sessionArtifacts,
    onBoardInteract,
    onBoardMarks,
    onOpenSession,
    resolveSessionRef,
    onClosed,
    onWindowCountChange,
    onOpenAttachmentsChange,
  },
  ref,
) {
  const [windows, setWindows] = useState<readonly ManagedAttachmentWindow[]>([])
  const windowsRef = useRef(windows)
  const windowDrag = useRef<WindowDragCandidate | null>(null)
  const windowResize = useRef<WindowResizeCandidate | null>(null)
  const boardResize = useRef<BoardResizeCandidate | null>(null)
  // The width the user last settled on, so the next window they open agrees
  // with the one they just sized rather than snapping back to the default.
  const preferredBoardWidth = useRef(boardSidebarWidth)
  const nextZ = useRef(20)
  const onClosedRef = useRef(onClosed)
  const sessionArtifactsRef = useRef(sessionArtifacts)
  windowsRef.current = windows
  onClosedRef.current = onClosed
  sessionArtifactsRef.current = sessionArtifacts

  useEffect(() => {
    onWindowCountChange?.(windows.length)
  }, [onWindowCountChange, windows.length])

  useEffect(() => {
    onOpenAttachmentsChange?.(
      windows.map((sessionWindow) => sessionWindow.attachmentId),
    )
  }, [onOpenAttachmentsChange, windows])

  useEffect(() => {
    if (snapshot === undefined) return
    const activeAttachments = new Map(
      snapshot.contexts.flatMap((context) =>
        context.sessions.map((session) => [
          session.attachmentId,
          {
            contextTitle: context.title,
            title: session.displayName ?? session.id,
          },
        ] as const),
      ),
    )
    setWindows((current) => {
      let changed = false
      const next = current.flatMap((sessionWindow) => {
        if (sessionWindow.retention === "independent") return [sessionWindow]
        const active = activeAttachments.get(sessionWindow.attachmentId)
        if (active === undefined) {
          changed = true
          return []
        }
        if (
          active.contextTitle === sessionWindow.contextTitle &&
          active.title === sessionWindow.title
        ) return [sessionWindow]
        changed = true
        return [{
          ...sessionWindow,
          contextTitle: active.contextTitle,
          title: active.title,
        }]
      })
      return changed ? next : current
    })
  }, [snapshot])

  // Reveal on write. A fingerprint this window has not decided about yet slides
  // the board in; a window that merely arrived onto already-written work reveals
  // it only when the board is calling — an unanswered `ask`, the same signal the
  // canvas chip pulses on. Dismissing sets no new seen fingerprint, so the board
  // stays closed until the next write.
  useEffect(() => {
    if (sessionArtifacts === undefined) return
    setWindows((current) => {
      let changed = false
      const next = current.map((sessionWindow) => {
        const board = sessionArtifacts[sessionWindow.attachmentId]
        // Nothing to decide until the documents are in hand: acting on a bare
        // fingerprint change would slide an empty column in ahead of content.
        if (board === undefined || board.views.length === 0) return sessionWindow
        if (board.fingerprint !== sessionWindow.boardSeenFingerprint) {
          changed = true
          return {
            ...sessionWindow,
            boardOpen: true,
            boardSeenFingerprint: board.fingerprint,
            boardArrivalPending: false,
          }
        }
        if (!sessionWindow.boardArrivalPending) return sessionWindow
        changed = true
        return {
          ...sessionWindow,
          boardOpen: board.hasAsk,
          boardArrivalPending: false,
        }
      })
      return changed ? next : current
    })
    // `windows` is a dependency because a window that opens between board
    // updates still has an arrival to decide. The pass returns the identical
    // array when there is nothing to change, so it converges in one round.
  }, [sessionArtifacts, windows])

  useEffect(() => {
    const resizeWindow = (event: PointerEvent) => {
      const candidate = windowResize.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      event.preventDefault()
      const rect = resizeWindowRect(
        candidate.origin,
        candidate.edge,
        event.clientX - candidate.startX,
        event.clientY - candidate.startY,
      )
      setWindows((current) => {
        const target = current.find(
          (sessionWindow) =>
            sessionWindow.attachmentId === candidate.attachmentId,
        )
        // A pointer that travels past a clamp keeps reporting the same rect;
        // reusing the state array there keeps the drag from re-rendering.
        if (
          target === undefined ||
          target.geometry.maximized ||
          (target.geometry.x === rect.x &&
            target.geometry.y === rect.y &&
            target.geometry.width === rect.width &&
            target.geometry.height === rect.height)
        ) {
          return current
        }
        return current.map((sessionWindow) =>
          sessionWindow === target
            ? {
                ...sessionWindow,
                geometry: { ...sessionWindow.geometry, ...rect },
              }
            : sessionWindow,
        )
      })
    }
    const moveWindow = (event: PointerEvent) => {
      const candidate = windowDrag.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      event.preventDefault()
      setWindows((current) => {
        const target = current.find(
          (sessionWindow) =>
            sessionWindow.attachmentId === candidate.attachmentId,
        )
        if (target === undefined) return current
        const { width, height } = target.geometry
        const position = clampWindowPosition(
          candidate.originX + event.clientX - candidate.startX,
          candidate.originY + event.clientY - candidate.startY,
          width,
          height,
        )
        // A pointer that travels past a clamp keeps reporting the same origin;
        // reusing the state array there keeps the drag from re-rendering the
        // terminal. It also keeps `windows` from changing identity, which is
        // what re-fires the effect that reports open attachments outward —
        // `map` returns a fresh array even when every element is untouched.
        if (
          target.geometry.x === position.x &&
          target.geometry.y === position.y
        ) {
          return current
        }
        return current.map((sessionWindow) =>
          sessionWindow === target
            ? {
                ...sessionWindow,
                geometry: { ...sessionWindow.geometry, ...position },
              }
            : sessionWindow,
        )
      })
    }
    // The board grows toward the left, so a leftward drag is a wider board.
    const resizeBoard = (event: PointerEvent) => {
      const candidate = boardResize.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      event.preventDefault()
      setWindows((current) =>
        current.map((sessionWindow) => {
          if (sessionWindow.attachmentId !== candidate.attachmentId) {
            return sessionWindow
          }
          const width = clampBoardWidth(
            sessionWindow.geometry,
            candidate.originWidth - (event.clientX - candidate.startX),
          )
          preferredBoardWidth.current = width
          // A pointer past the clamp keeps reporting the same width; reusing
          // the window there keeps the drag from re-rendering the terminal.
          return width === sessionWindow.boardWidth
            ? sessionWindow
            : { ...sessionWindow, boardWidth: width }
        }),
      )
    }
    const dragWindow = (event: PointerEvent) => {
      resizeWindow(event)
      resizeBoard(event)
      moveWindow(event)
    }
    const finishWindowDrag = (event: PointerEvent) => {
      if (windowDrag.current?.pointerId === event.pointerId) {
        windowDrag.current = null
      }
      if (windowResize.current?.pointerId === event.pointerId) {
        windowResize.current = null
      }
      if (boardResize.current?.pointerId === event.pointerId) {
        boardResize.current = null
      }
    }
    const clearWindowDrag = () => {
      windowDrag.current = null
      windowResize.current = null
      boardResize.current = null
    }
    window.addEventListener("pointermove", dragWindow, { passive: false })
    window.addEventListener("pointerup", finishWindowDrag)
    window.addEventListener("pointercancel", finishWindowDrag)
    window.addEventListener("blur", clearWindowDrag)
    return () => {
      window.removeEventListener("pointermove", dragWindow)
      window.removeEventListener("pointerup", finishWindowDrag)
      window.removeEventListener("pointercancel", finishWindowDrag)
      window.removeEventListener("blur", clearWindowDrag)
    }
  }, [])

  const raise = useCallback((attachmentId: string) => {
    const zIndex = ++nextZ.current
    setWindows((current) =>
      current.map((sessionWindow) =>
        sessionWindow.attachmentId === attachmentId
          ? { ...sessionWindow, zIndex }
          : sessionWindow,
      ),
    )
  }, [])

  const open = useCallback(({
    attachmentId,
    title,
    contextTitle,
    retention,
    revealBoard = false,
  }: OpenAttachmentWindowInput) => {
    const zIndex = ++nextZ.current
    setWindows((current) => {
      if (
        current.some(
          (sessionWindow) => sessionWindow.attachmentId === attachmentId,
        )
      ) {
        return current.map((sessionWindow) =>
          sessionWindow.attachmentId === attachmentId
            ? {
                ...sessionWindow,
                minimized: false,
                zIndex,
                ...(revealBoard
                  ? {
                      boardOpen: true,
                      boardArrivalPending: false,
                      geometry: sessionWindowFitsBoard(
                        sessionWindow.geometry,
                        sessionWindow.boardWidth,
                      )
                        ? sessionWindow.geometry
                        : widenForBoard(
                            sessionWindow.geometry,
                            sessionWindow.boardWidth,
                          ),
                    }
                  : {}),
              }
            : sessionWindow,
        )
      }
      const defaultWidth = Math.min(
        680,
        window.innerWidth - 64,
        Math.max(560, Math.round(window.innerWidth * 0.38)),
      )
      // Opening *for* the board means the window has to be able to hold it; the
      // default floating width cannot.
      const width = revealBoard
        ? Math.max(
            defaultWidth,
            Math.min(
              minWindowWidth + preferredBoardWidth.current,
              window.innerWidth - 24,
            ),
          )
        : defaultWidth
      const height = Math.min(
        490,
        window.innerHeight - 138,
        Math.max(380, Math.round(window.innerHeight * 0.49)),
      )
      const secondWindow =
        current.length === 1 && window.innerWidth >= width * 2 + 64
      const offset = current.length * 36
      const canvasTop = 56
      // What this window is arriving to, straight off the canvas snapshot —
      // known now, unlike the documents, so a later write can be told apart
      // from the work that was already there.
      const arrivedAt =
        sessionArtifactsRef.current?.[attachmentId]?.fingerprint
      return [
        ...current,
        {
          attachmentId,
          title,
          contextTitle,
          retention,
          minimized: false,
          zIndex,
          boardOpen: revealBoard,
          boardArrivalPending: !revealBoard && arrivedAt !== undefined,
          boardWidth: preferredBoardWidth.current,
          ...(arrivedAt === undefined
            ? {}
            : { boardSeenFingerprint: arrivedAt }),
          geometry: {
            x: secondWindow
              ? Math.max(24, window.innerWidth - width * 2 - 20)
              : Math.max(24, window.innerWidth - width - 38 - offset),
            y: secondWindow
              ? canvasTop + Math.min(
                  230,
                  Math.max(24, window.innerHeight - 56 - height - 16),
                )
              : canvasTop + Math.max(24, 62 + offset),
            width,
            height,
            maximized: false,
          },
        },
      ]
    })
  }, [])

  const beginMove = useCallback((
    event: React.PointerEvent<HTMLElement>,
    sessionWindow: SessionAttachmentWindowModel,
  ) => {
    if (event.button !== 0 || sessionWindow.geometry.maximized) return
    event.preventDefault()
    raise(sessionWindow.attachmentId)
    windowDrag.current = {
      attachmentId: sessionWindow.attachmentId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: sessionWindow.geometry.x,
      originY: sessionWindow.geometry.y,
    }
  }, [raise])

  const beginResize = useCallback((
    event: React.PointerEvent<HTMLElement>,
    sessionWindow: SessionAttachmentWindowModel,
    edge: SessionWindowResizeEdge,
  ) => {
    if (event.button !== 0 || sessionWindow.geometry.maximized) return
    event.preventDefault()
    // Capture keeps a fast drag that outruns the grip on the same gesture.
    event.currentTarget.setPointerCapture?.(event.pointerId)
    raise(sessionWindow.attachmentId)
    const { x, y, width, height } = sessionWindow.geometry
    windowResize.current = {
      attachmentId: sessionWindow.attachmentId,
      pointerId: event.pointerId,
      edge,
      startX: event.clientX,
      startY: event.clientY,
      origin: { x, y, width, height },
    }
  }, [raise])

  const moveWindowBy = useCallback((
    attachmentId: string,
    dx: number,
    dy: number,
  ) => {
    setWindows((current) =>
      current.map((sessionWindow) => {
        if (
          sessionWindow.attachmentId !== attachmentId ||
          sessionWindow.geometry.maximized
        ) {
          return sessionWindow
        }
        const { x, y, width, height } = sessionWindow.geometry
        return {
          ...sessionWindow,
          geometry: {
            ...sessionWindow.geometry,
            ...clampWindowPosition(x + dx, y + dy, width, height),
          },
        }
      }),
    )
  }, [])

  const resizeWindowBy = useCallback((
    attachmentId: string,
    dw: number,
    dh: number,
  ) => {
    setWindows((current) =>
      current.map((sessionWindow) => {
        if (
          sessionWindow.attachmentId !== attachmentId ||
          sessionWindow.geometry.maximized
        ) {
          return sessionWindow
        }
        const { x, y, width, height } = sessionWindow.geometry
        return {
          ...sessionWindow,
          geometry: {
            ...sessionWindow.geometry,
            width: Math.max(
              minWindowWidth,
              Math.min(window.innerWidth - x - 12, width + dw),
            ),
            height: Math.max(
              minWindowHeight,
              Math.min(window.innerHeight - y - 12, height + dh),
            ),
          },
        }
      }),
    )
  }, [])

  const toggleMaximize = useCallback((attachmentId: string) => {
    setWindows((current) =>
      current.map((sessionWindow) =>
        sessionWindow.attachmentId === attachmentId
          ? {
              ...sessionWindow,
              minimized: false,
              zIndex: ++nextZ.current,
              geometry: {
                ...sessionWindow.geometry,
                maximized: !sessionWindow.geometry.maximized,
              },
            }
          : sessionWindow,
      ),
    )
  }, [])

  const beginBoardResize = useCallback((
    event: React.PointerEvent<HTMLElement>,
    sessionWindow: SessionAttachmentWindowModel,
  ) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    raise(sessionWindow.attachmentId)
    boardResize.current = {
      attachmentId: sessionWindow.attachmentId,
      pointerId: event.pointerId,
      startX: event.clientX,
      originWidth: sessionWindow.boardWidth,
    }
  }, [raise])

  const resizeBoardBy = useCallback((attachmentId: string, dw: number) => {
    setWindows((current) =>
      current.map((sessionWindow) => {
        if (sessionWindow.attachmentId !== attachmentId) return sessionWindow
        const width = clampBoardWidth(
          sessionWindow.geometry,
          sessionWindow.boardWidth + dw,
        )
        preferredBoardWidth.current = width
        return width === sessionWindow.boardWidth
          ? sessionWindow
          : { ...sessionWindow, boardWidth: width }
      }),
    )
  }, [])

  const toggleBoard = useCallback((attachmentId: string) => {
    setWindows((current) =>
      current.map((sessionWindow) => {
        if (sessionWindow.attachmentId !== attachmentId) return sessionWindow
        const board = sessionArtifactsRef.current?.[attachmentId]
        const fits = sessionWindowFitsBoard(
          sessionWindow.geometry,
          sessionWindow.boardWidth,
        )
        const showing =
          sessionWindow.boardOpen && (board?.views.length ?? 0) > 0 && fits
        // Either way the user has now decided for themselves, so the pending
        // arrival must not land later and overrule them.
        if (showing) {
          return {
            ...sessionWindow,
            boardOpen: false,
            boardArrivalPending: false,
          }
        }
        // Asking for a board the window is too narrow to hold widens the window
        // rather than dead-ending on a pulse the click cannot clear.
        return {
          ...sessionWindow,
          boardOpen: true,
          boardArrivalPending: false,
          geometry: fits
            ? sessionWindow.geometry
            : widenForBoard(sessionWindow.geometry, sessionWindow.boardWidth),
        }
      }),
    )
  }, [])

  const minimize = useCallback((attachmentId: string) => {
    setWindows((current) =>
      current.map((sessionWindow) =>
        sessionWindow.attachmentId === attachmentId
          ? { ...sessionWindow, minimized: true }
          : sessionWindow,
      ),
    )
  }, [])

  const minimizeTopmost = useCallback(() => {
    const visible = windowsRef.current.filter(
      (sessionWindow) => !sessionWindow.minimized,
    )
    if (visible.length === 0) return false
    const topmost = visible.reduce((current, candidate) =>
      candidate.zIndex > current.zIndex ? candidate : current,
    )
    minimize(topmost.attachmentId)
    return true
  }, [minimize])

  useImperativeHandle(
    ref,
    () => ({ open, minimizeTopmost }),
    [open, minimizeTopmost],
  )

  const close = useCallback((attachmentId: string) => {
    const closing = windowsRef.current.find(
      (sessionWindow) => sessionWindow.attachmentId === attachmentId,
    )
    if (closing === undefined) return
    windowsRef.current = windowsRef.current.filter(
      (sessionWindow) => sessionWindow.attachmentId !== attachmentId,
    )
    setWindows((current) =>
      current.filter(
        (sessionWindow) => sessionWindow.attachmentId !== attachmentId,
      ),
    )
    onClosedRef.current({
      attachmentId,
      retention: closing.retention,
    })
  }, [])

  return (
    <div className="session-window-layer" aria-label="Open session windows">
      {windows.map((sessionWindow) => (
        <SessionAttachmentWindow
          key={sessionWindow.attachmentId}
          client={client}
          appearance={appearance}
          appVisible={appVisible}
          sessionWindow={sessionWindow}
          {...(sessionArtifacts?.[sessionWindow.attachmentId] === undefined
            ? {}
            : { board: sessionArtifacts[sessionWindow.attachmentId] })}
          onToggleBoard={toggleBoard}
          onBoardResizeStart={beginBoardResize}
          onBoardResizeBy={resizeBoardBy}
          {...(onBoardInteract === undefined ? {} : { onBoardInteract })}
          {...(onBoardMarks === undefined ? {} : { onBoardMarks })}
          {...(onOpenSession === undefined ? {} : { onOpenSession })}
          {...(resolveSessionRef === undefined ? {} : { resolveSessionRef })}
          onRaise={raise}
          onMoveStart={beginMove}
          onResizeStart={beginResize}
          onMoveBy={moveWindowBy}
          onResizeBy={resizeWindowBy}
          onMaximize={toggleMaximize}
          onMinimize={minimize}
          onClose={close}
        />
      ))}
    </div>
  )
})

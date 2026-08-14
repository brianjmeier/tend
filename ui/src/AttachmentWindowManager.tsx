/**
 * The layer of floating session windows, and the only thing that owns their
 * geometry. Windows are opened through the imperative handle, keyed by the
 * attachment they hold, and stacked in the order the user last touched them.
 *
 * Two ways a window can leave. `board` retention means the window is the
 * board's own: it belongs to a session on the snapshot, and it goes when that
 * session does. `independent` means someone asked for the window itself — it
 * stays until it is closed by hand, whatever the snapshot says. Only a hand
 * close reports outward through `onClosed`; reconciliation is silent, because
 * nobody asked for it.
 */

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react"

import type { TendAppearance } from "./appearance"
import type { TendBoardSnapshot, TendClientPort } from "./client"
import {
  minSessionWindowHeight,
  minSessionWindowWidth,
  SessionAttachmentWindow,
  type SessionAttachmentWindowModel,
  type SessionWindowGeometry,
  type SessionWindowResizeEdge,
} from "./SessionAttachmentWindow"

export type AttachmentWindowRetention = "board" | "independent"

export type OpenAttachmentWindowInput = {
  readonly attachmentId: string
  readonly title: string
  readonly contextTitle?: string
  readonly retention: AttachmentWindowRetention
}

export type AttachmentWindowManagerHandle = {
  readonly open: (input: OpenAttachmentWindowInput) => void
  readonly minimizeTopmost: () => boolean
  /** Closes the window holding this attachment, if one is open, without the
   *  hand-close ceremonies: no `onClosed` report (the file's invariant —
   *  only a hand close reports outward — holds) and no focus return, which
   *  would yank focus to a Board card exactly as the stage mounts. The
   *  stage calls it before embedding the same session: one attachment key
   *  has one owner, and the daemon refuses a second. */
  readonly handBack: (attachmentId: string) => void
}

export type AttachmentWindowClosed = {
  readonly attachmentId: string
  readonly retention: AttachmentWindowRetention
}

type ManagedAttachmentWindow = SessionAttachmentWindowModel & {
  readonly retention: AttachmentWindowRetention
  readonly returnFocus: HTMLElement | null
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

type WindowRect = Pick<SessionWindowGeometry, "x" | "y" | "width" | "height">

const clampWindowPosition = (
  x: number,
  y: number,
  width: number,
  height: number,
) => ({
  x: Math.max(12, Math.min(window.innerWidth - width - 12, x)),
  y: Math.max(68, Math.min(window.innerHeight - height - 12, y)),
})

const shrinkIfFullScreen = (
  sessionWindow: ManagedAttachmentWindow,
): ManagedAttachmentWindow =>
  sessionWindow.geometry.maximized
    ? {
        ...sessionWindow,
        geometry: { ...sessionWindow.geometry, maximized: false },
      }
    : sessionWindow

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
    rect.x = Math.max(12, Math.min(origin.x + dx, right - minSessionWindowWidth))
    rect.width = right - rect.x
  }
  if (edge.includes("n")) {
    rect.y = Math.max(68, Math.min(origin.y + dy, bottom - minSessionWindowHeight))
    rect.height = bottom - rect.y
  }
  if (edge.includes("e")) {
    rect.width = Math.max(
      minSessionWindowWidth,
      Math.min(window.innerWidth - rect.x - 12, origin.width + dx),
    )
  }
  if (edge.includes("s")) {
    rect.height = Math.max(
      minSessionWindowHeight,
      Math.min(window.innerHeight - rect.y - 12, origin.height + dy),
    )
  }
  return rect
}

export const AttachmentWindowManager = forwardRef<
  AttachmentWindowManagerHandle,
  {
    readonly client: TendClientPort
    readonly appearance: TendAppearance
    readonly appVisible: boolean
    readonly snapshot: TendBoardSnapshot | undefined
    readonly onClosed: (event: AttachmentWindowClosed) => void
    readonly onWindowCountChange?: (count: number) => void
    readonly onFullScreenChange?: (fullScreen: boolean) => void
  }
>(function AttachmentWindowManager(
  {
    client,
    appearance,
    appVisible,
    snapshot,
    onClosed,
    onWindowCountChange,
    onFullScreenChange,
  },
  ref,
) {
  const [windows, setWindows] = useState<readonly ManagedAttachmentWindow[]>([])
  const windowsRef = useRef(windows)
  const windowDrag = useRef<WindowDragCandidate | null>(null)
  const windowResize = useRef<WindowResizeCandidate | null>(null)
  const nextZ = useRef(20)
  const onClosedRef = useRef(onClosed)
  windowsRef.current = windows
  onClosedRef.current = onClosed
  const fullScreen = windows.some(
    (sessionWindow) =>
      !sessionWindow.minimized && sessionWindow.geometry.maximized,
  )

  useEffect(() => {
    onWindowCountChange?.(windows.length)
  }, [onWindowCountChange, windows.length])

  useEffect(() => {
    onFullScreenChange?.(fullScreen)
  }, [fullScreen, onFullScreenChange])

  // What the snapshot says about the sessions the open windows hold: a title
  // that has been renamed follows it, and a `board` window whose session has
  // left the snapshot goes with it.
  useEffect(() => {
    if (snapshot === undefined) return
    // Keyed by session id, which is what a window's `attachmentId` holds — the
    // PTY a session answers on is the session itself, until take-over hands out
    // attachment ids of its own.
    const liveSessions = new Map(
      snapshot.contexts.flatMap((context) =>
        context.sessions.map((session) => [
          session.id,
          { contextTitle: context.title, title: session.displayName },
        ] as const),
      ),
    )
    setWindows((current) => {
      let changed = false
      const next = current.flatMap((sessionWindow) => {
        if (sessionWindow.retention === "independent") return [sessionWindow]
        const live = liveSessions.get(sessionWindow.attachmentId)
        if (live === undefined) {
          changed = true
          return []
        }
        if (
          live.contextTitle === sessionWindow.contextTitle &&
          live.title === sessionWindow.title
        ) return [sessionWindow]
        changed = true
        return [{
          ...sessionWindow,
          contextTitle: live.contextTitle,
          title: live.title,
        }]
      })
      return changed ? next : current
    })
  }, [snapshot])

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
    const dragWindow = (event: PointerEvent) => {
      resizeWindow(event)
      moveWindow(event)
    }
    const finishWindowDrag = (event: PointerEvent) => {
      if (windowDrag.current?.pointerId === event.pointerId) {
        windowDrag.current = null
      }
      if (windowResize.current?.pointerId === event.pointerId) {
        windowResize.current = null
      }
    }
    const clearWindowDrag = () => {
      windowDrag.current = null
      windowResize.current = null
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
  }: OpenAttachmentWindowInput) => {
    const zIndex = ++nextZ.current
    const returnFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    setWindows((current) => {
      // Opening what is already open raises it and un-minimizes it. The title
      // it arrives with is dropped: the snapshot keeps the open window current,
      // and this caller's copy may be the stale one.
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
                returnFocus,
                geometry: { ...sessionWindow.geometry, maximized: true },
              }
            : shrinkIfFullScreen(sessionWindow),
        )
      }
      const width = Math.min(
        680,
        window.innerWidth - 64,
        Math.max(560, Math.round(window.innerWidth * 0.38)),
      )
      const height = Math.min(
        490,
        window.innerHeight - 138,
        Math.max(380, Math.round(window.innerHeight * 0.49)),
      )
      const secondWindow =
        current.length === 1 && window.innerWidth >= width * 2 + 64
      const offset = current.length * 36
      const boardTop = 56
      return [
        ...current.map(shrinkIfFullScreen),
        {
          attachmentId,
          title,
          contextTitle,
          retention,
          returnFocus,
          minimized: false,
          zIndex,
          geometry: {
            x: secondWindow
              ? Math.max(24, window.innerWidth - width * 2 - 20)
              : Math.max(24, window.innerWidth - width - 38 - offset),
            y: secondWindow
              ? boardTop + Math.min(
                  230,
                  Math.max(24, window.innerHeight - 56 - height - 16),
                )
              : boardTop + Math.max(24, 62 + offset),
            width,
            height,
            maximized: true,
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
              minSessionWindowWidth,
              Math.min(window.innerWidth - x - 12, width + dw),
            ),
            height: Math.max(
              minSessionWindowHeight,
              Math.min(window.innerHeight - y - 12, height + dh),
            ),
          },
        }
      }),
    )
  }, [])

  const toggleFullScreen = useCallback((attachmentId: string) => {
    setWindows((current) => {
      const target = current.find(
        (sessionWindow) => sessionWindow.attachmentId === attachmentId,
      )
      if (target === undefined) return current
      const maximize = !target.geometry.maximized
      return current.map((sessionWindow) => {
        if (sessionWindow === target) {
          return {
            ...sessionWindow,
            minimized: false,
            zIndex: ++nextZ.current,
            geometry: { ...sessionWindow.geometry, maximized: maximize },
          }
        }
        return maximize ? shrinkIfFullScreen(sessionWindow) : sessionWindow
      })
    })
  }, [])

  const minimize = useCallback((attachmentId: string) => {
    const target = windowsRef.current.find(
      (sessionWindow) => sessionWindow.attachmentId === attachmentId,
    )
    setWindows((current) =>
      current.map((sessionWindow) =>
        sessionWindow.attachmentId === attachmentId
          ? { ...sessionWindow, minimized: true }
          : sessionWindow,
      ),
    )
    queueMicrotask(() => target?.returnFocus?.focus())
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
    queueMicrotask(() => closing.returnFocus?.focus())
  }, [])

  const handBack = useCallback((attachmentId: string) => {
    if (
      !windowsRef.current.some(
        (sessionWindow) => sessionWindow.attachmentId === attachmentId,
      )
    ) {
      return
    }
    windowsRef.current = windowsRef.current.filter(
      (sessionWindow) => sessionWindow.attachmentId !== attachmentId,
    )
    setWindows((current) =>
      current.filter(
        (sessionWindow) => sessionWindow.attachmentId !== attachmentId,
      ),
    )
  }, [])

  useImperativeHandle(
    ref,
    () => ({ open, minimizeTopmost, handBack }),
    [open, minimizeTopmost, handBack],
  )

  return (
    <div className="session-window-layer" aria-label="Open session windows">
      {windows.map((sessionWindow) => (
        <SessionAttachmentWindow
          key={sessionWindow.attachmentId}
          client={client}
          appearance={appearance}
          appVisible={appVisible}
          sessionWindow={sessionWindow}
          onRaise={raise}
          onMoveStart={beginMove}
          onResizeStart={beginResize}
          onMoveBy={moveWindowBy}
          onResizeBy={resizeWindowBy}
          onToggleFullScreen={toggleFullScreen}
          onMinimize={minimize}
          onClose={close}
        />
      ))}
    </div>
  )
})

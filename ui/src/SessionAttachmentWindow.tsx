import { Maximize2, Minimize2, Minus, X } from "lucide-react"
import { useEffect, useRef } from "react"

import type { TendClientPort } from "./client"
import type { TendAppearance } from "./appearance"
import { IconActionButton } from "./controls"
import { TerminalAttachmentPanel } from "./TerminalAttachmentPanel"

export type SessionWindowGeometry = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly maximized: boolean
}

export type SessionAttachmentWindowModel = {
  readonly attachmentId: string
  readonly title: string
  readonly contextTitle?: string
  readonly geometry: SessionWindowGeometry
  readonly minimized: boolean
  readonly zIndex: number
}

const arrowKeyDeltas: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-16, 0],
  ArrowRight: [16, 0],
  ArrowUp: [0, -16],
  ArrowDown: [0, 16],
}

export function SessionAttachmentWindow({
  client,
  appearance,
  appVisible,
  sessionWindow,
  onRaise,
  onMoveStart,
  onGeometryChange,
  onMoveBy,
  onResizeBy,
  onMaximize,
  onMinimize,
  onClose,
}: {
  readonly client: TendClientPort
  readonly appearance: TendAppearance
  readonly appVisible: boolean
  readonly sessionWindow: SessionAttachmentWindowModel
  readonly onRaise: (attachmentId: string) => void
  readonly onMoveStart: (
    event: React.PointerEvent<HTMLElement>,
    sessionWindow: SessionAttachmentWindowModel,
  ) => void
  readonly onGeometryChange: (
    attachmentId: string,
    geometry: Pick<SessionWindowGeometry, "width" | "height">,
  ) => void
  readonly onMoveBy: (attachmentId: string, dx: number, dy: number) => void
  readonly onResizeBy: (attachmentId: string, dw: number, dh: number) => void
  readonly onMaximize: (attachmentId: string) => void
  readonly onMinimize: (attachmentId: string) => void
  readonly onClose: (attachmentId: string) => void
}) {
  const element = useRef<HTMLElement>(null)
  const { geometry } = sessionWindow

  useEffect(() => {
    const node = element.current
    if (
      node === null ||
      sessionWindow.minimized ||
      geometry.maximized ||
      typeof ResizeObserver === "undefined"
    ) {
      return
    }
    let width = geometry.width
    let height = geometry.height
    const observer = new ResizeObserver(([entry]) => {
      // `contentRect` excludes the paper frame. Writing those dimensions back
      // as border-box dimensions would shrink the window on every observation.
      const bounds = entry.target.getBoundingClientRect()
      const nextWidth = Math.round(bounds.width)
      const nextHeight = Math.round(bounds.height)
      if (nextWidth < 420 || nextHeight < 260) return
      if (nextWidth === width && nextHeight === height) return
      width = nextWidth
      height = nextHeight
      onGeometryChange(sessionWindow.attachmentId, {
        width: nextWidth,
        height: nextHeight,
      })
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [
    geometry.height,
    geometry.maximized,
    geometry.width,
    onGeometryChange,
    sessionWindow.attachmentId,
    sessionWindow.minimized,
  ])

  return (
    <section
      ref={element}
      role="dialog"
      aria-modal="false"
      className={`session-window${
        geometry.maximized ? " session-window--maximized" : ""
      }`}
      aria-label={`Session ${sessionWindow.title}`}
      data-attachment-id={sessionWindow.attachmentId}
      hidden={sessionWindow.minimized}
      style={
        geometry.maximized
          ? { zIndex: sessionWindow.zIndex }
          : {
              zIndex: sessionWindow.zIndex,
              left: geometry.x,
              top: geometry.y,
              width: geometry.width,
              height: geometry.height,
            }
      }
      onPointerDown={() => onRaise(sessionWindow.attachmentId)}
    >
      <header
        className="session-window__bar"
        role="group"
        tabIndex={0}
        aria-label={`Window frame for ${sessionWindow.title}. Arrow keys move the window; Shift plus arrow keys resize it.`}
        onFocus={() => onRaise(sessionWindow.attachmentId)}
        onPointerDown={(event) => onMoveStart(event, sessionWindow)}
        onKeyDown={(event) => {
          const delta = arrowKeyDeltas[event.key]
          if (delta === undefined || geometry.maximized) return
          event.preventDefault()
          event.stopPropagation()
          if (event.shiftKey) {
            onResizeBy(sessionWindow.attachmentId, delta[0], delta[1])
          } else {
            onMoveBy(sessionWindow.attachmentId, delta[0], delta[1])
          }
        }}
      >
        <h2
          title={
            sessionWindow.contextTitle === undefined
              ? sessionWindow.title
              : `${sessionWindow.contextTitle} / ${sessionWindow.title}`
          }
        >
          {sessionWindow.contextTitle === undefined ? null : (
            <>
              <span className="session-window__context">
                {sessionWindow.contextTitle}
              </span>
              {" / "}
            </>
          )}
          <span className="session-window__session">{sessionWindow.title}</span>
        </h2>
        <div className="session-window__actions">
          <IconActionButton
            large
            label={`Return to canvas from ${sessionWindow.title}`}
            title="Return to canvas"
            onClick={() => onMinimize(sessionWindow.attachmentId)}
          >
            <Minus size={18} aria-hidden="true" />
          </IconActionButton>
          <IconActionButton
            large
            label={`${geometry.maximized ? "Restore" : "Maximize"} ${sessionWindow.title}`}
            title={geometry.maximized ? "Restore window" : "Maximize window"}
            onClick={() => onMaximize(sessionWindow.attachmentId)}
          >
            {geometry.maximized ? (
              <Minimize2 size={18} aria-hidden="true" />
            ) : (
              <Maximize2 size={18} aria-hidden="true" />
            )}
          </IconActionButton>
          <IconActionButton
            large
            label={`Close ${sessionWindow.title} window; the session keeps running`}
            title="Close window"
            onClick={() => onClose(sessionWindow.attachmentId)}
          >
            <X size={20} aria-hidden="true" />
          </IconActionButton>
        </div>
      </header>
      <TerminalAttachmentPanel
        client={client}
        appearance={appearance}
        attachmentId={sessionWindow.attachmentId}
        visible={appVisible && !sessionWindow.minimized}
        onTerminated={() => onClose(sessionWindow.attachmentId)}
      />
      <span className="session-window__resize-grip" aria-hidden="true" />
    </section>
  )
}

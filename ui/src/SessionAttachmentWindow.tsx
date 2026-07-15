import { Maximize2, Minimize2, Minus, X } from "lucide-react"
import { useEffect, useRef } from "react"

import type { TendClientPort } from "./client"
import type { TendAppearance } from "./appearance"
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

export function SessionAttachmentWindow({
  client,
  appearance,
  appVisible,
  sessionWindow,
  onRaise,
  onMoveStart,
  onGeometryChange,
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
        onPointerDown={(event) => onMoveStart(event, sessionWindow)}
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
          <button
            className="quiet-icon-button session-window__control"
            type="button"
            aria-label={`Return to canvas from ${sessionWindow.title}`}
            title="Return to canvas"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onMinimize(sessionWindow.attachmentId)}
          >
            <Minus size={18} aria-hidden="true" />
          </button>
          <button
            className="quiet-icon-button session-window__control"
            type="button"
            aria-label={`${geometry.maximized ? "Restore" : "Maximize"} ${sessionWindow.title}`}
            title={geometry.maximized ? "Restore window" : "Maximize window"}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onMaximize(sessionWindow.attachmentId)}
          >
            {geometry.maximized ? (
              <Minimize2 size={18} aria-hidden="true" />
            ) : (
              <Maximize2 size={18} aria-hidden="true" />
            )}
          </button>
          <button
            className="quiet-icon-button session-window__control"
            type="button"
            aria-label={`Close ${sessionWindow.title} window; the session keeps running`}
            title="Close window"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onClose(sessionWindow.attachmentId)}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      </header>
      <TerminalAttachmentPanel
        client={client}
        appearance={appearance}
        attachmentId={sessionWindow.attachmentId}
        visible={appVisible && !sessionWindow.minimized}
        onTerminated={() => onClose(sessionWindow.attachmentId)}
      />
    </section>
  )
}

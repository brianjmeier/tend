import { FitAddon } from "@xterm/addon-fit"
import { Terminal, type ITheme } from "@xterm/xterm"
import "@xterm/xterm/css/xterm.css"
import { useEffect, useRef, useState } from "react"

import type { TendClientPort } from "./client"
import type { TendAppearance } from "./appearance"
import {
  createTerminalAttachmentController,
  type TerminalAttachmentState,
  type TerminalSize,
} from "./terminal-attachment"

export const terminalSizeFor = (element: HTMLElement): TerminalSize => {
  const style =
    element.ownerDocument.defaultView?.getComputedStyle(element) ??
    element.style
  const pixels = (value: string) => Number.parseFloat(value) || 0
  const horizontalPadding =
    pixels(style.paddingLeft) + pixels(style.paddingRight)
  const verticalPadding =
    pixels(style.paddingTop) + pixels(style.paddingBottom)
  return {
    cols: Math.max(
      20,
      Math.min(240, Math.floor((element.clientWidth - horizontalPadding) / 8.5)),
    ),
    rows: Math.max(
      4,
      Math.min(100, Math.floor((element.clientHeight - verticalPadding) / 19)),
    ),
  }
}

const supportsTerminalCanvas = () => {
  try {
    const canvas = document.createElement("canvas")
    return canvas.getContext("2d") !== null
  } catch {
    return false
  }
}

const stateMessage = (state: TerminalAttachmentState) => {
  if (state.status === "connecting") return "Opening session…"
  if (state.status === "closed") return "This attachment has closed."
  if (state.status === "failed") return state.message
  return undefined
}

const attachmentTerminalThemes: Record<TendAppearance, ITheme> = {
  light: {
    background: "#fffaf2",
    foreground: "#202022",
    black: "#202022",
    red: "#8b2f2a",
    green: "#24643d",
    yellow: "#6f5500",
    blue: "#2653c5",
    magenta: "#7d327c",
    cyan: "#11646e",
    white: "#676460",
    brightBlack: "#4b4946",
    brightRed: "#a33e35",
    brightGreen: "#34744d",
    brightYellow: "#795d00",
    brightBlue: "#315fc8",
    brightMagenta: "#91458e",
    brightCyan: "#1d7480",
    brightWhite: "#202022",
    cursor: "#2653c5",
    selectionBackground: "#2653c533",
  },
  dark: {
    background: "#201e1a",
    foreground: "#f4ead9",
    black: "#201e1a",
    red: "#ef8b7d",
    green: "#9bcf8a",
    yellow: "#e3bd72",
    blue: "#86a8ff",
    magenta: "#d9a0d5",
    cyan: "#77c4ce",
    white: "#d8cdbd",
    brightBlack: "#b9ad9c",
    brightRed: "#ffafa3",
    brightGreen: "#b9e7a9",
    brightYellow: "#f0d28e",
    brightBlue: "#a8c0ff",
    brightMagenta: "#eab9e5",
    brightCyan: "#98dce3",
    brightWhite: "#fff8ec",
    cursor: "#a8c0ff",
    selectionBackground: "#86a8ff40",
  },
}

export const attachmentTerminalTheme = (appearance: TendAppearance) =>
  attachmentTerminalThemes[appearance]

export const applyTerminalAppearance = (
  terminal: Terminal,
  appearance: TendAppearance,
) => {
  terminal.options.theme = attachmentTerminalTheme(appearance)
}

const prefersReducedMotion = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches

export const createAttachmentTerminal = (appearance: TendAppearance = "light") =>
  new Terminal({
    cursorBlink: !prefersReducedMotion(),
    cursorStyle: "bar",
    fontFamily:
      'ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, monospace',
    fontSize: 14,
    lineHeight: 1.25,
    /* Zellij keeps mouse reporting on so the wheel scrolls the transcript, which
       hands plain drags to zellij instead of xterm. On macOS xterm only yields a
       local selection for Option+drag, and only when this is set — without it
       there is no way to select text for Cmd+C. */
    macOptionClickForcesSelection: true,
    minimumContrastRatio: 4.5,
    theme: attachmentTerminalTheme(appearance),
  })

export function TerminalAttachmentPanel({
  client,
  attachmentId,
  appearance,
  visible,
  onTerminated,
}: {
  readonly client: TendClientPort
  readonly attachmentId: string
  readonly appearance: TendAppearance
  readonly visible: boolean
  readonly onTerminated: () => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const requestActive = useRef<(active: boolean) => void>(() => {})
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const onTerminatedRef = useRef(onTerminated)
  onTerminatedRef.current = onTerminated
  const [state, setState] = useState<TerminalAttachmentState>({
    status: "connecting",
  })

  useEffect(() => {
    const element = host.current
    if (element === null) return
    let disposed = false
    let requestedActive = false
    let attachmentStarted = false
    let detachScheduled = false
    let terminationSuppressed = false
    let lifecycle: Promise<void> | undefined
    const terminal = supportsTerminalCanvas()
      ? createAttachmentTerminal(appearance)
      : null
    const fitAddon = terminal === null ? null : new FitAddon()
    terminalRef.current = terminal
    if (fitAddon !== null) terminal?.loadAddon(fitAddon)
    terminal?.open(element)
    const measure = () => {
      if (terminal === null || fitAddon === null) return terminalSizeFor(element)
      fitAddon.fit()
      return { cols: terminal.cols, rows: terminal.rows }
    }
    const nextController = createTerminalAttachmentController({
      attachment: client.attachment,
      output: { write: (value) => terminal?.write(value) },
      onStateChange: (nextState) => {
        if (disposed) return
        setState(nextState)
        if (
          !terminationSuppressed &&
          (nextState.status === "closed" || nextState.status === "failed")
        ) {
          onTerminatedRef.current()
        }
      },
    })
    const enqueue = (operation: () => Promise<void>) => {
      lifecycle =
        lifecycle === undefined ? operation() : lifecycle.then(operation)
    }
    const setActive = (active: boolean) => {
      if (disposed || requestedActive === active) return
      requestedActive = active
      if (!active) {
        terminationSuppressed = true
        if (!attachmentStarted || detachScheduled) return
        detachScheduled = true
        enqueue(async () => {
          await nextController.detach()
          attachmentStarted = false
          detachScheduled = false
        })
        return
      }
      enqueue(async () => {
        if (disposed || !requestedActive || attachmentStarted) return
        terminationSuppressed = false
        attachmentStarted = true
        await nextController.start(attachmentId, measure())
      })
    }
    requestActive.current = setActive
    const resize = () => {
      if (!requestedActive) return
      const size = measure()
      void nextController.resize(size)
    }
    const dataSubscription = terminal?.onData((input) => {
      void nextController.sendInput(input)
    })
    // Cmd/Ctrl +/-/0 zoom the terminal font; every other key reaches the session.
    terminal?.attachCustomKeyEventHandler((event) => {
      if (terminal === null) return true
      if (event.type !== "keydown" || !(event.metaKey || event.ctrlKey)) {
        return true
      }
      if (
        event.key !== "=" &&
        event.key !== "+" &&
        event.key !== "-" &&
        event.key !== "0"
      ) {
        return true
      }
      const current = terminal.options.fontSize ?? 14
      const next = event.key === "0"
        ? 14
        : Math.min(24, Math.max(10, current + (event.key === "-" ? -1 : 1)))
      if (next !== current) {
        terminal.options.fontSize = next
        fitAddon?.fit()
        if (requestedActive) {
          void nextController.resize({
            cols: terminal.cols,
            rows: terminal.rows,
          })
        }
      }
      return false
    })
    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(resize)
    resizeObserver?.observe(element)
    setActive(visibleRef.current)
    return () => {
      disposed = true
      requestActive.current = () => {}
      terminationSuppressed = true
      resizeObserver?.disconnect()
      dataSubscription?.dispose()
      terminal?.dispose()
      terminalRef.current = null
      enqueue(() => nextController.detach())
    }
  }, [attachmentId, client.attachment])

  useEffect(() => {
    if (terminalRef.current !== null) {
      applyTerminalAppearance(terminalRef.current, appearance)
    }
  }, [appearance])

  useEffect(() => {
    requestActive.current(visible)
  }, [visible])

  const message = stateMessage(state)
  return (
    <div className="terminal-panel">
      <div
        ref={host}
        className="terminal-panel__screen"
        role="log"
        aria-label="Live session terminal"
        aria-live="off"
      />
      {message === undefined ? null : (
        <p
          className={`terminal-panel__state terminal-panel__state--${state.status}`}
          role={state.status === "failed" ? "alert" : "status"}
        >
          {message}
        </p>
      )}
    </div>
  )
}

/**
 * A shell's terminal in its pane (page 5 G7/G8): xterm on the tokens —
 * paper behind, ink in front, mono — and the attach's states as the kit
 * says them: the leaf while it opens, ONE banner row (`attach failed ·
 * <machine>` · Retry) when it cannot, the last scrollback kept in muted ink
 * under it (h8: the last board dimmed, never emptied — g-q8 a). Retry
 * re-attaches in place.
 */

import { FitAddon } from "@xterm/addon-fit"
import { Terminal, type ITheme } from "@xterm/xterm"
import "@xterm/xterm/css/xterm.css"
import { useEffect, useRef, useState } from "react"

import type { TendClientPort } from "../../../protocol/src/client"
import type { TendAppearance } from "./appearance"
import { reducedMotionIsRequested } from "../../../kit/src/screen"
import { Banner, cx } from "../../../kit/src/index"
import { Wait } from "../../../kit/src/loader"
import { S2_DARK, S2_LIGHT } from "../../../kit/src/tokens"
import { useScreen } from "../../../kit/src/screen"
import { shortMachine } from "../sessions/names"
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

const attachmentTerminalTheme = (appearance: TendAppearance): ITheme => {
  const tokens = appearance === "dark" ? S2_DARK : S2_LIGHT
  return {
    background: tokens.paper,
    foreground: tokens.ink,
    cursor: tokens.accent,
    selectionBackground: `${tokens.accent}33`,
  }
}

const MAX_TERMINAL_INPUT_BYTES = 8_192

/** Bound each transport write after xterm has applied paste transformations. */
export const sendTerminalInput = async (
  send: (input: string) => Promise<void>,
  input: string,
) => {
  let chunk = ""
  let bytes = 0
  for (const character of input) {
    const codePoint = character.codePointAt(0)!
    const size =
      codePoint <= 0x7f
        ? 1
        : codePoint <= 0x7ff
          ? 2
          : codePoint <= 0xffff
            ? 3
            : 4
    if (bytes > 0 && bytes + size > MAX_TERMINAL_INPUT_BYTES) {
      await send(chunk)
      chunk = ""
      bytes = 0
    }
    chunk += character
    bytes += size
  }
  if (chunk) await send(chunk)
}

export const createTerminalInputQueue = (
  send: (input: string) => Promise<void>,
  canAccept: () => boolean,
  onError: (error: unknown) => void = () => {},
) => {
  let tail = Promise.resolve()
  let stopped = false
  return {
    write: (input: string) => {
      if (stopped || !canAccept()) return Promise.resolve()
      tail = tail
        .then(async () => {
          if (!stopped) await sendTerminalInput(send, input)
        })
        .catch(error => {
          stopped = true
          onError(error)
        })
      return tail
    },
    drain: () => tail,
  }
}

export const handleTerminalCopyShortcut = (
  event: Pick<KeyboardEvent, "type" | "key" | "ctrlKey" | "metaKey" | "preventDefault">,
  hasSelection: boolean,
  copy: () => void,
): boolean => {
  if (
    event.type !== "keydown" ||
    event.key.toLowerCase() !== "c" ||
    !event.ctrlKey ||
    event.metaKey ||
    !hasSelection
  ) return false
  event.preventDefault()
  copy()
  return true
}

export const applyTerminalAppearance = (
  terminal: Terminal,
  appearance: TendAppearance,
) => {
  terminal.options.theme = attachmentTerminalTheme(appearance)
}

export const createAttachmentTerminal = (appearance: TendAppearance = "light") =>
  new Terminal({
    cursorBlink: !reducedMotionIsRequested(),
    cursorStyle: "bar",
    /* The tokens' mono (lib.py MONO), at the drawn 12.5px / 1.5. */
    fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
    fontSize: 12.5,
    lineHeight: 1.5,
    /* Zellij keeps mouse reporting on so the wheel scrolls the transcript, which
       hands plain drags to zellij instead of xterm. On macOS xterm only yields a
       local selection for Option+drag, and only when this is set — without it
       there is no way to select text for Cmd+C. */
    macOptionClickForcesSelection: true,
    /* Let terminal applications own every ANSI/256/truecolor value. */
    minimumContrastRatio: 1,
    theme: attachmentTerminalTheme(appearance),
  })

export function TerminalAttachmentPanel({
  client,
  attachmentId,
  appearance,
  visible,
  machine,
  onTerminated,
  onStateChange,
}: {
  readonly client: TendClientPort
  readonly attachmentId: string
  readonly appearance: TendAppearance
  readonly visible: boolean
  /** The machine the shell runs on — the banner names it. */
  readonly machine?: string
  readonly onTerminated: () => void
  /** The attachment's state as it moves — the shell lifts 'failed' into
   *  the tab's dot and the header's word (G8, ledger 247). */
  readonly onStateChange?: (status: TerminalAttachmentState["status"]) => void
}) {
  const screen = useScreen()
  const touchControls = screen.kind !== "desktop" || document.documentElement.dataset.shell === "mobile"
  const host = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const sendInputRef = useRef<(input: string) => void>(() => {})
  const [controlArmed, setControlArmed] = useState(false)
  const controlRef = useRef(false)
  controlRef.current = controlArmed
  const requestActive = useRef<(active: boolean) => void>(() => {})
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const onTerminatedRef = useRef(onTerminated)
  onTerminatedRef.current = onTerminated
  const onStateChangeRef = useRef(onStateChange)
  onStateChangeRef.current = onStateChange
  const [state, setState] = useState<TerminalAttachmentState>({
    status: "connecting",
  })
  /* Retry: the attach starts over in place (the effect re-runs) — after
     the last controller's detach has settled, so a late detach of the same
     id never ends the new attachment (codex #3). */
  const [attempt, setAttempt] = useState(0)
  const parting = useRef<Promise<void>>(Promise.resolve())

  useEffect(() => {
    const element = host.current
    if (element === null) return
    let disposed = false
    let requestedActive = false
    let attachmentStarted = false
    let detachScheduled = false
    let terminationSuppressed = false
    let lifecycle: Promise<void> | undefined = parting.current
    const terminal = supportsTerminalCanvas()
      ? createAttachmentTerminal(appearance)
      : null
    const fitAddon = terminal === null ? null : new FitAddon()
    terminalRef.current = terminal
    if (fitAddon !== null) terminal?.loadAddon(fitAddon)
    terminal?.open(element)
    setState({ status: "connecting" })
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
        onStateChangeRef.current?.(nextState.status)
        if (
          !terminationSuppressed &&
          (nextState.status === "closed" || nextState.status === "failed")
        ) {
          onTerminatedRef.current()
        }
      },
    })
    const inputQueue = createTerminalInputQueue(
      input => nextController.sendInput(input),
      () =>
        !disposed &&
        !detachScheduled &&
        requestedActive &&
        nextController.getState().status === "ready",
      () => {
        if (disposed) return
        const failure: TerminalAttachmentState = {
          status: "failed",
          message: "Could not send terminal input. Retry the attachment.",
        }
        setState(failure)
        onStateChangeRef.current?.(failure.status)
      },
    )
    sendInputRef.current = input => { void inputQueue.write(input) }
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
          await inputQueue.drain()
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
      if (controlRef.current) {
        controlRef.current = false
        setControlArmed(false)
        if (input.length === 1 && /^[a-z@\[\]\\^_]$/i.test(input)) input = String.fromCharCode(input.toUpperCase().charCodeAt(0) & 31)
      }
      void inputQueue.write(input)
    })
    // xterm owns paste and its native context menu so paste normalization and
    // bracketed-paste mode stay intact. Route selected Ctrl+C through xterm's
    // native copy event; with no selection, Ctrl+C remains a terminal interrupt.
    terminal?.attachCustomKeyEventHandler((event) => {
      if (terminal === null) return true
      if (
        handleTerminalCopyShortcut(event, terminal.hasSelection(), () => {
          document.execCommand("copy")
        })
      ) return false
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
      const current = terminal.options.fontSize ?? 12.5
      const next = event.key === "0"
        ? 12.5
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
      sendInputRef.current = () => {}
      terminationSuppressed = true
      resizeObserver?.disconnect()
      dataSubscription?.dispose()
      terminal?.dispose()
      terminalRef.current = null
      enqueue(() => inputQueue.drain().then(() => nextController.detach()))
      parting.current = (lifecycle ?? Promise.resolve()).catch(() => {})
    }
  }, [attachmentId, client.attachment, attempt])

  useEffect(() => {
    if (terminalRef.current !== null) {
      applyTerminalAppearance(terminalRef.current, appearance)
    }
  }, [appearance])

  useEffect(() => {
    requestActive.current(visible)
  }, [visible])

  const lost = state.status === "failed" || state.status === "closed"
  const where = machine === undefined ? "" : ` · ${shortMachine(machine)}`
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-terminal="" data-terminal-state={state.status}>
      {state.status === "failed" ? (
        <Banner tone="lost" title={state.message} onRetry={() => setAttempt((count) => count + 1)}>
          {`attach failed${where}`}
        </Banner>
      ) : state.status === "closed" ? (
        <Banner tone="warn" onRetry={() => setAttempt((count) => count + 1)}>
          {`closed${where}`}
        </Banner>
      ) : null}
      {/* The wait IS the row: 32px while the leaf shows, settles and
          leaves; nothing at all otherwise. */}
      <Wait busy={state.status === "connecting"} size="sm" className="flex h-8 flex-none items-center px-5 text-ui text-muted">
        opening
      </Wait>
      <div
        ref={host}
        className={cx("min-h-0 flex-1 px-5 py-3 [&_.xterm]:h-full", lost && "opacity-50")}
        role="log"
        aria-label="Live session terminal"
        aria-live="off"
      />
      {touchControls ? (
        <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-t border-line px-2 py-1" role="toolbar" aria-label="Terminal keys">
          {[
            ["Esc", "Escape", "\u001b"], ["Tab", "Tab", "\t"], ["^C", "Interrupt (Ctrl+C)", "\u0003"],
            ["↑", "Arrow up", "\u001b[A"], ["↓", "Arrow down", "\u001b[B"],
          ].map(([label, name, input]) => (
            <button key={name} type="button" className="min-h-10 min-w-10 rounded px-2 font-mono text-ui text-ink hover:bg-hover disabled:opacity-40"
              aria-label={name} disabled={state.status !== "ready"} onPointerDown={event => event.preventDefault()}
              onClick={() => { controlRef.current = false; setControlArmed(false); sendInputRef.current(input!) }}>{label}</button>
          ))}
          <button type="button" className="min-h-10 min-w-10 rounded px-2 font-mono text-ui text-ink aria-pressed:bg-selected"
            aria-label="Control next key" aria-pressed={controlArmed} onPointerDown={event => event.preventDefault()}
            onClick={() => { setControlArmed(value => !value); terminalRef.current?.focus() }}>Ctrl</button>
          <button type="button" className="ml-auto min-h-10 rounded px-2 text-ui text-ink" aria-label="Show keyboard"
            onClick={() => terminalRef.current?.focus()}>Keyboard</button>
        </div>
      ) : null}
    </div>
  )
}

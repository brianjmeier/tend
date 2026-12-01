import { FitAddon } from "@xterm/addon-fit"
import { Terminal, type ITheme } from "@xterm/xterm"
import { useEffect, useRef, useState } from "react"

import { StandingBanner } from "../kit/banner"
import { cx, Icon } from "../kit/icons"
import { Loader } from "../kit/loader"
import type { Appearances, Face } from "../settings/appearance"
import { terminalController, type TerminalState } from "./controller"
import type { TerminalPort, TerminalSize } from "./port"
import { thrownWords } from "../../../../packages/world/src/index"

export const PAPER: Readonly<Record<Face, { readonly paper: string; readonly ink: string; readonly accent: string }>> = {
  light: { paper: "#e9eee3", ink: "#16221b", accent: "#35591d" },
  dark: { paper: "#151d18", ink: "#e6ede0", accent: "#94c468" },
}

export const FONT_SIZE = 12.5

const SMALLEST_FONT = 10

const LARGEST_FONT = 24

export const MOST_INPUT_BYTES = 8_192

export const terminalSizeFor = (element: HTMLElement): TerminalSize => {
  const style = element.ownerDocument.defaultView?.getComputedStyle(element) ?? element.style
  const pixels = (value: string): number => Number.parseFloat(value) || 0
  const across = pixels(style.paddingLeft) + pixels(style.paddingRight)
  const down = pixels(style.paddingTop) + pixels(style.paddingBottom)
  return {
    cols: Math.max(20, Math.min(240, Math.floor((element.clientWidth - across) / 8.5))),
    rows: Math.max(4, Math.min(100, Math.floor((element.clientHeight - down) / 19))),
  }
}

const supportsTerminalCanvas = (): boolean => {
  try {
    return document.createElement("canvas").getContext("2d") !== null
  } catch {
    return false
  }
}

const themeOf = (face: Face): ITheme => {
  const tokens = PAPER[face]
  return { background: tokens.paper, foreground: tokens.ink, cursor: tokens.accent, selectionBackground: `${tokens.accent}33` }
}

const utf8Size = (codePoint: number): number => {
  if (codePoint <= 0x7f) return 1
  if (codePoint <= 0x7ff) return 2
  return codePoint <= 0xffff ? 3 : 4
}

export const sendTerminalInput = async (send: (input: string) => Promise<void>, input: string): Promise<void> => {
  let chunk = ""
  let bytes = 0
  for (const character of input) {
    const size = utf8Size(character.codePointAt(0)!)
    if (bytes > 0 && bytes + size > MOST_INPUT_BYTES) {
      await send(chunk)
      chunk = ""
      bytes = 0
    }
    chunk += character
    bytes += size
  }
  if (chunk.length > 0) await send(chunk)
}

export type InputQueue = { readonly write: (input: string) => Promise<void>; readonly drain: () => Promise<void> }

export const createTerminalInputQueue = (send: (input: string) => Promise<void>, canAccept: () => boolean, onError: (error: unknown) => void): InputQueue => {
  let tail = Promise.resolve()
  let stopped = false
  return {
    write: (input) => {
      if (stopped || !canAccept()) return Promise.resolve()
      tail = tail
        .then(async () => {
          if (!stopped) await sendTerminalInput(send, input)
        })
        .catch((error: unknown) => {
          stopped = true
          onError(error)
        })
      return tail
    },
    drain: () => tail,
  }
}

export const handleTerminalCopyShortcut = (event: Pick<KeyboardEvent, "type" | "key" | "ctrlKey" | "metaKey" | "preventDefault">, hasSelection: boolean, copy: () => void): boolean => {
  if (event.type !== "keydown" || event.key.toLowerCase() !== "c" || !event.ctrlKey || event.metaKey || !hasSelection) return false
  event.preventDefault()
  copy()
  return true
}

export const applyTerminalAppearance = (terminal: Terminal, face: Face): void => {
  terminal.options.theme = themeOf(face)
}

export const createTendyTerminal = (face: Face, still: boolean): Terminal =>
  new Terminal({
    cursorBlink: !still,
    cursorStyle: "bar",
    fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
    fontSize: FONT_SIZE,
    lineHeight: 1.5,
    macOptionClickForcesSelection: true,
    minimumContrastRatio: 1,
    theme: themeOf(face),
  })

const FONT_KEYS = new Set(["=", "+", "-", "0"])

export const fontSizeAfter = (key: string, current: number): number => {
  if (key === "0") return FONT_SIZE
  return Math.min(LARGEST_FONT, Math.max(SMALLEST_FONT, current + (key === "-" ? -1 : 1)))
}

const TOUCH_KEYS: readonly (readonly [string, string, string])[] = [
  ["Esc", "Escape", "\u001b"],
  ["Tab", "Tab", "\t"],
  ["^C", "Interrupt (Ctrl+C)", "\u0003"],
  ["↑", "Arrow up", "\u001b[A"],
  ["↓", "Arrow down", "\u001b[B"],
]

const controlled = (input: string): string => (input.length === 1 && /^[a-z@[\]\\^_]$/i.test(input) ? String.fromCharCode(input.toUpperCase().charCodeAt(0) & 31) : input)

export type TerminalPanelProps = {
  readonly port: TerminalPort
  readonly lease: () => string
  readonly appearance: Appearances
  readonly still: boolean
  readonly machine: string
}

export function TerminalPanel({ port, lease, appearance, still, machine }: TerminalPanelProps) {
  const host = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const sendInputRef = useRef<(input: string) => void>(() => {})
  const [controlArmed, setControlArmed] = useState(false)
  const controlRef = useRef(false)
  controlRef.current = controlArmed
  const [state, setState] = useState<TerminalState>({ status: "connecting" })
  const [attempt, setAttempt] = useState(0)
  const opening = useRef({ appearance, still })
  opening.current = { appearance, still }

  useEffect(() => {
    const element = host.current
    if (element === null) return
    let disposed = false
    const terminal = supportsTerminalCanvas() ? createTendyTerminal(opening.current.appearance.face(), opening.current.still) : null
    const fit = terminal === null ? null : new FitAddon()
    terminalRef.current = terminal
    if (terminal !== null && fit !== null) {
      terminal.loadAddon(fit)
      terminal.open(element)
    }
    const measure = (): TerminalSize => {
      if (terminal === null || fit === null || element.clientWidth === 0) return terminalSizeFor(element)
      fit.fit()
      return { cols: terminal.cols, rows: terminal.rows }
    }
    const controller = terminalController({
      port,
      lease,
      output: { write: (bytes) => terminal?.write(bytes) },
      onState: (next) => {
        if (!disposed) setState(next)
      },
    })
    const queue = createTerminalInputQueue(
      (input) => controller.sendInput(input),
      () => !disposed && controller.state().status === "ready",
      (error) => {
        if (!disposed) setState({ status: "failed", message: thrownWords(error) })
      },
    )
    sendInputRef.current = (input) => void queue.write(input)
    const data = terminal?.onData((typed) => {
      const input = controlRef.current ? controlled(typed) : typed
      if (controlRef.current) {
        controlRef.current = false
        setControlArmed(false)
      }
      void queue.write(input)
    })
    terminal?.attachCustomKeyEventHandler((event) => {
      if (handleTerminalCopyShortcut(event, terminal.hasSelection(), () => document.execCommand("copy"))) return false
      if (event.type !== "keydown" || !(event.metaKey || event.ctrlKey) || !FONT_KEYS.has(event.key)) return true
      const current = terminal.options.fontSize ?? FONT_SIZE
      const next = fontSizeAfter(event.key, current)
      if (next !== current) {
        terminal.options.fontSize = next
        void controller.resize(measure())
      }
      return false
    })
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => void controller.resize(measure()))
    observer?.observe(element)
    void controller.start(measure())
    return () => {
      disposed = true
      sendInputRef.current = () => {}
      observer?.disconnect()
      data?.dispose()
      terminal?.dispose()
      terminalRef.current = null
      void queue.drain().then(() => controller.close())
    }
  }, [port, lease, attempt])

  useEffect(
    () =>
      appearance.watch(() => {
        if (terminalRef.current !== null) applyTerminalAppearance(terminalRef.current, appearance.face())
      }),
    [appearance],
  )

  const retry = { label: "Retry", icon: "retry", onPress: () => setAttempt((count) => count + 1) } as const
  const lost = state.status === "failed" || state.status === "closed"
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-terminal="" data-terminal-state={state.status}>
      {state.status === "failed" ? (
        <StandingBanner tone="lost" busy={false} title={state.message} presses={[retry]}>
          {`attach failed · ${machine}`}
          <span className="text-muted">{`: ${state.message}`}</span>
        </StandingBanner>
      ) : null}
      {state.status === "closed" ? (
        <StandingBanner tone="warn" busy={false} title={null} presses={[retry]}>
          {`closed · ${machine}`}
        </StandingBanner>
      ) : null}
      {state.status === "connecting" ? (
        <div role="status" className="flex h-8 flex-none items-center gap-2 px-5 text-ui text-muted">
          <Loader />
          {`opening · ${machine}`}
        </div>
      ) : null}
      <div ref={host} className={cx("min-h-0 flex-1 px-5 py-3 [&_.xterm]:h-full", lost && "opacity-50")} role="log" aria-label="Live terminal" aria-live="off" />
      <div className="hidden shrink-0 items-center gap-1 overflow-x-auto border-t border-line px-2 py-1 touch:flex" role="toolbar" aria-label="Terminal keys">
        {TOUCH_KEYS.map(([label, name, input]) => (
          <button
            key={name}
            type="button"
            className="min-h-10 min-w-10 rounded-press px-2 font-mono text-ui text-ink hover:bg-hover disabled:opacity-40"
            aria-label={name}
            disabled={state.status !== "ready"}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              controlRef.current = false
              setControlArmed(false)
              sendInputRef.current(input)
            }}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className="min-h-10 min-w-10 rounded-press px-2 font-mono text-ui text-ink aria-pressed:bg-selected"
          aria-label="Control next key"
          aria-pressed={controlArmed}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            setControlArmed((value) => !value)
            terminalRef.current?.focus()
          }}
        >
          Ctrl
        </button>
        <button type="button" className="ml-auto inline-flex min-h-10 items-center gap-1.5 rounded-press px-2 text-ui text-ink" aria-label="Show keyboard" onClick={() => terminalRef.current?.focus()}>
          <Icon name="keyboard" size={14} />
          Keyboard
        </button>
      </div>
    </div>
  )
}

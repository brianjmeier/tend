import type { TerminalPort, TerminalSize } from "./port"
import { colourKeepingSanitizer } from "./sanitizer"

export type TerminalOutput = { readonly write: (bytes: Uint8Array) => void }

export type TerminalState = { readonly status: "connecting" | "ready" | "closed" } | { readonly status: "failed"; readonly message: string }

export type TerminalController = {
  readonly start: (size: TerminalSize) => Promise<void>
  readonly sendInput: (input: string) => Promise<void>
  readonly resize: (size: TerminalSize) => Promise<void>
  readonly close: () => Promise<void>
  readonly state: () => TerminalState
}

export type ControllerOptions = {
  readonly port: TerminalPort
  readonly lease: () => string
  readonly output: TerminalOutput
  readonly onState: (state: TerminalState) => void
}

export const terminalController = ({ port, lease: mint, output, onState }: ControllerOptions): TerminalController => {
  let lease: string | null = null
  let generation = 0
  let pendingResize: TerminalSize | null = null
  const sanitizer = colourKeepingSanitizer()
  let state: TerminalState = { status: "connecting" }
  const become = (next: TerminalState): void => {
    state = next
    onState(state)
  }
  const isCurrent = (at: number, held: string): boolean => generation === at && lease === held
  const failIf = (at: number, held: string, from: TerminalState["status"], why: string): void => {
    if (isCurrent(at, held) && state.status === from) become({ status: "failed", message: why })
  }

  const pump = async (at: number, held: string): Promise<void> => {
    while (isCurrent(at, held)) {
      const read = await port.read(held)
      if (!isCurrent(at, held)) return
      if (read.kind === "output") {
        for (const chunk of read.chunks) {
          const bytes = sanitizer.write(chunk)
          if (bytes.length > 0) output.write(bytes)
        }
      } else {
        lease = null
        become(read.kind === "closed" ? { status: "closed" } : { status: "failed", message: read.why })
        return
      }
    }
  }

  return {
    start: async (size) => {
      generation += 1
      const at = generation
      const abort = sanitizer.reset()
      if (abort.length > 0) output.write(abort)
      const held = mint()
      lease = held
      pendingResize = null
      become({ status: "connecting" })
      const opened = await port.open(held, size)
      if (!isCurrent(at, held)) return
      if (opened.kind === "failed") {
        lease = null
        become({ status: "failed", message: opened.why })
        return
      }
      void pump(at, held)
      while (isCurrent(at, held) && state.status === "connecting" && pendingResize !== null) {
        const next = pendingResize
        pendingResize = null
        const refused = await port.resize(held, next)
        if (refused !== null) return failIf(at, held, "connecting", refused)
      }
      if (isCurrent(at, held) && state.status === "connecting") become({ status: "ready" })
    },
    sendInput: async (input) => {
      const held = lease
      if (held === null || state.status !== "ready" || input.length === 0) return
      const at = generation
      const refused = await port.write(held, new TextEncoder().encode(input))
      if (refused !== null) failIf(at, held, "ready", refused)
    },
    resize: async (size) => {
      const held = lease
      if (held === null) return
      if (state.status === "connecting") {
        pendingResize = size
        return
      }
      if (state.status !== "ready") return
      const at = generation
      const refused = await port.resize(held, size)
      if (refused !== null) failIf(at, held, "ready", refused)
    },
    close: async () => {
      const held = lease
      if (held === null) return
      generation += 1
      pendingResize = null
      lease = null
      become({ status: "closed" })
      await port.close(held)
    },
    state: () => state,
  }
}

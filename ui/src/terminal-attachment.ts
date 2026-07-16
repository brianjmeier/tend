import type { TendAttachmentEvent, TendAttachmentPort } from "./client"
import { createAnsiBackgroundSanitizer } from "./ansi-background-sanitizer"

export type TerminalSize = {
  readonly rows: number
  readonly cols: number
}

export interface TerminalOutput {
  readonly write: (value: Uint8Array) => void
}

export type TerminalAttachmentState =
  | { readonly status: "connecting" | "ready" | "closed" }
  | { readonly status: "failed"; readonly message: string }

export interface TerminalAttachmentController {
  readonly start: (attachmentId: string, size: TerminalSize) => Promise<void>
  readonly sendInput: (input: string) => Promise<void>
  readonly resize: (size: TerminalSize) => Promise<void>
  readonly detach: () => Promise<void>
  readonly getState: () => TerminalAttachmentState
}

const ATTACHMENT_FAILURE =
  "Tend could not attach this session. Close the window and try again."

const isValidByteSequence = (value: readonly number[]): boolean =>
  value.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)

export const createTerminalAttachmentController = ({
  attachment,
  output,
  onStateChange,
}: {
  readonly attachment: TendAttachmentPort
  readonly output: TerminalOutput
  readonly onStateChange?: (state: TerminalAttachmentState) => void
}): TerminalAttachmentController => {
  let attachmentId: string | undefined
  let detached = false
  let generation = 0
  const sanitizer = createAnsiBackgroundSanitizer()
  let state: TerminalAttachmentState = { status: "connecting" }
  const updateState = (nextState: TerminalAttachmentState) => {
    state = nextState
    onStateChange?.(state)
  }

  const receive = (event: TendAttachmentEvent) => {
    if (event.kind === "chunk") {
      if (isValidByteSequence(event.bytes)) {
        const bytes = sanitizer.write(event.bytes)
        if (bytes.length > 0) output.write(bytes)
      }
      return
    }
    if (event.kind === "closed") {
      updateState({ status: "closed" })
      return
    }
    updateState({ status: "failed", message: ATTACHMENT_FAILURE })
  }

  return {
    start: async (nextAttachmentId, size) => {
      const currentGeneration = ++generation
      const abort = sanitizer.reset()
      if (abort.length > 0) output.write(abort)
      attachmentId = nextAttachmentId
      detached = false
      updateState({ status: "connecting" })
      try {
        await attachment.attach({
          attachmentId: nextAttachmentId,
          rows: size.rows,
          cols: size.cols,
          onEvent: (event) => {
            if (
              detached ||
              generation !== currentGeneration ||
              attachmentId !== nextAttachmentId
            ) {
              return
            }
            receive(event)
          },
        })
      } catch {
        updateState({ status: "failed", message: ATTACHMENT_FAILURE })
        return
      }
      if (
        !detached &&
        generation === currentGeneration &&
        attachmentId === nextAttachmentId &&
        state.status === "connecting"
      ) {
        updateState({ status: "ready" })
      }
    },
    sendInput: async (input) => {
      if (
        attachmentId === undefined ||
        detached ||
        state.status !== "ready" ||
        input.length === 0
      ) {
        return
      }
      try {
        await attachment.write(
          attachmentId,
          Array.from(new TextEncoder().encode(input)),
        )
      } catch {
        updateState({ status: "failed", message: ATTACHMENT_FAILURE })
      }
    },
    resize: async (size) => {
      if (attachmentId === undefined || detached || state.status !== "ready") return
      try {
        await attachment.resize(attachmentId, size.rows, size.cols)
      } catch {
        updateState({ status: "failed", message: ATTACHMENT_FAILURE })
      }
    },
    detach: async () => {
      if (attachmentId === undefined || detached) return
      detached = true
      generation++
      const currentAttachmentId = attachmentId
      attachmentId = undefined
      updateState({ status: "closed" })
      try {
        await attachment.detach(currentAttachmentId)
      } catch {
        // A closed surface must not prevent the user returning to the canvas.
      }
    },
    getState: () => state,
  }
}

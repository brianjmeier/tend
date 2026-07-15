import { describe, expect, test } from "bun:test"

import {
  createTerminalAttachmentController,
  type TerminalOutput,
} from "./terminal-attachment"
import type { TendAttachmentEvent } from "./client"

describe("terminal attachment controller", () => {
  test("attaches once, renders native chunks, forwards input and resizes", async () => {
    const output: number[][] = []
    let onEvent: ((event: TendAttachmentEvent) => void) | undefined
    const calls: Array<{ kind: string; value?: unknown }> = []
    const controller = createTerminalAttachmentController({
      attachment: {
        attach: async (request) => {
          calls.push({ kind: "attach", value: request })
          onEvent = request.onEvent
        },
        write: async (attachmentId, bytes) => {
          calls.push({ kind: "write", value: { attachmentId, bytes } })
        },
        resize: async (attachmentId, rows, cols) => {
          calls.push({ kind: "resize", value: { attachmentId, rows, cols } })
        },
        detach: async (attachmentId) => {
          calls.push({ kind: "detach", value: attachmentId })
        },
      },
      output: {
        write: (value) => output.push([...value]),
      } satisfies TerminalOutput,
    })

    await controller.start("review-attachment", { rows: 30, cols: 100 })
    onEvent?.({ kind: "chunk", bytes: [104, 105] })
    await controller.sendInput("help\r")
    await controller.resize({ rows: 32, cols: 112 })

    expect(output).toEqual([[104, 105]])
    expect(calls).toEqual([
      {
        kind: "attach",
        value: expect.objectContaining({
          attachmentId: "review-attachment",
          rows: 30,
          cols: 100,
        }),
      },
      {
        kind: "write",
        value: {
          attachmentId: "review-attachment",
          bytes: Array.from(new TextEncoder().encode("help\r")),
        },
      },
      {
        kind: "resize",
        value: { attachmentId: "review-attachment", rows: 32, cols: 112 },
      },
    ])
  })

  test("reports an attachment failure without exposing native details", async () => {
    const output: number[][] = []
    const controller = createTerminalAttachmentController({
      attachment: {
        attach: async (request) => {
          request.onEvent({
            kind: "failed",
            issue: {
              code: "attachment-unavailable",
              message: "The Tend session attachment is unavailable.",
            },
          })
        },
        write: async () => undefined,
        resize: async () => undefined,
        detach: async () => undefined,
      },
      output: { write: (value) => output.push([...value]) },
    })

    await controller.start("review-attachment", { rows: 30, cols: 100 })

    expect(controller.getState()).toEqual({
      status: "failed",
      message: "Tend could not attach this session. Close the window and try again.",
    })
    expect(output).toEqual([])
  })

  test("detach is idempotent and does not close the underlying session", async () => {
    let detaches = 0
    const controller = createTerminalAttachmentController({
      attachment: {
        attach: async () => undefined,
        write: async () => undefined,
        resize: async () => undefined,
        detach: async () => {
          detaches++
        },
      },
      output: { write: () => undefined },
    })

    await controller.start("review-attachment", { rows: 30, cols: 100 })
    await controller.detach()
    await controller.detach()

    expect(detaches).toBe(1)
  })

  test("ignores a delayed channel event after the attachment has detached", async () => {
    const output: number[][] = []
    let onEvent: ((event: TendAttachmentEvent) => void) | undefined
    const controller = createTerminalAttachmentController({
      attachment: {
        attach: async (request) => {
          onEvent = request.onEvent
        },
        write: async () => undefined,
        resize: async () => undefined,
        detach: async () => undefined,
      },
      output: { write: (value) => output.push([...value]) },
    })

    await controller.start("review-attachment", { rows: 30, cols: 100 })
    await controller.detach()
    onEvent?.({ kind: "chunk", bytes: [115, 116, 97, 108, 101] })

    expect(output).toEqual([])
    expect(controller.getState()).toEqual({ status: "closed" })
  })

  test("ignores a stale closed attachment after a fresh reattach", async () => {
    const output: number[][] = []
    const channels: Array<(event: TendAttachmentEvent) => void> = []
    const controller = createTerminalAttachmentController({
      attachment: {
        attach: async (request) => {
          channels.push(request.onEvent)
        },
        write: async () => undefined,
        resize: async () => undefined,
        detach: async () => undefined,
      },
      output: { write: (value) => output.push([...value]) },
    })

    await controller.start("review-attachment", { rows: 30, cols: 100 })
    channels[0]?.({ kind: "closed" })
    await controller.start("review-attachment", { rows: 30, cols: 100 })
    channels[0]?.({ kind: "chunk", bytes: [115, 116, 97, 108, 101] })
    channels[1]?.({ kind: "chunk", bytes: [102, 114, 101, 115, 104] })

    expect(output).toEqual([[102, 114, 101, 115, 104]])
    expect(controller.getState()).toEqual({ status: "ready" })
  })

  test("does not write or resize before the attachment is ready", async () => {
    let finishAttach: (() => void) | undefined
    const calls: string[] = []
    const controller = createTerminalAttachmentController({
      attachment: {
        attach: async () =>
          new Promise<void>((resolve) => {
            finishAttach = resolve
          }),
        write: async () => {
          calls.push("write")
        },
        resize: async () => {
          calls.push("resize")
        },
        detach: async () => undefined,
      },
      output: { write: () => undefined },
    })

    const starting = controller.start("review-attachment", { rows: 30, cols: 100 })
    await controller.sendInput("help\r")
    await controller.resize({ rows: 32, cols: 112 })
    expect(calls).toEqual([])

    finishAttach?.()
    await starting
    await controller.sendInput("help\r")
    await controller.resize({ rows: 32, cols: 112 })

    expect(calls).toEqual(["write", "resize"])
  })
})

import { describe, expect, test } from "bun:test"

import {
  createTerminalAttachmentController,
  type TerminalAttachmentState,
  type TerminalOutput,
} from "./terminal-attachment"
import type { TendAttachmentEvent } from "../../../protocol/src/client"

describe("terminal attachment controller", () => {
  const textBytes = (value: string) => [...new TextEncoder().encode(value)]
  const outputText = (output: readonly number[][]) =>
    new TextDecoder().decode(Uint8Array.from(output.flat()))
  const createOutputHarness = () => {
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
    return {
      controller,
      emit: (event: TendAttachmentEvent, channel = 0) =>
        channels[channel]?.(event),
      text: () => outputText(output),
    }
  }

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
    expect(calls).toEqual(["resize"])
    await controller.sendInput("help\r")
    await controller.resize({ rows: 32, cols: 112 })

    expect(calls).toEqual(["resize", "write", "resize"])
  })

  test("applies the latest resize requested while the attachment is connecting", async () => {
    let finishAttach: (() => void) | undefined
    const resizes: Array<{ attachmentId: string; rows: number; cols: number }> = []
    const controller = createTerminalAttachmentController({
      attachment: {
        attach: async () =>
          new Promise<void>((resolve) => {
            finishAttach = resolve
          }),
        write: async () => undefined,
        resize: async (attachmentId, rows, cols) => {
          resizes.push({ attachmentId, rows, cols })
        },
        detach: async () => undefined,
      },
      output: { write: () => undefined },
    })

    const starting = controller.start("review-attachment", {
      rows: 30,
      cols: 100,
    })
    await controller.resize({ rows: 32, cols: 112 })
    await controller.resize({ rows: 40, cols: 140 })

    expect(resizes).toEqual([])

    finishAttach?.()
    await starting

    expect(resizes).toEqual([
      { attachmentId: "review-attachment", rows: 40, cols: 140 },
    ])
  })

  test("serializes a newer resize behind the connecting resize flush", async () => {
    let finishAttach: (() => void) | undefined
    let finishFirstResize: (() => void) | undefined
    let markFirstResizeStarted: (() => void) | undefined
    const firstResizeStarted = new Promise<void>((resolve) => {
      markFirstResizeStarted = resolve
    })
    const resizes: Array<{ rows: number; cols: number }> = []
    const states: TerminalAttachmentState[] = []
    const controller = createTerminalAttachmentController({
      attachment: {
        attach: async () =>
          new Promise<void>((resolve) => {
            finishAttach = resolve
          }),
        write: async () => undefined,
        resize: async (_attachmentId, rows, cols) => {
          resizes.push({ rows, cols })
          if (resizes.length !== 1) return
          markFirstResizeStarted?.()
          await new Promise<void>((resolve) => {
            finishFirstResize = resolve
          })
        },
        detach: async () => undefined,
      },
      output: { write: () => undefined },
      onStateChange: (state) => states.push(state),
    })

    const starting = controller.start("review-attachment", {
      rows: 30,
      cols: 100,
    })
    await controller.resize({ rows: 32, cols: 112 })
    finishAttach?.()
    await firstResizeStarted

    await controller.resize({ rows: 40, cols: 140 })
    expect(resizes).toEqual([{ rows: 32, cols: 112 }])
    expect(states.at(-1)).toEqual({ status: "connecting" })

    finishFirstResize?.()
    await starting

    expect(resizes).toEqual([
      { rows: 32, cols: 112 },
      { rows: 40, cols: 140 },
    ])
    expect(states.at(-1)).toEqual({ status: "ready" })
  })

  test("ignores a stale resize rejection after a fresh attachment starts", async () => {
    let rejectFirstResize: ((error: Error) => void) | undefined
    const controller = createTerminalAttachmentController({
      attachment: {
        attach: async () => undefined,
        write: async () => undefined,
        resize: async (attachmentId) => {
          if (attachmentId !== "first-attachment") return
          await new Promise<void>((_resolve, reject) => {
            rejectFirstResize = reject
          })
        },
        detach: async () => undefined,
      },
      output: { write: () => undefined },
    })

    await controller.start("first-attachment", { rows: 30, cols: 100 })
    const staleResize = controller.resize({ rows: 32, cols: 112 })
    await controller.detach()
    await controller.start("second-attachment", { rows: 40, cols: 140 })

    rejectFirstResize?.(new Error("stale native failure"))
    await staleResize

    expect(controller.getState()).toEqual({ status: "ready" })
  })

  test("preserves ANSI standard, indexed, and truecolor backgrounds", async () => {
    const harness = createOutputHarness()

    await harness.controller.start("review-attachment", { rows: 30, cols: 100 })
    harness.emit({
      kind: "chunk",
      bytes: textBytes(
        "\u001b[31;42;1mstandard\u001b[104mbright\u001b[48;5;22mindexed" +
          "\u001b[48;2;0;128;0mrgb\u001b[48:5:255mcolon-indexed" +
          "\u001b[48:2:0:255:0mcolon-rgb\u001b[48mbare" +
          "\u001b[49mplain\u001b[0m",
      ),
    })

    expect(harness.text()).toBe(
      "\u001b[31;42;1mstandard\u001b[104mbright\u001b[48;5;22mindexed" +
        "\u001b[48;2;0;128;0mrgb\u001b[48:5:255mcolon-indexed" +
        "\u001b[48:2:0:255:0mcolon-rgb\u001b[48mbare" +
        "\u001b[49mplain\u001b[0m",
    )
  })

  test("preserves a background SGR sequence split across native chunks", async () => {
    const harness = createOutputHarness()

    await harness.controller.start("review-attachment", { rows: 30, cols: 100 })
    harness.emit({
      kind: "chunk",
      bytes: textBytes("before\u001b[38;5;196;48;2;0;128"),
    })
    harness.emit({ kind: "chunk", bytes: textBytes(";0;1mafter") })

    expect(harness.text()).toBe("before\u001b[38;5;196;48;2;0;128;0;1mafter")
  })

  test("preserves foreground, OSC, cursor, and UTF-8 output byte-for-byte", async () => {
    const harness = createOutputHarness()
    const value =
      "\u001b[38;5;196mleaf 🌿\u001b[48;5mmalformed" +
      "\u001b[48;5;999mindexed-overflow\u001b[48;2;0;256;0mrgb-overflow" +
      "\u001b[48:5:999mcolon-overflow\u001b]0;Tend\u0007\u001b[2J"

    await harness.controller.start("review-attachment", { rows: 30, cols: 100 })
    harness.emit({ kind: "chunk", bytes: textBytes(value) })

    expect(harness.text()).toBe(value)
  })

  test("discards a partial SGR sequence when a new attachment starts", async () => {
    const harness = createOutputHarness()

    await harness.controller.start("first", { rows: 30, cols: 100 })
    harness.emit({ kind: "chunk", bytes: textBytes("\u001b[48;2;0") })
    await harness.controller.start("second", { rows: 30, cols: 100 })
    harness.emit({ kind: "chunk", bytes: textBytes("fresh") }, 1)

    expect(harness.text()).toBe("fresh")
  })

  test("preserves an oversized split CSI without dropping its background", async () => {
    const harness = createOutputHarness()
    const prefix = `before\u001b[48;${"0;".repeat(2050)}`

    await harness.controller.start("review-attachment", { rows: 30, cols: 100 })
    harness.emit({ kind: "chunk", bytes: textBytes(prefix) })
    harness.emit({ kind: "chunk", bytes: textBytes("31mafter") })

    expect(harness.text()).toBe(`${prefix}31mafter`)
  })

  test("preserves an oversized split foreground SGR", async () => {
    const harness = createOutputHarness()
    const prefix = `before\u001b[${"0;".repeat(2050)}`

    await harness.controller.start("review-attachment", { rows: 30, cols: 100 })
    harness.emit({ kind: "chunk", bytes: textBytes(prefix) })
    harness.emit({ kind: "chunk", bytes: textBytes("31mafter") })

    expect(harness.text()).toBe(`${prefix}31mafter`)
  })

  test("preserves an oversized SGR with malformed parameter bytes", async () => {
    const harness = createOutputHarness()
    const prefix = `before\u001b[48;5;22;${"0;".repeat(2050)}`

    await harness.controller.start("review-attachment", { rows: 30, cols: 100 })
    harness.emit({ kind: "chunk", bytes: textBytes(prefix) })
    harness.emit({ kind: "chunk", bytes: textBytes(" mafter") })

    expect(harness.text()).toBe(`${prefix} mafter`)
  })

  test("resynchronizes an oversized CSI without rewriting a following background", async () => {
    const harness = createOutputHarness()
    const prefix = `before\u001b[${"0;".repeat(2050)}`

    await harness.controller.start("review-attachment", { rows: 30, cols: 100 })
    harness.emit({ kind: "chunk", bytes: textBytes(prefix) })
    harness.emit({ kind: "chunk", bytes: textBytes("\u001b[41mafter") })

    expect(harness.text()).toBe(`${prefix}\u001b[41mafter`)
  })

  test("resynchronizes an incomplete CSI at the next escape sequence", async () => {
    const harness = createOutputHarness()

    await harness.controller.start("review-attachment", { rows: 30, cols: 100 })
    harness.emit({ kind: "chunk", bytes: textBytes("before\u001b[3") })
    harness.emit({ kind: "chunk", bytes: textBytes("\u001b[31mafter") })

    expect(harness.text()).toBe("before\u001b[31mafter")
  })

  test("aborts a streamed CSI before a new attachment writes plain text", async () => {
    const harness = createOutputHarness()
    const prefix = `before\u001b[${"0;".repeat(2050)}`

    await harness.controller.start("first", { rows: 30, cols: 100 })
    harness.emit({ kind: "chunk", bytes: textBytes(prefix) })
    await harness.controller.start("second", { rows: 30, cols: 100 })
    harness.emit({ kind: "chunk", bytes: textBytes("fresh") }, 1)

    expect(harness.text()).toBe(`${prefix}\u001b[49mfresh`)
  })

  test("aborts a streamed CSI resync before a new attachment", async () => {
    const harness = createOutputHarness()
    const prefix = `before\u001b[${"0;".repeat(2050)}`

    await harness.controller.start("first", { rows: 30, cols: 100 })
    harness.emit({ kind: "chunk", bytes: textBytes(prefix) })
    harness.emit({ kind: "chunk", bytes: textBytes("\u001b") })
    await harness.controller.start("second", { rows: 30, cols: 100 })
    harness.emit({ kind: "chunk", bytes: textBytes("fresh") }, 1)

    expect(harness.text()).toBe(`${prefix}\u001b[49mfresh`)
  })
})

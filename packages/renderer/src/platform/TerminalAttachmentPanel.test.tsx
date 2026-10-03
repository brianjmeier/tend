import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "../../test-support/render"

import { createFakeTendClient } from "../../../protocol/src/client"
import {
  applyTerminalAppearance,
  createAttachmentTerminal,
  terminalSizeFor,
  TerminalAttachmentPanel,
  sendTerminalInput,
  createTerminalInputQueue,
  handleTerminalCopyShortcut,
} from "./TerminalAttachmentPanel"

afterEach(cleanup)

describe("live terminal rendering", () => {
  test("mobile terminal controls send escape, tab and interrupt to the attached remote session", async () => {
    const previous = document.documentElement.dataset.shell
    document.documentElement.dataset.shell = "mobile"
    const writes: number[][] = []
    const client = createFakeTendClient({ status: "connecting" }, { attachment: {
      attach: async () => {}, write: async (_id, bytes) => { writes.push([...bytes]) }, resize: async () => {}, detach: async () => {},
    } })
    try {
      const view = render(<TerminalAttachmentPanel client={client} attachmentId="remote-shell" appearance="dark" visible machine="dev-brian" onTerminated={() => {}} />)
      await waitFor(() => expect(view.container.querySelector("[data-terminal-state=ready]")).not.toBeNull())
      fireEvent.click(view.getByRole("button", { name: "Escape" }))
      fireEvent.click(view.getByRole("button", { name: "Tab" }))
      fireEvent.click(view.getByRole("button", { name: "Interrupt (Ctrl+C)" }))
      await waitFor(() => expect(writes).toEqual([[27], [9], [3]]))
      expect(view.getByRole("button", { name: "Show keyboard" })).toBeDefined()
      view.unmount()
    } finally {
      if (previous === undefined) delete document.documentElement.dataset.shell
      else document.documentElement.dataset.shell = previous
    }
  })
  test("keeps the warm paper defaults without rewriting application ANSI colours", () => {
    const terminal = createAttachmentTerminal("light")

    try {
      /* The ground and the ink are tokens; ANSI colours remain xterm defaults. */
      expect(terminal.options.theme).toMatchObject({
        background: "#f7f7f5",
        foreground: "#1a1a1c",
      })
      expect(terminal.options.theme?.red).toBeUndefined()
      expect(terminal.options.minimumContrastRatio).toBe(1)
    } finally {
      terminal.dispose()
    }
  })

  test("uses warm dark defaults and preserves application colours", () => {
    const terminal = createAttachmentTerminal("dark")

    try {
      expect(terminal.options.theme).toMatchObject({
        background: "#202022",
        foreground: "#f2f2f4",
      })
      expect(terminal.options.theme?.red).toBeUndefined()
      expect(terminal.options.minimumContrastRatio).toBe(1)
    } finally {
      terminal.dispose()
    }
  })

  test("updates an existing terminal when appearance changes", () => {
    const terminal = createAttachmentTerminal("light")

    try {
      applyTerminalAppearance(terminal, "dark")
      expect(terminal.options.theme?.background).toBe("#202022")
      expect(terminal.options.minimumContrastRatio).toBe(1)
    } finally {
      terminal.dispose()
    }
  })

  test("bounds xterm's already-transformed paste data into ordered UTF-8-safe writes", async () => {
    const writes: string[] = []
    const value = `\u001b[200~${"a".repeat(8_191)}😀\rline two\r\u001b[201~`
    await sendTerminalInput(async chunk => { writes.push(chunk) }, value)

    expect(writes.join("")).toBe(value)
    expect(writes.every(chunk => new TextEncoder().encode(chunk).length <= 8_192)).toBe(true)
    expect(writes).toHaveLength(2)
    expect(writes[0]?.startsWith("\u001b[200~")).toBe(true)
    expect(writes[0]?.endsWith("a".repeat(8_186))).toBe(true)
    expect(writes[1]?.startsWith("aaaaa😀")).toBe(true)
    expect(writes[1]?.endsWith("\u001b[201~")).toBe(true)
  })

  test("drains accepted input in order across hide and refuses later input", async () => {
    const writes: string[] = []
    let accepting = true
    let releaseFirst: (() => void) | undefined
    const firstWrite = new Promise<void>(resolve => { releaseFirst = resolve })
    const queue = createTerminalInputQueue(async input => {
      writes.push(input)
      if (writes.length === 1) await firstWrite
    }, () => accepting)
    const firstValue = "a".repeat(8_193)
    const first = queue.write(firstValue)
    const second = queue.write("tail")

    await Promise.resolve()
    expect(writes).toEqual(["a".repeat(8_192)])
    accepting = false
    const afterHide = queue.write("after hide")
    releaseFirst?.()
    await Promise.all([first, second, afterHide, queue.drain()])
    expect(writes).toEqual(["a".repeat(8_192), "a", "tail"])
  })

  test("stops the ordered queue after a rejected transport write and reports the error", async () => {
    const failure = new Error("write failed")
    const attempted: string[] = []
    const errors: unknown[] = []
    const queue = createTerminalInputQueue(async input => {
      attempted.push(input)
      throw failure
    }, () => true, error => { errors.push(error) })

    const first = queue.write("first")
    const second = queue.write("second")
    await Promise.all([first, second, queue.drain()])
    expect(attempted).toEqual(["first"])
    expect(errors).toEqual([failure])
  })

  test("uses xterm native copy only for selected Ctrl+C and leaves interrupts alone", () => {
    let prevented = 0
    let copies = 0
    const key = (overrides: Partial<KeyboardEvent> = {}) => ({
      type: "keydown",
      key: "c",
      ctrlKey: true,
      metaKey: false,
      preventDefault: () => { prevented++ },
      ...overrides,
    })

    expect(handleTerminalCopyShortcut(key(), true, () => { copies++ })).toBe(true)
    expect(handleTerminalCopyShortcut(key(), false, () => { copies++ })).toBe(false)
    expect(handleTerminalCopyShortcut(key({ type: "keyup" }), true, () => { copies++ })).toBe(false)
    expect(handleTerminalCopyShortcut(key({ ctrlKey: false, metaKey: true }), true, () => { copies++ })).toBe(false)
    expect(prevented).toBe(1)
    expect(copies).toBe(1)
  })

  test("fits rows and columns inside the terminal padding", () => {
    const element = document.createElement("div")
    element.style.padding = "18px 20px"
    Object.defineProperties(element, {
      clientWidth: { value: 680 },
      clientHeight: { value: 434 },
    })
    document.body.append(element)

    expect(terminalSizeFor(element)).toEqual({
      cols: 75,
      rows: 20,
    })

    element.remove()
  })

  test("waits for an intentional detach before attaching once after reopening", async () => {
    const events: string[] = []
    const channels: Array<(event: { kind: "closed" }) => void> = []
    let finishDetach: (() => void) | undefined
    const detachFinished = new Promise<void>((resolve) => {
      finishDetach = resolve
    })
    const client = createFakeTendClient(
      { status: "connecting" },
      {
        attachment: {
          attach: async ({ onEvent }) => {
            events.push("attach")
            channels.push(onEvent)
          },
          detach: async () => {
            events.push("detach:start")
            await detachFinished
            events.push("detach:finish")
          },
          write: async () => {},
          resize: async () => {},
        },
      },
    )
    let terminations = 0
    const view = render(
      <TerminalAttachmentPanel
        client={client}
        appearance="light"
        attachmentId="attachment-1"
        visible
        onTerminated={() => {
          terminations += 1
        }}
      />,
    )

    await waitFor(() => expect(events).toEqual(["attach"]))
    view.rerender(
      <TerminalAttachmentPanel
        client={client}
        appearance="light"
        attachmentId="attachment-1"
        visible={false}
        onTerminated={() => {
          terminations += 1
        }}
      />,
    )
    await waitFor(() =>
      expect(events).toEqual(["attach", "detach:start"]),
    )

    view.rerender(
      <TerminalAttachmentPanel
        client={client}
        appearance="light"
        attachmentId="attachment-1"
        visible
        onTerminated={() => {
          terminations += 1
        }}
      />,
    )
    view.rerender(
      <TerminalAttachmentPanel
        client={client}
        appearance="light"
        attachmentId="attachment-1"
        visible
        onTerminated={() => {
          terminations += 1
        }}
      />,
    )
    await act(async () => {})
    expect(events).toEqual(["attach", "detach:start"])

    await act(async () => finishDetach?.())
    await waitFor(() =>
      expect(events).toEqual([
        "attach",
        "detach:start",
        "detach:finish",
        "attach",
      ]),
    )
    expect(terminations).toBe(0)

    act(() => channels[0]?.({ kind: "closed" }))
    expect(terminations).toBe(0)
    act(() => channels[1]?.({ kind: "closed" }))
    expect(terminations).toBe(1)
  })

  test("does not replay an obsolete show after hide wins during detach", async () => {
    const events: string[] = []
    let finishDetach: (() => void) | undefined
    const detachFinished = new Promise<void>((resolve) => {
      finishDetach = resolve
    })
    const client = createFakeTendClient(
      { status: "connecting" },
      {
        attachment: {
          attach: async () => {
            events.push("attach")
          },
          detach: async () => {
            events.push("detach:start")
            await detachFinished
            events.push("detach:finish")
          },
          write: async () => {},
          resize: async () => {},
        },
      },
    )
    let terminations = 0
    const onTerminated = () => {
      terminations += 1
    }
    const view = render(
      <TerminalAttachmentPanel
        client={client}
        appearance="light"
        attachmentId="attachment-1"
        visible
        onTerminated={onTerminated}
      />,
    )

    await waitFor(() => expect(events).toEqual(["attach"]))
    view.rerender(
      <TerminalAttachmentPanel
        client={client}
        appearance="light"
        attachmentId="attachment-1"
        visible={false}
        onTerminated={onTerminated}
      />,
    )
    await waitFor(() =>
      expect(events).toEqual(["attach", "detach:start"]),
    )
    view.rerender(
      <TerminalAttachmentPanel
        client={client}
        appearance="light"
        attachmentId="attachment-1"
        visible
        onTerminated={onTerminated}
      />,
    )
    view.rerender(
      <TerminalAttachmentPanel
        client={client}
        appearance="light"
        attachmentId="attachment-1"
        visible={false}
        onTerminated={onTerminated}
      />,
    )

    await act(async () => finishDetach?.())
    await waitFor(() =>
      expect(events).toEqual(["attach", "detach:start", "detach:finish"]),
    )
    await act(async () => {})
    expect(events).toEqual(["attach", "detach:start", "detach:finish"])
    expect(terminations).toBe(0)
  })
})

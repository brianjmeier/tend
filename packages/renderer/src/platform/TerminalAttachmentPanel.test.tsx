import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { createFakeTendClient } from "../../../protocol/src/client"
import {
  applyTerminalAppearance,
  createAttachmentTerminal,
  terminalSizeFor,
  TerminalAttachmentPanel,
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
  test("keeps the warm paper theme while enforcing WCAG AA dynamic text contrast", () => {
    const terminal = createAttachmentTerminal("light")

    try {
      /* The ground and the ink are the tokens (lib.py S2_LIGHT); the ramp
         stays a terminal's. */
      expect(terminal.options.theme).toMatchObject({
        background: "#f7f7f5",
        foreground: "#1a1a1c",
        black: "#1a1a1c",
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
        brightWhite: "#1a1a1c",
      })
      expect(terminal.options.minimumContrastRatio).toBe(4.5)
    } finally {
      terminal.dispose()
    }
  })

  test("uses a warm dark palette with the same WCAG AA dynamic contrast floor", () => {
    const terminal = createAttachmentTerminal("dark")

    try {
      expect(terminal.options.theme).toMatchObject({
        background: "#151517",
        foreground: "#ebebee",
        black: "#151517",
        red: "#ef8b7d",
        green: "#9bcf8a",
        yellow: "#e3bd72",
        blue: "#86a8ff",
        magenta: "#d9a0d5",
        cyan: "#77c4ce",
        white: "#d8cdbd",
        brightBlack: "#b9ad9c",
        brightWhite: "#ebebee",
      })
      expect(terminal.options.minimumContrastRatio).toBe(4.5)
    } finally {
      terminal.dispose()
    }
  })

  test("updates an existing terminal when appearance changes", () => {
    const terminal = createAttachmentTerminal("light")

    try {
      applyTerminalAppearance(terminal, "dark")
      expect(terminal.options.theme?.background).toBe("#151517")
      expect(terminal.options.minimumContrastRatio).toBe(4.5)
    } finally {
      terminal.dispose()
    }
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

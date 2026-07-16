import { expect, test } from "bun:test"

import {
  installTerminalClipboardShortcuts,
  type TerminalClipboardKeyEvent,
} from "./terminal-clipboard"

const shortcut = (key: string) => {
  const cancellations: string[] = []
  return {
    cancellations,
    event: {
      key,
      metaKey: true,
      type: "keydown",
      preventDefault: () => cancellations.push("default"),
      stopPropagation: () => cancellations.push("propagation"),
    } satisfies TerminalClipboardKeyEvent,
  }
}

const installedHandler = (
  terminal: {
    readonly getSelection: () => string
    readonly paste: (text: string) => void
  },
  clipboard: {
    readonly readText: () => Promise<string>
    readonly writeText: (text: string) => Promise<void>
  },
) => {
  let handler: ((event: TerminalClipboardKeyEvent) => boolean) | undefined
  installTerminalClipboardShortcuts(
    {
      ...terminal,
      attachCustomKeyEventHandler: (next) => {
        handler = next
      },
    },
    clipboard,
  )
  if (handler === undefined) throw new Error("clipboard handler was not installed")
  return handler
}

test("Command-C copies the terminal selection without sending a Pi keystroke", async () => {
  const writes: string[] = []
  const terminal = {
    getSelection: () => "selected Pi output",
    paste: () => undefined,
  }
  const clipboard = {
    readText: async () => "",
    writeText: async (text: string) => {
      writes.push(text)
    },
  }
  const copy = shortcut("c")
  const handler = installedHandler(terminal, clipboard)

  expect(handler(copy.event)).toBe(false)
  await Promise.resolve()

  expect(writes).toEqual(["selected Pi output"])
  expect(copy.cancellations).toEqual(["default", "propagation"])
})

test("Command-V pastes clipboard text through xterm without sending the shortcut", async () => {
  const pastes: string[] = []
  const terminal = {
    getSelection: () => "",
    paste: (text: string) => {
      pastes.push(text)
    },
  }
  const clipboard = {
    readText: async () => "pasted into Pi",
    writeText: async () => undefined,
  }
  const paste = shortcut("V")
  const handler = installedHandler(terminal, clipboard)

  expect(handler(paste.event)).toBe(false)
  await Promise.resolve()

  expect(pastes).toEqual(["pasted into Pi"])
  expect(paste.cancellations).toEqual(["default", "propagation"])
})

test("terminal clipboard handling leaves regular and keyup events to xterm", () => {
  const terminal = {
    getSelection: () => "selection",
    paste: () => undefined,
  }
  const clipboard = {
    readText: async () => "clipboard",
    writeText: async () => undefined,
  }
  const handler = installedHandler(terminal, clipboard)

  expect(
    handler({
      key: "c",
      metaKey: false,
      type: "keydown",
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
    }),
  ).toBe(true)
  expect(
    handler({
      key: "c",
      metaKey: true,
      type: "keyup",
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
    }),
  ).toBe(true)
})

export interface TerminalClipboard {
  readonly readText: () => Promise<string>
  readonly writeText: (text: string) => Promise<void>
}

export interface ClipboardTerminal {
  readonly attachCustomKeyEventHandler: (
    handler: (event: TerminalClipboardKeyEvent) => boolean,
  ) => void
  readonly getSelection: () => string
  readonly paste: (text: string) => void
}

export interface TerminalClipboardKeyEvent {
  readonly key: string
  readonly metaKey: boolean
  readonly type: string
  readonly preventDefault: () => void
  readonly stopPropagation: () => void
}

export const installTerminalClipboardShortcuts = (
  terminal: ClipboardTerminal,
  clipboard: TerminalClipboard,
) => {
  terminal.attachCustomKeyEventHandler((event) => {
    if (event.type !== "keydown" || !event.metaKey) return true

    const key = event.key.toLowerCase()
    if (key === "c") {
      event.preventDefault()
      event.stopPropagation()
      const selection = terminal.getSelection()
      if (selection.length > 0) {
        void clipboard.writeText(selection).catch(() => undefined)
      }
      return false
    }
    if (key === "v") {
      event.preventDefault()
      event.stopPropagation()
      void clipboard
        .readText()
        .then((text) => terminal.paste(text))
        .catch(() => undefined)
      return false
    }
    return true
  })
}

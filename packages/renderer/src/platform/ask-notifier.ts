export type AskNote = { readonly title: string; readonly body: string }

export interface AskNotifierPort {
  readonly notify: (note: AskNote) => Promise<void>
}

export interface WindowFocusPort {
  readonly focused: () => boolean
  readonly onFocus: (listener: () => void) => () => void
}

export const quietAskNotifier: AskNotifierPort = { notify: async () => {} }

let installed: AskNotifierPort = quietAskNotifier
export const installAskNotifierPort = (port: AskNotifierPort): void => { installed = port }
export const getAskNotifierPort = (): AskNotifierPort => installed

export const browserWindowFocus: WindowFocusPort = {
  focused: () => document.hasFocus(),
  onFocus: (listener) => {
    window.addEventListener("focus", listener)
    return () => window.removeEventListener("focus", listener)
  },
}

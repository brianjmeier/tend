export type AskNote = { readonly title: string; readonly body: string }

export type AskNotifier = { readonly notify: (note: AskNote) => Promise<void> }

export type WindowFocus = {
  readonly focused: () => boolean
  readonly onFocus: (listener: () => void) => () => void
}

export type Alerts = { readonly kind: "main"; readonly notifier: AskNotifier; readonly pairing: AskNotifier; readonly focus: WindowFocus } | { readonly kind: "none" }

export const QUIET_NOTIFIER: AskNotifier = { notify: async () => {} }

export const NO_ALERTS: Alerts = { kind: "none" }

/**
 * The browser harness's windows of their own: a popup window per subject,
 * opened on the page's own URL (`live.html?detached=…`), watched for closing
 * by polling its `closed` flag — a browser has no event for a popup going
 * away. Words between windows travel as messages: the opener tells a popup
 * its boards, a popup asks its opener to carry a tab out. The pure half —
 * subjects, labels, the bookkeeping — is own-window.ts.
 */

import {
  boardsIn,
  carryOutIn,
  detachedWindowLabel,
  detachedWindowUrl,
  monitorReportIn,
  openSessionIn,
  type DetachedWindowPort,
} from "./own-window"

type Popup = {
  closed: boolean
  focus(): void
  postMessage?: (message: unknown, targetOrigin: string) => void
  screenX?: number
  screenY?: number
  outerWidth?: number
  outerHeight?: number
}

/**
 * The browser harness's stand-in: a popup window per subject, opened on the
 * page's own URL (`live.html?detached=…`), watched for closing by polling
 * its `closed` flag — a browser has no event for a popup going away. Words
 * between windows travel as messages: the opener tells a popup its boards,
 * a popup asks its opener to carry a tab out.
 */
export type BrowserWindowDependencies = {
  readonly open: (url: string, name: string, features: string) => Popup | null
  readonly entry: string
  readonly closeCurrent: () => void
  /** Polls the popups' `closed` flags; answers how to stop. */
  readonly every: (tick: () => void) => () => void
  /** This window, when it can hear its opener; null where nothing listens. */
  readonly self: {
    readonly name: string
    readonly opener: Popup | null
    readonly onMessage: (listener: (data: unknown) => void) => () => void
  } | null
}

/** The page's own window: the live harness's root binds these. */
export const browserWindowDependencies = (): BrowserWindowDependencies => ({
  open: (url, name, features) => window.open(url, name, features),
  entry: window.location.pathname.split("/").pop() ?? "live.html",
  closeCurrent: () => window.close(),
  every: (tick) => {
    const timer = setInterval(tick, 500)
    return () => clearInterval(timer)
  },
  self: {
    name: window.name,
    opener: window.opener as Popup | null,
    onMessage: (listener) => {
      const handler = (event: MessageEvent) => {
        if (event.origin === window.location.origin) listener(event.data)
      }
      window.addEventListener("message", handler)
      return () => window.removeEventListener("message", handler)
    },
  },
})

export const createBrowserDetachedWindowPort = (dependencies: BrowserWindowDependencies): DetachedWindowPort => {
  const setTitle = async (title: string) => {
    document.title = title
  }
  const windows = new Map<string, Popup>()
  const closedListeners = new Set<(label: string) => void>()
  const every = dependencies.every
  let stopPolling: (() => void) | undefined
  const poll = () => {
    for (const [label, popup] of windows) {
      if (!popup.closed) continue
      windows.delete(label)
      for (const listener of closedListeners) listener(label)
    }
    if (windows.size === 0) {
      stopPolling?.()
      stopPolling = undefined
    }
  }
  const messages = (
    kind: string,
    listener: (payload: unknown) => void,
  ): Promise<() => void> =>
    Promise.resolve(
      dependencies.self?.onMessage((data) => {
        if (
          typeof data === "object" &&
          data !== null &&
          (data as { kind?: unknown }).kind === kind
        ) {
          listener((data as { payload: unknown }).payload)
        }
      }) ?? (() => {}),
    )
  return {
    open: async (subject, frame) => {
      const label = detachedWindowLabel(subject)
      const standing = windows.get(label)
      if (standing !== undefined && !standing.closed) {
        standing.focus()
        return
      }
      const url = detachedWindowUrl(subject).replace(/^index\.html/, dependencies.entry)
      const popup = dependencies.open(
        url,
        label,
        `popup,left=${frame.x},top=${frame.y},width=${frame.width},height=${frame.height}`,
      )
      if (popup === null) throw new Error("The browser refused the window.")
      windows.set(label, popup)
      stopPolling ??= every(poll)
    },
    onClosed: async (listener) => {
      closedListeners.add(listener)
      return () => closedListeners.delete(listener)
    },
    closeThis: async () => dependencies.closeCurrent(),
    setTitle,
    frames: async () =>
      [...windows].flatMap(([label, popup]) =>
        popup.closed ||
        popup.screenX === undefined ||
        popup.screenY === undefined ||
        popup.outerWidth === undefined ||
        popup.outerHeight === undefined
          ? []
          : [
              {
                label,
                frame: {
                  x: popup.screenX,
                  y: popup.screenY,
                  width: popup.outerWidth,
                  height: popup.outerHeight,
                },
              },
            ],
      ),
    tellBoards: async (label, boards) => {
      windows
        .get(label)
        ?.postMessage?.({ kind: "boards", payload: boards }, window.location.origin)
    },
    onBoards: (listener) =>
      messages("boards", (payload) => {
        const boards = boardsIn(payload)
        if (boards !== undefined) listener(boards)
      }),
    carryOut: async (intent) => {
      dependencies.self?.opener?.postMessage?.(
        { kind: "carry-out", payload: { ...intent, from: dependencies.self.name } },
        window.location.origin,
      )
    },
    onCarryOut: (listener) =>
      messages("carry-out", (payload) => {
        const intent = carryOutIn(payload)
        if (intent !== undefined) listener(intent)
      }),
    openSession: async (sessionId, how) => {
      dependencies.self?.opener?.postMessage?.({ kind: "open-session", payload: { sessionId, how } }, window.location.origin)
      dependencies.self?.opener?.focus()
    },
    onOpenSession: (listener) =>
      messages("open-session", (payload) => {
        const asked = openSessionIn(payload)
        if (asked !== undefined) listener(asked.sessionId, asked.how)
      }),
    /* A browser names no display: the dock says 'in its own window'. */
    monitorName: async () => undefined,
    tellMonitor: async (name) => {
      dependencies.self?.opener?.postMessage?.(
        { kind: "monitor", payload: { label: dependencies.self.name, name } },
        window.location.origin,
      )
    },
    onMonitor: (listener) =>
      messages("monitor", (payload) => {
        const report = monitorReportIn(payload)
        if (report !== undefined) listener(report)
      }),
  }
}

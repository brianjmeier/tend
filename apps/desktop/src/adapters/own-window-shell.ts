
import { invoke } from "@tauri-apps/api/core"
import { emitTo, listen } from "@tauri-apps/api/event"
import { currentMonitor, getCurrentWindow } from "@tauri-apps/api/window"

import {
  boardsIn,
  carryOutIn,
  DETACHED_BOARDS_EVENT,
  DETACHED_CARRY_OUT_EVENT,
  DETACHED_CLOSED_EVENT,
  DETACHED_MONITOR_EVENT,
  DETACHED_OPEN_SESSION_EVENT,
  detachedWindowLabel,
  detachedWindowUrl,
  MAIN_LABEL,
  monitorReportIn,
  openSessionIn,
  type DetachedWindowPort,
} from "../../../../packages/renderer/src/boards/own-window"

type TauriDetachedDependencies = {
  readonly invoke: (command: string, args: Record<string, unknown>) => Promise<unknown>
  readonly listen: (
    eventName: string,
    listener: (event: { readonly payload: unknown }) => void,
  ) => Promise<() => void>
  readonly emitTo: (label: string, eventName: string, payload: unknown) => Promise<void>
  readonly closeCurrent: () => Promise<void>
  readonly setCurrentTitle: (title: string) => Promise<void>
  readonly currentLabel: () => string
  readonly currentMonitorName: () => Promise<string | undefined>
  readonly focusMain: () => Promise<void>
  readonly focusWindow: (label: string) => Promise<void>
}

export const createTauriDetachedWindowPort = (
  dependencies: TauriDetachedDependencies = {
    invoke: (command, args) => invoke(command, args),
    listen: (eventName, listener) => listen(eventName, listener),
    emitTo: (label, eventName, payload) => emitTo(label, eventName, payload),
    closeCurrent: () => getCurrentWindow().close(),
    setCurrentTitle: (title) => getCurrentWindow().setTitle(title),
    currentLabel: () => getCurrentWindow().label,
    currentMonitorName: async () => (await currentMonitor())?.name ?? undefined,
    focusMain: async () => {
      const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow")
      const main = await WebviewWindow.getByLabel(MAIN_LABEL)
      await main?.show()
      await main?.unminimize()
      await main?.setFocus()
    },
    focusWindow: async (label) => {
      const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow")
      const window = await WebviewWindow.getByLabel(label)
      await window?.show()
      await window?.unminimize()
      await window?.setFocus()
    },
  },
): DetachedWindowPort => ({
  closeThis: () => dependencies.closeCurrent(),
  setTitle: (title) => dependencies.setCurrentTitle(title),
  open: async (subject, frame) => {
    await dependencies.invoke("native_open_detached_window", {
      label: detachedWindowLabel(subject),
      url: detachedWindowUrl(subject),
      title: subject.kind === "station" ? "Tend" : "Tend — boards",
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
    })
  },
  onClosed: (listener) =>
    dependencies.listen(DETACHED_CLOSED_EVENT, (event) => {
      const payload = event.payload
      if (
        typeof payload === "object" &&
        payload !== null &&
        "label" in payload &&
        typeof payload.label === "string"
      ) {
        listener(payload.label)
      }
    }),
  frames: async () => {
    const answer = await dependencies.invoke("native_detached_window_frames", {})
    if (!Array.isArray(answer)) return []
    return answer.flatMap((entry) => {
      if (typeof entry !== "object" || entry === null) return []
      const { label, x, y, width, height } = entry as Record<string, unknown>
      return typeof label === "string" &&
        typeof x === "number" &&
        typeof y === "number" &&
        typeof width === "number" &&
        typeof height === "number"
        ? [{ label, frame: { x, y, width, height } }]
        : []
    })
  },
  tellBoards: (label, boards) =>
    dependencies.emitTo(label, DETACHED_BOARDS_EVENT, { boards }),
  focus: (label) => dependencies.focusWindow(label),
  onBoards: (listener) =>
    dependencies.listen(DETACHED_BOARDS_EVENT, (event) => {
      const boards = boardsIn((event.payload as { boards?: unknown } | null)?.boards)
      if (boards !== undefined) listener(boards)
    }),
  carryOut: (intent) =>
    dependencies.emitTo(MAIN_LABEL, DETACHED_CARRY_OUT_EVENT, {
      ...intent,
      from: dependencies.currentLabel(),
    }),
  onCarryOut: (listener) =>
    dependencies.listen(DETACHED_CARRY_OUT_EVENT, (event) => {
      const intent = carryOutIn(event.payload)
      if (intent !== undefined) listener(intent)
    }),
  openSession: async (sessionId, how) => {
    await dependencies.emitTo(MAIN_LABEL, DETACHED_OPEN_SESSION_EVENT, { sessionId, how })
    await dependencies.focusMain().catch(() => {})
  },
  onOpenSession: (listener) =>
    dependencies.listen(DETACHED_OPEN_SESSION_EVENT, (event) => {
      const asked = openSessionIn(event.payload)
      if (asked !== undefined) listener(asked.sessionId, asked.how)
    }),
  monitorName: () => dependencies.currentMonitorName().catch(() => undefined),
  tellMonitor: (name) =>
    dependencies.emitTo(MAIN_LABEL, DETACHED_MONITOR_EVENT, { label: dependencies.currentLabel(), name }),
  onMonitor: (listener) =>
    dependencies.listen(DETACHED_MONITOR_EVENT, (event) => {
      const report = monitorReportIn(event.payload)
      if (report !== undefined) listener(report)
    }),
})

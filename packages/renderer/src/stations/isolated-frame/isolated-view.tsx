import "../../../../kit/src/design-system.css"
import { browserRendererIO, createRendererRoot } from "../../platform/renderer-io"
import { Component, Fragment, createElement, useEffect, type ComponentType, type ReactNode } from "react"
import { TendViewProvider, type RegionProps, type RegionStage } from "../../../../kit/src/index"
import type { TendBoardStation } from "../../../../protocol/src/client"
import { publishStationViewRuntime } from "../tend-view-runtime"
import { MAX_VIEW_SOURCE_BYTES, viewSourceBytes } from "../isolated-view-bridge"
import { appearanceFromMessage } from "./isolated-view-appearance"
import { createIsolatedViewActions, ISOLATED_ACTION_TIMEOUT_MS } from "./isolated-view-actions"

const rootElement = document.querySelector("#root")
if (!(rootElement instanceof HTMLElement)) throw new Error("The isolated view has no root.")
const titleActions = document.querySelector("#title-actions")
if (!(titleActions instanceof HTMLElement)) throw new Error("The isolated view has no title actions row.")
document.body.style.overflowY = "auto"
const io = browserRendererIO()
const root = createRendererRoot(rootElement, io)
let port: MessagePort | null = null
const actions = createIsolatedViewActions({
  post: message => { if (port === null) return false; port.postMessage(message); return true },
  timers: io.timers,
  timeoutMs: ISOLATED_ACTION_TIMEOUT_MS,
})
const stage: RegionStage = {
  key: null,
  open: (key, how) => port?.postMessage({ kind: "open", key, how: how ?? null }),
  openSession: (sessionId, how) => port?.postMessage({ kind: "open-session", sessionId, how }),
  close: () => port?.postMessage({ kind: "close" }),
  dispatchStation: actions.dispatchStation,
}
const dispatch: RegionProps["dispatch"] = actions.dispatch
let generation = 0
let activeHref: string | null = null
let activeView: ComponentType<RegionProps> | null = null
let latest: { station: TendBoardStation; region: Omit<RegionProps, "dispatch" | "stage">; now: number } | null = null

class RenderBoundary extends Component<{ children: ReactNode; report(error: Error): void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error) { this.props.report(error) }
  render() { return this.state.failed ? null : this.props.children }
}

function Painted({ report }: { report(): void }) {
  useEffect(() => { report() })
  return null
}

const paint = () => {
  if (activeView === null || latest === null || activeHref === null) return
  const View = activeView
  const { station, region, now } = latest
  root.render(createElement(RenderBoundary, {
    key: activeHref,
    report: error => port?.postMessage({ kind: "error", message: error.message.slice(0, 1000) }),
    children: createElement(TendViewProvider, { runtime: {
      station, titleId: "isolated-view-title", titleActions, dispatch, stage, addsSessions: false, now,
    }, children: createElement(Fragment, null,
      createElement(View, { ...region, dispatch, stage }),
      createElement(Painted, { report: () => port?.postMessage({ kind: "rendered" }) }),
    ) }),
  }))
}

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  if (event.source !== parent || port !== null || !event.ports[0] ||
      typeof event.data !== "object" || event.data === null ||
      Reflect.get(event.data, "kind") !== "tend-isolated-view-port") return
  port = event.ports[0]
  port.onmessage = (message: MessageEvent<unknown>) => {
    const data = message.data
    if (typeof data !== "object" || data === null) return
    if (actions.receive(data)) return
    const kind = Reflect.get(data, "kind")
    if (kind !== "load" && kind !== "update") return
    const source = Reflect.get(data, "source")
    const href = Reflect.get(data, "href")
    const station = Reflect.get(data, "station")
    const region = Reflect.get(data, "region")
    const now = Reflect.get(data, "now")
    const appearance = appearanceFromMessage(data)
    if (appearance === null ||
        (kind === "load" && (typeof source !== "string" || typeof href !== "string")) ||
        (kind === "load" && viewSourceBytes(source as string) > MAX_VIEW_SOURCE_BYTES) ||
        typeof now !== "number" || !Number.isFinite(now) ||
        typeof station !== "object" || station === null || typeof region !== "object" || region === null) return
    document.documentElement.dataset.appearance = appearance
    latest = { station: station as TendBoardStation, region: region as Omit<RegionProps, "dispatch" | "stage">, now }
    if (kind === "update") { paint(); return }
    if (activeHref === href && activeView !== null) { paint(); return }
    activeHref = href as string
    activeView = null
    const current = ++generation
    void (async () => {
      publishStationViewRuntime()
      const url = URL.createObjectURL(new Blob([source as string], { type: "text/javascript" }))
      try {
        const module = await import(/* @vite-ignore */ url) as { default?: ComponentType<RegionProps> }
        if (current !== generation) return
        if (typeof module.default !== "function") throw new Error("The isolated view has no region component.")
        activeView = module.default
        paint()
      } catch (error) {
        port?.postMessage({ kind: "error", message: error instanceof Error ? error.message.slice(0, 1000) : "The isolated view failed." })
      } finally { URL.revokeObjectURL(url) }
    })()
  }
})

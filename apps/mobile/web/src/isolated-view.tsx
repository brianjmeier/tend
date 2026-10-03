/** Trusted renderer inside a sandboxed, opaque-origin iframe. It receives
 * authored source as data over one private MessagePort and imports it here;
 * this realm has no phone IndexedDB key or parent DOM access. */
import "../../../../packages/kit/src/design-system.css"
import { browserRendererIO, createRendererRoot } from "../../../../packages/renderer/src/platform/renderer-io"
import { Component, Fragment, createElement, useEffect, type ComponentType, type ReactNode } from "react"
import { TendViewProvider, type RegionProps, type RegionStage } from "../../../../packages/kit/src/index"
import type { TendBoardStation } from "../../../../packages/protocol/src/client"
import { publishStationViewRuntime } from "../../../../packages/renderer/src/stations/tend-view-runtime"
import { viewPayloadFits } from "../../../../packages/renderer/src/stations/isolated-view-bridge"

const rootElement = document.querySelector("#root")
if (!(rootElement instanceof HTMLElement)) throw new Error("The isolated view has no root.")
const root = createRendererRoot(rootElement, browserRendererIO())
const stage: RegionStage = { key: null, open: () => {}, close: () => {} }
let port: MessagePort | null = null
let generation = 0
let nextActionId = 0
const waiting = new Map<number, { resolve(value: object): void; reject(reason: Error): void }>()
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
  /* Painted commits only after the view has rendered successfully. */
  root.render(createElement(RenderBoundary, {
    key: activeHref,
    report: error => port?.postMessage({ kind: "error", message: error.message.slice(0, 1000) }),
    children: createElement(TendViewProvider, { runtime: {
      station, titleId: "isolated-view-title", dispatch, stage, addsSessions: false, now,
    }, children: createElement(Fragment, null,
      createElement(View, { ...region, dispatch, stage }),
      createElement(Painted, { report: () => port?.postMessage({ kind: "rendered" }) }),
    ) }),
  }))
}

const dispatch: RegionProps["dispatch"] = (name, input) => new Promise((resolve, reject) => {
  if (port === null || waiting.size >= 8 || nextActionId >= 256) { reject(new Error("The isolated view action channel is unavailable.")); return }
  const id = ++nextActionId
  const timeout = setTimeout(() => {
    waiting.delete(id)
    reject(new Error("The isolated view action did not answer in time."))
  }, 30_000)
  waiting.set(id, {
    resolve: value => { clearTimeout(timeout); resolve(value) },
    reject: error => { clearTimeout(timeout); reject(error) },
  })
  port.postMessage({ kind: "action", id, name, input })
})

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  if (event.source !== parent || port !== null || !event.ports[0] ||
      typeof event.data !== "object" || event.data === null ||
      Reflect.get(event.data, "kind") !== "tend-isolated-view-port") return
  port = event.ports[0]
  port.onmessage = (message: MessageEvent<unknown>) => {
    const data = message.data
    if (typeof data !== "object" || data === null) return
    const kind = Reflect.get(data, "kind")
    if ((kind === "action-result" || kind === "action-error") && Number.isSafeInteger(Reflect.get(data, "id"))) {
      const id = Reflect.get(data, "id") as number
      const held = waiting.get(id)
      if (held === undefined) return
      waiting.delete(id)
      if (kind === "action-error") held.reject(new Error(String(Reflect.get(data, "message") ?? "Action failed.").slice(0, 1000)))
      else held.resolve(Reflect.get(data, "result") as object)
      return
    }
    if (kind !== "load" && kind !== "update") return
    const source = Reflect.get(data, "source")
    const href = Reflect.get(data, "href")
    const station = Reflect.get(data, "station")
    const region = Reflect.get(data, "region")
    const now = Reflect.get(data, "now")
    if ((kind === "load" && (typeof source !== "string" || typeof href !== "string")) ||
        !viewPayloadFits(kind === "load" ? source as string : "", { station, region, now }) ||
        typeof now !== "number" || !Number.isFinite(now) ||
        typeof station !== "object" || station === null || typeof region !== "object" || region === null) return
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

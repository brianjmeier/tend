/** Trusted renderer inside a sandboxed, opaque-origin iframe. It receives
 * authored source as data over one private MessagePort and imports it here;
 * this realm has no phone IndexedDB key or parent DOM access. */
import { createRoot } from "react-dom/client"
import { createElement, type ComponentType } from "react"
import { TendViewProvider, type RegionProps, type RegionStage } from "../../../../packages/kit/src/index"
import type { TendBoardStation } from "../../../../packages/protocol/src/client"
import { publishContextViewRuntime } from "../../../../packages/renderer/src/contexts/tend-view-runtime"
import { viewPayloadFits } from "../../../../packages/renderer/src/contexts/isolated-view-bridge"

const rootElement = document.querySelector("#root")
if (!(rootElement instanceof HTMLElement)) throw new Error("The isolated view has no root.")
const root = createRoot(rootElement)
const stage: RegionStage = { key: null, open: () => {}, close: () => {} }
let port: MessagePort | null = null
let generation = 0
let nextActionId = 0
const waiting = new Map<number, { resolve(value: object): void; reject(reason: Error): void }>()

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
    if (kind !== "render") return
    const source = Reflect.get(data, "source")
    const context = Reflect.get(data, "context")
    const region = Reflect.get(data, "region")
    if (typeof source !== "string" || !viewPayloadFits(source, { context, region }) ||
        typeof context !== "object" || context === null || typeof region !== "object" || region === null) return
    const current = ++generation
    void (async () => {
      publishContextViewRuntime()
      const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
      try {
        const module = await import(/* @vite-ignore */ url) as { default?: ComponentType<RegionProps> }
        if (current !== generation) return
        if (typeof module.default !== "function") throw new Error("The isolated view has no region component.")
        root.render(createElement(TendViewProvider, { runtime: {
          context: context as TendBoardStation, titleId: "isolated-view-title", dispatch, stage, addsSessions: false,
        }, children: createElement(module.default, { ...(region as Omit<RegionProps, "dispatch" | "stage">), dispatch, stage }) }))
        port?.postMessage({ kind: "rendered" })
      } catch (error) {
        port?.postMessage({ kind: "error", message: error instanceof Error ? error.message.slice(0, 1000) : "The isolated view failed." })
      } finally { URL.revokeObjectURL(url) }
    })()
  }
})

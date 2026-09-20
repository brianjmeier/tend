import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { TendApp } from "./App"
import { reloadBoardPreferences } from "../boards/board-preferences"
import { createFakeTendClient, type TendBoardStation, type TendClientState } from "../../../protocol/src/client"

afterEach(() => { cleanup(); window.localStorage.clear(); reloadBoardPreferences() })
const context = (id: string, pending = false): TendBoardStation => ({
  id, title: id, updatedRevision: 0, draw: null, view: null,
  pendingVersion: pending ? { fingerprint: `${id}-next` } : null, sessions: [], frame: null,
})
const panel = (ids = ["alpha", "beta"]): TendBoardStation => ({
  ...context("control"), draw: { ids }, view: { href: "/v1/views/control/reload", fingerprint: "reload" },
})
const ready = (contexts: TendBoardStation[]): TendClientState => ({
  status: "ready", settings: { contextsDirectory: "/tmp/contexts", appearance: "light" }, snapshot: { revision: 2, contexts },
})
const source = `
const React = globalThis[Symbol.for("tend.view.react")];
const kit = globalThis[Symbol.for("tend.view.tend/kit")];
export default function View(props) {
  const {reloadContexts} = kit.useRuntime();
  const [message, setMessage] = React.useState("Ready");
  return React.createElement("div", null,
    React.createElement("button", {onClick: () => { setMessage("Waiting"); reloadContexts(props.draw.ids).then(() => setMessage("Applied"), e => setMessage(e.message)); }}, "Apply configuration"),
    React.createElement("output", {"data-result": ""}, message));
}`
const configurationSource = `
const React = globalThis[Symbol.for("tend.view.react")];
const kit = globalThis[Symbol.for("tend.view.tend/kit")];
export function present({draw}) { return {configurationKey: draw.key}; }
export default function View(props) {
  const {applyContextConfiguration} = kit.useRuntime();
  const [message, setMessage] = React.useState("Ready");
  return React.createElement("div", null,
    React.createElement("button", {onClick: () => applyContextConfiguration(props.draw.targets).then(() => setMessage("Applied"), e => setMessage(e.message))}, "Apply configuration"),
    React.createElement("output", {"data-result": ""}, message));
}`
const mount = (client: ReturnType<typeof createFakeTendClient>) => {
  window.localStorage.setItem("tend.board", JSON.stringify({workspace:{active:"control",tree:{kind:"tile",tabs:["control"],active:"control"}}}))
  reloadBoardPreferences()
  return render(<TendApp client={client} />)
}

test("configuration already active resolves from presented keys without a reload", async () => {
  let calls = 0
  const control = { ...context("control"), draw: { key: "control", targets: [{ contextId: "alpha", key: "alpha-a" }] }, view: { href: "/v1/views/configuration", fingerprint: "control" } }
  const alpha = { ...context("alpha"), draw: { key: "alpha-a", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "alpha" } }
  const client = createFakeTendClient(ready([control, alpha]), {
    fetchViewBundle: async () => configurationSource,
    reloadContext: async (_id, fingerprint) => { calls++; return { fingerprint, revision: 2 } },
  })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
  expect(calls).toBe(0)
})

test("matching cached keys do not succeed while Tend is disconnected", async () => {
  const control = { ...context("control"), draw: { key: "control", targets: [{ contextId: "alpha", key: "alpha-a" }] }, view: { href: "/v1/views/configuration", fingerprint: "control" } }
  const alpha = { ...context("alpha"), draw: { key: "alpha-a", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "alpha" } }
  const client = createFakeTendClient({ ...ready([control, alpha]), status: "connecting" }, { fetchViewBundle: async () => configurationSource })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toContain("disconnected"))
})

test("matching cached keys do not succeed while their context is reconnecting", async () => {
  const control = { ...context("control"), draw: { key: "control", targets: [{ contextId: "alpha", key: "alpha-a" }] }, view: { href: "/v1/views/configuration", fingerprint: "control" } }
  const alpha = { ...context("alpha"), draw: { key: "alpha-a", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "alpha" }, frame: { kind: "reconnecting" as const, detail: "Remote reconnecting" } }
  const client = createFakeTendClient(ready([control, alpha]), { fetchViewBundle: async () => configurationSource })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toContain("unavailable"))
})

test("an unmatched reconnecting Work projection waits for the local Personal handoff without reload", async () => {
  let calls = 0
  const control = { ...context("control"), draw: { key: "control", targets: [{ contextId: "alpha", key: "personal-a" }] }, view: { href: "/v1/views/configuration", fingerprint: "control" } }
  const work = { ...context("alpha"), draw: { key: "work-a", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "work" }, frame: { kind: "reconnecting" as const, detail: "Work reconnecting" } }
  const personal = { ...context("alpha"), draw: { key: "personal-a", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "personal" } }
  const client = createFakeTendClient(ready([control, work]), {
    fetchViewBundle: async () => configurationSource,
    reloadContext: async (_id, fingerprint) => { calls++; return { fingerprint, revision: 3 } },
  })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  await act(async () => {})
  expect(view.container.querySelector("[data-result]")?.textContent).toBe("Ready")
  expect(calls).toBe(0)
  act(() => client.publish(ready([control, personal])))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
  expect(calls).toBe(0)
})

test("a configuration waits for an asynchronously presented active key without a reload", async () => {
  let releaseAlpha!: () => void
  const alphaSource = new Promise<string>((resolve) => { releaseAlpha = () => resolve(configurationSource) })
  const control = { ...context("control"), draw: { key: "control", targets: [{ contextId: "alpha", key: "alpha-a" }] }, view: { href: "/v1/views/control", fingerprint: "control" } }
  const alpha = { ...context("alpha"), draw: { key: "alpha-a", targets: [] }, view: { href: "/v1/views/alpha", fingerprint: "alpha" } }
  let calls = 0
  const client = createFakeTendClient(ready([control, alpha]), {
    fetchViewBundle: async (href) => href.endsWith("alpha") ? alphaSource : configurationSource,
    reloadContext: async (_id, fingerprint) => { calls++; return { fingerprint, revision: 2 } },
  })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  expect(view.container.querySelector("[data-result]")?.textContent).toBe("Ready")
  expect(calls).toBe(0)
  await act(async () => releaseAlpha())
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
  expect(calls).toBe(0)
})

test("a reload receipt waits for the requested key's presenter", async () => {
  let releaseNext!: () => void
  const nextSource = new Promise<string>((resolve) => { releaseNext = () => resolve(configurationSource) })
  const control = { ...context("control"), draw: { key: "control", targets: [{ contextId: "alpha", key: "alpha-new" }] }, view: { href: "/v1/views/control", fingerprint: "control" } }
  const old = { ...context("alpha", true), draw: { key: "alpha-old", targets: [] }, view: { href: "/v1/views/alpha-old", fingerprint: "old" } }
  const next = { ...context("alpha"), draw: { key: "alpha-new", targets: [] }, view: { href: "/v1/views/alpha-next", fingerprint: "next" } }
  const calls: string[] = []
  const client = createFakeTendClient(ready([control, old]), {
    fetchViewBundle: async (href) => href.endsWith("alpha-next") ? nextSource : configurationSource,
    reloadContext: async (id, fingerprint) => { calls.push(id); return { fingerprint, revision: 3 } },
  })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  await waitFor(() => expect(calls).toEqual(["alpha"]))
  act(() => client.publish(ready([control, next])))
  expect(view.container.querySelector("[data-result]")?.textContent).toBe("Ready")
  await act(async () => releaseNext())
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
})

test("a configuration retry reloads only targets whose presented keys remain unmatched", async () => {
  const control = { ...context("control"), draw: { key: "control", targets: [{ contextId: "alpha", key: "alpha-new" }, { contextId: "beta", key: "beta-new" }] }, view: { href: "/v1/views/control", fingerprint: "control" } }
  const alphaOld = { ...context("alpha", true), draw: { key: "alpha-old", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "alpha-old" } }
  const betaOld = { ...context("beta", true), draw: { key: "beta-old", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "beta-old" } }
  const alphaNew = { ...context("alpha"), draw: { key: "alpha-new", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "alpha-new" } }
  const betaNew = { ...context("beta"), draw: { key: "beta-new", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "beta-new" } }
  const calls: string[] = []
  let rejectBeta = true
  const client = createFakeTendClient(ready([control, alphaOld, betaOld]), {
    fetchViewBundle: async () => configurationSource,
    reloadContext: async (id, fingerprint) => {
      calls.push(id)
      if (id === "beta" && rejectBeta) throw new Error("Beta refused")
      return { fingerprint, revision: 3 }
    },
  })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  await waitFor(() => expect(calls).toEqual(["alpha", "beta"]))
  act(() => client.publish(ready([control, alphaNew, betaOld])))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Beta refused"))
  rejectBeta = false
  fireEvent.click(view.getByRole("button", { name: "Apply configuration" }))
  await waitFor(() => expect(calls).toEqual(["alpha", "beta", "beta"]))
  act(() => client.publish(ready([control, alphaNew, betaNew])))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
})

test("a disconnection rejects configuration application and releases its admission", async () => {
  const control = { ...context("control"), draw: { key: "control", targets: [{ contextId: "alpha", key: "alpha-new" }] }, view: { href: "/v1/views/configuration", fingerprint: "control" } }
  const old = { ...context("alpha"), draw: { key: "alpha-old", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "old" } }
  const active = { ...context("alpha"), draw: { key: "alpha-new", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "new" } }
  const client = createFakeTendClient(ready([control, old]), { fetchViewBundle: async () => configurationSource })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  act(() => client.publish({ status: "connecting", snapshot: { revision: 3, contexts: [control, old] } }))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toContain("disconnected"))
  act(() => client.publish(ready([control, active])))
  fireEvent.click(view.getByRole("button", { name: "Apply configuration" }))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
})

test("an authored reload waits for discovery once and resolves through the existing batch", async () => {
  const calls: string[] = []
  const client = createFakeTendClient(ready([panel(),context("alpha"),context("beta")]), {
    fetchViewBundle: async () => source,
    reloadContext: async (id, fingerprint) => { calls.push(id); return {fingerprint,revision:2} },
  })
  const view = mount(client)
  const button = await view.findByRole("button", {name:"Apply configuration"})
  fireEvent.click(button)
  expect(calls).toEqual([])
  act(() => client.publish(ready([panel(),context("alpha",true),context("beta")])))
  fireEvent.keyDown(window, { key: "R", metaKey: true, shiftKey: true })
  expect(calls).toEqual([])
  act(() => client.publish(ready([panel(),context("alpha",true),context("beta",true)])))
  await waitFor(() => expect(calls).toEqual(["alpha","beta"]))
  act(() => client.publish(ready([panel(),context("alpha"),context("beta")])))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
  expect(calls).toEqual(["alpha","beta"])
})

test("an empty authored reload is a no-op", async () => {
  let calls=0
  const client=createFakeTendClient(ready([panel([])]),{
    fetchViewBundle:async()=>source,
    reloadContext:async(_id,fingerprint)=>{calls++;return {fingerprint,revision:2}},
  })
  const view=mount(client)
  fireEvent.click(await view.findByRole("button",{name:"Apply configuration"}))
  await waitFor(()=>expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
  expect(calls).toBe(0)
})

test("disconnect while waiting for discovery rejects and releases admission", async () => {
  let calls=0
  const client=createFakeTendClient(ready([panel(["alpha"]),context("alpha")]),{
    fetchViewBundle:async()=>source,
    reloadContext:async(_id,fingerprint)=>{calls++;return {fingerprint,revision:2}},
  })
  const view=mount(client)
  fireEvent.click(await view.findByRole("button",{name:"Apply configuration"}))
  act(()=>client.publish({status:"connecting",snapshot:{revision:2,contexts:[panel(["alpha"]),context("alpha")]}}))
  await waitFor(()=>expect(view.container.querySelector("[data-result]")?.textContent).toBe("Tend is disconnected."))
  act(()=>client.publish(ready([panel(["alpha"]),context("alpha",true)])))
  fireEvent.click(view.getByRole("button",{name:"Apply configuration"}))
  await waitFor(()=>expect(calls).toBe(1))
  act(()=>client.publish(ready([panel(["alpha"]),context("alpha")])))
  await waitFor(()=>expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
})

test("an invalid request releases admission for a later valid request", async () => {
  let calls = 0
  const client = createFakeTendClient(ready([panel(["missing"])]), {
    fetchViewBundle: async () => source,
    reloadContext: async (_id,fingerprint) => { calls++; return {fingerprint,revision:2} },
  })
  const view=mount(client)
  fireEvent.click(await view.findByRole("button",{name:"Apply configuration"}))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).not.toBe("Waiting"))
  act(() => client.publish(ready([panel(["alpha"]),context("alpha",true)])))
  fireEvent.click(view.getByRole("button",{name:"Apply configuration"}))
  await waitFor(() => expect(calls).toBe(1))
  act(() => client.publish(ready([panel(["alpha"]),context("alpha")])))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
})

test("retrying a partially applied reload does not revisit a removed successful context", async () => {
  const calls: string[]=[]
  let fail=true
  const client=createFakeTendClient(ready([panel(),context("alpha",true),context("beta",true)]),{
    fetchViewBundle:async()=>source,
    reloadContext:async(id,fingerprint)=>{
      calls.push(id)
      if(id==="beta" && fail)throw new Error("Cannot activate beta")
      return {fingerprint,revision:2}
    },
  })
  const view=mount(client)
  fireEvent.click(await view.findByRole("button",{name:"Apply configuration"}))
  await waitFor(()=>expect(calls).toEqual(["alpha","beta"]))
  act(()=>client.publish(ready([panel(),context("renamed-alpha"),context("beta",true)])))
  await waitFor(()=>expect(view.container.querySelector("[data-result]")?.textContent).toBe("Cannot activate beta"))
  fail=false
  fireEvent.click(view.getByRole("button",{name:"Apply configuration"}))
  await waitFor(()=>expect(calls).toEqual(["alpha","beta","beta"]))
  act(()=>client.publish(ready([panel(),context("renamed-alpha"),context("beta")])))
  await waitFor(()=>expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
})

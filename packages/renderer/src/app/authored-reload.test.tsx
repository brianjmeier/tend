import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "../../test-support/render"
import { TendApp } from "./App"
import { reloadBoardPreferences } from "../boards/board-preferences"
import { createFakeTendClient, type TendBoardStation, type TendClientState } from "../../../protocol/src/client"
import { TimersContext } from "../../../kit/src/clock"
import { TransientFailure } from "../../../protocol/src/connection-state"
import { testClock } from "../../../protocol/src/test-clock"
import { boardSnapshot, boardStation } from "../../../protocol/test-support/board-snapshots"

afterEach(() => { cleanup(); window.localStorage.clear(); reloadBoardPreferences() })
const station = (id: string): TendBoardStation => boardStation(id)
const failing = (id: string): TendBoardStation => ({ ...station(id), frame: { kind: "reload-failing", detail: `${id} would not build.` } })
const panel = (ids = ["alpha", "beta"]): TendBoardStation => ({
  ...station("control"), draw: { ids }, view: { href: "/v1/views/control/reload", fingerprint: "reload" },
})
const ready = (stations: TendBoardStation[]): TendClientState => ({
  status: "ready", settings: { stationsDirectory: "/tmp/stations", appearance: "light" }, snapshot: boardSnapshot({ revision: 2, stations }),
})
const source = `
const React = globalThis[Symbol.for("tend.view.react")];
const kit = globalThis[Symbol.for("tend.view.tend/kit")];
export default function View(props) {
  const {reloadStations} = kit.useRuntime();
  const [message, setMessage] = React.useState("Ready");
  return React.createElement("div", null,
    React.createElement("button", {onClick: () => { setMessage("Waiting"); reloadStations(props.draw.ids).then(() => setMessage("Applied"), e => setMessage(e.message)); }}, "Apply configuration"),
    React.createElement("output", {"data-result": ""}, message));
}`
const configurationSource = `
const React = globalThis[Symbol.for("tend.view.react")];
const kit = globalThis[Symbol.for("tend.view.tend/kit")];
export function present({draw}) { return {configurationKey: draw.key}; }
export default function View(props) {
  const {applyStationConfiguration} = kit.useRuntime();
  const [message, setMessage] = React.useState("Ready");
  return React.createElement("div", null,
    React.createElement("button", {onClick: () => applyStationConfiguration(props.draw.targets).then(() => setMessage("Applied"), e => setMessage(e.message))}, "Apply configuration"),
    React.createElement("output", {"data-result": ""}, message));
}`
const mount = (client: ReturnType<typeof createFakeTendClient>) => {
  window.localStorage.setItem("tend.board", JSON.stringify({workspace:{active:"control",tree:{kind:"tile",tabs:["control"],active:"control"}}}))
  reloadBoardPreferences()
  return render(<TendApp client={client} />)
}

test("configuration already active resolves from presented keys without a reload", async () => {
  let calls = 0
  const control = { ...station("control"), draw: { key: "control", targets: [{ stationId: "alpha", key: "alpha-a" }] }, view: { href: "/v1/views/configuration", fingerprint: "control" } }
  const alpha = { ...station("alpha"), draw: { key: "alpha-a", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "alpha" } }
  const client = createFakeTendClient(ready([control, alpha]), {
    fetchViewBundle: async () => configurationSource,
    reloadStation: async (id) => { calls++; return { fingerprint: `${id}-next`, revision: 2 } },
  })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
  expect(calls).toBe(0)
})

test("matching cached keys do not succeed while Tend is disconnected", async () => {
  const control = { ...station("control"), draw: { key: "control", targets: [{ stationId: "alpha", key: "alpha-a" }] }, view: { href: "/v1/views/configuration", fingerprint: "control" } }
  const alpha = { ...station("alpha"), draw: { key: "alpha-a", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "alpha" } }
  const client = createFakeTendClient({ ...ready([control, alpha]), status: "connecting" }, { fetchViewBundle: async () => configurationSource })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toContain("disconnected"))
})

test("matching cached keys do not succeed while their station is reconnecting", async () => {
  const control = { ...station("control"), draw: { key: "control", targets: [{ stationId: "alpha", key: "alpha-a" }] }, view: { href: "/v1/views/configuration", fingerprint: "control" } }
  const alpha = { ...station("alpha"), draw: { key: "alpha-a", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "alpha" }, frame: { kind: "reconnecting" as const, detail: "Remote reconnecting" } }
  const client = createFakeTendClient(ready([control, alpha]), { fetchViewBundle: async () => configurationSource })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toContain("unavailable"))
})

test("an unmatched reconnecting Work projection waits for the local Personal handoff without reload", async () => {
  let calls = 0
  const control = { ...station("control"), draw: { key: "control", targets: [{ stationId: "alpha", key: "personal-a" }] }, view: { href: "/v1/views/configuration", fingerprint: "control" } }
  const work = { ...station("alpha"), draw: { key: "work-a", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "work" }, frame: { kind: "reconnecting" as const, detail: "Work reconnecting" } }
  const personal = { ...station("alpha"), draw: { key: "personal-a", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "personal" } }
  const client = createFakeTendClient(ready([control, work]), {
    fetchViewBundle: async () => configurationSource,
    reloadStation: async (id) => { calls++; return { fingerprint: `${id}-next`, revision: 3 } },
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
  const control = { ...station("control"), draw: { key: "control", targets: [{ stationId: "alpha", key: "alpha-a" }] }, view: { href: "/v1/views/control", fingerprint: "control" } }
  const alpha = { ...station("alpha"), draw: { key: "alpha-a", targets: [] }, view: { href: "/v1/views/alpha", fingerprint: "alpha" } }
  let calls = 0
  const client = createFakeTendClient(ready([control, alpha]), {
    fetchViewBundle: async (href) => href.endsWith("alpha") ? alphaSource : configurationSource,
    reloadStation: async (id) => { calls++; return { fingerprint: `${id}-next`, revision: 2 } },
  })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  expect(view.container.querySelector("[data-result]")?.textContent).toBe("Ready")
  expect(calls).toBe(0)
  await act(async () => releaseAlpha())
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
  expect(calls).toBe(0)
})

test("a configuration waits for the station's new version to present the requested key, and never asks for a reload", async () => {
  let releaseNext!: () => void
  const nextSource = new Promise<string>((resolve) => { releaseNext = () => resolve(configurationSource) })
  const control = { ...station("control"), draw: { key: "control", targets: [{ stationId: "alpha", key: "alpha-new" }] }, view: { href: "/v1/views/control", fingerprint: "control" } }
  const old = { ...station("alpha"), draw: { key: "alpha-old", targets: [] }, view: { href: "/v1/views/alpha-old", fingerprint: "old" } }
  const next = { ...station("alpha"), draw: { key: "alpha-new", targets: [] }, view: { href: "/v1/views/alpha-next", fingerprint: "next" } }
  const calls: string[] = []
  const client = createFakeTendClient(ready([control, old]), {
    fetchViewBundle: async (href) => href.endsWith("alpha-next") ? nextSource : configurationSource,
    reloadStation: async (id) => { calls.push(id); return { fingerprint: "next", revision: 3 } },
  })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  await act(async () => {})
  act(() => client.publish(ready([control, next])))
  expect(view.container.querySelector("[data-result]")?.textContent).toBe("Ready")
  await act(async () => releaseNext())
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
  expect(calls).toEqual([])
})

test("a configuration whose station fails to build refuses with it, and applies once the fixed version presents", async () => {
  const control = { ...station("control"), draw: { key: "control", targets: [{ stationId: "alpha", key: "alpha-new" }, { stationId: "beta", key: "beta-new" }] }, view: { href: "/v1/views/control", fingerprint: "control" } }
  const alphaNew = { ...station("alpha"), draw: { key: "alpha-new", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "alpha-new" } }
  const betaOld = { ...station("beta"), draw: { key: "beta-old", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "beta-old" } }
  const betaFailing = { ...failing("beta"), draw: { key: "beta-old", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "beta-old" } }
  const betaNew = { ...station("beta"), draw: { key: "beta-new", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "beta-new" } }
  let calls = 0
  const client = createFakeTendClient(ready([control, alphaNew, betaOld]), {
    fetchViewBundle: async () => configurationSource,
    reloadStation: async (id) => { calls++; return { fingerprint: `${id}-new`, revision: 3 } },
  })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  act(() => client.publish(ready([control, alphaNew, betaFailing])))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Station beta failed to load its pending configuration."))
  act(() => client.publish(ready([control, alphaNew, betaNew])))
  fireEvent.click(view.getByRole("button", { name: "Apply configuration" }))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
  expect(calls).toBe(0)
})

test("a disconnection rejects configuration application and releases its admission", async () => {
  const control = { ...station("control"), draw: { key: "control", targets: [{ stationId: "alpha", key: "alpha-new" }] }, view: { href: "/v1/views/configuration", fingerprint: "control" } }
  const old = { ...station("alpha"), draw: { key: "alpha-old", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "old" } }
  const active = { ...station("alpha"), draw: { key: "alpha-new", targets: [] }, view: { href: "/v1/views/configuration", fingerprint: "new" } }
  const client = createFakeTendClient(ready([control, old]), { fetchViewBundle: async () => configurationSource })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  act(() => client.publish({ status: "connecting", snapshot: boardSnapshot({ revision: 3, stations: [control, old] }) }))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toContain("disconnected"))
  act(() => client.publish(ready([control, active])))
  fireEvent.click(view.getByRole("button", { name: "Apply configuration" }))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
})

test("an authored reload asks Tend to run what is on disk now and resolves once the stations present", async () => {
  const calls: string[] = []
  const client = createFakeTendClient(ready([panel(),station("alpha"),station("beta")]), {
    fetchViewBundle: async () => source,
    reloadStation: async (id) => { calls.push(id); return {fingerprint:`${id}-next`,revision:2} },
  })
  const view = mount(client)
  fireEvent.click(await view.findByRole("button", {name:"Apply configuration"}))
  await waitFor(() => expect(calls).toEqual(["alpha","beta"]))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
  expect(calls).toEqual(["alpha","beta"])
})

test("a reload refused while its machine is away is asked again until it lands, and never toasts", async () => {
  const clock = testClock({ startsAt: 0 })
  const calls: string[] = []
  const client = createFakeTendClient(ready([panel(["alpha"]), station("alpha")]), {
    fetchViewBundle: async () => source,
    reloadStation: async (id) => {
      calls.push(id)
      if (calls.length < 3) throw new TransientFailure('The machine "dev-brian" is unreachable.')
      return { fingerprint: `${id}-next`, revision: 2 }
    },
  })
  window.localStorage.setItem("tend.board", JSON.stringify({workspace:{active:"control",tree:{kind:"tile",tabs:["control"],active:"control"}}}))
  reloadBoardPreferences()
  const view = render(<TimersContext.Provider value={clock}><TendApp client={client} /></TimersContext.Provider>)
  fireEvent.click(await view.findByRole("button", { name: "Apply configuration" }))
  await waitFor(() => expect(calls).toHaveLength(1))
  await act(() => clock.advance(1_000))
  await waitFor(() => expect(calls).toHaveLength(2))
  await act(() => clock.advance(2_000))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
  expect(calls).toEqual(["alpha", "alpha", "alpha"])
  expect(view.container.textContent).not.toContain("unreachable")
})

test("an empty authored reload is a no-op", async () => {
  let calls=0
  const client=createFakeTendClient(ready([panel([])]),{
    fetchViewBundle:async()=>source,
    reloadStation:async(id)=>{calls++;return {fingerprint:`${id}-next`,revision:2}},
  })
  const view=mount(client)
  fireEvent.click(await view.findByRole("button",{name:"Apply configuration"}))
  await waitFor(()=>expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
  expect(calls).toBe(0)
})

test("an authored reload while Tend is disconnected refuses at once and releases admission", async () => {
  let calls=0
  const client=createFakeTendClient(ready([panel(["alpha"]),station("alpha")]),{
    fetchViewBundle:async()=>source,
    reloadStation:async(id)=>{calls++;return {fingerprint:`${id}-next`,revision:2}},
  })
  const view=mount(client)
  const button = await view.findByRole("button",{name:"Apply configuration"})
  act(()=>client.publish({status:"connecting",snapshot:boardSnapshot({revision:2,stations:[panel(["alpha"]),station("alpha")]})}))
  fireEvent.click(button)
  await waitFor(()=>expect(view.container.querySelector("[data-result]")?.textContent).toBe("Tend is disconnected."))
  expect(calls).toBe(0)
  act(()=>client.publish(ready([panel(["alpha"]),station("alpha")])))
  fireEvent.click(view.getByRole("button",{name:"Apply configuration"}))
  await waitFor(()=>expect(calls).toBe(1))
  await waitFor(()=>expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
})

test("an invalid request releases admission for a later valid request", async () => {
  let calls = 0
  const client = createFakeTendClient(ready([panel(["missing"])]), {
    fetchViewBundle: async () => source,
    reloadStation: async (id) => { calls++; return {fingerprint:`${id}-next`,revision:2} },
  })
  const view=mount(client)
  fireEvent.click(await view.findByRole("button",{name:"Apply configuration"}))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).not.toBe("Waiting"))
  act(() => client.publish(ready([panel(["alpha"]),station("alpha")])))
  fireEvent.click(view.getByRole("button",{name:"Apply configuration"}))
  await waitFor(() => expect(calls).toBe(1))
  await waitFor(() => expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
})

test("retrying a partially applied reload does not revisit a removed successful station", async () => {
  const calls: string[]=[]
  let fail=true
  const client=createFakeTendClient(ready([panel(),station("alpha"),station("beta")]),{
    fetchViewBundle:async()=>source,
    reloadStation:async(id)=>{
      calls.push(id)
      if(id==="beta" && fail)throw new Error("Cannot activate beta")
      return {fingerprint:`${id}-next`,revision:2}
    },
  })
  const view=mount(client)
  fireEvent.click(await view.findByRole("button",{name:"Apply configuration"}))
  await waitFor(()=>expect(calls).toEqual(["alpha","beta"]))
  act(()=>client.publish(ready([panel(),station("renamed-alpha"),station("beta")])))
  await waitFor(()=>expect(view.container.querySelector("[data-result]")?.textContent).toBe("Cannot activate beta"))
  fail=false
  fireEvent.click(view.getByRole("button",{name:"Apply configuration"}))
  await waitFor(()=>expect(calls).toEqual(["alpha","beta","beta"]))
  act(()=>client.publish(ready([panel(),station("renamed-alpha"),station("beta")])))
  await waitFor(()=>expect(view.container.querySelector("[data-result]")?.textContent).toBe("Applied"))
})

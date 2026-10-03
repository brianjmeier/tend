import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"
import type { UpdateSnapshot, UpdatesPort } from "../platform/updates"
import { UpdateSettings } from "./UpdateSettings"
afterEach(cleanup)

const idle: UpdateSnapshot = { revision: 1, phase: "idle", currentVersion: "1.0.0" }
const ready: UpdateSnapshot = { ...idle, revision: 4, phase: "ready", version: "2.0.0", token: "verified" }
function fixture(initial: UpdateSnapshot = idle) {
  let current = initial
  let listener: ((snapshot: UpdateSnapshot) => void) | undefined
  const calls: string[] = []
  const port: UpdatesPort = {
    read: async () => current,
    subscribe: async callback => { listener = callback; return () => { calls.push("dispose"); listener = undefined } },
    check: async () => { calls.push("check"); return current = { ...idle, revision: 2, phase: "available", version: "2.0.0", token: "checked" } },
    download: async token => { calls.push(`download:${token}`); return current = ready },
    install: async token => { calls.push(`install:${token}`); return current = { ...ready, revision: 5, phase: "installing" } },
    cancel: async () => { calls.push("cancel"); return current = { ...idle, revision: 9 } },
  }
  return { port, calls, emit: (next: UpdateSnapshot) => { current = next; act(() => listener?.(next)) } }
}

test("check and download lead to explicit cancelable restart confirmation", async () => {
  const world = fixture()
  const view = render(<UpdateSettings port={world.port} />)
  await view.findByText("1.0.0")
  fireEvent.click(view.getByRole("button", { name: "Check for updates" }))
  fireEvent.click(await view.findByRole("button", { name: "Download" }))
  fireEvent.click(await view.findByRole("button", { name: "Restart to update" }))
  const dialog = view.getByRole("alertdialog")
  expect(within(dialog).getByText(/Running agents will stop/)).toBeTruthy()
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
  expect(world.calls).toEqual(["check", "download:checked"])
  fireEvent.click(view.getByRole("button", { name: "Restart to update" }))
  const confirm = within(view.getByRole("alertdialog")).getByRole("button", { name: "Restart" })
  fireEvent.click(confirm); fireEvent.click(confirm)
  await waitFor(() => expect(world.calls).toEqual(["check", "download:checked", "install:verified"]))
})

test("unknown totals show bytes without invented percent and Cancel invokes download cancellation", async () => {
  const world = fixture({ ...ready, phase: "downloading", downloaded: 1536 })
  const view = render(<UpdateSettings port={world.port} />)
  await view.findByText("1,536 bytes downloaded")
  expect(view.queryByRole("progressbar")).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Cancel download" }))
  await waitFor(() => expect(world.calls).toContain("cancel"))
})

test("fresh progress defeats a late read and subscription resolves safely after unmount", async () => {
  const world = fixture()
  const reading = Promise.withResolvers<UpdateSnapshot>()
  world.port.read = () => reading.promise
  const view = render(<UpdateSettings port={world.port} />)
  await waitFor(() => { world.emit({ ...ready, phase: "downloading", downloaded: 50, total: 100 }); expect(view.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50") })
  reading.resolve(idle)
  await waitFor(() => expect(view.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50"))
  view.unmount()
  expect(world.calls).toContain("dispose")
  const subscribed = Promise.withResolvers<() => void>()
  let disposed = false
  const late = render(<UpdateSettings port={{ ...world.port, subscribe: () => subscribed.promise }} />)
  late.unmount(); subscribed.resolve(() => { disposed = true })
  await waitFor(() => expect(disposed).toBe(true))
})

test("unavailable builds do not claim to be current; an entered installer that did not finish offers nothing further", async () => {
  const world = fixture({ ...idle, phase: "unavailable", message: "This build has no update channel." })
  const view = render(<UpdateSettings port={world.port} />)
  await view.findByText("This build has no update channel.")
  expect(view.queryByRole("button", { name: "Check for updates" })).toBeNull()
  world.emit({ ...idle, revision: 6, phase: "incomplete", message: "Installation may be incomplete. Reopen Tend and check its version." })
  await view.findByRole("alert")
  expect(view.queryByRole("button", { name: /install|restart|retry|check/i })).toBeNull()
})

test("a failed check or download can be checked again, and the release notes travel with the offer", async () => {
  const world = fixture({ ...idle, revision: 3, phase: "failed", message: "The update channel could not be reached." })
  const view = render(<UpdateSettings port={world.port} />)
  await view.findByRole("alert")
  world.port.check = async () => ({ ...idle, revision: 4, phase: "available", version: "2.0.0", token: "checked", notes: "What changed\n- a line" })
  fireEvent.click(view.getByRole("button", { name: "Check for updates" }))
  await view.findByText(/What changed/)
  expect(view.getByRole("button", { name: "Download" })).toBeTruthy()
})

test("a new native artifact dismisses a stale confirmation", async () => {
  const world = fixture(ready)
  const view = render(<UpdateSettings port={world.port} />)
  fireEvent.click(await view.findByRole("button", { name: "Restart to update" }))
  world.emit({ ...idle, revision: 8, phase: "checking" })
  await waitFor(() => expect(view.queryByRole("alertdialog")).toBeNull())
  expect(world.calls).toEqual([])
})

test("a canceled download's late rejection cannot replace the recovered state", async () => {
  const world = fixture({ ...ready, phase: "available" })
  const download = Promise.withResolvers<UpdateSnapshot>()
  world.port.download = () => download.promise
  const view = render(<UpdateSettings port={world.port} />)
  fireEvent.click(await view.findByRole("button", { name: "Download" }))
  world.emit({ ...ready, revision: 5, phase: "downloading", downloaded: 1 })
  fireEvent.click(await view.findByRole("button", { name: "Cancel download" }))
  await view.findByRole("button", { name: "Check for updates" })
  await act(async () => { download.reject(new Error("The canceled request ended.")); await Promise.resolve() })
  expect(view.queryByRole("alert")).toBeNull()
})

test("installation rejection is visible and the same verified token cannot be installed again", async () => {
  const world = fixture(ready)
  let installs = 0
  world.port.install = async () => { installs++; throw new Error("Installation outcome is uncertain. Reopen Tend and check its version.") }
  const view = render(<UpdateSettings port={world.port} />)
  fireEvent.click(await view.findByRole("button", { name: "Restart to update" }))
  fireEvent.click(within(view.getByRole("alertdialog")).getByRole("button", { name: "Restart" }))
  await view.findByRole("alert")
  const restart = view.getByRole("button", { name: "Restart to update" }) as HTMLButtonElement
  expect(restart.disabled).toBe(true)
  fireEvent.click(restart)
  expect(installs).toBe(1)
})

test("a failed subscription requires connection retry before checking or downloading", async () => {
  const world = fixture()
  const subscribe = world.port.subscribe
  let attempts = 0
  world.port.subscribe = callback => {
    attempts++
    return attempts === 1 ? Promise.reject(new Error("Update connection failed.")) : subscribe(callback)
  }
  const download = Promise.withResolvers<UpdateSnapshot>()
  world.port.download = token => { world.calls.push(`download:${token}`); return download.promise }
  const view = render(<UpdateSettings port={world.port} />)
  await view.findByText("Update connection failed.")
  expect(view.queryByRole("button", { name: "Check for updates" })).toBeNull()
  expect(view.queryByRole("button", { name: "Download" })).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Retry update connection" }))
  fireEvent.click(await view.findByRole("button", { name: "Check for updates" }))
  fireEvent.click(await view.findByRole("button", { name: "Download" }))
  await waitFor(() => expect(world.calls).toContain("download:checked"))
  world.emit({ ...ready, revision: 5, phase: "downloading", downloaded: 40, total: 100 })
  expect(view.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("40")
  fireEvent.click(view.getByRole("button", { name: "Cancel download" }))
  await waitFor(() => expect(world.calls).toContain("cancel"))
  await act(async () => { download.resolve(ready) })
  expect(view.queryByRole("progressbar")).toBeNull()
  expect(attempts).toBe(2)
  view.unmount()
  expect(world.calls.filter(call => call === "dispose")).toHaveLength(1)
})

test("unmount during connection retry disposes a late listener without reading or updating", async () => {
  const world = fixture()
  const subscribed = Promise.withResolvers<() => void>()
  let attempts = 0
  let reads = 0
  let disposed = 0
  world.port.read = async () => { reads++; return idle }
  world.port.subscribe = () => ++attempts === 1 ? Promise.reject(new Error("Connection unavailable.")) : subscribed.promise
  const view = render(<UpdateSettings port={world.port} />)
  fireEvent.click(await view.findByRole("button", { name: "Retry update connection" }))
  await waitFor(() => expect(attempts).toBe(2))
  expect(view.queryByRole("button", { name: "Check for updates" })).toBeNull()
  view.unmount()
  await act(async () => { subscribed.resolve(() => { disposed++ }) })
  expect(disposed).toBe(1)
  expect(reads).toBe(0)
})

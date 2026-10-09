import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "../../test-support/render"
import type { UpdateSnapshot, UpdatesPort } from "../platform/updates"
import { UpdateSettings, UpdateSlot } from "./UpdateSettings"
afterEach(cleanup)

const idle: UpdateSnapshot = { revision: 1, phase: "idle", currentVersion: "0.0.1-alpha.85" }
const staged: UpdateSnapshot = { ...idle, revision: 2, phase: "staged", version: "0.0.1-alpha.86", token: "staged-86", staged: { buildId: "0.0.1-alpha.86+cccccccccccc", untested: false } }
const waiting: UpdateSnapshot = { ...staged, revision: 3, phase: "waiting", waiting: { conversations: 1, remote: 0, deploy: "dev-brian" } }

function fixture(initial: UpdateSnapshot) {
  let current = initial
  const listeners = new Set<(snapshot: UpdateSnapshot) => void>()
  const calls: string[] = []
  const published: string[] = []
  const port: UpdatesPort = {
    state: async () => current,
    subscribe: async callback => { listeners.add(callback); return () => { calls.push("dispose"); listeners.delete(callback) } },
    install: async token => { calls.push(`install:${token}`); return current = waiting },
    switchNow: async () => { calls.push("switchNow"); return current = { ...waiting, revision: 4, waiting: { conversations: 0, remote: 0, deploy: "dev-brian" } } },
    retry: async () => { calls.push("retry"); return current = { ...idle, revision: 9, phase: "checking" } },
    publish: async line => { published.push(line) },
  }
  return { port, calls, published, emit: (next: UpdateSnapshot) => { current = next; act(() => { for (const listener of listeners) listener(next) }) } }
}

const pressOf = (view: ReturnType<typeof render>, name: string): HTMLButtonElement => {
  const press = view.getByRole("button", { name }) as HTMLButtonElement
  expect(press.querySelector("svg")).not.toBeNull()
  return press
}

test("each state reads as its words beside one press that carries a glyph", async () => {
  const world = fixture(staged)
  const view = render(<UpdateSettings port={world.port} />)
  await view.findByText("alpha.86 ready")
  expect(view.getByText("0.0.1-alpha.86+cccccccccccc")).toBeTruthy()
  pressOf(view, "Refresh to install")
  world.emit({ ...staged, revision: 5, staged: { buildId: "0.0.1-alpha.86+cccccccccccc", untested: true } })
  await view.findByText("alpha.86 ready, untested")
  pressOf(view, "Refresh to install")
  world.emit({ ...waiting, revision: 6 })
  await view.findByText("alpha.86 waits: 1 conversation, dev-brian syncing")
  pressOf(view, "Switch now")
  world.emit({ ...idle, revision: 7, phase: "installing", version: "0.0.1-alpha.86" })
  await view.findByText("Switching to alpha.86")
  expect(view.queryByRole("button")).toBeNull()
  world.emit({ ...idle, revision: 8, phase: "ready", version: "0.0.1-alpha.86", token: "t", message: "Could not prepare alpha.86: The state document is from a newer build." })
  await view.findByText("Could not prepare alpha.86: The state document is from a newer build.")
  pressOf(view, "Retry")
  world.emit({ ...idle, revision: 10 })
  await view.findByText("alpha.85 is running")
  expect(view.getByText("0.0.1-alpha.85")).toBeTruthy()
  expect(view.queryByRole("button")).toBeNull()
})

test("pressing Refresh to install calls the port's install once with the staged build's token", async () => {
  const world = fixture(staged)
  const install = Promise.withResolvers<UpdateSnapshot>()
  world.port.install = token => { world.calls.push(`install:${token}`); return install.promise }
  const view = render(<UpdateSettings port={world.port} />)
  await view.findByText("alpha.86 ready")
  const press = pressOf(view, "Refresh to install")
  fireEvent.click(press); fireEvent.click(press)
  await act(async () => { install.resolve(waiting) })
  await view.findByText("alpha.86 waits: 1 conversation, dev-brian syncing")
  expect(world.calls).toEqual(["install:staged-86"])
  fireEvent.click(pressOf(view, "Switch now"))
  await view.findByText("alpha.86 waits: dev-brian syncing")
  expect(world.calls).toEqual(["install:staged-86", "switchNow"])
})

test("Retry asks the shell to prepare again, and a refused press says why", async () => {
  const world = fixture({ ...idle, phase: "failed", message: "Could not prepare alpha.86: The prepared download changed on disk." })
  const view = render(<UpdateSettings port={world.port} />)
  fireEvent.click(await view.findByRole("button", { name: "Retry" }))
  await waitFor(() => expect(world.calls).toEqual(["retry"]))
  world.emit({ ...staged, revision: 12 })
  world.port.install = async () => { throw new Error("This prepared update is no longer ready.") }
  fireEvent.click(await view.findByRole("button", { name: "Refresh to install" }))
  expect((await view.findByRole("alert")).textContent).toBe("This prepared update is no longer ready.")
})

test("the board's slot shows the row's words, publishes the line while connected, and stays empty while nothing waits", async () => {
  const world = fixture(staged)
  const view = render(<><UpdateSlot port={world.port} daemon="running" connected /><UpdateSettings port={world.port} /></>)
  await waitFor(() => expect(view.getAllByText("alpha.86 ready")).toHaveLength(2))
  expect(view.getByRole("status", { name: "Update" }).textContent).toContain("alpha.86 ready")
  await waitFor(() => expect(world.published).toEqual(["alpha.86 ready"]))
  world.emit(waiting)
  await waitFor(() => expect(world.published).toEqual(["alpha.86 ready", "alpha.86 waits: 1 conversation, dev-brian syncing"]))
  world.emit({ ...idle, revision: 11 })
  await waitFor(() => expect(view.queryByRole("status", { name: "Update" })).toBeNull())
  expect(world.published.at(-1)).toBe("alpha.85 is running")
})

test("the slot republishes when the daemon comes back, and a crashed daemon on a fresh build names the kept build", async () => {
  const fresh: UpdateSnapshot = { ...idle, currentVersion: "0.0.1-alpha.86", kept: "0.0.1-alpha.85" }
  const world = fixture(fresh)
  const view = render(<UpdateSlot port={world.port} daemon="crashed" connected={false} />)
  expect((await view.findByRole("status", { name: "Update" })).textContent).toBe("alpha.85 is kept: tend rollback")
  expect(world.published).toEqual([])
  view.rerender(<UpdateSlot port={world.port} daemon="running" connected />)
  await waitFor(() => expect(world.published).toEqual(["alpha.86 is running"]))
  expect(view.queryByRole("status", { name: "Update" })).toBeNull()
  view.rerender(<UpdateSlot port={world.port} daemon="running" connected={false} />)
  view.rerender(<UpdateSlot port={world.port} daemon="running" connected />)
  await waitFor(() => expect(world.published).toEqual(["alpha.86 is running", "alpha.86 is running"]))
})

test("a press the shell refuses from the board's slot says why there", async () => {
  const world = fixture(staged)
  world.port.install = async () => { throw new Error("This prepared update is no longer ready.") }
  const view = render(<UpdateSlot port={world.port} daemon="running" connected />)
  fireEvent.click(await view.findByRole("button", { name: "Refresh to install" }))
  expect((await view.findByRole("alert")).textContent).toBe("This prepared update is no longer ready.")
})

test("a slot whose shell never answered says why on the board", async () => {
  const world = fixture(idle)
  const view = render(<UpdateSlot port={{ ...world.port, state: async () => { throw new Error("The update owner is unavailable.") } }} daemon="running" connected />)
  expect((await view.findByRole("alert")).textContent).toBe("The update owner is unavailable.")
  expect(world.published).toEqual([])
})

test("a late subscription is released after unmount", async () => {
  const world = fixture(idle)
  const subscribed = Promise.withResolvers<() => void>()
  let disposed = false
  const late = render(<UpdateSettings port={{ ...world.port, subscribe: () => subscribed.promise }} />)
  late.unmount(); subscribed.resolve(() => { disposed = true })
  await waitFor(() => expect(disposed).toBe(true))
})

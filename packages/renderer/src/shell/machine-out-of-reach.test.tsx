import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "../../test-support/render"
import type { WireMachineOutOfReach } from "../../../protocol/src/machine-reach"
import type { AskNote } from "../platform/ask-notifier"
import { OutOfReachMarker, useOutOfReachNotes } from "./machine-out-of-reach"
afterEach(cleanup)

const SINCE = "2026-11-13T21:56:00.000Z"
const sinceWords = new Date(SINCE).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })

const devBrian = (alerting: boolean): WireMachineOutOfReach => ({
  machineId: "brian_theoai_ai@dev-brian",
  label: "dev-brian",
  since: SINCE,
  cause: "its Tend service has settings this build doesn't recognise",
  alerting,
})

const redialing = () => {
  let redials = 0
  return { redials: () => redials, client: { redialMachines: async () => { redials += 1 } } }
}

const refuseLoudly = (error: unknown) => { throw error }

test("an alerting machine draws the sentence with its short name, the time and the cause", () => {
  const { client } = redialing()
  const view = render(<OutOfReachMarker machines={[devBrian(true)]} client={client} onRefuse={refuseLoudly} />)
  expect(view.getByRole("status").textContent).toContain(
    `dev-brian has been out of reach since ${sinceWords}: its Tend service has settings this build doesn't recognise.`,
  )
})

test("Try again now calls the client's re-arm", async () => {
  const { client, redials } = redialing()
  const view = render(<OutOfReachMarker machines={[devBrian(true)]} client={client} onRefuse={refuseLoudly} />)
  fireEvent.click(view.getByRole("button", { name: "Try again now" }))
  await waitFor(() => expect(redials()).toBe(1))
})

test("no banner under the threshold", () => {
  const { client } = redialing()
  const view = render(<OutOfReachMarker machines={[devBrian(false)]} client={client} onRefuse={refuseLoudly} />)
  expect(view.queryByRole("status")).toBeNull()
})

test("a client that cannot re-arm still draws the banner, without the press", () => {
  const view = render(<OutOfReachMarker machines={[devBrian(true)]} client={{ redialMachines: null }} onRefuse={refuseLoudly} />)
  expect(view.getByRole("status")).toBeTruthy()
  expect(view.queryByRole("button")).toBeNull()
})

function Notes({ machines, notes }: { readonly machines: readonly WireMachineOutOfReach[] | null; readonly notes: AskNote[] }) {
  useOutOfReachNotes(machines, { notify: async (note) => { notes.push(note) } })
  return null
}

test("crossing the threshold sends exactly one notification, and reconnecting sends one that it is back", () => {
  const notes: AskNote[] = []
  const view = render(<Notes machines={[]} notes={notes} />)
  view.rerender(<Notes machines={[devBrian(false)]} notes={notes} />)
  expect(notes).toEqual([])
  view.rerender(<Notes machines={[devBrian(true)]} notes={notes} />)
  view.rerender(<Notes machines={[{ ...devBrian(true), cause: "the connection dropped" }]} notes={notes} />)
  expect(notes).toEqual([{
    title: "dev-brian is out of reach",
    body: `dev-brian has been out of reach since ${sinceWords}: its Tend service has settings this build doesn't recognise.`,
  }])
  view.rerender(<Notes machines={[]} notes={notes} />)
  expect(notes.map((note) => note.title)).toEqual(["dev-brian is out of reach", "dev-brian is back"])
})

test("a machine already alerting when the window opens shows its banner without a notification, and a brief drop never notifies", () => {
  const notes: AskNote[] = []
  const view = render(<Notes machines={null} notes={notes} />)
  view.rerender(<Notes machines={[devBrian(true)]} notes={notes} />)
  expect(notes).toEqual([])
  view.rerender(<Notes machines={[]} notes={notes} />)
  expect(notes.map((note) => note.title)).toEqual(["dev-brian is back"])
  view.rerender(<Notes machines={[devBrian(false)]} notes={notes} />)
  view.rerender(<Notes machines={[]} notes={notes} />)
  expect(notes.map((note) => note.title)).toEqual(["dev-brian is back"])
})

import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "../../test-support/render"
import { createFakeTendClient } from "../../../protocol/src/client"
import { TendApp } from "./App"
import { boardSnapshot, boardStation } from "../../../protocol/test-support/board-snapshots"

afterEach(cleanup)

const disconnected = (reason: "auth-required" | "transport" = "auth-required") => ({
  status: "ready" as const,
  settings: { appearance: "light" as const, stationsDirectory: "/private/tmp/tend-auth-fixture" },
  snapshot: boardSnapshot({ revision: 1, stations: [boardStation("workers", {
    title: "Workers", updatedRevision: 1,
    frame: { kind: "reconnecting", detail: 'The machine "brian@dev" needs you to sign in again.', reason },
  })] }),
})

test("an expired login is a standing Sign in on the machine, with no pop-up, that runs the computer's sign-in", async () => {
  const steps: string[] = []
  const client = createFakeTendClient(disconnected(), { redialMachines: async () => { steps.push("redial") } })
  const view = render(<TendApp client={client} googleCloudAuthentication={{ login: async () => { steps.push("login") } }} />)
  expect(view.queryByRole("alertdialog")).toBeNull()
  const signIn = view.getByRole("button", { name: "Sign in" })
  expect(signIn.querySelector("svg.lucide-key-round")).not.toBeNull()
  fireEvent.click(signIn)
  await waitFor(() => expect(steps).toEqual(["login", "redial"]))
  act(() => client.publish({ ...disconnected(), snapshot: boardSnapshot({ revision: 2, stations: [] }) }))
  await waitFor(() => expect(view.queryByRole("button", { name: "Sign in" })).toBeNull())
})

test("a phone shows the machine signed out and offers nothing it cannot do", () => {
  const view = render(<TendApp client={createFakeTendClient(disconnected())} />)
  expect(view.getByText("Signed out")).toBeDefined()
  expect(view.queryByRole("button", { name: "Sign in" })).toBeNull()
  expect(view.queryByRole("button", { name: "Retry connection" })).toBeNull()
})

test("ordinary SSH failures do not suggest Google sign-in", () => {
  const view = render(<TendApp client={createFakeTendClient(disconnected("transport"), { redialMachines: async () => {} })} googleCloudAuthentication={{ login: async () => {} }} />)
  expect(view.queryByRole("button", { name: "Sign in" })).toBeNull()
})

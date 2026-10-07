import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"
import { createFakeTendClient } from "../../../protocol/src/client"
import { TendApp } from "./App"

afterEach(cleanup)

const disconnected = (reason: "auth-required" | "transport" = "auth-required") => ({
  status: "ready" as const,
  settings: { appearance: "light" as const, stationsDirectory: "/private/tmp/tend-auth-fixture" },
  snapshot: { revision: 1, stations: [{
    id: "workers", title: "Workers", updatedRevision: 1, draw: null, view: null,
    pendingVersion: null, sessions: [],
    frame: { kind: "reconnecting" as const, detail: "Machine unavailable", reason },
  }] },
})

test("an expired IAP login offers one browser sign-in and closes when the connection recovers", async () => {
  const client = createFakeTendClient(disconnected())
  let complete!: () => void
  let calls = 0
  const login = () => { calls += 1; return new Promise<void>(resolve => { complete = resolve }) }
  const view = render(<TendApp client={client} googleCloudAuthentication={{ login }} />)
  expect(view.getByRole("alertdialog", { name: "Sign in to Google Cloud" })).toBeDefined()
  fireEvent.click(view.getByRole("button", { name: "Sign in" }))
  fireEvent.click(view.getByRole("button", { name: "Signing in…" }))
  expect(calls).toBe(1)
  expect(within(view.getByRole("alertdialog")).getByRole("status").textContent).toContain("browser")
  await act(async () => complete())
  expect(within(view.getByRole("alertdialog")).getByRole("status").textContent).toContain("Reconnecting")
  act(() => client.publish({ ...disconnected(), snapshot: { revision: 2, stations: [] } }))
  await waitFor(() => expect(view.queryByRole("alertdialog")).toBeNull())
})

test("a failed launch stays visible and can be retried without exposing command output", async () => {
  const client = createFakeTendClient(disconnected())
  const view = render(<TendApp client={client} googleCloudAuthentication={{ login: async () => { throw new Error("https://private.test/?code=secret") } }} />)
  fireEvent.click(view.getByRole("button", { name: "Sign in" }))
  await waitFor(() => expect(view.getByRole("alert").textContent).toContain("could not complete"))
  expect(view.container.textContent).not.toContain("secret")
  expect(view.getByRole("button", { name: "Sign in" })).toBeDefined()
})

test("dismissal lasts through retry updates, but a later expired login opens a new modal", async () => {
  const client = createFakeTendClient(disconnected())
  const view = render(<TendApp client={client} googleCloudAuthentication={{ login: async () => {} }} />)
  fireEvent.click(view.getByRole("button", { name: "Cancel" }))
  act(() => client.publish(disconnected()))
  expect(view.queryByRole("alertdialog")).toBeNull()
  act(() => client.publish(disconnected("transport")))
  act(() => client.publish(disconnected()))
  expect(view.getByRole("alertdialog")).toBeDefined()
})

test("ordinary SSH failures do not suggest Google sign-in", () => {
  const view = render(<TendApp client={createFakeTendClient(disconnected("transport"))} googleCloudAuthentication={{ login: async () => {} }} />)
  expect(view.queryByRole("alertdialog")).toBeNull()
})

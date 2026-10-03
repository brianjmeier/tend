/**
 * Settings › Credentials (CFG-05b): one row per credential a hosted station
 * declared, grouped by host, entered or not — never shown. Only this host
 * takes a value, through the masked secret field; a remote host's rows say
 * where theirs is entered. Rendered against a fake daemon, read as a hand
 * would read it.
 */

import "../../test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"

import type { CredentialListing } from "../../../protocol/src/credentials-wire"
import { WAIT_DELAY_MS } from "../../../kit/src/loader"
import { renderOnClock } from "../../../kit/test-support/render-on-clock"
import { CredentialSettings, READING_WORDS } from "./CredentialSettings"

afterEach(cleanup)

const SECRET = "ya29.never-drawn"

const daemon = (initial: CredentialListing, refusal?: string) => {
  let listing = initial
  const entered: Array<{ name: string; value: string }> = []
  const client = {
    listCredentials: async () => listing,
    enterCredential: async (name: string, value: string) => {
      if (refusal !== undefined) throw new Error(refusal)
      entered.push({ name, value })
      listing = {
        ...listing,
        hosts: listing.hosts.map((host) => ({
          ...host,
          credentials: host.credentials.map((row) => (row.name === name ? { ...row, entered: true } : row)),
        })),
      }
    },
  }
  return { client, entered }
}

const HERE: CredentialListing["hosts"][number] = {
  machine: "local",
  local: true,
  credentials: [{ name: "GOOGLE_REFRESH_TOKEN", entered: false, stations: [{ id: "day", writable: true }] }],
}

const THERE: CredentialListing["hosts"][number] = {
  machine: "brian@dev-brian",
  local: false,
  credentials: [
    { name: "JEV_KEY", entered: true, stations: [{ id: "jev", writable: false }] },
    { name: "LINEAR_API_KEY", entered: false, stations: [{ id: "backlog", writable: false }, { id: "day", writable: false }] },
  ],
}

const rowOf = (name: string): HTMLElement => document.querySelector(`[data-credential-row="${name}"]`) as HTMLElement

test("every declared credential stands as a row under its host, entered or not", async () => {
  const { client } = daemon({ hosts: [HERE, THERE], unreachable: [] })
  const view = render(<CredentialSettings client={client} />)

  await view.findByText("GOOGLE_REFRESH_TOKEN")
  const here = view.getByRole("region", { name: "local" })
  const there = view.getByRole("region", { name: "brian@dev-brian" })
  expect(within(here).getByText("GOOGLE_REFRESH_TOKEN")).toBeDefined()
  expect(within(there).getByText("JEV_KEY")).toBeDefined()
  expect(rowOf("GOOGLE_REFRESH_TOKEN").dataset.credentialState).toBe("not entered")
  expect(rowOf("JEV_KEY").dataset.credentialState).toBe("entered")
  expect(within(rowOf("LINEAR_API_KEY")).getByText("backlog, day")).toBeDefined()
})

test("entering a value on this host goes through the masked field, flips the row, and never draws the value", async () => {
  const { client, entered } = daemon({ hosts: [HERE], unreachable: [] })
  const view = render(<CredentialSettings client={client} />)

  fireEvent.click(await view.findByRole("button", { name: "Enter GOOGLE_REFRESH_TOKEN" }))
  const field = view.getByLabelText("GOOGLE_REFRESH_TOKEN value") as HTMLInputElement
  expect(field.type).toBe("password")
  fireEvent.input(field, { target: { value: SECRET } })
  fireEvent.keyDown(field, { key: "Enter" })

  await waitFor(() => expect(rowOf("GOOGLE_REFRESH_TOKEN").dataset.credentialState).toBe("entered"))
  expect(entered).toEqual([{ name: "GOOGLE_REFRESH_TOKEN", value: SECRET }])
  expect(view.queryByLabelText("GOOGLE_REFRESH_TOKEN value")).toBeNull()
  expect(view.container.innerHTML).not.toContain(SECRET)
  expect(view.getByRole("button", { name: "Replace GOOGLE_REFRESH_TOKEN" })).toBeDefined()
})

test("a refused value keeps the field and says why in the daemon's words", async () => {
  const refusal = "A credential's value must be a non-empty string of at most 65536 characters."
  const { client } = daemon({ hosts: [HERE], unreachable: [] }, refusal)
  const view = render(<CredentialSettings client={client} />)

  fireEvent.click(await view.findByRole("button", { name: "Enter GOOGLE_REFRESH_TOKEN" }))
  const field = view.getByLabelText("GOOGLE_REFRESH_TOKEN value") as HTMLInputElement
  fireEvent.input(field, { target: { value: SECRET } })
  fireEvent.keyDown(field, { key: "Enter" })

  expect(await view.findByText(refusal)).toBeDefined()
  expect(rowOf("GOOGLE_REFRESH_TOKEN").dataset.credentialState).toBe("not entered")
  expect(view.getByLabelText("GOOGLE_REFRESH_TOKEN value")).toBeDefined()
})

test("a remote host's rows carry no enter press and say the value is entered on that host", async () => {
  const { client } = daemon({ hosts: [THERE], unreachable: [] })
  const view = render(<CredentialSettings client={client} />)

  await view.findByText("JEV_KEY")
  const there = view.getByRole("region", { name: "brian@dev-brian" })
  expect(within(there).queryAllByRole("button")).toEqual([])
  expect(within(there).getByText("Entered on dev-brian itself; only whether each is entered reaches here.")).toBeDefined()
})

test("a host out of reach is named beside the hosts that answered", async () => {
  const detail = 'The machine "brian@laptop" is unreachable.'
  const { client } = daemon({ hosts: [HERE], unreachable: [{ machineId: "brian@laptop", detail }] })
  const view = render(<CredentialSettings client={client} />)

  expect(await view.findByText(detail)).toBeDefined()
  expect(view.getByText("GOOGLE_REFRESH_TOKEN")).toBeDefined()
})

test("no declared credential anywhere says so", async () => {
  const { client } = daemon({ hosts: [{ machine: "local", local: true, credentials: [] }], unreachable: [] })
  const view = render(<CredentialSettings client={client} />)

  expect(await view.findByText("No station declares a credential")).toBeDefined()
})

test("until the credentials are read the page says it is reading, the leaf arriving after its delay; the answer replaces it", async () => {
  const { client } = daemon({ hosts: [HERE], unreachable: [] })
  let answer: (listing: CredentialListing) => void = () => {}
  const held = { ...client, listCredentials: () => new Promise<CredentialListing>((resolve) => { answer = resolve }) }
  const { view, advance, advanceSettled } = renderOnClock(<CredentialSettings client={held} />)

  const reading = view.getByRole("status")
  expect(reading.textContent).toBe(READING_WORDS)
  expect(reading.getAttribute("data-wait")).toBe("hidden")
  advance(WAIT_DELAY_MS)
  expect(view.getByRole("status").getAttribute("data-wait")).toBe("waiting")
  expect(view.queryByRole("region", { name: "local" })).toBeNull()

  answer({ hosts: [HERE], unreachable: [] })
  await advanceSettled(0)
  expect(view.getByRole("region", { name: "local" })).toBeDefined()
  expect(view.queryByText(READING_WORDS)).toBeNull()
})

test("a read that fails says why in place of the reading words", async () => {
  const { client } = daemon({ hosts: [HERE], unreachable: [] })
  const refused = { ...client, listCredentials: async () => { throw new Error("The daemon could not read the credentials.") } }
  const view = render(<CredentialSettings client={refused} />)
  expect(await view.findByText("The daemon could not read the credentials.")).toBeDefined()
  expect(view.queryByText(READING_WORDS)).toBeNull()
})

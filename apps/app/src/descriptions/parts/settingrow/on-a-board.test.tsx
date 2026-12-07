import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered, fakeClient } from "../../../../../../packages/client/src/fake"
import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fallbacksFixture, fixture, settingsFixture } from "../../../../../../packages/view/src/fake"
import { RESTING_APPEARANCE } from "../../../../test-support/appearance"
import { drawnOnBoard } from "../../../../test-support/descriptions/seen-live"
import { boardOf, drawnSettings } from "../../../../test-support/settings-page"
import type { UpdatesPort } from "../../../updates/updates"

afterEach(cleanup)

const HOME = TendyId.spelled("t-juniper")

const MOSS = TendyId.spelled("t-moss")

const daemon = () =>
  fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(settingsFixture("home")),
      "tendies.settings": ({ tendy }) => answered(settingsFixture(tendy)),
      "settings.change": () => answered({ kind: "done", done: {} }),
    },
  })

const asked = (client: ReturnType<typeof daemon>, name: string) => client.calls.filter((call) => call.name === name).map((call) => call.input)

const onMoss = (text: string, client: ReturnType<typeof daemon>) => drawnOnBoard(text, fixture(), MOSS, client.call, boardOf(client.call, MOSS, RESTING_APPEARANCE, null))

const SAFETY_ROW = 'root = Stack("stack", [SettingRow("home", "gate.safety")])'

const pickedLetThrough = async (view: ReturnType<typeof onMoss>["view"]): Promise<void> => {
  const pick = await waitFor(() => view.getByRole("radio", { name: "Lets every call through" }))
  await act(async () => void fireEvent.click(pick))
}

test("on a board, a press on Safety asks first in words naming Safety, Home and the new value, and asks settings.change for Home only once Change is pressed", async () => {
  const client = daemon()
  const { view } = onMoss(SAFETY_ROW, client)
  await pickedLetThrough(view)
  const asking = view.getByRole("alertdialog")
  const before = asked(client, "settings.change")
  await act(async () => void fireEvent.click(within(asking).getByRole("button", { name: "Change" })))
  await waitFor(() => expect(asked(client, "settings.change")).toEqual([{ garden: HOME, changes: [{ id: "gate.safety", value: "yolo", was: null }] }]))
  expect([asking.getAttribute("aria-label"), asking.textContent?.includes("It is the fence every call of a Tendy passes."), before, view.queryByRole("alertdialog")]).toEqual(["Change Safety in Home to Lets every call through?", true, [], null])
})

test("on a board, Cancel on that ask writes nothing and leaves Safety as it was", async () => {
  const client = daemon()
  const { view } = onMoss(SAFETY_ROW, client)
  await pickedLetThrough(view)
  await act(async () => void fireEvent.click(within(view.getByRole("alertdialog")).getByRole("button", { name: "Cancel" })))
  expect([view.queryByRole("alertdialog"), asked(client, "settings.change"), view.getByRole("radio", { name: "Reviews each call" }).getAttribute("aria-checked")]).toEqual([null, [], "true"])
})

test("on a board, a press on a setting that is not critical writes at once, with no ask", async () => {
  const client = daemon()
  const { view } = onMoss('root = Stack("stack", [SettingRow("home", "agents.sound")])', client)
  const sound = await waitFor(() => view.getByRole("switch", { name: "Sound" }))
  await act(async () => void fireEvent.click(sound))
  await waitFor(() => expect(asked(client, "settings.change")).toEqual([{ garden: HOME, changes: [{ id: "agents.sound", value: null, was: false }] }]))
  expect(view.queryByRole("alertdialog")).toBeNull()
})

test("on the shipped Settings page, the same press on Safety writes at once, with no ask", async () => {
  const client = daemon()
  const view = await act(async () => drawnSettings(fixture(), { call: client.call, opensOn: "gardens", appearance: RESTING_APPEARANCE, updates: null, onShown: () => {} }))
  const row = await waitFor(() => {
    const found = view.view.container.querySelector<HTMLElement>('[data-garden-settings="t-juniper"] [data-setting="gate.safety"]')
    if (found === null) throw new Error("Safety is not drawn yet")
    return found
  })
  await act(async () => void fireEvent.click(within(row).getByRole("radio", { name: "Lets every call through" })))
  await waitFor(() => expect(asked(client, "settings.change")).toEqual([{ garden: HOME, changes: [{ id: "gate.safety", value: "yolo", was: null }] }]))
  expect(view.view.queryByRole("alertdialog")).toBeNull()
})

const NEVER = new Promise<never>(() => {})

const STILL: UpdatesPort = { state: () => NEVER, install: () => NEVER, switchNow: () => NEVER, retry: () => NEVER, subscribe: () => NEVER, builds: () => NEVER, restart: () => NEVER }

test("a garden's board holding a SettingsPage of the seven sections draws all seven and their rail, and its Gardens section shows Home and the board's own garden", async () => {
  const client = daemon()
  const text = ['root = Stack("stack", [page])', "page = SettingsPage([SignInsSection(), SecretsSection(), GardensSection(), MachinesSection(), PhoneSection(), LookSection(), UpdatesSection()])"].join("\n")
  const { view } = drawnOnBoard(text, fixture(), MOSS, client.call, boardOf(client.call, MOSS, RESTING_APPEARANCE, STILL))
  const words = ["Sign-ins", "Secrets", "Gardens", "Machines", "Phone", "Look and keys", "Updates"]
  await waitFor(() => expect(view.container.querySelectorAll("[data-garden-settings]").length).toBe(2))
  const rail = within(view.getByRole("navigation", { name: "Settings sections" })).getAllByRole("button").map((press) => press.textContent)
  expect([[...view.container.querySelectorAll("[data-settings-section] > h2")].map((one) => one.textContent), rail, [...view.container.querySelectorAll<HTMLElement>("[data-garden-settings]")].map((one) => one.dataset["gardenSettings"])]).toEqual([words, words, [HOME, MOSS]])
})

test("a SettingsPage on a board opens at its top and scrolls the board to no section, where the page opened for a garden goes to Gardens", async () => {
  const client = daemon()
  const text = 'root = Stack("stack", [SettingsPage([GardensSection(), PhoneSection()])])'
  const board = drawnOnBoard(text, fixture(), MOSS, client.call, boardOf(client.call, MOSS, RESTING_APPEARANCE, null))
  await waitFor(() => expect(board.view.container.querySelectorAll("[data-garden-settings]").length).toBe(2))
  const onBoard = board.scroll.revealed.length
  cleanup()
  const page = await act(async () => drawnSettings(fixture(), { call: client.call, opensOn: MOSS, appearance: RESTING_APPEARANCE, updates: null, onShown: () => {} }))
  expect([onBoard, page.scroll.revealed.map((one) => one.dataset["settingsSection"]).at(-1)]).toEqual([0, "gardens"])
})

const FERN = { id: "fern-large", name: "Fern Large", efforts: [], defaultEffort: null, preferred: false, route: null, price: null, context: null, output: null, reasoning: null, images: null }

const unreviewed = () =>
  fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered([...settingsFixture("home"), fallbacksFixture([])]),
      "tendies.settings": ({ tendy }) => answered([...settingsFixture(tendy), fallbacksFixture([])]),
      "tendies.picks": () => answered({ entries: [{ name: "pi", kind: "pi", shown: "Pi", on: true, models: { listed: { models: [FERN], at: "2026-11-11T11:00:00.000Z" }, failed: null }, accounts: [] }], ladders: [] }),
      "models.startsOn": () => answered({ kind: "unserved" }),
      "settings.change": () => answered({ kind: "done", done: {} }),
    },
  })

const pickedReviewer = async (view: ReturnType<typeof onMoss>["view"]): Promise<void> => {
  const choose = await waitFor(() => view.getByRole("button", { name: "Choose what the reviewer runs on" }))
  await act(async () => void fireEvent.click(choose))
  const picker = await within(document.body).findByRole("dialog", { name: "What the reviewer runs on" })
  await act(async () => void fireEvent.click(within(picker).getByRole("option", { name: "Fern Large" })))
}

test("on a board, picking what the reviewer runs on asks first naming Fallbacks and Home, and Cancel writes nothing to Home's Fallbacks", async () => {
  const client = unreviewed()
  const { view } = onMoss(SAFETY_ROW, client)
  await pickedReviewer(view)
  const asking = await waitFor(() => view.getByRole("alertdialog"))
  const title = asking.getAttribute("aria-label")
  await act(async () => void fireEvent.click(within(asking).getByRole("button", { name: "Cancel" })))
  expect([title, asking.textContent?.includes("It spends your seats and names your accounts."), view.queryByRole("alertdialog"), asked(client, "settings.change")]).toEqual(["Change Fallbacks in Home?", true, null, []])
})

test("on a board, Change on that ask writes the reviewer's map to Home's Fallbacks", async () => {
  const client = unreviewed()
  const { view } = onMoss(SAFETY_ROW, client)
  await pickedReviewer(view)
  const asking = await waitFor(() => view.getByRole("alertdialog"))
  await act(async () => void fireEvent.click(within(asking).getByRole("button", { name: "Change" })))
  await act(async () => {})
  expect(asked(client, "settings.change")).toEqual([{ garden: HOME, changes: [{ id: "models.ladders", value: ["accounts", "models"].map((kind) => expect.objectContaining({ kind, name: "safety-reviewer" })), was: null }] }])
})

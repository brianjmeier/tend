import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered, fakeClient } from "../../../../../../packages/client/src/fake"
import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture, settingsFixture } from "../../../../../../packages/view/src/fake"
import { drawnLiveCalling } from "../../../../test-support/descriptions/seen-live"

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

test("a SettingRow of Safety draws its two choices, and a press asks settings.change for that garden with what it held", async () => {
  const client = daemon()
  const { view } = drawnLiveCalling('root = Stack("stack", [SettingRow("home", "gate.safety")])', fixture(), client.call)
  const choices = await waitFor(() => view.getAllByRole("radio"))
  expect(choices.map((choice) => choice.textContent)).toEqual(["Reviews each call", "Lets every call through"])
  await act(async () => void fireEvent.click(view.getByRole("radio", { name: "Lets every call through" })))
  await waitFor(() => expect(asked(client, "settings.change")).toEqual([{ garden: HOME, changes: [{ id: "gate.safety", value: "yolo", was: null }] }]))
})

test("a row whose garden is not the board's own names its garden, and one of the board's own garden does not", async () => {
  const { view } = drawnLiveCalling('root = Stack("stack", [SettingRow("home", "agents.sound"), SettingRow("t-moss", "agents.sound")])', fixture(), daemon().call)
  await waitFor(() => expect(view.container.querySelectorAll("[data-setting]").length).toBe(2))
  const rows = [...view.container.querySelectorAll<HTMLElement>("[data-setting-row]")]
  expect(rows.map((row) => [row.dataset["settingGarden"], within(row).queryByText("Moss") !== null, within(row).queryByText("Home") !== null])).toEqual([
    [HOME, false, false],
    [MOSS, true, false],
  ])
})

test("forty rows of one garden, some in its GardenSettings and some standing alone, ask for its settings once", async () => {
  const client = daemon()
  const alone = Array.from({ length: 38 }, (_, at) => `r${at} = SettingRow("t-moss", "${at % 2 === 0 ? "agents.sound" : "gate.safety"}")`)
  const text = [`root = Stack("stack", [moss, ${alone.map((_, at) => `r${at}`).join(", ")}])`, 'moss = GardenSettings("t-moss", "all")', ...alone].join("\n")
  const { view } = drawnLiveCalling(text, fixture(), client.call)
  await waitFor(() => expect(view.container.querySelectorAll("[data-setting]").length).toBe(40))
  expect([asked(client, "tendies.settings"), asked(client, "settings.list")]).toEqual([[{ tendy: MOSS }], []])
})

test("a garden that names no garden is said in place of the row, and asks nothing", () => {
  const client = daemon()
  const { view } = drawnLiveCalling('root = Stack("stack", [SettingRow("not a garden", "gate.safety")])', fixture(), client.call)
  expect([view.getByRole("alert").textContent?.startsWith("This names no garden"), client.calls.length]).toEqual([true, 0])
})

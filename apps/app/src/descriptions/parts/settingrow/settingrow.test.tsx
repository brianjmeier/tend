import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import type { Call } from "../../../../../../packages/client/src/index"
import { answered, failed, fakeClient, type Frame } from "../../../../../../packages/client/src/fake"
import { PROGRAMS_LIST } from "../../../../../../packages/programs/src/entries"
import { SettingId, TendyId, type Control, type Json, type ListedSetting } from "../../../../../../packages/protocol/src/index"
import { FIXTURE_NOW, fixture, settingsFixture } from "../../../../../../packages/view/src/fake"
import { Surface } from "../../description"
import { GARDEN_IN_VIEW } from "../../live"
import { windowOf } from "../../window"
import type { SettingsPort } from "../../settings-port"
import { keptAppearance } from "../../../settings/appearance"
import { DAEMON_HOLDS_NOTHING, fakeAppearanceEdge } from "../../../../test-support/appearance"
import { portsFor, windowFactsOn } from "../../../../test-support/descriptions/ports"
import { drawnLiveCalling, recordedPresses } from "../../../../test-support/descriptions/seen-live"
import { fakeScroll } from "../../../../test-support/scroll"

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

const CHOSEN_AT_HOME = { kind: "chosen", at: HOME } as const

const heldAtHome = (id: string, label: string, control: Control, value: Json): ListedSetting => ({
  setting: { id: SettingId.spelled(id), path: [], label, control, value },
  heading: "Tend",
  chosen: true,
  from: CHOSEN_AT_HOME,
  above: { kind: "default" },
  aboveValue: Array.isArray(value) ? [] : "",
  default: Array.isArray(value) ? [] : "",
  items: Array.isArray(value) ? value.map((one) => ({ value: one, from: CHOSEN_AT_HOME })) : null,
})

const LAMP = { name: "lamp", kind: "pi", machine: "local", executable: "/programs/lamp", on: true }

const FERN = { name: "fern", kind: "pi", machine: "local", executable: "/programs/fern", on: true }

const SAYS = { kind: "list", titledBy: "says", shows: [], starts: { says: "" }, fields: [{ path: ["says"], label: "Says", control: { kind: "text", trims: false }, when: null }] } as const

const ROOM_MAP = { kind: "accounts", name: "room", applies: { kind: "everything" }, start: "a", cards: [{ id: "a", program: "lamp", credential: { kind: "own" }, serves: [{ kind: "default" }], restore: true, at: { x: 184, y: 0 } }, { id: "b", program: "fern", credential: { kind: "own" }, serves: [{ kind: "default" }], restore: true, at: { x: 184, y: 160 } }], lines: [{ from: "a", on: "weekly", to: "b" }] }

const HELD: readonly ListedSetting[] = [
  ...settingsFixture("home"),
  heldAtHome("programs", "Programs", { kind: "programs", list: PROGRAMS_LIST }, [LAMP, FERN]),
  heldAtHome("agents.name", "Name", { kind: "text", trims: true }, "Juniper"),
  heldAtHome("safety-rules.decisions", "What Safety allows or refuses", SAYS, [{ says: "Allow git status" }]),
  heldAtHome("models.ladders", "Fallbacks", { kind: "fallbacks", list: { ...SAYS, titledBy: "name" } }, [ROOM_MAP]),
]

const holding = (change: (input: unknown) => Frame) =>
  fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(HELD),
      "settings.change": change,
      "models.startsOn": () => answered({ kind: "runs", map: "reviewer", program: "lamp" }),
      "tendies.picks": () => answered({ entries: [], ladders: ["reviewer"] }),
    },
  })

const drawnOpen = async (text: string, call: Call, wide: number) => {
  const scroll = fakeScroll()
  scroll.wide = wide
  const appearance = await keptAppearance(fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false))
  const settings: SettingsPort = { kind: "open", call, appearance, updates: null, overlay: null, opensOn: "gardens", onShown: () => {} }
  const base = portsFor({ data: fixture(), now: FIXTURE_NOW, here: HOME, inView: GARDEN_IN_VIEW }, recordedPresses(call).presses, () => {})
  return render(<Surface text={text} ports={{ ...base, settings, window: windowOf({ ...windowFactsOn(call, []), scroll }) }} />)
}

test("a SettingRow of the programs list draws each program and its add, and one of Safety's gate draws the gate with what the reviewer runs on each machine, chosen by their declared kinds", async () => {
  const view = await drawnOpen('root = Stack("stack", [SettingRow("home", "programs"), SettingRow("home", "gate.safety")])', holding(() => answered({ kind: "done", done: {} })).call, 900)
  await waitFor(() => expect(view.container.querySelector('[data-setting="programs"] [data-program="lamp"]')).not.toBeNull())
  const gate = view.container.querySelector('[data-setting-row="gate.safety"]') as HTMLElement
  await waitFor(() => expect(gate.querySelector("[data-reviewer-on]")).not.toBeNull())
  expect([
    within(view.container.querySelector('[data-setting="programs"]') as HTMLElement).getByRole("button", { name: "Add a program" }).textContent,
    within(gate).getAllByRole("radio").map((choice) => choice.textContent),
    [...gate.querySelectorAll("[data-reviewer-on]")].map((line) => line.textContent?.endsWith("the reviewer runs on lamp.")),
  ]).toEqual(["Add a program", ["Reviews each call", "Lets every call through"], [true, true]])
})

test("a refused write says why once under the field, without the label again, and the field keeps what was typed until it is left", async () => {
  const refused = () => failed(400, "invalid", "Name cannot take that value: a name is one word, like juniper.")
  const { view } = drawnLiveCalling('root = Stack("stack", [SettingRow("home", "agents.name")])', fixture(), holding(refused).call)
  const field = await waitFor(() => view.getByRole("textbox", { name: "Name" }))
  await act(async () => void fireEvent.change(field, { target: { value: "Juniper tree" } }))
  await act(async () => void fireEvent.keyDown(field, { key: "Enter" }))
  const said = await waitFor(() => view.getByRole("alert"))
  const row = view.container.querySelector('[data-setting="agents.name"]') as HTMLElement
  expect([said.textContent, row.textContent?.split("Name").length, (field as HTMLInputElement).value]).toEqual(["A name is one word, like juniper.", 2, "Juniper tree"])
  await act(async () => void fireEvent.blur(field))
  expect((field as HTMLInputElement).value).toBe("Juniper")
})

test("on touch, the name of an item in a list setting is a press a finger can hit, 44 px high", async () => {
  const { view } = drawnLiveCalling('root = Stack("stack", [SettingRow("home", "safety-rules.decisions")])', fixture(), holding(() => answered({ kind: "done", done: {} })).call)
  const name = await waitFor(() => view.getByRole("button", { name: "Allow git status" }))
  expect(name.className.split(" ")).toContain("touch:min-h-11")
})

test("the Fallbacks canvas in a SettingRow on a board is drawn to the room its region gives it: a canvas when wide, sentences when narrow", async () => {
  const wide = await drawnOpen('root = Stack("stack", [SettingRow("home", "models.ladders")])', holding(() => answered({ kind: "done", done: {} })).call, 900)
  await waitFor(() => expect(wide.container.querySelector('[data-fallback-map="room"]')).not.toBeNull())
  const drawnWideIs = wide.container.querySelector("[data-canvas]") !== null
  cleanup()
  const narrow = await drawnOpen('root = Stack("stack", [SettingRow("home", "models.ladders")])', holding(() => answered({ kind: "done", done: {} })).call, 300)
  await waitFor(() => expect(narrow.container.querySelector('[data-fallback-map="room"]')).not.toBeNull())
  expect([drawnWideIs, narrow.container.querySelector("[data-canvas]") !== null, narrow.container.querySelectorAll("[data-line-sentence]").length > 0]).toEqual([true, false, true])
})

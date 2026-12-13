import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered, fakeClient } from "../../../../../../packages/client/src/fake"
import { SettingId, TendyId, type From, type Json, type ListedSetting } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLiveCalling } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const HOME: From = { kind: "chosen", at: TendyId.spelled("t-juniper") }

const MOSS: From = { kind: "chosen", at: TendyId.spelled("t-moss") }

const DEFAULT: From = { kind: "default" }

const toggle = (id: string, label: string, heading: string, value: Json, from: From): ListedSetting => ({
  setting: { id: SettingId.spelled(id), path: [], label, control: { kind: "toggle" }, value },
  heading,
  chosen: from.kind === "chosen" && from.at === MOSS.at,
  from,
  above: from === MOSS ? DEFAULT : from,
  critical: null,
  aboveValue: true,
  default: true,
  items: null,
})

const MOSS_HOLDS_TWO: readonly ListedSetting[] = [
  toggle("agents.sound", "Sound", "Agents", false, MOSS),
  toggle("agents.pace", "Pace", "Agents", true, DEFAULT),
  toggle("pr.land", "Lands by itself", "Pull requests", false, MOSS),
  toggle("pr.nudge", "Nudges the bot", "Pull requests", false, HOME),
]

const daemon = () => fakeClient({ live: [], reachable: true, stream: [], script: { "tendies.settings": () => answered(MOSS_HOLDS_TWO) } })

const ids = (box: Element): readonly string[] => [...box.querySelectorAll("[data-setting]")].map((one) => one.getAttribute("data-setting") ?? "")

const rest = (box: Element): string | null => box.querySelector("[data-card-rest]")?.textContent ?? null

const marks = (box: Element): readonly string[] => [...box.querySelectorAll("[data-source-mark]")].map((one) => one.textContent ?? "")

test("GardenSettings of what a garden sets here is a card titled with what is set there and who drew it, with only its own rows and the rest counted in its footer, whose press lists them", async () => {
  const { view } = drawnLiveCalling('root = Stack("stack", [GardenSettings("t-moss", "set here")])', fixture(), daemon().call)
  await waitFor(() => expect(ids(view.container)).toEqual(["agents.sound", "pr.land"]))
  const card = view.container.querySelector("[data-kit-card]")!
  expect([view.getByRole("heading", { level: 2 }).textContent, card.querySelector("[data-drawn-by]")?.textContent, rest(card), marks(card), card.querySelectorAll("[data-card-divider]").length]).toEqual(["Moss: what's set here", "drawn by Home", "The other 2 are as Home has them.", ["set here", "set here"], 0])
  await act(async () => void fireEvent.click(view.getByRole("button", { name: "Show the 2 more as Home" })))
  expect([ids(view.container), rest(card), within(view.container).queryByRole("button", { name: /more as Home/ })]).toEqual([["agents.sound", "agents.pace", "pr.land", "pr.nudge"], null, null])
})

test("GardenSettings of all a garden's settings is a card of every row under its toolkits' names, with nothing left to count", async () => {
  const { view } = drawnLiveCalling('root = Stack("stack", [GardenSettings("t-moss", "all")])', fixture(), daemon().call)
  await waitFor(() => expect(ids(view.container)).toEqual(["agents.sound", "agents.pace", "pr.land", "pr.nudge"]))
  const card = view.container.querySelector("[data-kit-card]")!
  expect([view.getByRole("heading", { level: 2 }).textContent, rest(card), [...card.querySelectorAll("[data-card-divider]")].map((one) => one.textContent), card.querySelectorAll("[data-settings-card]").length]).toEqual(["Moss: every setting", null, ["Agents", "Pull requests"], 0])
})

test("GardenSettings redrawn with the other shows draws what the new description says", async () => {
  const { view, redraw } = drawnLiveCalling('root = Stack("stack", [GardenSettings("t-moss", "all")])', fixture(), daemon().call)
  await waitFor(() => expect(ids(view.container)).toEqual(["agents.sound", "agents.pace", "pr.land", "pr.nudge"]))
  redraw('root = Stack("stack", [GardenSettings("t-moss", "set here")])')
  await waitFor(() => expect(ids(view.container)).toEqual(["agents.sound", "pr.land"]))
  expect([view.getByRole("button", { name: "Show the 2 more as Home" }) !== null, rest(view.container)]).toEqual([true, "The other 2 are as Home has them."])
  redraw('root = Stack("stack", [GardenSettings("t-moss", "all")])')
  await waitFor(() => expect(ids(view.container)).toEqual(["agents.sound", "agents.pace", "pr.land", "pr.nudge"]))
})

test("GardenSettings of Home counts what it leaves out as Tend starts it, since nothing is above Home", async () => {
  const home = fakeClient({ live: [], reachable: true, stream: [], script: { "settings.list": () => answered(MOSS_HOLDS_TWO) } })
  const { view } = drawnLiveCalling('root = Stack("stack", [GardenSettings("t-juniper", "set here")])', fixture(), home.call)
  await waitFor(() => expect(view.getByRole("heading", { level: 2 }).textContent).toBe("Home: what's set here"))
  await waitFor(() => expect(rest(view.container)).toMatch(/ as Tend starts (it|them)\.$/))
})

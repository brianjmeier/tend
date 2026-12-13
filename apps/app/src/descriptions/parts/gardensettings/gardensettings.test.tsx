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

test("GardenSettings of what a garden sets here draws the two rows it holds, each set here, and a press for the two more as Home, which lists them", async () => {
  const { view } = drawnLiveCalling('root = Stack("stack", [GardenSettings("t-moss", "set here")])', fixture(), daemon().call)
  await waitFor(() => expect(ids(view.container)).toEqual(["agents.sound", "pr.land"]))
  const more = view.getByRole("button", { name: "2 more as Home" })
  expect([...view.container.querySelectorAll("[data-source-mark]")].map((one) => one.textContent)).toEqual(["set here", "set here"])
  await act(async () => void fireEvent.click(more))
  expect([ids(view.container), within(view.container).queryByRole("button", { name: /more as Home/ })]).toEqual([["agents.sound", "agents.pace", "pr.land", "pr.nudge"], null])
})

test("GardenSettings of all a garden's settings lists every row under its garden's name, with no press for more", async () => {
  const { view } = drawnLiveCalling('root = Stack("stack", [GardenSettings("t-moss", "all")])', fixture(), daemon().call)
  await waitFor(() => expect(ids(view.container)).toEqual(["agents.sound", "agents.pace", "pr.land", "pr.nudge"]))
  expect([view.getByRole("heading", { name: "Moss" }).tagName, view.queryByRole("button", { name: /more as Home/ })]).toEqual(["H3", null])
})

test("GardenSettings redrawn with the other shows draws what the new description says", async () => {
  const { view, redraw } = drawnLiveCalling('root = Stack("stack", [GardenSettings("t-moss", "all")])', fixture(), daemon().call)
  await waitFor(() => expect(ids(view.container)).toEqual(["agents.sound", "agents.pace", "pr.land", "pr.nudge"]))
  redraw('root = Stack("stack", [GardenSettings("t-moss", "set here")])')
  await waitFor(() => expect(ids(view.container)).toEqual(["agents.sound", "pr.land"]))
  expect(view.getByRole("button", { name: "2 more as Home" }).textContent).toBe("2 more as Home")
  redraw('root = Stack("stack", [GardenSettings("t-moss", "all")])')
  await waitFor(() => expect(ids(view.container)).toEqual(["agents.sound", "agents.pace", "pr.land", "pr.nudge"]))
})

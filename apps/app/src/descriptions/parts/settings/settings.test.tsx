import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, fakeClient } from "../../../../../../packages/client/src/fake"
import { FIXTURE_NOW, fixture, settingsFixture } from "../../../../../../packages/view/src/fake"
import { homeOf } from "../../../../../../packages/view/src/index"
import { seqIds } from "../../../../../../packages/world/src/fake"
import { DAEMON_HOLDS_NOTHING, fakeAppearanceEdge } from "../../../../test-support/appearance"
import { portsFor } from "../../../../test-support/descriptions/ports"
import { recordedPresses } from "../../../../test-support/descriptions/seen-live"
import { keptAppearance } from "../../../settings/appearance"
import type { SettingsPort } from "../../settings-port"
import { answersOn } from "../../../answers"
import { SETTINGS } from "../../../shipped/settings"
import { pressesOf } from "../../acts"
import { Surface } from "../../description"
import { GARDEN_IN_VIEW } from "../../live"
import { SETTINGS_ELSEWHERE } from "./settings"

afterEach(cleanup)

test("drawn where Tend's settings do not open, Settings says where they do, draws no tab and asks the daemon nothing", () => {
  const client = fakeClient({ live: [], reachable: true, stream: [], script: {} })
  const data = fixture()
  const presses = pressesOf(() => {}, answersOn(client.call), seqIds())
  const view = render(<Surface text={SETTINGS} ports={{ ...portsFor({ data, now: FIXTURE_NOW, here: homeOf(data)!.id, inView: GARDEN_IN_VIEW }, presses, () => {}), writer: "tend" }} />)
  expect([view.container.textContent, view.queryByRole("tablist"), client.calls]).toEqual([SETTINGS_ELSEWHERE, null, []])
})

test("Settings and a SettingRow of Home in one description read Home once, and a press on the row shows on the page", async () => {
  const client = fakeClient({ live: [], reachable: true, stream: [], script: { "settings.list": () => answered(settingsFixture("home")), "settings.change": () => answered({ kind: "done", done: { changed: true } }) } })
  const data = fixture()
  const appearance = await keptAppearance(fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false))
  const settings: SettingsPort = { kind: "open", call: client.call, appearance, updates: null, overlay: null, opensOn: "gardens", onShown: () => {} }
  const ports = { ...portsFor({ data, now: FIXTURE_NOW, here: homeOf(data)!.id, inView: GARDEN_IN_VIEW }, recordedPresses(client.call).presses, () => {}), writer: "tend" as const, settings }
  const view = render(<Surface text={'root = Stack("stack", [page, row])\npage = Settings("Settings")\nrow = SettingRow("home", "agents.sound")'} ports={ports} />)
  const sounds = (): readonly (string | null)[] => [...view.container.querySelectorAll('[data-setting="agents.sound"] [role="switch"]')].map((one) => one.getAttribute("aria-checked"))
  await waitFor(() => expect(sounds()).toEqual(["false", "false"]))
  const listed = client.calls.filter((call) => call.name === "settings.list").length
  const row = view.container.querySelector<HTMLElement>('[data-setting-row="agents.sound"]')!
  await act(async () => void fireEvent.click(within(row).getByRole("switch")))
  await waitFor(() => expect(sounds()).toEqual(["true", "true"]))
  expect(listed).toBe(1)
})

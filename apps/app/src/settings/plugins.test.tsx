import "../../test-support/dom"

import { renderOnTheMac } from "../../test-support/reach"
import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered, fakeClient } from "../../../../packages/client/src/fake"
import { RUNS_WITH_ALL, SettingId, TendyId, type ListedSetting, type PluginSheet } from "../../../../packages/protocol/src/index"
import { manualClock } from "../../../../packages/world/src/fake"
import { TimersContext } from "../kit/timers"
import { RESTING_APPEARANCE } from "../../test-support/appearance"
import { TEST_VIEWER } from "../../test-support/picker"
import { SettingsPage } from "./settings-page"
import { PLUGIN_LABEL } from "./plugins"

afterEach(cleanup)

const HOME = TendyId.spelled("t-home")
const FOLDER = "/Users/you/tend-code"
const SOURCE = "/Users/someone/lamps"
const SHA = "ab".repeat(32)

const SHEET: PluginSheet = {
  kind: "install",
  name: "Lamps",
  version: "1.0.0",
  from: `the folder ${SOURCE}`,
  files: ["roles/lighter.ts", "toolkits/lamp.ts"],
  toolkits: ["lamp" as never],
  roles: ["lighter" as never],
  press: { kind: "install", source: { kind: "folder", path: SOURCE }, sha256: SHA },
}

const LOADED = { kind: "current", plugins: [], from: "here", notes: [], refused: [], folder: FOLDER, roles: [], toolkits: ["Kettle"] }

type Script = { readonly look: () => unknown; readonly press: () => unknown }

const daemonWith = (script: Script) => {
  const listed: ListedSetting[] = [
    {
      setting: { id: SettingId.spelled("code.own"), path: [], label: "Your folder of toolkits/ and roles/", control: { kind: "text", trims: false }, value: FOLDER },
      heading: "Tend",
      chosen: true,
      from: { kind: "machine" },
      above: { kind: "default" },
      default: "",
      items: null,
    },
  ]
  return fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered([]),
      "settings.listHere": () => answered(listed),
      "settings.listOn": () => answered([]),
      "accounts.list": () => answered([]),
      "code.yours": () => answered(LOADED),
      "plugins.look": () => answered(script.look()),
      "plugins.press": () => answered(script.press()),
    },
  })
}

const opened = async (client: ReturnType<typeof daemonWith>) => {
  const clock = manualClock(0)
  await act(async () =>
    renderOnTheMac(
      <TimersContext.Provider value={clock}>
        <SettingsPage
          first="machine"
          client={client}
          here="mac"
          home={HOME}
          gardens={[]}
          appearance={RESTING_APPEARANCE}
          heard={null}
          secrets={{ given: "given", notGiven: "not given" }}
          machines={[{ value: "mac", label: "This machine" }]}
          daemons={new Map()}
          roles={[]}
          now={0}
          viewer={TEST_VIEWER}
          onHealth={() => {}}
          onKit={() => {}}
          updates={null}
          overlay={null}
        />
      </TimersContext.Provider>,
    ),
  )
  await waitFor(() => expect(document.querySelector('[data-your-folder="mac"]')?.textContent).toContain("Loaded."))
  return document.querySelector('[data-your-folder="mac"]') as HTMLElement
}

const lookedAt = async (folder: HTMLElement, plugin: string) => {
  const field = within(folder).getByRole("textbox", { name: PLUGIN_LABEL })
  await act(async () => void fireEvent.change(field, { target: { value: plugin } }))
  await act(async () => void fireEvent.click(within(folder).getByRole("button", { name: "Look at it" })))
}

const callsOf = (client: ReturnType<typeof daemonWith>, name: string) => client.calls.filter((call) => call.name === name).map((call) => call.input)

describe("installing a plugin from this machine's settings", () => {
  test("looking shows what the plugin places before anything is written, and the press installs exactly what was shown", async () => {
    const client = daemonWith({ look: () => ({ kind: "done", done: { sheet: SHEET } }), press: () => ({ kind: "done", done: { installed: { name: "Lamps", version: "1.0.0", files: SHEET.files } } }) })
    const folder = await opened(client)
    await lookedAt(folder, ` ${SOURCE} `)
    const sheet = await waitFor(() => within(folder).getByRole("region", { name: "Install Lamps 1.0.0" }))
    const shown = [sheet.textContent?.includes(`From the folder ${SOURCE}.`), sheet.textContent?.includes("It brings the toolkit id lamp, and the role id lighter, and none of your toolkits or roles has one of them."), sheet.textContent?.includes(RUNS_WITH_ALL), within(sheet).getAllByRole("listitem").map((item) => item.textContent)]
    const pressedBefore = callsOf(client, "plugins.press").length
    await act(async () => void fireEvent.click(within(sheet).getByRole("button", { name: "Install" })))
    await waitFor(() => expect(folder.textContent).toContain("Installed Lamps 1.0.0 in your folder."))
    expect([shown, callsOf(client, "plugins.look"), pressedBefore, callsOf(client, "plugins.press"), within(folder).queryByRole("region", { name: "Install Lamps 1.0.0" })]).toEqual([
      [true, true, true, ["roles/lighter.ts", "toolkits/lamp.ts"]],
      [{ kind: "install", wanted: { kind: "folder", path: SOURCE } }],
      0,
      [SHEET.press],
      null,
    ] as never)
  })

  test("a git address is looked at as a git address, and a refused look is said in its words with nothing to press", async () => {
    const why = "Lamps brings the toolkit lamp, and Lamp, a toolkit in your folder, has that id: Tend places nothing of it, so give one of them an id of its own"
    const client = daemonWith({ look: () => ({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } }), press: () => ({ kind: "done", done: {} }) })
    const folder = await opened(client)
    await lookedAt(folder, "https://example.com/someone/lamps.git")
    await waitFor(() => expect(folder.textContent).toContain(why))
    expect([callsOf(client, "plugins.look"), within(folder).queryByRole("button", { name: "Install" }), callsOf(client, "plugins.press")]).toEqual([[{ kind: "install", wanted: { kind: "git", address: "https://example.com/someone/lamps.git", folder: "." } }], null, []] as never)
  })

  test("Not now puts the sheet away and nothing is pressed; a refused press is said in its words", async () => {
    const why = "the files at the folder /Users/someone/lamps are not the ones you were shown: look at the plugin again before installing it"
    const client = daemonWith({ look: () => ({ kind: "done", done: { sheet: SHEET } }), press: () => ({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } }) })
    const folder = await opened(client)
    await lookedAt(folder, SOURCE)
    const sheet = await waitFor(() => within(folder).getByRole("region", { name: "Install Lamps 1.0.0" }))
    await act(async () => void fireEvent.click(within(sheet).getByRole("button", { name: "Not now" })))
    const away = [within(folder).queryByRole("region", { name: "Install Lamps 1.0.0" }), callsOf(client, "plugins.press").length]
    await lookedAt(folder, SOURCE)
    const again = await waitFor(() => within(folder).getByRole("region", { name: "Install Lamps 1.0.0" }))
    await act(async () => void fireEvent.click(within(again).getByRole("button", { name: "Install" })))
    await waitFor(() => expect(folder.textContent).toContain(why))
    expect([away, callsOf(client, "plugins.press").length]).toEqual([[null, 0], 1])
  })
})

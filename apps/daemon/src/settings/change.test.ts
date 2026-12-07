import { describe, expect, test } from "bun:test"

import { SettingId, TendyId, type Control, type SettingsChange } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import type { Tend } from "../../../../packages/tend/src/tend"
import { changePort, ONLY_ON_THE_PAGE, readPort, settingsChanging, SETTINGS_PROPOSED, settingsToolkits, type ChangeOptions, type Changer, type Changing } from "./change"
import type { SettingShown } from "./index"

const HOME = TendyId.spelled("t-juniper")
const MOSS = TendyId.spelled("t-moss")
const SET: SettingsChange = { garden: HOME, changes: [{ id: "gate.safety" as never, value: "yolo", was: null }] }

const PERSON = { kind: "person", who: { kind: "person" }, role: null, garden: HOME }

const pressed = (drawnBy: unknown): Tend => ({ caller: PERSON, madeBy: { kind: "pressed", pressed: { label: "Tidy", tool: "settings.change", input: SET, region: "canvas", drawnBy, at: "2026-12-06T12:00:00.000Z" } } }) as never

const changeAs = async (tend: Tend): Promise<{ readonly changers: Changer[]; readonly answer: unknown; readonly read: unknown }> => {
  const changers: Changer[] = []
  const changing: Changing = {
    read: async (changer) => {
      changers.push(changer)
      return done("read", 0)
    },
    change: async (changer) => {
      changers.push(changer)
      return done("changed", [])
    },
    askSecrets: async () => done("asked", "waits"),
    choices: async () => [],
  }
  const answer = await changePort(() => changing)(tend, SET)
  const read = await readPort(() => changing)(tend, { garden: HOME })
  return { changers, answer, read }
}

describe("settings.change from a press is judged by who drew the press", () => {
  test("a press on a card a Tendy drew changes settings as that Tendy, so a critical change still waits on the person's answer", async () => {
    const { changers } = await changeAs(pressed({ kind: "tendy", tendy: MOSS }))
    expect(changers).toEqual([{ kind: "tendy", tendy: MOSS }, { kind: "tendy", tendy: MOSS }])
  })

  test("a press drawn by a toolkit or by no one known reads and changes nothing", async () => {
    const byToolkit = await changeAs(pressed({ kind: "toolkit", toolkit: "board" }))
    const unknown = await changeAs(pressed({ kind: "unknown" }))
    expect([byToolkit.changers, unknown.changers]).toEqual([[], []])
    const onlyOnThePage = { kind: "refused", refusal: { kind: { kind: "denied" }, why: ONLY_ON_THE_PAGE } }
    expect([byToolkit.answer, byToolkit.read, unknown.answer, unknown.read]).toEqual([onlyOnThePage, onlyOnThePage, onlyOnThePage, onlyOnThePage] as never)
  })

  test("the person on the settings page changes settings as the page", async () => {
    const { changers } = await changeAs({ caller: PERSON, madeBy: { kind: "caller" } } as never)
    expect(changers).toEqual([{ kind: "page" }, { kind: "page" }])
  })
})

describe("what settings.read says to a Tendy", () => {
  test("it names the parts that draw settings on a board, a row, a garden's settings and the sections, with an example", () => {
    const says = settingsToolkits(() => ({}) as never).find((toolkit) => toolkit.id === "settings")?.tools["read"]?.says ?? ""
    expect(["board.describe", "SettingRow(garden, id)", "GardenSettings(garden, shows)", 'SettingRow("home", "pr.landNeedsApproval")', "GardensSection()"].map((named) => says.includes(named))).toEqual([true, true, true, true, true])
  })
})

describe("a Tendy's set with a setting the question cannot say in words", () => {
  const shownOf = (id: string, label: string, control: Control, critical: string | null): SettingShown => ({ id: SettingId.spelled(id), label, heading: "Tend", control, critical: critical === null ? null : { why: critical }, here: false })
  const DECLARED = [shownOf("hours.limits", "Limits", { kind: "json" }, null), shownOf("databases.checkout", "How a checkout is seeded", { kind: "json" }, "it names the command run to seed each database"), shownOf("agents.sound", "Sound", { kind: "toggle" }, null)]
  const changingOf = (): Changing => {
    const parts = new Map<string, unknown>()
    const options = {
      settings: {
        declared: (id: SettingId) => DECLARED.find((one) => one.id === id) ?? null,
        own: () => null,
        read: () => null,
        listed: () => [],
        refusal: () => null,
        writeAll: async () => done("changed", []),
        written: (_id: SettingId, value: unknown) => value,
      },
      gardenRefusal: () => null,
      root: () => HOME,
      hosts: () => true,
      above: () => [],
      named: () => "Moss",
      offered: () => ({ roles: [], toolkits: [], boards: [] }),
      runs: { compose: async () => null, read: async () => ({ runs: [], machines: [] }), worded: async () => [] },
      writer: { doc: () => ({ part: (key: string) => parts.get(key) ?? null }), commit: async (change: () => ReadonlyMap<string, unknown>) => change().forEach((value, key) => void parts.set(key, value)) },
      proposed: async () => {},
      handles: { bind: () => {}, forget: () => {} },
    } as unknown as ChangeOptions
    return settingsChanging(options)
  }
  const tendy: Changer = { kind: "tendy", tendy: HOME }

  test("waits when the setting is not critical: its line says only the settings page shows the value, and its row is drawn live with what it is now", async () => {
    const changing = changingOf()
    const asked = await changing.change(tendy, { garden: HOME, changes: [{ id: SettingId.spelled("hours.limits"), value: { daily: 6 }, was: null }, { id: SettingId.spelled("agents.sound"), value: true, was: null }] })
    const [choice] = await changing.choices(HOME)
    expect(asked).toEqual(done("proposed", SETTINGS_PROPOSED) as never)
    expect([choice?.question, choice?.settings?.rows]).toEqual([
      "Change 2 settings in Home?\nLimits: a new value only the settings page shows\nSound: Off → On",
      [
        { kind: "setting", id: SettingId.spelled("hours.limits"), value: { daily: 6 }, now: "a value only the settings page shows" },
        { kind: "setting", id: SettingId.spelled("agents.sound"), value: true, now: "Off" },
      ],
    ] as never)
  })

  test("is refused when the setting is critical, and nothing waits", async () => {
    const changing = changingOf()
    const asked = await changing.change(tendy, { garden: HOME, changes: [{ id: SettingId.spelled("databases.checkout"), value: { envFile: ".env" }, was: null }] })
    expect([asked, await changing.choices(HOME)]).toEqual([refused("invalid", "How a checkout is seeded cannot be said in words on the question the person answers, so a Tendy does not change it: leave it out of the set, and the person changes it on the settings page"), []] as never)
  })
})

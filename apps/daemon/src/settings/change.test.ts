import { describe, expect, test } from "bun:test"

import { TendyId, type SettingsChange } from "../../../../packages/protocol/src/index"
import { done } from "../../../../packages/tend/src/answers"
import type { Tend } from "../../../../packages/tend/src/tend"
import { changePort, ONLY_ON_THE_PAGE, readPort, type Changer, type Changing } from "./change"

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
    check: async () => ({ kind: "checked", critical: false, chosen: [], runs: [] }) as never,
    write: async () => done("changed", []),
    change: async (changer) => {
      changers.push(changer)
      return done("changed", [])
    },
    byPerson: async () => done("changed", []),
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

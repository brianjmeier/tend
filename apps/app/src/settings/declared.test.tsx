import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, fakeClient, type Frame } from "../../../../packages/client/src/fake"
import { SettingId, TendyId, type Control, type Json, type ListedSetting } from "../../../../packages/protocol/src/index"
import { RESTING_APPEARANCE } from "../../test-support/appearance"
import { TEST_VIEWER } from "../../test-support/picker"
import { manualClock } from "../../../../packages/world/src/fake"
import { TimersContext } from "../kit/timers"
import { SettingsPage } from "./settings-page"

afterEach(cleanup)

const HOME = TendyId.spelled("t-home")

type Kept = { readonly id: string; readonly label: string; readonly control: Control; readonly value: Json }

const MOST: Kept = { id: "databases.maxRunning", label: "The most databases running at once", control: { kind: "count", least: 1, most: 100 }, value: 8 }
const IDLE: Kept = { id: "databases.idleLimit", label: "Stop a database once it sits unused this long", control: { kind: "duration", least: 60_000 }, value: 7_200_000 }
const HOST: Kept = { id: "tunnels.host", label: "The remote machine the tunnels reach", control: { kind: "sshHost" }, value: "" }
const BOT: Kept = { id: "pr.botNudge", label: "The comment that asks the review bot", control: { kind: "text" }, value: "@bot resolve" }

type Written = { readonly id: string; readonly value: Json | null }

const home = (kept: readonly Kept[], hosts: Frame) => {
  const values = new Map(kept.map((one) => [one.id, one.value]))
  const written: Written[] = []
  const listed = (): ListedSetting[] =>
    kept.map((one) => ({
      setting: { id: SettingId.spelled(one.id), path: [], label: one.label, control: one.control, value: values.get(one.id) ?? null },
      heading: "Tend",
      chosen: true,
      from: { kind: "chosen", at: HOME },
      above: { kind: "default" },
      default: one.value,
      items: null,
    }))
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(listed()),
      "settings.listHere": () => answered([]),
      "accounts.list": () => answered([]),
      "machines.hosts": () => hosts,
      "settings.write": (choice) => {
        written.push({ id: choice.id, value: choice.value })
        values.set(choice.id, choice.value)
        return answered({ kind: "done", done: { written: choice.id } })
      },
    },
  })
  return { client, written }
}

const opened = async (client: ReturnType<typeof home>["client"]) =>
  act(async () =>
    render(
      <TimersContext.Provider value={manualClock(0)}>
        <SettingsPage
          first="home"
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
          updates={null}
        />
      </TimersContext.Provider>,
    ),
  )

const rowOf = (id: string): HTMLElement => document.querySelector(`[data-setting="${id}"]`) as HTMLElement

const shownRow = async (id: string): Promise<HTMLElement> => {
  await waitFor(() => expect(rowOf(id)).not.toBeNull())
  return rowOf(id)
}

const NO_HOSTS = answered({ hosts: [], notes: [] })

describe("a setting is drawn by what its value is", () => {
  test("a count, a length of time and an ssh host are drawn by their kind, none as a box of text or JSON; text is still a text field", async () => {
    const shown = home([MOST, IDLE, HOST, BOT], NO_HOSTS)
    await opened(shown.client)
    const rows = await Promise.all([MOST, IDLE, HOST].map((one) => shownRow(one.id)))
    const typed = (row: HTMLElement) => within(row).queryAllByRole("textbox").map((box) => (box as HTMLInputElement).inputMode)
    expect(rows.map((row) => [row.querySelectorAll("textarea").length, typed(row)])).toEqual([
      [0, ["numeric"]],
      [0, ["numeric", "numeric"]],
      [0, []],
    ])
    expect((within(await shownRow(BOT.id)).getByRole("textbox", { name: BOT.label }) as HTMLInputElement).value).toBe("@bot resolve")
  })

  test("a count shows its number and is set with a press, with no JSON typed", async () => {
    const shown = home([MOST], NO_HOSTS)
    await opened(shown.client)
    const row = await shownRow(MOST.id)
    const field = within(row).getByRole("textbox", { name: MOST.label }) as HTMLInputElement
    expect(field.value).toBe("8")
    await act(async () => void fireEvent.click(within(row).getByRole("button", { name: `More: ${MOST.label}` })))
    await waitFor(() => expect(shown.written).toEqual([{ id: MOST.id, value: 9 }]))
  })

  test("a length of time is shown in hours and minutes and set in them; the minutes written are kept in milliseconds", async () => {
    const shown = home([IDLE], NO_HOSTS)
    await opened(shown.client)
    const row = await shownRow(IDLE.id)
    const hours = within(row).getByRole("textbox", { name: `Hours: ${IDLE.label}` }) as HTMLInputElement
    const minutes = within(row).getByRole("textbox", { name: `Minutes: ${IDLE.label}` }) as HTMLInputElement
    expect([hours.value, minutes.value, row.textContent?.includes("7200000")]).toEqual(["2", "0", false])
    await act(async () => void fireEvent.change(minutes, { target: { value: "30" } }))
    await act(async () => void fireEvent.blur(minutes))
    await waitFor(() => expect(shown.written).toEqual([{ id: IDLE.id, value: 9_000_000 }]))
  })

  test("an ssh host is picked from the hosts of ~/.ssh/config on the machine the person sits at, by name", async () => {
    const shown = home([HOST], answered({ hosts: ["devbox", "studio"], notes: [] }))
    await opened(shown.client)
    const row = await shownRow(HOST.id)
    await act(async () => void fireEvent.click(within(row).getByRole("button", { name: HOST.label })))
    const menu = await waitFor(() => document.querySelector(`[aria-label="${HOST.label}"][role="menu"]`) as HTMLElement)
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["devbox", "studio"])
    await act(async () => void fireEvent.click(within(menu).getByRole("menuitem", { name: "studio" })))
    await waitFor(() => expect(shown.written).toEqual([{ id: HOST.id, value: "studio" }]))
    expect(shown.client.calls.filter((call) => call.name === "machines.hosts").length).toBe(1)
  })

  test("with no host in ~/.ssh/config, the pick says so in the reader's words", async () => {
    const shown = home([HOST], NO_HOSTS)
    await opened(shown.client)
    const row = await shownRow(HOST.id)
    await act(async () => void fireEvent.click(within(row).getByRole("button", { name: HOST.label })))
    const menu = await waitFor(() => document.querySelector(`[aria-label="${HOST.label}"][role="menu"]`) as HTMLElement)
    expect(menu.textContent).toBe("~/.ssh/config names no ssh host Tend can connect to.")
  })
})

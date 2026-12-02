import { changedChoices, changedThrough } from "../../test-support/settings-change"
import { openMenu } from "../../test-support/dom"
import { renderOnTheMac } from "../../test-support/reach"
import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered, fakeClient } from "../../../../packages/client/src/fake"
import { MCP_PROXY_SERVERS_LIST, RoleId, SettingId, TendyId, type Control, type From, type Json, type ListedSetting, type SettingChoice } from "../../../../packages/protocol/src/index"
import { manualClock } from "../../../../packages/world/src/fake"
import { DAEMON_HOLDS_NOTHING, fakeAppearanceEdge } from "../../test-support/appearance"
import { TEST_VIEWER } from "../../test-support/picker"
import { fakeScroll } from "../../test-support/scroll"
import { TimersContext } from "../kit/timers"
import { KEY_ROWS } from "../shell/keys"
import { ScrollContext } from "../transcript/scroll"
import { keptAppearance } from "./appearance"
import { SettingsPage } from "../descriptions/parts/settings/settings-page"

afterEach(cleanup)

const HOME = TendyId.spelled("t-home")
const BUILDER = TendyId.spelled("t-builder")
const SELECT: Control = { kind: "select", options: [{ value: "reviewing", words: "Reviews each call" }, { value: "yolo", words: "Lets every call through" }] }
const ON_OFF: Control = { kind: "select", options: [{ value: "off", words: "Off" }, { value: "on", words: "On" }] }
const LIST = (titledBy: string): Control => ({ kind: "list", titledBy, shows: [], starts: {}, fields: [] })

type Row = { readonly id: string; readonly heading: string; readonly label: string; readonly control: Control; readonly default: Json }

const INHERITED: readonly Row[] = [
  { id: "gate.safety", heading: "Tend", label: "Safety", control: SELECT, default: "reviewing" },
  { id: "automations", heading: "Tend", label: "Automations", control: ON_OFF, default: "off" },
  { id: "repository", heading: "Tend", label: "The repository this garden's Tendies work in", control: { kind: "text", trims: true }, default: "" },
  { id: "programs", heading: "Tend", label: "Programs", control: LIST("name"), default: [] },
  { id: "models.ladders", heading: "Tend", label: "Fallbacks", control: LIST("name"), default: [] },
  { id: "models.release", heading: "Tend", label: "Stop a rested Tendy's program", control: { kind: "select", options: [{ value: "never", words: "Never" }, { value: "15", words: "After 15 minutes idle" }] }, default: "never" },
  { id: "roles.carry", heading: "Tend", label: "Toolkits each role carries here", control: LIST("role"), default: [] },
  { id: "roles.board", heading: "Tend", label: "The board each role starts from here", control: LIST("role"), default: [] },
  { id: "github.token", heading: "GitHub", label: "GitHub token", control: { kind: "secret" }, default: null },
  { id: "safety-rules.rules", heading: "Safety rules", label: "The rules Safety judges every call by", control: { kind: "json" }, default: {} },
  { id: "safety-rules.decisions", heading: "Safety rules", label: "What Safety allows or refuses", control: LIST("says"), default: [] },
  { id: "pr.followUps", heading: "Pull requests", label: "Follow-ups once approved", control: { kind: "toggle" }, default: false },
]

const MACHINE_OWN: readonly Row[] = [
  { id: "machines.linked", heading: "Tend", label: "Linked machines", control: { kind: "json" }, default: {} },
  { id: "mcpProxy.servers", heading: "Tend", label: "MCP servers", control: MCP_PROXY_SERVERS_LIST, default: [] },
  { id: "code.own", heading: "Tend", label: "Your folder of toolkits/ and roles/", control: { kind: "text", trims: true }, default: "" },
  { id: "appearance", heading: "Tend", label: "Appearance", control: { kind: "select", options: [{ value: "light", words: "Light" }, { value: "dark", words: "Dark" }, { value: "system", words: "System" }] }, default: "system" },
  { id: "overlay.on", heading: "Tend", label: "Home's Tendy over your other windows", control: ON_OFF, default: "off" },
  { id: "overlay.keys", heading: "Tend", label: "The keys that open Home's Tendy", control: { kind: "text", trims: true }, default: "Control+Option+Space" },
  { id: "phone.on", heading: "Tend", label: "The phone", control: ON_OFF, default: "off" },
  { id: "phone.relay", heading: "Tend", label: "The relay's address", control: { kind: "text", trims: true }, default: "" },
]

const listedOf = (rows: readonly Row[], from: From, kept: ReadonlyMap<string, Json>): ListedSetting[] =>
  rows.map((row) => ({
    setting: { id: SettingId.spelled(row.id), path: [], label: row.label, control: row.control, value: kept.get(row.id) ?? row.default },
    heading: row.heading,
    chosen: kept.has(row.id),
    from: kept.has(row.id) ? from : { kind: "default" },
    above: { kind: "default" },
    default: row.default,
    items: row.control.kind === "list" ? [] : null,
  }))

const daemon = () => {
  const kept = new Map<TendyId, Map<string, Json>>([
    [HOME, new Map()],
    [BUILDER, new Map()],
  ])
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(listedOf(INHERITED, { kind: "chosen", at: HOME }, kept.get(HOME)!)),
      "tendies.settings": ({ tendy }) => answered(listedOf(INHERITED, { kind: "chosen", at: tendy }, kept.get(tendy)!)),
      "settings.listHere": () => answered(listedOf(MACHINE_OWN, { kind: "machine" }, new Map())),
      "settings.change": changedThrough((choice) => {
        kept.get(choice.tendy)!.set(choice.id, choice.value)
        return answered({ kind: "done", done: { written: choice.id } })
      }),
      "tendies.picks": () => answered({ entries: [], ladders: [] }),
      "tendies.carried": () => answered([]),
      "tendies.starts": () => answered({ roles: [], starts: [] }),
      "accounts.list": () => answered([]),
      "mcpProxy.list": () => answered([]),
      "code.yours": () => answered({ kind: "unnamed", from: "here" }),
      "phone.state": () => answered({ on: false, relay: "", line: { kind: "off" }, devices: [], pairing: null, ended: null, runsRelay: "bun relay" }),
    },
  })
  return { client, writes: () => changedChoices(client.calls) }
}

const open = async (client: ReturnType<typeof daemon>["client"]) =>
  act(async () =>
    renderOnTheMac(
      <ScrollContext.Provider value={fakeScroll()}>
        <TimersContext.Provider value={manualClock(0)}>
          <SettingsPage title="Settings" first="appearance" onShown={() => {}} call={client.call} here="local" home={HOME} gardens={[{ id: BUILDER, name: "builder 1", machine: "the machine you sit at" }]} appearance={await keptAppearance(fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false))} heard={null} secrets={{ given: "given", notGiven: "not given" }} machines={[{ value: "local", label: "the machine you sit at" }]} daemons={new Map()} roles={[{ value: RoleId.spelled("builder"), label: "Builder" }]} mapRoles={[{ value: RoleId.spelled("builder"), label: "Builder" }]} now={0} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={null} overlay={null} repositoryBack={() => "Use the way back"} reviewers={null} />
        </TimersContext.Provider>
      </ScrollContext.Provider>,
    ),
  )

const press = (element: Element): Promise<void> => act(async () => void fireEvent.click(element))

const shownIds = (): readonly string[] => [...document.querySelectorAll("[data-setting]")].map((one) => one.getAttribute("data-setting") ?? "")

const tab = async (view: Awaited<ReturnType<typeof open>>, name: string, waitsFor: string): Promise<readonly string[]> => {
  await press(view.getByRole("tab", { name }))
  await waitFor(() => expect(document.querySelector(waitsFor)).not.toBeNull())
  return shownIds()
}

const choose = async (id: string, words: string): Promise<void> => {
  await press(within(document.querySelector(`[data-setting="${id}"]`) as HTMLElement).getByRole("radio", { name: words }))
}

describe("every row of the inventory can be read and set through the tabs", () => {
  test("each tab holds its rows of backlog/kit-frame/settings-inventory.md, each setting on one tab only, and none of the rows kept apart", async () => {
    const shown = daemon()
    const view = await open(shown.client)
    const appearance = [view.getByRole("radiogroup", { name: "Theme" }) !== null, view.getByRole("button", { name: "Every part of the kit" }) !== null]
    await press(view.getByRole("tab", { name: "Keyboard" }))
    const keys = document.querySelectorAll("[data-key-row]").length
    const programs = await tab(view, "Programs and accounts", '[data-accounts="local"]')
    const machines = await tab(view, "Machines", '[data-setting="code.own"]')
    const health = view.getByRole("button", { name: "Health of every machine" }) !== null
    await press(view.getByRole("tab", { name: "Phone" }))
    const phone = await waitFor(() => {
      const found = document.querySelector('[data-phone="local"]')
      expect(found).not.toBeNull()
      return found !== null
    })
    const home = await tab(view, "Home and gardens", '[data-setting="gate.safety"]')
    expect({ appearance, keys, programs, machines, health, phone, home }).toEqual({
      appearance: [true, true],
      keys: KEY_ROWS.length,
      programs: ["programs", "models.release", "models.ladders"],
      machines: ["machines.linked", "mcpProxy.servers", "code.own"],
      health: true,
      phone: true,
      home: ["gate.safety", "automations", "repository", "roles.carry", "roles.board", "github.token", "safety-rules.rules", "safety-rules.decisions", "pr.followUps"],
    })
  })

  test("Programs and accounts seats the fallback maps in a section headed by the tab, Accounts and Models each with its add, said once, and no ladder or rung anywhere", async () => {
    const shown = daemon()
    const view = await open(shown.client)
    await tab(view, "Programs and accounts", '[data-setting="models.ladders"]')
    const seat = view.getByRole("region", { name: "Fallbacks" })
    const words = document.querySelector('[data-settings-section="programs"]')?.textContent ?? ""
    expect({
      inSeat: seat.querySelector('[data-setting="models.ladders"]') !== null,
      inCard: seat.querySelector("[data-settings-card] [data-setting=\"models.ladders\"]") !== null,
      headings: within(seat).getAllByRole("heading").map((one) => one.textContent),
      kinds: within(seat).getAllByRole("group").map((one) => one.getAttribute("aria-label")),
      adds: [within(seat).getAllByRole("button", { name: "Add an Accounts map" }).length, within(seat).getAllByRole("button", { name: "Add a Models map" }).length],
      saidOnce: words.split("Fallbacks").length - 1,
      ladder: /ladder|rung/i.test(words),
    }).toEqual({ inSeat: true, inCard: true, headings: ["Fallbacks"], kinds: ["Accounts", "Models"], adds: [1, 1], saidOnce: 1, ladder: false })
  })

  test("a garden picked shows every inherited row, its own programs and models among them, and writes to that garden; Home's writes go to Home", async () => {
    const shown = daemon()
    const view = await open(shown.client)
    await tab(view, "Home and gardens", '[data-setting="gate.safety"]')
    await choose("gate.safety", "Lets every call through")
    await act(async () => openMenu(document.querySelector('[data-garden-picker] button[aria-label="Garden"]') as HTMLElement))
    await press(await waitFor(() => [...document.querySelectorAll("[role=menuitem]")].find((one) => one.textContent === "builder 1") as HTMLElement))
    await waitFor(() => expect(shownIds()).toContain("programs"))
    const inGarden = shownIds()
    await choose("automations", "On")
    await waitFor(() => expect(shown.writes().length).toBe(2))
    await press(view.getByRole("tab", { name: "Programs and accounts" }))
    await waitFor(() => expect(document.querySelector('[data-setting="models.release"]')).not.toBeNull())
    expect([inGarden, shown.writes().map((write) => [write.tendy, write.id, write.value])]).toEqual([
      [...INHERITED.filter((row) => row.heading === "Tend" && row.id !== "models.ladders"), INHERITED.find((row) => row.id === "models.ladders")!, ...INHERITED.filter((row) => row.heading !== "Tend")].map((row) => row.id),
      [
        [HOME, "gate.safety", "yolo"],
        [BUILDER, "automations", "on"],
      ],
    ])
  })
})

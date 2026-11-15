import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import type { Client } from "../../../../packages/client/src/index"
import { answered, failed, fakeClient, type FakeClient, type Frame } from "../../../../packages/client/src/fake"
import { SettingId, TendyId, type Control, type Json, type ListedSetting, type SettingChoice } from "../../../../packages/protocol/src/index"
import { fakeAppearanceEdge } from "../../test-support/appearance"
import { keptAppearance } from "./appearance"
import { SettingsPage } from "./settings-page"

afterEach(cleanup)

const HOME = TendyId.spelled("t-home")

type Declared = { readonly id: string; readonly label: string; readonly control: Control; readonly default: Json }

const SAFETY: Declared = { id: "gate.safety", label: "Safety", control: { kind: "select", options: ["reviewing", "yolo"] }, default: "reviewing" }
const RULES: Declared = { id: "safety-rules.rulesFile", label: "The shared rules file Safety judges by", control: { kind: "text" }, default: "" }
const SOUND: Declared = { id: "agents.sound", label: "Sound", control: { kind: "toggle" }, default: true }
const LAYOUT: Declared = { id: "agents.layout", label: "Layout", control: { kind: "json" }, default: { columns: 2 } }
const PACE: Declared = { id: "agents.pace", label: "Pace", control: { kind: "select", options: ["slow", "steady", "brisk", "fast", "racing"] }, default: "steady" }
const TOKEN: Declared = { id: "github.token", label: "GitHub token", control: { kind: "secret" }, default: null }

type Daemon = {
  readonly client: FakeClient
  readonly writes: () => readonly SettingChoice[]
  readonly lists: () => number
}

const refusedWrite = (why: string): Frame => answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } })

const daemon = (declared: readonly Declared[], refuse: (choice: SettingChoice) => Frame | null): Daemon => {
  const chosen = new Map<string, Json>()
  const listed = (): ListedSetting[] =>
    declared.map((each) => ({
      setting: { id: SettingId.spelled(each.id), path: [], label: each.label, control: each.control, value: chosen.has(each.id) ? chosen.get(each.id)! : each.default },
      chosen: chosen.has(each.id),
    }))
  const client = fakeClient({
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(listed()),
      "settings.write": (choice) => {
        const refusal = refuse(choice)
        if (refusal !== null) return refusal
        if (choice.value === null) chosen.delete(choice.id)
        else chosen.set(choice.id, choice.value)
        return answered({ kind: "done", done: { written: choice.id } })
      },
    },
  })
  return {
    client,
    writes: () => client.calls.filter((call) => call.name === "settings.write").map((call) => call.input as SettingChoice),
    lists: () => client.calls.filter((call) => call.name === "settings.list").length,
  }
}

const ALWAYS = (): null => null

const page = async (client: Client) => {
  const edge = fakeAppearanceEdge({ kind: "working", holds: null }, false)
  const view = await act(async () => render(<SettingsPage client={client} home={HOME} appearance={keptAppearance(edge)} />))
  return { view, edge }
}

const press = (element: HTMLElement): Promise<void> => act(async () => void fireEvent.click(element))

const openHome = async (client: Client) => {
  const shown = await page(client)
  await press(shown.view.getByRole("button", { name: "Home" }))
  await waitFor(() => expect(document.querySelector("[data-setting]")).not.toBeNull())
  return shown
}

const row = (id: string): HTMLElement => document.querySelector(`[data-setting="${id}"]`) as HTMLElement

const mark = (id: string): string => within(row(id)).getByText(/^(chosen|default)$/).textContent!

describe("the frame", () => {
  test("a header says Settings and the section, beside a list of two sections: Appearance and Home", async () => {
    const { view } = await page(daemon([], ALWAYS).client)
    const header = document.querySelector("[data-page-header]") as HTMLElement
    expect(within(header).getByText("Settings")).toBeDefined()
    expect(within(header).getByText("Appearance")).toBeDefined()
    const nav = view.getByRole("navigation", { name: "Settings sections" })
    expect(within(nav).getAllByRole("button").map((button) => button.textContent)).toEqual(["Appearance", "Home"])
    expect(within(nav).getByRole("button", { name: "Appearance" }).getAttribute("aria-current")).toBe("page")
  })

  test("choosing a section marks it, names it in the header and shows it", async () => {
    const { view } = await page(daemon([SOUND], ALWAYS).client)
    await press(view.getByRole("button", { name: "Home" }))
    expect(view.getByRole("button", { name: "Home" }).getAttribute("aria-current")).toBe("page")
    expect(view.getByRole("button", { name: "Appearance" }).getAttribute("aria-current")).toBeNull()
    expect(within(document.querySelector("[data-page-header]") as HTMLElement).getByText("Home")).toBeDefined()
    await waitFor(() => expect(row("agents.sound")).not.toBeNull())
    expect(view.queryByRole("radiogroup", { name: "Appearance" })).toBeNull()
  })

  test("the content is held to a 560px measure", async () => {
    await page(daemon([], ALWAYS).client)
    expect((document.querySelector("[data-settings-measure]") as HTMLElement).style.maxWidth).toBe("560px")
  })
})

describe("appearance", () => {
  test("Light, Dark and System, with the kept choice checked, and a choice paints and is kept", async () => {
    const { view, edge } = await page(daemon([], ALWAYS).client)
    const group = view.getByRole("radiogroup", { name: "Appearance" })
    expect(within(group).getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["Light", "Dark", "System"])
    expect(view.getByRole("radio", { name: "System" }).getAttribute("aria-checked")).toBe("true")
    fireEvent.click(view.getByRole("radio", { name: "Dark" }))
    expect(view.getByRole("radio", { name: "Dark" }).getAttribute("aria-checked")).toBe("true")
    expect(edge.painted().at(-1)).toBe("dark")
    expect(edge.stored()).toBe("dark")
  })
})

describe("Home's settings, as they are declared", () => {
  test("one row per setting, grouped by the first part of its id as it is spelled, each saying chosen or default", async () => {
    const { client } = daemon([SAFETY, RULES, SOUND], ALWAYS)
    await openHome(client)
    const groups = [...document.querySelectorAll("[data-setting-group]")].map((group) => group.getAttribute("data-setting-group"))
    expect(groups).toEqual(["gate", "safety-rules", "agents"])
    expect(within(row("gate.safety")).getByText("Safety")).toBeDefined()
    expect(mark("gate.safety")).toBe("default")
  })

  test("declared words are shown as they are", async () => {
    await openHome(daemon([SAFETY], ALWAYS).client)
    const choices = within(row("gate.safety")).getAllByRole("radio").map((radio) => radio.textContent)
    expect(choices).toEqual(["reviewing", "yolo"])
  })

  test("the list is read once when the page opens, and nothing polls", async () => {
    const home = daemon([SOUND], ALWAYS)
    await openHome(home.client)
    fireEvent.click(document.querySelector('nav button') as HTMLElement)
    fireEvent.click(within(document.querySelector("nav") as HTMLElement).getByRole("button", { name: "Home" }))
    await act(async () => {})
    expect(home.lists()).toBe(1)
  })

  test("a list the daemon refuses says why", async () => {
    const client = fakeClient({ reachable: true, stream: [], script: { "settings.list": () => failed(401, "unauthorized", "the app's credential is not this daemon's") } })
    const { view } = await page(client)
    await press(view.getByRole("button", { name: "Home" }))
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe("the app's credential is not this daemon's"))
  })

  test("a secret says given or not given and that entering one is not in this version yet, with no field", async () => {
    await openHome(daemon([TOKEN], ALWAYS).client)
    expect(within(row("github.token")).getByText("not given")).toBeDefined()
    expect(within(row("github.token")).getByText("Entering a secret is not in this version yet.")).toBeDefined()
    expect(row("github.token").querySelector("input, textarea, button")).toBeNull()
  })
})

describe("writing, per control", () => {
  test("a select of four options or fewer is a Segmented; choosing writes it to Home and the list is read again", async () => {
    const home = daemon([SAFETY], ALWAYS)
    await openHome(home.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "yolo" }))
    await waitFor(() => expect(mark("gate.safety")).toBe("chosen"))
    expect(home.writes()).toEqual([{ tendy: HOME, id: SettingId.spelled("gate.safety"), path: [], value: "yolo" }])
    expect(home.lists()).toBe(2)
  })

  test("a select of more than four options is a menu", async () => {
    const home = daemon([PACE], ALWAYS)
    await openHome(home.client)
    expect(within(row("agents.pace")).queryByRole("radiogroup")).toBeNull()
    expect(within(row("agents.pace")).getByRole("button", { name: "Pace" }).textContent).toBe("steady")
  })

  test("a toggle is a switch", async () => {
    const home = daemon([SOUND], ALWAYS)
    await openHome(home.client)
    await press(within(row("agents.sound")).getByRole("switch", { name: "Sound" }))
    await waitFor(() => expect(mark("agents.sound")).toBe("chosen"))
    expect(home.writes().map((write) => write.value)).toEqual([false])
    expect(within(row("agents.sound")).getByRole("switch").getAttribute("aria-checked")).toBe("false")
  })

  test("text commits on Enter and on leaving the field, and not while typing", async () => {
    const home = daemon([RULES], ALWAYS)
    await openHome(home.client)
    const field = within(row(RULES.id)).getByRole("textbox", { name: RULES.label })
    fireEvent.change(field, { target: { value: "/srv/rules.json" } })
    expect(home.writes()).toEqual([])
    await act(async () => void fireEvent.keyDown(field, { key: "Enter" }))
    await waitFor(() => expect(mark(RULES.id)).toBe("chosen"))
    fireEvent.change(field, { target: { value: "/srv/other.json" } })
    await act(async () => void fireEvent.blur(field))
    await waitFor(() => expect(home.writes().map((write) => write.value)).toEqual(["/srv/rules.json", "/srv/other.json"]))
    expect((field as HTMLInputElement).value).toBe("/srv/other.json")
  })

  test("json is a textarea, and what does not parse is refused before anything is sent", async () => {
    const home = daemon([LAYOUT], ALWAYS)
    await openHome(home.client)
    const area = within(row(LAYOUT.id)).getByRole("textbox", { name: "Layout" })
    fireEvent.change(area, { target: { value: "{ columns: " } })
    await act(async () => void fireEvent.blur(area))
    expect(within(row(LAYOUT.id)).getByRole("alert").textContent).toStartWith("This is not JSON, so nothing was sent")
    expect(home.writes()).toEqual([])
    fireEvent.change(area, { target: { value: '{ "columns": 3 }' } })
    await act(async () => void fireEvent.blur(area))
    await waitFor(() => expect(mark(LAYOUT.id)).toBe("chosen"))
    expect(home.writes().map((write) => write.value)).toEqual([{ columns: 3 }])
    expect(within(row(LAYOUT.id)).queryByRole("alert")).toBeNull()
  })

  test("a chosen row offers Use the default, which writes null and leaves the default shown", async () => {
    const home = daemon([SAFETY], ALWAYS)
    await openHome(home.client)
    expect(within(row("gate.safety")).queryByRole("button", { name: "Use the default" })).toBeNull()
    await press(within(row("gate.safety")).getByRole("radio", { name: "yolo" }))
    await waitFor(() => expect(mark("gate.safety")).toBe("chosen"))
    await press(within(row("gate.safety")).getByRole("button", { name: "Use the default" }))
    await waitFor(() => expect(mark("gate.safety")).toBe("default"))
    expect(home.writes().at(-1)!.value).toBeNull()
    expect(within(row("gate.safety")).getByRole("radio", { name: "reviewing" }).getAttribute("aria-checked")).toBe("true")
  })

  test("an answer of refused puts its words under the row, and the row shows what the daemon holds", async () => {
    const home = daemon([SAFETY], () => refusedWrite("gate.safety cannot take that value"))
    await openHome(home.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "yolo" }))
    await waitFor(() => expect(within(row("gate.safety")).getByRole("alert").textContent).toBe("gate.safety cannot take that value"))
    expect(mark("gate.safety")).toBe("default")
    expect(within(row("gate.safety")).getByRole("radio", { name: "reviewing" }).getAttribute("aria-checked")).toBe("true")
  })

  test("the client's refusal is handled the same way", async () => {
    const home = daemon([SOUND], () => failed(400, "invalid", "settings.write takes a Tendy"))
    await openHome(home.client)
    await press(within(row("agents.sound")).getByRole("switch"))
    await waitFor(() => expect(within(row("agents.sound")).getByRole("alert").textContent).toBe("settings.write takes a Tendy"))
    expect(within(row("agents.sound")).getByRole("switch").getAttribute("aria-checked")).toBe("true")
  })
})

type Gated = { readonly client: Client; readonly open: () => void }

const gatedWrites = (inner: Client): Gated => {
  const held: (() => void)[] = []
  return {
    client: {
      data: inner.data,
      call: (name, input) => (name === "settings.write" ? new Promise<void>((resolve) => held.push(resolve)).then(() => inner.call(name, input)) : inner.call(name, input)),
    },
    open: () => held.splice(0).forEach((resolve) => resolve()),
  }
}

describe("saving (ledger 240 #4)", () => {
  test("two edits in flight both land, each carrying its own value", async () => {
    const home = daemon([SAFETY, RULES], ALWAYS)
    const gated = gatedWrites(home.client)
    await openHome(gated.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "yolo" }))
    const field = within(row(RULES.id)).getByRole("textbox")
    fireEvent.change(field, { target: { value: "/srv/rules.json" } })
    await act(async () => void fireEvent.blur(field))
    await act(async () => gated.open())
    await waitFor(() => expect(mark(RULES.id)).toBe("chosen"))
    expect(home.writes().map((write) => [write.id, write.value])).toEqual([
      ["gate.safety", "yolo"],
      [RULES.id, "/srv/rules.json"],
    ])
    expect(mark("gate.safety")).toBe("chosen")
  })

  test("the page prints the edit while it is in flight, and the list read back takes it over", async () => {
    const home = daemon([SAFETY], ALWAYS)
    const gated = gatedWrites(home.client)
    await openHome(gated.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "yolo" }))
    expect(within(row("gate.safety")).getByRole("radio", { name: "yolo" }).getAttribute("aria-checked")).toBe("true")
    expect(mark("gate.safety")).toBe("chosen")
    await act(async () => gated.open())
    await waitFor(() => expect(home.lists()).toBe(2))
    expect(within(row("gate.safety")).getByRole("radio", { name: "yolo" }).getAttribute("aria-checked")).toBe("true")
  })
})

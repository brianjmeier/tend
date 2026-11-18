import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import type { Client } from "../../../../packages/client/src/index"
import { answered, failed, fakeClient, waiting, type FakeClient, type Frame } from "../../../../packages/client/src/fake"
import { SettingId, TendyId, type Control, type From, type Json, type ListedSetting, type SecretGiving, type SettingChoice } from "../../../../packages/protocol/src/index"
import { fakeAppearanceEdge } from "../../test-support/appearance"
import { keptAppearance } from "./appearance"
import type { SecretWords } from "../../../../packages/view/src/fill"
import { SettingsPage } from "./settings-page"

afterEach(cleanup)

const HOME = TendyId.spelled("t-home")
const BUILDER = TendyId.spelled("t-builder")
const INNER = TendyId.spelled("t-inner")
const GARDENS = [
  { id: BUILDER, name: "builder 1" },
  { id: INNER, name: "fixer 2" },
]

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
  readonly secrets: () => readonly SecretGiving[]
  readonly lists: () => number
  readonly gardenLists: () => readonly TendyId[]
}

const refusedWrite = (why: string): Frame => answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } })

const ABOVE: ReadonlyMap<TendyId, readonly TendyId[]> = new Map([
  [HOME, []],
  [BUILDER, [HOME]],
  [INNER, [BUILDER, HOME]],
])

const daemon = (declared: readonly Declared[], refuse: (choice: SettingChoice) => Frame | null, refuseSecret: (giving: SecretGiving) => Frame | null): Daemon => {
  const chosen = new Map<TendyId, Map<string, Json>>([...ABOVE.keys()].map((at) => [at, new Map()]))
  const given = new Set<string>()
  const fromIn = (way: readonly TendyId[], id: string): From => {
    const at = way.find((one) => chosen.get(one)!.has(id))
    return at === undefined ? { kind: "default" } : { kind: "chosen", at }
  }
  const listed = (here: TendyId): ListedSetting[] =>
    declared.map((each) => {
      const secret = each.control.kind === "secret"
      const from: From = secret ? (given.has(each.id) ? { kind: "chosen", at: HOME } : { kind: "default" }) : fromIn([here, ...ABOVE.get(here)!], each.id)
      const value = secret || from.kind === "default" ? each.default : chosen.get(from.at)!.get(each.id)!
      return {
        setting: { id: SettingId.spelled(each.id), path: [], label: each.label, control: each.control, value },
        chosen: from.kind === "chosen" && from.at === here,
        from,
        above: secret ? { kind: "default" } : fromIn(ABOVE.get(here)!, each.id),
        default: each.default,
      }
    })
  const client = fakeClient({
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(listed(HOME)),
      "tendies.settings": ({ tendy }) => answered(listed(tendy)),
      "settings.write": (choice) => {
        const refusal = refuse(choice)
        if (refusal !== null) return refusal
        if (choice.value === null) chosen.get(choice.tendy)!.delete(choice.id)
        else chosen.get(choice.tendy)!.set(choice.id, choice.value)
        return answered({ kind: "done", done: { written: choice.id } })
      },
      "settings.secret": (giving) => {
        const refusal = refuseSecret(giving)
        if (refusal !== null) return refusal
        if (giving.value === null) given.delete(giving.id)
        else given.add(giving.id)
        return answered({ kind: "done", done: { [giving.value === null ? "cleared" : "kept"]: giving.id } })
      },
    },
  })
  const called = (name: string) => client.calls.filter((call) => call.name === name)
  return {
    client,
    writes: () => called("settings.write").map((call) => call.input as SettingChoice),
    secrets: () => called("settings.secret").map((call) => call.input as SecretGiving),
    lists: () => called("settings.list").length,
    gardenLists: () => called("tendies.settings").map((call) => (call.input as { readonly tendy: TendyId }).tendy),
  }
}

const ALWAYS = (): null => null

const atHome = (declared: readonly Declared[], refuse: (choice: SettingChoice) => Frame | null): Daemon => daemon(declared, refuse, ALWAYS)

const PLAIN: SecretWords = { given: "given", notGiven: "not given" }

const pageSaying = async (client: Client, secrets: SecretWords) => {
  const edge = fakeAppearanceEdge({ kind: "working", holds: null }, false)
  const view = await act(async () => render(<SettingsPage client={client} home={HOME} gardens={GARDENS} appearance={keptAppearance(edge)} heard={null} secrets={secrets} />))
  return { view, edge }
}

const page = (client: Client) => pageSaying(client, PLAIN)

const press = (element: HTMLElement): Promise<void> => act(async () => void fireEvent.click(element))

const openSection = async (client: Client, name: string) => {
  const shown = await page(client)
  await press(shown.view.getByRole("button", { name }))
  await waitFor(() => expect(document.querySelector("[data-setting]")).not.toBeNull())
  return shown
}

const openHome = (client: Client) => openSection(client, "Home")

const row = (id: string): HTMLElement => document.querySelector(`[data-setting="${id}"]`) as HTMLElement

const mark = (id: string): string => within(row(id)).getByText(/^(chosen here|default|from .+|given|not given)$/).textContent!

describe("the frame", () => {
  test("a header says Settings and the section, beside a list of sections: Appearance, Home, then each garden by its name", async () => {
    const { view } = await page(atHome([], ALWAYS).client)
    const header = document.querySelector("[data-page-header]") as HTMLElement
    expect(within(header).getByText("Settings")).toBeDefined()
    expect(within(header).getByText("Appearance")).toBeDefined()
    const nav = view.getByRole("navigation", { name: "Settings sections" })
    expect(within(nav).getAllByRole("button").map((button) => button.textContent)).toEqual(["Appearance", "Home", "builder 1", "fixer 2"])
    expect(within(nav).getByRole("button", { name: "Appearance" }).getAttribute("aria-current")).toBe("page")
  })

  test("the list of sections scrolls in its own column when there are more than fit", async () => {
    const { view } = await page(atHome([], ALWAYS).client)
    expect(view.getByRole("navigation", { name: "Settings sections" }).className.split(" ")).toEqual(expect.arrayContaining(["min-h-0", "overflow-y-auto"]))
  })

  test("choosing a section marks it, names it in the header and shows it", async () => {
    const { view } = await page(atHome([SOUND], ALWAYS).client)
    await press(view.getByRole("button", { name: "Home" }))
    expect(view.getByRole("button", { name: "Home" }).getAttribute("aria-current")).toBe("page")
    expect(view.getByRole("button", { name: "Appearance" }).getAttribute("aria-current")).toBeNull()
    expect(within(document.querySelector("[data-page-header]") as HTMLElement).getByText("Home")).toBeDefined()
    await waitFor(() => expect(row("agents.sound")).not.toBeNull())
    expect(view.queryByRole("radiogroup", { name: "Appearance" })).toBeNull()
  })

  test("the content is held to a 560px measure", async () => {
    await page(atHome([], ALWAYS).client)
    expect((document.querySelector("[data-settings-measure]") as HTMLElement).style.maxWidth).toBe("560px")
  })
})

describe("appearance", () => {
  test("Light, Dark and System, with the kept choice checked, and a choice paints and is kept", async () => {
    const { view, edge } = await page(atHome([], ALWAYS).client)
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
    const { client } = atHome([SAFETY, RULES, SOUND], ALWAYS)
    await openHome(client)
    const groups = [...document.querySelectorAll("[data-setting-group]")].map((group) => group.getAttribute("data-setting-group"))
    expect(groups).toEqual(["gate", "safety-rules", "agents"])
    expect(within(row("gate.safety")).getByText("Safety")).toBeDefined()
    expect(mark("gate.safety")).toBe("default")
  })

  test("declared words are shown as they are", async () => {
    await openHome(atHome([SAFETY], ALWAYS).client)
    const choices = within(row("gate.safety")).getAllByRole("radio").map((radio) => radio.textContent)
    expect(choices).toEqual(["reviewing", "yolo"])
  })

  test("the list is read once when the page opens, and nothing polls", async () => {
    const home = atHome([SOUND], ALWAYS)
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
})

describe("writing, per control", () => {
  test("a select of four options or fewer is a Segmented; choosing writes it to Home and the list is read again", async () => {
    const home = atHome([SAFETY], ALWAYS)
    await openHome(home.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "yolo" }))
    await waitFor(() => expect(mark("gate.safety")).toBe("chosen here"))
    expect(home.writes()).toEqual([{ tendy: HOME, id: SettingId.spelled("gate.safety"), path: [], value: "yolo" }])
    expect(home.lists()).toBe(2)
  })

  test("a select of more than four options is a menu", async () => {
    const home = atHome([PACE], ALWAYS)
    await openHome(home.client)
    expect(within(row("agents.pace")).queryByRole("radiogroup")).toBeNull()
    expect(within(row("agents.pace")).getByRole("button", { name: "Pace" }).textContent).toBe("steady")
  })

  test("a toggle is a switch", async () => {
    const home = atHome([SOUND], ALWAYS)
    await openHome(home.client)
    await press(within(row("agents.sound")).getByRole("switch", { name: "Sound" }))
    await waitFor(() => expect(mark("agents.sound")).toBe("chosen here"))
    expect(home.writes().map((write) => write.value)).toEqual([false])
    expect(within(row("agents.sound")).getByRole("switch").getAttribute("aria-checked")).toBe("false")
  })

  test("text commits on Enter and on leaving the field, and not while typing", async () => {
    const home = atHome([RULES], ALWAYS)
    await openHome(home.client)
    const field = within(row(RULES.id)).getByRole("textbox", { name: RULES.label })
    fireEvent.change(field, { target: { value: "/srv/rules.json" } })
    expect(home.writes()).toEqual([])
    await act(async () => void fireEvent.keyDown(field, { key: "Enter" }))
    await waitFor(() => expect(mark(RULES.id)).toBe("chosen here"))
    fireEvent.change(field, { target: { value: "/srv/other.json" } })
    await act(async () => void fireEvent.blur(field))
    await waitFor(() => expect(home.writes().map((write) => write.value)).toEqual(["/srv/rules.json", "/srv/other.json"]))
    expect((field as HTMLInputElement).value).toBe("/srv/other.json")
  })

  test("json is a textarea, and what does not parse is refused before anything is sent", async () => {
    const home = atHome([LAYOUT], ALWAYS)
    await openHome(home.client)
    const area = within(row(LAYOUT.id)).getByRole("textbox", { name: "Layout" })
    fireEvent.change(area, { target: { value: "{ columns: " } })
    await act(async () => void fireEvent.blur(area))
    expect(within(row(LAYOUT.id)).getByRole("alert").textContent).toStartWith("This is not JSON, so nothing was sent")
    expect(home.writes()).toEqual([])
    fireEvent.change(area, { target: { value: '{ "columns": 3 }' } })
    await act(async () => void fireEvent.blur(area))
    await waitFor(() => expect(mark(LAYOUT.id)).toBe("chosen here"))
    expect(home.writes().map((write) => write.value)).toEqual([{ columns: 3 }])
    expect(within(row(LAYOUT.id)).queryByRole("alert")).toBeNull()
  })

  test("a chosen row offers Use the default, which writes null and leaves the default shown", async () => {
    const home = atHome([SAFETY], ALWAYS)
    await openHome(home.client)
    expect(within(row("gate.safety")).queryByRole("button", { name: "Use the default" })).toBeNull()
    await press(within(row("gate.safety")).getByRole("radio", { name: "yolo" }))
    await waitFor(() => expect(mark("gate.safety")).toBe("chosen here"))
    await press(within(row("gate.safety")).getByRole("button", { name: "Use the default" }))
    await waitFor(() => expect(mark("gate.safety")).toBe("default"))
    expect(home.writes().at(-1)!.value).toBeNull()
    expect(within(row("gate.safety")).getByRole("radio", { name: "reviewing" }).getAttribute("aria-checked")).toBe("true")
  })

  test("an answer of refused puts its words under the row, and the row shows what the daemon holds", async () => {
    const home = atHome([SAFETY], () => refusedWrite("gate.safety cannot take that value"))
    await openHome(home.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "yolo" }))
    await waitFor(() => expect(within(row("gate.safety")).getByRole("alert").textContent).toBe("gate.safety cannot take that value"))
    expect(mark("gate.safety")).toBe("default")
    expect(within(row("gate.safety")).getByRole("radio", { name: "reviewing" }).getAttribute("aria-checked")).toBe("true")
  })

  test("a write that waits for a link is not refused: the row says what waits and for which link, and shows what the daemon holds", async () => {
    const home = atHome([SAFETY], () => waiting("call-9", "devbox"))
    await openHome(home.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "yolo" }))
    await waitFor(() => expect(within(row("gate.safety")).getByRole("status").textContent).toBe("A setting for Home waits for the link to devbox."))
    expect(within(row("gate.safety")).queryByRole("alert")).toBeNull()
    expect(mark("gate.safety")).toBe("default")
  })

  test("the client's refusal is handled the same way", async () => {
    const home = atHome([SOUND], () => failed(400, "invalid", "settings.write takes a Tendy"))
    await openHome(home.client)
    await press(within(row("agents.sound")).getByRole("switch"))
    await waitFor(() => expect(within(row("agents.sound")).getByRole("alert").textContent).toBe("settings.write takes a Tendy"))
    expect(within(row("agents.sound")).getByRole("switch").getAttribute("aria-checked")).toBe("true")
  })
})

const fieldOf = (id: string): HTMLInputElement => within(row(id)).getByRole("textbox") as HTMLInputElement

const typeInto = async (id: string, words: string): Promise<void> => {
  const field = fieldOf(id)
  fireEvent.change(field, { target: { value: words } })
  await act(async () => void fireEvent.keyDown(field, { key: "Enter" }))
}

const goTo = async (view: Awaited<ReturnType<typeof page>>["view"], name: string): Promise<void> => {
  await press(view.getByRole("button", { name }))
  await waitFor(() => expect(document.querySelector("[data-setting]")).not.toBeNull())
}

describe("a garden's settings", () => {
  test("its section lists the garden's settings, read when the section opens and again each time it opens, and never polled", async () => {
    const shown = atHome([RULES], ALWAYS)
    const { view } = await openSection(shown.client, "builder 1")
    expect(within(document.querySelector("[data-page-header]") as HTMLElement).getByText("builder 1")).toBeDefined()
    expect(shown.gardenLists()).toEqual([BUILDER])
    await press(view.getByRole("button", { name: "Appearance" }))
    await goTo(view, "builder 1")
    await act(async () => {})
    expect(shown.gardenLists()).toEqual([BUILDER, BUILDER])
  })

  test("each row says where its value comes from: default, from Home, from the garden above by its name, or chosen here", async () => {
    const shown = atHome([RULES, SOUND], ALWAYS)
    const { view } = await openSection(shown.client, "Home")
    expect(mark(RULES.id)).toBe("default")
    await typeInto(RULES.id, "/srv/home.json")
    await waitFor(() => expect(mark(RULES.id)).toBe("chosen here"))
    await goTo(view, "builder 1")
    await waitFor(() => expect(mark(RULES.id)).toBe("from Home"))
    expect(fieldOf(RULES.id).value).toBe("/srv/home.json")
    expect(mark(SOUND.id)).toBe("default")
    await typeInto(RULES.id, "/srv/builder.json")
    await waitFor(() => expect(mark(RULES.id)).toBe("chosen here"))
    await goTo(view, "fixer 2")
    await waitFor(() => expect(mark(RULES.id)).toBe("from builder 1"))
    expect(fieldOf(RULES.id).value).toBe("/srv/builder.json")
  })

  test("choosing in a garden writes to that garden's Tendy and leaves Home's as it was; Use what is above clears it and gives Home's back", async () => {
    const shown = atHome([RULES], ALWAYS)
    const { view } = await openSection(shown.client, "Home")
    await typeInto(RULES.id, "/srv/home.json")
    await waitFor(() => expect(mark(RULES.id)).toBe("chosen here"))
    await goTo(view, "builder 1")
    await waitFor(() => expect(mark(RULES.id)).toBe("from Home"))
    expect(within(row(RULES.id)).queryByRole("button", { name: /^Use / })).toBeNull()
    await typeInto(RULES.id, "/srv/builder.json")
    await waitFor(() => expect(mark(RULES.id)).toBe("chosen here"))
    expect(within(row(RULES.id)).queryByRole("button", { name: "Use the default" })).toBeNull()
    await press(within(row(RULES.id)).getByRole("button", { name: "Use what is above" }))
    await waitFor(() => expect(mark(RULES.id)).toBe("from Home"))
    expect(fieldOf(RULES.id).value).toBe("/srv/home.json")
    expect(shown.writes().map((write) => [write.tendy, write.value])).toEqual([
      [HOME, "/srv/home.json"],
      [BUILDER, "/srv/builder.json"],
      [BUILDER, null],
    ])
    await goTo(view, "Home")
    await waitFor(() => expect(mark(RULES.id)).toBe("chosen here"))
    expect(fieldOf(RULES.id).value).toBe("/srv/home.json")
  })

  test("in a garden where nothing above chose it, the row chosen here offers Use the default", async () => {
    const shown = atHome([RULES], ALWAYS)
    await openSection(shown.client, "builder 1")
    await typeInto(RULES.id, "/srv/builder.json")
    await waitFor(() => expect(mark(RULES.id)).toBe("chosen here"))
    await press(within(row(RULES.id)).getByRole("button", { name: "Use the default" }))
    await waitFor(() => expect(mark(RULES.id)).toBe("default"))
  })
})

const WORDS = "made-up-secret-words-3f9"

const secretField = (): HTMLInputElement => within(row(TOKEN.id)).getByLabelText(`${TOKEN.label} value`) as HTMLInputElement

describe("a secret", () => {
  test("with more than one machine, its row says the machine it is given on, before and after it is given", async () => {
    const shown = daemon([TOKEN], ALWAYS, ALWAYS)
    const { view } = await pageSaying(shown.client, { given: "given on devbox", notGiven: "not given on devbox" })
    await press(view.getByRole("button", { name: "Home" }))
    await waitFor(() => expect(within(row(TOKEN.id)).getByText("not given on devbox")).toBeDefined())
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Enter" }))
    fireEvent.change(secretField(), { target: { value: WORDS } })
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(within(row(TOKEN.id)).getByText("given on devbox")).toBeDefined())
  })

  test("not given, it says so and offers Enter, which opens a password field with Save and Cancel; Save sends it, closes the field and the row says given", async () => {
    const shown = daemon([TOKEN], ALWAYS, ALWAYS)
    await openHome(shown.client)
    expect(mark(TOKEN.id)).toBe("not given")
    expect(within(row(TOKEN.id)).queryByRole("button", { name: "Clear" })).toBeNull()
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Enter" }))
    expect(secretField().type).toBe("password")
    fireEvent.change(secretField(), { target: { value: WORDS } })
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(mark(TOKEN.id)).toBe("given"))
    expect(shown.secrets()).toEqual([{ id: SettingId.spelled(TOKEN.id), value: WORDS }])
    expect(row(TOKEN.id).querySelector("input")).toBeNull()
    expect(document.body.innerHTML).not.toContain(WORDS)
    expect(within(row(TOKEN.id)).getByRole("button", { name: "Replace" })).toBeDefined()
  })

  test("Cancel closes the field and sends nothing; Enter in the field saves, Escape cancels", async () => {
    const shown = daemon([TOKEN], ALWAYS, ALWAYS)
    await openHome(shown.client)
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Enter" }))
    fireEvent.change(secretField(), { target: { value: WORDS } })
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Cancel" }))
    expect(row(TOKEN.id).querySelector("input")).toBeNull()
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Enter" }))
    expect(secretField().value).toBe("")
    await act(async () => void fireEvent.keyDown(secretField(), { key: "Escape" }))
    expect(row(TOKEN.id).querySelector("input")).toBeNull()
    expect(shown.secrets()).toEqual([])
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Enter" }))
    fireEvent.change(secretField(), { target: { value: WORDS } })
    await act(async () => void fireEvent.keyDown(secretField(), { key: "Enter" }))
    await waitFor(() => expect(mark(TOKEN.id)).toBe("given"))
    expect(shown.secrets().map((giving) => giving.value)).toEqual([WORDS])
  })

  test("a given secret offers Clear, which sends null and leaves it not given", async () => {
    const shown = daemon([TOKEN], ALWAYS, ALWAYS)
    await openHome(shown.client)
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Enter" }))
    fireEvent.change(secretField(), { target: { value: WORDS } })
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(mark(TOKEN.id)).toBe("given"))
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Clear" }))
    await waitFor(() => expect(mark(TOKEN.id)).toBe("not given"))
    expect(shown.secrets().map((giving) => giving.value)).toEqual([WORDS, null])
  })

  test("a refused secret puts the daemon's words under its row, keeps the field open and empty, and the page holds the secret nowhere", async () => {
    const shown = daemon([TOKEN], ALWAYS, () => refusedWrite("the secret github.token was not kept: the keychain is locked"))
    await openHome(shown.client)
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Enter" }))
    fireEvent.change(secretField(), { target: { value: WORDS } })
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(within(row(TOKEN.id)).getByRole("alert").textContent).toBe("the secret github.token was not kept: the keychain is locked"))
    expect(mark(TOKEN.id)).toBe("not given")
    expect(secretField().value).toBe("")
    expect(document.body.innerHTML).not.toContain(WORDS)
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
    const home = atHome([SAFETY, RULES], ALWAYS)
    const gated = gatedWrites(home.client)
    await openHome(gated.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "yolo" }))
    const field = within(row(RULES.id)).getByRole("textbox")
    fireEvent.change(field, { target: { value: "/srv/rules.json" } })
    await act(async () => void fireEvent.blur(field))
    await act(async () => gated.open())
    await waitFor(() => expect(mark(RULES.id)).toBe("chosen here"))
    expect(home.writes().map((write) => [write.id, write.value])).toEqual([
      ["gate.safety", "yolo"],
      [RULES.id, "/srv/rules.json"],
    ])
    expect(mark("gate.safety")).toBe("chosen here")
  })

  test("the page prints the edit while it is in flight, and the list read back takes it over", async () => {
    const home = atHome([SAFETY], ALWAYS)
    const gated = gatedWrites(home.client)
    await openHome(gated.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "yolo" }))
    expect(within(row("gate.safety")).getByRole("radio", { name: "yolo" }).getAttribute("aria-checked")).toBe("true")
    expect(mark("gate.safety")).toBe("chosen here")
    await act(async () => gated.open())
    await waitFor(() => expect(home.lists()).toBe(2))
    expect(within(row("gate.safety")).getByRole("radio", { name: "yolo" }).getAttribute("aria-checked")).toBe("true")
  })
})

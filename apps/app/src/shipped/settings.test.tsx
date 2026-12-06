import "../../test-support/dom"

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered, type Script } from "../../../../packages/client/src/fake"
import { ProgramName, REPOSITORY, SettingId, TendyId, type Control, type Json, type ListedSetting, type ProgramAccounts } from "../../../../packages/protocol/src/index"
import { fixture } from "../../../../packages/view/src/fake"
import { phoneWordsFor } from "../../../../packages/view/src/phone-line"
import { HOME_RUNS } from "../../test-support/home-runs"
import { openMenu } from "../../test-support/dom"
import { frameShown, glyphed, jumpedTo, pageAs, pageOn } from "../../test-support/page"
import { scrolledSections, type ScrolledSections } from "../../test-support/scrolled-sections"
import { relayReach, WINDOW_REACH } from "../kit/offered"
import type { UpdatesPort } from "../updates/updates"

afterEach(cleanup)

const JUNIPER = TendyId.spelled("t-juniper")
const MOSS = TendyId.spelled("t-moss")
const WORDS = "made-up-secret-words-7c2"

const declared = (id: string, heading: string, label: string, control: Control, value: Json): ListedSetting => ({ setting: { id: SettingId.spelled(id), path: [], label, value, control }, heading, chosen: false, from: { kind: "default" }, above: { kind: "default" }, default: value, items: null })

const SAFETY = declared("gate.safety", "Tend", "Safety", { kind: "select", options: [{ value: "reviewing", words: "Reviews each call" }, { value: "yolo", words: "Lets every call through" }] }, "reviewing")
const DECISIONS: ListedSetting = { ...declared("safety-rules.decisions", "Safety rules", "What Safety allows or refuses", { kind: "list", titledBy: "says", shows: [], starts: { says: "" }, fields: [{ path: ["says"], label: "Says", control: { kind: "text", trims: false }, when: null }] }, [{ says: "dawn" }]), chosen: true, from: { kind: "chosen", at: JUNIPER }, items: [{ value: { says: "dawn" }, from: { kind: "chosen", at: JUNIPER } }] }
const TOKEN = declared("github.token", "GitHub", "GitHub token", { kind: "secret" }, null)

const ACCOUNTS: readonly ProgramAccounts[] = [{ program: ProgramName.spelled("work-pi"), shown: "Pi", adapter: "pi", takes: "tag", underWay: [], signsIn: "none", accounts: [{ kind: "own", spent: null }, { kind: "tag", name: "spare", reset: null, spent: null }] }]

const NEVER = new Promise<never>(() => {})

const STILL: UpdatesPort = { state: () => NEVER, install: () => NEVER, switchNow: () => NEVER, retry: () => NEVER, subscribe: () => NEVER, builds: () => NEVER, restart: () => NEVER }

const SETTINGS: Script = {
  "settings.list": () => answered([SAFETY, DECISIONS, TOKEN, ...HOME_RUNS]),
  "settings.change": (asked) => answered({ kind: "done", done: { changed: asked.changes.map((change) => change.id) } }),
  "settings.secret": (giving) => answered({ kind: "done", done: { written: giving.id } }),
  "tendies.settings": () => answered([SAFETY]),
  "accounts.list": () => answered(ACCOUNTS),
  "machines.links": () => answered([]),
}

const page = () => within(document.body)
const panel = (): HTMLElement => page().getByRole("tabpanel", { name: "Settings" })
const headings = (): readonly string[] => [...panel().querySelectorAll("[data-settings-section] > h2")].map((one) => one.textContent!)
const railWords = (): readonly string[] => within(within(panel()).getByRole("navigation", { name: "Settings sections" })).getAllByRole("button").map((one) => one.textContent!)
const section = (name: string): HTMLElement => within(panel()).getByRole("region", { name })
const picked = (): string => panel().querySelector('[data-garden-picker] button[aria-label="Garden"]')!.textContent!
const row = (id: string): HTMLElement => [...panel().querySelectorAll<HTMLElement>(`[data-setting="${id}"]`)].at(-1)!
const press = (element: HTMLElement): Promise<void> => act(async () => void fireEvent.click(element))
const rail = (name: string): Promise<void> => press(within(within(panel()).getByRole("navigation", { name: "Settings sections" })).getByRole("button", { name }))

let scrolls!: ScrolledSections

beforeEach(() => {
  scrolls = scrolledSections()
})

afterEach(() => scrolls.done())

const settingsFromTheFoot = async (): Promise<HTMLElement> => {
  await press(within((await frameShown()).querySelector<HTMLElement>("[data-shell-side]")!).getByRole("button", { name: /^Settings/ }))
  return page().findByRole("tabpanel", { name: "Settings" })
}

const sectionWords = (name: string): readonly string[] => [...section(name).querySelectorAll("h3, button, [role=radio]")].map((one) => one.textContent!.trim())

describe("Settings opened from the frame", () => {
  test("its foot press opens one page headed Settings: seven sections in order, named again down the side, and no tabs; without an updates port Updates is left out", async () => {
    pageAs(fixture(), SETTINGS, WINDOW_REACH, STILL)
    await settingsFromTheFoot()
    const sections = ["Sign-ins", "Secrets", "Gardens", "Machines", "Phone", "Look and keys", "Updates"]
    expect([panel().querySelector("[data-settings] h1")?.textContent, headings(), railWords(), within(panel()).queryByRole("tablist"), glyphed(within(panel()).getByRole("button", { name: "Sign-ins" }))]).toEqual(["Settings", sections, sections, null, ["Sign-ins", true]])
    cleanup()
    pageOn(fixture(), SETTINGS)
    await settingsFromTheFoot()
    expect(headings()).toEqual(sections.slice(0, 6))
  })

  test("every section holds its own rows and presses, read once as the page opens: Home's settings once, the links, and accounts and phones per machine", async () => {
    const { callsTo } = pageOn(fixture(), SETTINGS)
    await frameShown()
    const listedBefore = callsTo("settings.list").length
    await settingsFromTheFoot()
    await waitFor(() => expect(section("Gardens").querySelector('[data-setting="gate.safety"]')).not.toBeNull())
    expect({
      signins: sectionWords("Sign-ins").filter((words) => words.startsWith("Accounts on")),
      secrets: [...section("Secrets").querySelectorAll("[data-setting]")].map((one) => one.getAttribute("data-setting")),
      gardens: [...section("Gardens").querySelectorAll("h3")].map((one) => one.textContent),
      machines: sectionWords("Machines").slice(0, 3),
      phone: sectionWords("Phone"),
      look: sectionWords("Look and keys"),
      listed: callsTo("settings.list").length - listedBefore,
      links: callsTo("machines.links").length > 0,
      accounts: callsTo("accounts.list"),
      here: callsTo("settings.listHere").length > 0,
      phones: callsTo("phone.state").slice(0, 2),
      press: glyphed(within(panel()).getByRole("button", { name: "Every part of the kit" })),
    }).toEqual({
      signins: ["Accounts on the machine you sit at", "Accounts on devbox"],
      secrets: ["github.token"],
      gardens: ["Home", "Models", "Safety rules", "Safety's reviewers"],
      machines: ["Health of every machine", "devbox", "Move Home here"],
      phone: ["the machine you sit at", "devbox"],
      look: ["Light", "Dark", "System", "Shell17", "Garden13", "Composer11", "Every part of the kit"],
      listed: 1,
      links: true,
      accounts: [{ machine: "local" }, { machine: "devbox" }],
      here: true,
      phones: [{ machine: "local" }, { machine: "devbox" }],
      press: ["Every part of the kit", true],
    })
  })

  test("a press down the side scrolls to that section", async () => {
    pageOn(fixture(), SETTINGS)
    await settingsFromTheFoot()
    scrolls.to.splice(0)
    await rail("Machines")
    await rail("Look and keys")
    expect(scrolls.to).toEqual(["machines", "look"])
  })

  test("a select of Home's under Gardens writes it to Home's Tendy, and a secret under Secrets goes from its field to settings.secret and is nowhere on the page after", async () => {
    const { callsTo } = pageOn(fixture(), SETTINGS)
    await settingsFromTheFoot()
    await waitFor(() => expect(section("Gardens").querySelector('[data-setting="gate.safety"]')).not.toBeNull())
    await press(within(row("gate.safety")).getByRole("radio", { name: "Lets every call through" }))
    await waitFor(() => expect(callsTo("settings.change")).toEqual([{ garden: JUNIPER, changes: [{ id: "gate.safety", value: "yolo", was: null }] }]))
    const token = section("Secrets").querySelector<HTMLElement>('[data-setting="github.token"]')!
    await press(within(token).getByRole("button", { name: "Enter" }))
    const field = within(token).getByLabelText("GitHub token value") as HTMLInputElement
    expect(field.type).toBe("password")
    fireEvent.change(field, { target: { value: WORDS } })
    await press(within(token).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(callsTo("settings.secret")).toEqual([{ id: "github.token", value: WORDS }]))
    expect([token.querySelector("input"), document.body.innerHTML.includes(WORDS), section("Gardens").querySelector('[data-setting="github.token"]')]).toEqual([null, false, null])
  })

  test("Health of every machine opens Health, and Every part of the kit opens the kit", async () => {
    pageOn(fixture(), SETTINGS)
    await settingsFromTheFoot()
    await press(within(panel()).getByRole("button", { name: "Every part of the kit" }))
    await waitFor(() => expect(page().queryByRole("tabpanel", { name: "The kit" })).not.toBeNull())
    await settingsFromTheFoot()
    await press(within(panel()).getByRole("button", { name: "Health of every machine" }))
    await waitFor(() => expect(page().queryByRole("tabpanel", { name: "Health" })).not.toBeNull())
  })

  test("a garden's Open settings opens the page scrolled to Gardens with that garden shown under Home, and reads that garden's settings", async () => {
    const { callsTo } = pageOn(fixture(), SETTINGS)
    await jumpedTo("Moss")
    await press(await waitFor(() => within(page().getByRole("tabpanel")).getByRole("button", { name: "Open settings" })))
    await page().findByRole("tabpanel", { name: "Settings" })
    expect([scrolls.to, picked()]).toEqual([["gardens"], "Moss"])
    await waitFor(() => expect(callsTo("tendies.settings")).toContainEqual({ tendy: MOSS }))
  })

  test("a garden's repository chosen there offers the way back in the words its chip's picker uses, naming Home's repository", async () => {
    const own = "/Users/you/code/moss-beds"
    const data = { ...fixture(), repositories: fixture().repositories.map((one) => (one.garden === MOSS ? { ...one, repository: own, from: { kind: "chosen" as const, at: MOSS } } : one)) }
    const repository: ListedSetting = { setting: { id: REPOSITORY, path: [], label: "Repository", value: own, control: { kind: "repository" } }, heading: "Tend", chosen: true, from: { kind: "chosen", at: MOSS }, above: { kind: "chosen", at: JUNIPER }, default: "", items: null }
    pageOn(data, { ...SETTINGS, "tendies.settings": () => answered([repository]) })
    await jumpedTo("Moss")
    await press(await waitFor(() => within(page().getByRole("tabpanel")).getByRole("button", { name: "Open settings" })))
    const back = await waitFor(() => within(row(REPOSITORY)).getByRole("button", { name: /^Use / }))
    expect(back.textContent!.trim()).toBe("Use Home's repository: shelf")
  })
})

describe("what Settings keeps while it is open and when it opens again", () => {
  test("left at Machines and opened again, it scrolls to Machines", async () => {
    pageOn(fixture(), SETTINGS)
    await settingsFromTheFoot()
    await rail("Machines")
    await press(document.querySelector<HTMLElement>('[role="tab"][data-tab-id="home"]')!)
    await waitFor(() => expect(page().queryByRole("tabpanel", { name: "Settings" })).toBeNull())
    scrolls.to.splice(0)
    await settingsFromTheFoot()
    expect(scrolls.to).toEqual(["machines"])
  })

  test("a name being typed and the garden picked stay as they are while new live data arrives", async () => {
    const { client } = pageOn(fixture(), SETTINGS)
    await settingsFromTheFoot()
    await act(async () => openMenu(panel().querySelector<HTMLElement>('[data-garden-picker] button[aria-label="Garden"]')!))
    await press(await page().findByRole("menuitem", { name: "Willow" }))
    await act(async () => void client.show({ ...fixture(), automations: [] }))
    expect(picked()).toBe("Willow")
    const program = await waitFor(() => panel().querySelector<HTMLElement>('[data-account-program="work-pi"]')!)
    await press(within(program).getAllByRole("button", { name: "Add key tag" })[0]!)
    fireEvent.change(within(program).getByRole("textbox", { name: "New Pi key tag name" }), { target: { value: "night-shift" } })
    await act(async () => void client.show({ ...fixture(), automations: [] }))
    expect((within(program).getByRole("textbox", { name: "New Pi key tag name" }) as HTMLInputElement).value).toBe("night-shift")
  })

  test("Cancel in a list's opened item closes it, sends nothing, and puts focus back on the item that opened it", async () => {
    const { callsTo } = pageOn(fixture(), SETTINGS)
    await settingsFromTheFoot()
    const list = await waitFor(() => row("safety-rules.decisions"))
    await press(within(list).getByRole("button", { name: "dawn" }))
    expect(document.activeElement).toBe(within(list).getByRole("textbox", { name: "Says" }))
    await press(within(list).getByRole("button", { name: "Cancel" }))
    expect([within(list).queryByRole("textbox", { name: "Says" }), document.activeElement === within(list).getByRole("button", { name: "dawn" }), callsTo("settings.change")]).toEqual([null, true, []])
  })

  test("Escape in the garden menu closes it and puts focus back on the Garden press", async () => {
    pageOn(fixture(), SETTINGS)
    await settingsFromTheFoot()
    const garden = panel().querySelector<HTMLElement>('[data-garden-picker] button[aria-label="Garden"]')!
    await act(async () => openMenu(garden))
    const menu = await waitFor(() => document.querySelector<HTMLElement>('[aria-label="Garden"][role="menu"]')!)
    await act(async () => void fireEvent.keyDown(within(menu).getAllByRole("menuitem")[0]!, { key: "Escape" }))
    await waitFor(() => expect(document.querySelector('[aria-label="Garden"][role="menu"]')).toBeNull())
    expect(document.activeElement).toBe(garden)
  })
})

describe("covers in Settings hand focus back to the press that opened them", () => {
  test("Escape in an account's zone picker closes it and puts focus back on the zone press", async () => {
    pageOn(fixture(), SETTINGS)
    await settingsFromTheFoot()
    const program = await waitFor(() => panel().querySelector<HTMLElement>('[data-account-program="work-pi"]')!)
    await press(within(program).getByRole("button", { name: "Set daily reset" }))
    const zone = within(program.querySelector<HTMLElement>("[data-account-schedule]")!).getByRole("button", { name: "UTC" })
    zone.focus()
    await press(zone)
    const zones = page().getByRole("dialog", { name: "The zone spare resets in" })
    const heldWhileOpen = zones.contains(document.activeElement)
    await act(async () => void fireEvent.keyDown(within(zones).getByRole("combobox"), { key: "Escape" }))
    expect([heldWhileOpen, page().queryByRole("dialog", { name: "The zone spare resets in" }), document.activeElement === zone]).toEqual([true, null, true])
  })

  test("Remove on a linked machine asks first, and Cancel closes the question, writes nothing and puts focus back on Remove", async () => {
    const linked: ListedSetting = { ...declared("machines.linked", "Tend", "Linked machines", { kind: "json" }, { oakbank: "oakbank" }), chosen: true, from: { kind: "machine" } }
    const { callsTo } = pageOn(fixture(), { ...SETTINGS, "settings.listHere": () => answered([linked]), "machines.hosts": () => answered({ hosts: ["oakbank"], notes: [] }) })
    await settingsFromTheFoot()
    const remove = await waitFor(() => within(panel().querySelector<HTMLElement>('[data-linked-machine="oakbank"]')!).getByRole("button", { name: "Remove oakbank" }))
    remove.focus()
    await press(remove)
    const asked = page().getByRole("alertdialog", { name: "Remove oakbank?" })
    const heldWhileAsked = asked.parentElement!.contains(document.activeElement)
    await press(within(asked).getByRole("button", { name: "Cancel" }))
    expect([heldWhileAsked, page().queryByRole("alertdialog", { name: "Remove oakbank?" }), document.activeElement === remove, callsTo("settings.writeHere")]).toEqual([true, null, true, []])
  })
})

describe("Settings on the phone through the relay", () => {
  test("it shows This phone alone, with no sections down the side, and reads none of the Mac's settings", async () => {
    const { client } = pageAs(fixture(), SETTINGS, relayReach({ name: "iPhone", relay: "https://relay.test", words: phoneWordsFor("phone"), forget: async () => {} }), null)
    await settingsFromTheFoot()
    await waitFor(() => expect(page().getByRole("region", { name: "This phone" })).toBeDefined())
    expect([page().queryByRole("navigation", { name: "Settings sections" }), page().queryByRole("tablist", { name: "Settings" }), client.calls.filter((call) => call.name.startsWith("settings.") || call.name.startsWith("accounts.") || call.name.startsWith("phone.")).map((call) => call.name)]).toEqual([null, null, []])
  })
})

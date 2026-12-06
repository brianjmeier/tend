import { openMenu, ringOf } from "../../test-support/dom"

import { renderOnTheMac } from "../../test-support/reach"
import { changedChoices, changedThrough } from "../../test-support/settings-change"
import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import type { ReactElement } from "react"

import type { Client } from "../../../../packages/client/src/index"
import { answered, failed, fakeClient, waiting, type FakeClient, type Frame } from "../../../../packages/client/src/fake"
import { BuildId, listOf, MCP_PROXY_SERVERS_LIST, RoleId, SettingId, TendyId, type Control, type ItemField, type From, type Json, type ListedSetting, type ListItem, type MachineLink, type SecretGiving, type SettingChoice } from "../../../../packages/protocol/src/index"
import { manualClock } from "../../../../packages/world/src/fake"
import { DAEMON_HOLDS_NOTHING, fakeAppearanceEdge } from "../../test-support/appearance"
import { pressClass } from "../kit/primitives"
import { TimersContext } from "../kit/timers"
import { TEST_VIEWER } from "../../test-support/picker"
import { fakeScroll, type FakeScroll } from "../../test-support/scroll"
import { revealedSections as revealed } from "../../test-support/scrolled-sections"
import { everyRowOf, gardenShown, MORE_AS_HOME } from "../../test-support/garden-settings"
import { ScrollContext } from "../transcript/scroll"
import { keptAppearance } from "./appearance"
import type { SecretWords } from "../../../../packages/view/src/fill"
import { LINKS_EVERY_MS } from "../use-machine-links"
import type { DaemonFacts } from "./daemon-row"
import type { FirstSection } from "../descriptions/parts/settings/settings-page"
import { SettingsPageOn } from "../../test-support/settings-page"
import type { UpdatesPort } from "../updates/updates"

afterEach(cleanup)

const HOME = TendyId.spelled("t-home")
const ROLES = [
  { value: RoleId.spelled("builder"), label: "Builder" },
  { value: RoleId.spelled("fixer"), label: "Fixer" },
]
const BUILDER = TendyId.spelled("t-builder")
const INNER = TendyId.spelled("t-inner")
const GARDENS = [
  { id: BUILDER, name: "builder 1", machine: "the machine you sit at" },
  { id: INNER, name: "fixer 2", machine: "devbox" },
]

type Declared = { readonly id: string; readonly heading: string; readonly label: string; readonly control: Control; readonly default: Json }

const SAFETY: Declared = { id: "gate.safety", heading: "Tend", label: "Safety", control: { kind: "gate", options: [{ value: "reviewing", words: "Reviews each call" }, { value: "yolo", words: "Lets every call through" }] }, default: "reviewing" }
const FOLDER: Declared = { id: "builder.folder", heading: "Builder", label: "The folder each Builder starts in", control: { kind: "folder" }, default: "" }
const REPOSITORY: Declared = { id: "builder.mirror", heading: "Builder", label: "The mirror each Builder fetches from", control: { kind: "text", trims: false }, default: "" }
const STARTS = { says: "", grants: { kind: "allow", on: "command", pattern: "" }, role: null, until: "" }
const ALLOWS = { path: ["grants", "kind"], is: ["allow", "refuse"] }
const DECISION_FIELDS: readonly ItemField[] = [
  { path: ["says"], label: "Says", control: { kind: "text", trims: false }, when: null },
  { path: ["grants", "kind"], label: "Grants", control: { kind: "select", options: [{ value: "allow", words: "Allow" }, { value: "refuse", words: "Refuse" }, { value: "readOnlyGit", words: "Read-only git" }] }, when: null },
  { path: ["grants", "on"], label: "On", control: { kind: "select", options: [{ value: "command", words: "Commands" }, { value: "tool", words: "Tend's tools" }, { value: "edit", words: "File edits" }, { value: "read", words: "File reads" }, { value: "mcp", words: "MCP tools" }, { value: "web", words: "Web requests" }, { value: "other", words: "Other calls" }] }, when: ALLOWS },
  { path: ["grants", "pattern"], label: "Pattern", control: { kind: "text", trims: false }, when: ALLOWS },
  { path: ["role"], label: "Role", control: { kind: "role", none: "Every role" }, when: null },
  { path: ["until"], label: "Until", control: { kind: "moment" }, when: null },
]
const DECISIONS: Declared = { id: "safety-rules.decisions", heading: "Safety rules", label: "What Safety allows or refuses", control: { kind: "list", titledBy: "says", shows: [], starts: STARTS, fields: DECISION_FIELDS }, default: [] }
const SOUND: Declared = { id: "agents.sound", heading: "Agents", label: "Sound", control: { kind: "toggle" }, default: true }
const LAYOUT: Declared = { id: "agents.layout", heading: "Agents", label: "Layout", control: { kind: "json" }, default: { columns: 2 } }
const PACE: Declared = { id: "agents.pace", heading: "Agents", label: "Pace", control: { kind: "select", options: [{ value: "slow", words: "Slow" }, { value: "steady", words: "Steady" }, { value: "brisk", words: "Brisk" }, { value: "fast", words: "Fast" }, { value: "racing", words: "Racing" }] }, default: "steady" }
const RELEASE: Declared = { id: "models.release", heading: "Tend", label: "Stop a rested Tendy's program", control: { kind: "select", options: [{ value: "never", words: "Never" }, { value: "5", words: "After 5 minutes idle" }, { value: "15", words: "After 15 minutes idle" }, { value: "30", words: "After 30 minutes idle" }, { value: "60", words: "After 60 minutes idle" }] }, default: "never" }
const TOKEN: Declared = { id: "github.token", heading: "GitHub", label: "GitHub token", control: { kind: "secret" }, default: null }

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

const daemon = (declared: readonly Declared[], refuse: (choice: SettingChoice) => Frame | null, refuseSecret: (giving: SecretGiving) => Frame | null, picks: (asked: unknown) => Frame, starts: (asked: { readonly machine: string }) => Frame): Daemon => {
  const chosen = new Map<TendyId, Map<string, Json>>([...ABOVE.keys()].map((at) => [at, new Map()]))
  const given = new Set<string>()
  const fromIn = (way: readonly TendyId[], id: string): From => {
    const at = way.find((one) => chosen.get(one)!.has(id))
    return at === undefined ? { kind: "default" } : { kind: "chosen", at }
  }
  const itemsOf = (way: readonly TendyId[], each: Declared): ListItem[] => [
    ...way.flatMap((at) => ((chosen.get(at)!.get(each.id) ?? []) as Json[]).map((value): ListItem => ({ value, from: { kind: "chosen", at } }))),
    ...(each.default as Json[]).map((value): ListItem => ({ value, from: { kind: "default" } })),
  ]
  const valueOn = (way: readonly TendyId[], each: Declared): Json => {
    const from = fromIn(way, each.id)
    if (listOf(each.control) !== null) return itemsOf(way, each).map((item) => item.value)
    return from.kind === "chosen" ? chosen.get(from.at)!.get(each.id)! : each.default
  }
  const listed = (here: TendyId): ListedSetting[] =>
    declared.map((each) => {
      const secret = each.control.kind === "secret"
      const way = [here, ...ABOVE.get(here)!]
      const from: From = secret ? (given.has(each.id) ? { kind: "chosen", at: HOME } : { kind: "default" }) : fromIn(way, each.id)
      return {
        setting: { id: SettingId.spelled(each.id), path: [], label: each.label, control: each.control, value: secret ? null : valueOn(way, each) },
        heading: each.heading,
        chosen: from.kind === "chosen" && from.at === here,
        from,
        above: secret ? { kind: "default" } : fromIn(ABOVE.get(here)!, each.id),
        aboveValue: secret ? null : valueOn(ABOVE.get(here)!, each),
        default: each.default,
        items: listOf(each.control) !== null ? itemsOf(way, each) : null,
      }
    })
  const write = (choice: SettingChoice): Frame => {
    const refusal = refuse(choice)
    if (refusal !== null) return refusal
    if (choice.value === null) chosen.get(choice.tendy)!.delete(choice.id)
    else chosen.get(choice.tendy)!.set(choice.id, choice.value)
    return answered({ kind: "done", done: { written: choice.id } })
  }
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(listed(HOME)),
      "tendies.settings": ({ tendy }) => answered(listed(tendy)),
      "tendies.picks": picks,
      "models.startsOn": starts,
      "folders.list": ({ at }) => answered({ at: at ?? "/srv", folders: [], known: ["/srv/shelf"] }),
      "settings.write": write,
      "settings.change": changedThrough(write),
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
    writes: () => changedChoices(client.calls),
    secrets: () => called("settings.secret").map((call) => call.input as SecretGiving),
    lists: () => called("settings.list").length,
    gardenLists: () => called("tendies.settings").map((call) => (call.input as { readonly tendy: TendyId }).tendy),
  }
}

const ALWAYS = (): null => null

const NO_PICKS = (): Frame => answered({ entries: [], ladders: [] })

const NOT_SERVED = (): Frame => answered({ kind: "unserved" })

const atHome = (declared: readonly Declared[], refuse: (choice: SettingChoice) => Frame | null): Daemon => daemon(declared, refuse, ALWAYS, NO_PICKS, NOT_SERVED)

const PLAIN: SecretWords = { given: "given", notGiven: "not given" }

const pageSaying = async (client: Client, secrets: SecretWords) => {
  const edge = fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false)
  const appearance = await keptAppearance(edge)
  const view = await act(async () =>
    renderOnTheMac(
      <ScrollContext.Provider value={fakeScroll()}><TimersContext.Provider value={manualClock(0)}>
        <SettingsPageOn title="Settings" first="signins" onShown={() => {}} call={client.call} here="local" home={HOME} gardens={GARDENS} appearance={appearance} heard={null} secrets={secrets} machines={[{ value: "local", label: "the machine you sit at" }]} daemons={new Map()} roles={ROLES} mapRoles={ROLES} now={0} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={null} overlay={null} reviewers={null} />
      </TimersContext.Provider></ScrollContext.Provider>,
    ),
  )
  return { view, edge }
}

const page = (client: Client) => pageSaying(client, PLAIN)

const pageOn = async (client: Client, machines: readonly { readonly value: string; readonly label: string }[]) =>
  act(async () =>
    renderOnTheMac(
      <ScrollContext.Provider value={fakeScroll()}><TimersContext.Provider value={manualClock(0)}>
        <SettingsPageOn title="Settings" first="signins" onShown={() => {}} call={client.call} here="local" home={HOME} gardens={GARDENS} appearance={await keptAppearance(fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false))} heard={null} secrets={PLAIN} machines={machines} daemons={new Map()} roles={ROLES} mapRoles={ROLES} now={0} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={null} overlay={null} reviewers={null} />
      </TimersContext.Provider></ScrollContext.Provider>,
    ),
  )

const press = (element: HTMLElement): Promise<void> => act(async () => void fireEvent.click(element))

const section = (name: string): HTMLElement => within(document.body).getByRole("region", { name })

const gardenId = (name: string): TendyId => (name === "Home" ? HOME : GARDENS.find((garden) => garden.name === name)!.id)

const LOCAL = [{ value: "local", label: "the machine you sit at" }]

const openHome = async (client: Client) => {
  const shown = await page(client)
  await waitFor(() => expect(document.querySelector("[data-setting]")).not.toBeNull())
  return shown
}

const openGardenOn = async (client: Client, name: string, machines: readonly { readonly value: string; readonly label: string }[]): Promise<void> => {
  cleanup()
  await act(async () =>
    renderOnTheMac(
      <ScrollContext.Provider value={fakeScroll()}><TimersContext.Provider value={manualClock(0)}>
        <SettingsPageOn title="Settings" first={name === "Home" ? "gardens" : gardenId(name)} onShown={() => {}} call={client.call} here="local" home={HOME} gardens={GARDENS} appearance={await keptAppearance(fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false))} heard={null} secrets={PLAIN} machines={machines} daemons={new Map()} roles={ROLES} mapRoles={ROLES} now={0} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={null} overlay={null} reviewers={null} />
      </TimersContext.Provider></ScrollContext.Provider>,
    ),
  )
  await everyRowOf(gardenId(name))
}

const openGarden = (client: Client, name: string): Promise<void> => openGardenOn(client, name, LOCAL)

const row = (id: string): HTMLElement => [...document.querySelectorAll<HTMLElement>(`[data-setting="${id}"]`)].at(-1)!

const mark = (id: string): string => row(id).querySelector("[data-source-mark] > span")?.textContent ?? ""

const PROGRAMS_DECLARED: Declared = { id: "programs", heading: "Tend", label: "Programs", control: { kind: "programs", list: { kind: "list", titledBy: "name", shows: [], starts: { name: "", kind: "claude", machine: "local", path: "", on: true }, fields: [] } }, default: [] }

const NEVER = new Promise<never>(() => {})

const STILL_PORT: UpdatesPort = { state: () => NEVER, install: () => NEVER, switchNow: () => NEVER, retry: () => NEVER, subscribe: () => NEVER, builds: () => NEVER, restart: () => NEVER }

const shownOn = async (first: FirstSection, client: Client, updates: UpdatesPort | null): Promise<FakeScroll> => {
  const scroll = fakeScroll()
  await act(async () =>
    renderOnTheMac(
      <ScrollContext.Provider value={scroll}><TimersContext.Provider value={manualClock(0)}>
        <SettingsPageOn title="Settings" first={first} onShown={() => {}} call={client.call} here="local" home={HOME} gardens={GARDENS} appearance={await keptAppearance(fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false))} heard={null} secrets={PLAIN} machines={[{ value: "local", label: "the machine you sit at" }]} daemons={new Map()} roles={ROLES} mapRoles={ROLES} now={0} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={updates} overlay={null} reviewers={null} />
      </TimersContext.Provider></ScrollContext.Provider>,
    ),
  )
  return scroll
}

const CHOICES = 'button, [role="radio"], [role="switch"], input:not([type="hidden"]):not([aria-hidden="true"]), select, textarea'

const shortOnAPhone = (page: HTMLElement): readonly string[] =>
  [...page.querySelectorAll<HTMLElement>(CHOICES)].filter((one) => !one.className.split(/\s+/).includes("touch:min-h-11")).map((one) => `${one.tagName.toLowerCase()} ${one.getAttribute("role") ?? ""} ${one.getAttribute("aria-label") ?? one.textContent ?? ""}`.trim())

const shownGardens = (): readonly TendyId[] => [...document.querySelectorAll<HTMLElement>("[data-garden-settings]")].map((one) => one.dataset["gardenSettings"] as TendyId)

const headings = (): readonly string[] => [...document.querySelectorAll("[data-settings-section] > h2")].map((one) => one.textContent ?? "")

describe("the one page", () => {
  test("its sections run in order, Updates only with an update port, each named again on a press with a glyph down the side, and no tab anywhere", async () => {
    await shownOn("signins", atHome([], ALWAYS).client, STILL_PORT)
    const rail = within(within(document.body).getByRole("navigation", { name: "Settings sections" })).getAllByRole("button")
    const withPort = [headings(), rail.map((one) => [one.textContent, one.querySelector("svg") !== null]), within(document.body).queryAllByRole("tab").length]
    cleanup()
    await shownOn("signins", atHome([], ALWAYS).client, null)
    expect([withPort, headings()]).toEqual([
      [
        ["Sign-ins", "Secrets", "Gardens", "Machines", "Phone", "Look and keys", "Updates"],
        [["Sign-ins", true], ["Secrets", true], ["Gardens", true], ["Machines", true], ["Phone", true], ["Look and keys", true], ["Updates", true]],
        0,
      ],
      ["Sign-ins", "Secrets", "Gardens", "Machines", "Phone", "Look and keys"],
    ])
  })

  test("the page opens scrolled to the section it is sent to, and a garden sent to opens Gardens with that garden shown", async () => {
    const opened: (readonly string[])[] = []
    for (const first of ["look", "machines", "gardens", BUILDER] as const) {
      const scroll = await shownOn(first, atHome([SOUND], ALWAYS).client, null)
      opened.push([...revealed(scroll), ...shownGardens()])
      cleanup()
    }
    expect(opened).toEqual([
      ["look", HOME],
      ["machines", HOME],
      ["gardens", HOME],
      ["gardens", HOME, BUILDER],
    ])
  })

  test("a press down the side scrolls to its section and says that section is shown; the garden the page opened for is said while Gardens is shown", async () => {
    const said: FirstSection[] = []
    const scroll = fakeScroll()
    await act(async () =>
      renderOnTheMac(
        <ScrollContext.Provider value={scroll}><TimersContext.Provider value={manualClock(0)}>
          <SettingsPageOn title="Settings" first={INNER} onShown={(shown) => said.push(shown)} call={atHome([SOUND], ALWAYS).client.call} here="local" home={HOME} gardens={GARDENS} appearance={await keptAppearance(fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false))} heard={null} secrets={PLAIN} machines={[{ value: "local", label: "the machine you sit at" }]} daemons={new Map()} roles={ROLES} mapRoles={ROLES} now={0} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={null} overlay={null} reviewers={null} />
        </TimersContext.Provider></ScrollContext.Provider>,
      ),
    )
    const rail = within(within(document.body).getByRole("navigation", { name: "Settings sections" }))
    revealed(scroll)
    await press(rail.getByRole("button", { name: "Machines" }))
    await press(rail.getByRole("button", { name: "Gardens" }))
    await press(rail.getByRole("button", { name: "Phone" }))
    expect([revealed(scroll), said]).toEqual([["machines", "gardens", "phone"], ["machines", INNER, "phone"]])
  })

  test("opened at a section, the page keeps that section at the top while the sections above it fill in, until the person scrolls; a press down the side keeps its own section the same way", async () => {
    const scroll = await shownOn("machines", atHome([SOUND], ALWAYS).client, null)
    const page = document.querySelector<HTMLElement>("[data-settings]")!
    const grown = (): readonly string[] => {
      act(() => scroll.resize())
      return revealed(scroll)
    }
    const opened = [revealed(scroll), grown(), grown()]
    fireEvent.wheel(page)
    const scrolledByHand = grown()
    await press(within(within(document.body).getByRole("navigation", { name: "Settings sections" })).getByRole("button", { name: "Phone" }))
    const pressed = [revealed(scroll), grown()]
    fireEvent.keyDown(page, { key: "PageDown" })
    expect([opened, scrolledByHand, pressed, grown()]).toEqual([[["machines"], ["machines"], ["machines"]], [], [["phone"], ["phone"]], []])
  })

  test("scrolled by hand, it says the section whose heading has reached the top of the page, and the last section once the page is at its end", async () => {
    const said: FirstSection[] = []
    const scroll = fakeScroll()
    const TOPS: Readonly<Record<string, number>> = { signins: 0, secrets: 400, gardens: 800, machines: 1600, phone: 2400, look: 2800 }
    scroll.boxOf = (element) => ({ x: 0, y: TOPS[element.getAttribute("data-settings-section") ?? ""] ?? 0, width: 0, height: 0 })
    scroll.foot = 2600
    await act(async () =>
      renderOnTheMac(
        <ScrollContext.Provider value={scroll}><TimersContext.Provider value={manualClock(0)}>
          <SettingsPageOn title="Settings" first="signins" onShown={(shown) => said.push(shown)} call={atHome([SOUND], ALWAYS).client.call} here="local" home={HOME} gardens={GARDENS} appearance={await keptAppearance(fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false))} heard={null} secrets={PLAIN} machines={[{ value: "local", label: "the machine you sit at" }]} daemons={new Map()} roles={ROLES} mapRoles={ROLES} now={0} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={null} overlay={null} reviewers={null} />
        </TimersContext.Provider></ScrollContext.Provider>,
      ),
    )
    const scrolledTo = (top: number): Promise<void> =>
      act(async () => {
        scroll.top = top
        fireEvent.scroll(document.querySelector("[data-settings]") as HTMLElement)
      })
    await scrolledTo(1500)
    await scrolledTo(1580)
    await scrolledTo(1590)
    await scrolledTo(100)
    await scrolledTo(2600)
    expect(said).toEqual(["gardens", "machines", "signins", "look"])
  })

  test("Gardens holds Home's settings, its programs, models and when a rested Tendy's program stops among them, then the garden it opened for with its own", async () => {
    const home = atHome([SOUND, RELEASE, PROGRAMS_DECLARED], ALWAYS)
    await openGarden(home.client, "builder 1")
    const ids = (garden: TendyId): readonly string[] => [...document.querySelectorAll(`[data-settings-section="gardens"] [data-garden-settings="${garden}"] [data-setting]`)].map((one) => one.getAttribute("data-setting") ?? "")
    await waitFor(() => expect(ids(HOME)).toContain("agents.sound"))
    await waitFor(() => expect(ids(BUILDER)).toContain("programs"))
    expect(home.gardenLists()).toEqual([BUILDER])
    expect([ids(HOME), ids(BUILDER)]).toEqual([
      ["models.release", "programs", "agents.sound"],
      ["models.release", "programs", "agents.sound"],
    ])
  })

  test("Gardens shows Home and the garden it opened for, read once, and draws no menu of gardens", async () => {
    const home = atHome([SOUND], ALWAYS)
    await openGarden(home.client, "fixer 2")
    const gardens = section("Gardens")
    expect([shownGardens(), home.gardenLists(), within(gardens).queryByRole("button", { name: "Garden" }), gardens.querySelector('[aria-haspopup="menu"]'), within(gardens).getByRole("heading", { name: "fixer 2" }).tagName]).toEqual([[HOME, INNER], [INNER], null, null, "H3"])
  })

  test("nothing on the page says internal, and no caption says who it is for", async () => {
    await page(atHome([], ALWAYS).client)
    expect(document.body.textContent).not.toMatch(/internal|For the whole app/)
  })

  test("nothing is said twice: no group heading repeats its section, no row says the same words twice, and no row at its default marks where it comes from", async () => {
    await shownOn("signins", atHome([SOUND, RELEASE, PROGRAMS_DECLARED, REPOSITORY, DECISIONS], ALWAYS).client, STILL_PORT)
    await waitFor(() => expect(row("agents.sound")).not.toBeNull())
    const leaves = (row: Element): readonly string[] => [...row.querySelectorAll("*")].filter((one) => one.children.length === 0 && (one.textContent ?? "").trim() !== "").map((one) => one.textContent!.trim())
    const twice: string[] = []
    for (const shown of document.querySelectorAll<HTMLElement>("[data-settings-section]")) {
      const name = shown.querySelector("h2")?.textContent ?? ""
      const headings = [...shown.querySelectorAll("h3")].map((one) => one.textContent ?? "")
      const rows = [...shown.querySelectorAll("[data-settings-card] > div > *")]
      twice.push(...headings.filter((heading) => heading === name).map((heading) => `${name}: heading ${heading}`))
      twice.push(...rows.flatMap((row) => leaves(row).filter((words, at, all) => all.indexOf(words) !== at).map((words) => `${name}: ${words}`)))
    }
    expect([twice, row("agents.sound").querySelector("[data-source-mark]")]).toEqual([[], null])
  })
})

describe("the Phone section", () => {
  test("before this machine is known and with nothing linked, it says when the phone appears", async () => {
    await act(async () =>
      renderOnTheMac(
        <ScrollContext.Provider value={fakeScroll()}><TimersContext.Provider value={manualClock(0)}>
          <SettingsPageOn title="Settings" first="signins" onShown={() => {}} call={atHome([], ALWAYS).client.call} here={null} home={HOME} gardens={GARDENS} appearance={await keptAppearance(fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false))} heard={null} secrets={PLAIN} machines={[]} daemons={new Map()} roles={ROLES} mapRoles={ROLES} now={0} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={null} overlay={null} reviewers={null} />
        </TimersContext.Provider></ScrollContext.Provider>,
      ),
    )
    expect([...section("Phone").children].slice(1).map((one) => one.textContent)).toEqual(["The phone appears when this machine answers."])
  })
})

describe("appearance", () => {
  test("Light, Dark and System, with the kept choice checked, and a choice paints and is kept", async () => {
    const { view, edge } = await page(atHome([], ALWAYS).client)
    const group = view.getByRole("radiogroup", { name: "Theme" })
    expect(within(group).getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["Light", "Dark", "System"])
    expect(view.getByRole("radio", { name: "System" }).getAttribute("aria-checked")).toBe("true")
    await press(view.getByRole("radio", { name: "Dark" }))
    expect(view.getByRole("radio", { name: "Dark" }).getAttribute("aria-checked")).toBe("true")
    expect(edge.painted().at(-1)).toBe("dark")
    expect(edge.stored()).toBe("dark")
  })
})

describe("Home's settings, as they are declared", () => {
  test("one row per setting, grouped under the words of who declares it, never an id, each saying chosen or default", async () => {
    const { client } = atHome([SAFETY, REPOSITORY, SOUND, PACE], ALWAYS)
    const { view } = await openHome(client)
    const groups = [...document.querySelectorAll("[data-setting-group]")].map((group) => [group.getAttribute("aria-label"), [...group.querySelectorAll("[data-setting]")].map((one) => one.getAttribute("data-setting"))])
    expect(groups).toEqual([
      ["Tend", ["gate.safety"]],
      ["Builder", ["builder.mirror"]],
      ["Agents", ["agents.sound", "agents.pace"]],
    ])
    expect([...document.querySelectorAll(`[data-garden-settings="${HOME}"] h3`)].map((one) => one.textContent)).toEqual(["Home", "Builder", "Agents"])
    expect([...section("Gardens").querySelectorAll("h3")].map((one) => one.textContent)).toEqual(["Home", "Builder", "Agents", "Safety's reviewers"])
    expect(within(row("gate.safety")).getByText("Safety")).toBeDefined()
    expect(mark("gate.safety")).toBe("")
  })

  test("a select shows the words it declares for each option, never the value it keeps", async () => {
    await openHome(atHome([SAFETY], ALWAYS).client)
    const choices = within(row("gate.safety")).getAllByRole("radio").map((radio) => radio.textContent)
    expect(choices).toEqual(["Reviews each call", "Lets every call through"])
  })

  test("the list is read once when the page opens, and nothing polls", async () => {
    const home = atHome([SOUND], ALWAYS)
    await openHome(home.client)
    await act(async () => {})
    expect(home.lists()).toBe(1)
  })

  test("a list the daemon refuses says why", async () => {
    const client = fakeClient({ live: [], reachable: true, stream: [], script: { "settings.list": () => failed(401, "unauthorized", "the app's credential is not this daemon's") } })
    await page(client)
    await waitFor(() => expect(within(section("Gardens")).getByRole("alert").textContent).toBe("the app's credential is not this daemon's"))
  })
})

describe("Safety that reviews each call where no reviewer is chosen", () => {
  const LADDERS_DECLARED: Declared = { id: "models.ladders", heading: "Tend", label: "Fallbacks", control: { kind: "fallbacks", list: { kind: "list", titledBy: "name", shows: [], starts: {}, fields: [] } }, default: [] }
  const OFFER = { id: "fern-large", name: "Fern Large", efforts: [], defaultEffort: null, preferred: false, route: null, price: null, context: null, output: null, reasoning: null, images: null }
  const ENTRIES = [{ name: "pi", kind: "pi", shown: "Pi", on: true, models: { listed: { models: [OFFER], at: "2026-11-11T11:00:00.000Z" }, failed: null }, accounts: [] }]
  const NONE_STARTS = "Safety is off for Home because no reviewer is chosen, so every call runs unchecked."
  const servedWhen = (served: () => boolean) => (asked: unknown): Frame => answered({ entries: ENTRIES, ladders: (asked as { readonly kind: string }).kind === "start" && served() ? ["safety-reviewer"] : [] })
  const asked = (shown: Daemon) => shown.client.calls.filter((call) => call.name === "tendies.picks" && (call.input as { readonly kind: string }).kind === "start").map((call) => call.input)

  test("says beside the choice that Safety is off and every call runs unchecked, with the picker of what the reviewer runs on", async () => {
    const shown = daemon([SAFETY, LADDERS_DECLARED], ALWAYS, ALWAYS, servedWhen(() => false), NOT_SERVED)
    await openHome(shown.client)
    expect((await within(row("gate.safety")).findByText(NONE_STARTS)).tagName).toBe("P")
    expect(within(row("gate.safety")).getByRole("button", { name: "Choose what the reviewer runs on" }).querySelector("svg")).not.toBeNull()
    expect(asked(shown)[0]).toEqual({ kind: "start", parent: HOME, role: "safety-reviewer", machine: "local" })
  })

  test("a pick writes the reviewer's map to Home's Fallbacks, and once a reviewer can start the words leave", async () => {
    let served = false
    const shown = daemon(
      [SAFETY, LADDERS_DECLARED],
      (choice) => {
        if (choice.id === "models.ladders") served = true
        return null
      },
      ALWAYS,
      servedWhen(() => served),
      NOT_SERVED,
    )
    await openHome(shown.client)
    await press(await within(row("gate.safety")).findByRole("button", { name: "Choose what the reviewer runs on" }))
    const picker = await within(document.body).findByRole("dialog", { name: "What the reviewer runs on" })
    await press(within(picker).getByRole("option", { name: /^Pi/ }))
    await press(within(picker).getByRole("option", { name: "Fern Large" }))
    await waitFor(() => expect(within(row("gate.safety")).queryByText(NONE_STARTS)).toBeNull())
    expect(shown.writes()).toEqual([{ tendy: HOME, id: SettingId.spelled("models.ladders"), path: [], value: ["accounts", "models"].map((kind) => expect.objectContaining({ kind, name: "safety-reviewer", applies: { kind: "roles", roles: ["safety-reviewer"] } })) }])
  })

  test("says nothing more where a reviewer can start, or where Safety lets every call through", async () => {
    await openHome(daemon([SAFETY, LADDERS_DECLARED], ALWAYS, ALWAYS, servedWhen(() => true), NOT_SERVED).client)
    await act(async () => {})
    expect(within(row("gate.safety")).queryByText(NONE_STARTS)).toBeNull()
    cleanup()
    const letting = daemon([{ ...SAFETY, default: "yolo" }, LADDERS_DECLARED], ALWAYS, ALWAYS, servedWhen(() => false), NOT_SERVED)
    await openHome(letting.client)
    await act(async () => {})
    expect([within(row("gate.safety")).queryByText(NONE_STARTS), within(row("gate.safety")).queryByRole("button", { name: "Choose what the reviewer runs on" })]).toEqual([null, null])
  })
})

describe("Safety, said for each machine in reach", () => {
  const MACHINES = [{ value: "local", label: "the machine you sit at" }, { value: "devbox", label: "devbox" }, { value: "oakbank", label: "oakbank" }, { value: "birchwood", label: "birchwood" }, { value: "elmwood", label: "elmwood" }]
  const UNFIT = "No card of the Accounts map everyday can run the reviewer: rowan-code cannot run a Tendy whose role holds none of its program's own tools."
  const STARTS: Readonly<Record<string, Frame>> = {
    local: answered({ kind: "runs", map: "everyday", program: "pi" }),
    devbox: answered({ kind: "none", map: "everyday" }),
    oakbank: failed(503, "unreachable", "oakbank is not linked right now"),
    birchwood: answered({ kind: "refused", map: "everyday", why: UNFIT }),
    elmwood: failed(400, "invalid", "The garden asked about is not one elmwood keeps, so it cannot say what the reviewer starts on for it."),
  }
  const shown = () => daemon([SAFETY], ALWAYS, ALWAYS, (asked) => answered({ entries: [], ladders: (asked as { readonly kind: string }).kind === "start" ? ["everyday"] : [] }), (asked) => STARTS[asked.machine]!)
  const lines = (): readonly string[] => [...row("gate.safety").querySelectorAll("[data-reviewer-on]")].map((one) => one.textContent ?? "")
  const SAID = [
    "On the machine you sit at the reviewer runs on pi.",
    "Safety is off on devbox because no account of everyday runs there, so every call there runs unchecked. Add an account that runs on devbox to everyday under Fallbacks.",
    "What the reviewer runs on oakbank is not known: oakbank cannot be heard.",
    `The reviewer cannot start on birchwood. ${UNFIT}`,
    "elmwood refused to say what the reviewer runs on there: The garden asked about is not one elmwood keeps, so it cannot say what the reviewer starts on for it.",
  ]

  test("one line for each machine: what the reviewer runs on there, that Safety is off there and what to do, that the machine cannot be heard, why the reviewer cannot start there, or a refusal in its own words", async () => {
    const daemon = shown()
    await openGardenOn(daemon.client, "Home", MACHINES)
    await waitFor(() => expect(lines()).toEqual(SAID))
    expect([...row("gate.safety").querySelectorAll("[data-reviewer-on]")].map((one) => one.tagName)).toEqual(["P", "P", "P", "P", "P"])
  })

  test("a garden says the same for each machine, read for that garden", async () => {
    const daemon = shown()
    await openGardenOn(daemon.client, "builder 1", MACHINES)
    await waitFor(() => expect(lines()).toEqual(SAID))
  })

  test("says nothing per machine where Safety lets every call through", async () => {
    const made = daemon([{ ...SAFETY, default: "yolo" }], ALWAYS, ALWAYS, NO_PICKS, NOT_SERVED)
    await openGardenOn(made.client, "Home", MACHINES)
    await act(async () => {})
    expect(lines()).toEqual([])
  })
})

describe("writing, per control", () => {
  test("a select of four options or fewer is a Segmented of the words it declares; choosing writes its value to Home and the list is read again", async () => {
    const home = atHome([SAFETY], ALWAYS)
    await openHome(home.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "Lets every call through" }))
    await waitFor(() => expect(mark("gate.safety")).toBe("set here"))
    expect(home.writes()).toEqual([{ tendy: HOME, id: SettingId.spelled("gate.safety"), path: [], value: "yolo" }])
    expect(home.lists()).toBe(2)
  })

  test("a select of more than four options is a menu, named by the words of the option kept", async () => {
    const home = atHome([PACE], ALWAYS)
    await openHome(home.client)
    expect(within(row("agents.pace")).queryByRole("radiogroup")).toBeNull()
    expect(within(row("agents.pace")).getByRole("button", { name: "Pace" }).textContent).toBe("Steady")
  })

  test("Release shows the words it declares: Never by default, and choosing After 15 minutes idle writes 15", async () => {
    const home = atHome([RELEASE], ALWAYS)
    await openHome(home.client)
    const trigger = within(row("models.release")).getByRole("button", { name: "Stop a rested Tendy's program" })
    const shown = trigger.textContent
    openMenu(trigger)
    const items = await waitFor(() => {
      const found = [...document.querySelectorAll("[role=menuitemradio], [role=menuitem]")]
      expect(found.length).toBe(5)
      return found
    })
    const offered = items.map((item) => item.textContent)
    await press(items[2] as HTMLElement)
    await waitFor(() => expect(mark("models.release")).toBe("set here"))
    expect([shown, offered, home.writes()]).toEqual(["Never", ["Never", "After 5 minutes idle", "After 15 minutes idle", "After 30 minutes idle", "After 60 minutes idle"], [{ tendy: HOME, id: SettingId.spelled("models.release"), path: [], value: "15" }]])
  })

  test("a toggle is a switch", async () => {
    const home = atHome([SOUND], ALWAYS)
    await openHome(home.client)
    await press(within(row("agents.sound")).getByRole("switch", { name: "Sound" }))
    await waitFor(() => expect(mark("agents.sound")).toBe("set here"))
    expect(home.writes().map((write) => write.value)).toEqual([false])
    expect(within(row("agents.sound")).getByRole("switch").getAttribute("aria-checked")).toBe("false")
  })

  test("text commits on Enter and on leaving the field, and not while typing", async () => {
    const home = atHome([REPOSITORY], ALWAYS)
    await openHome(home.client)
    const field = within(row(REPOSITORY.id)).getByRole("textbox", { name: REPOSITORY.label })
    fireEvent.change(field, { target: { value: "/srv/shelf.git" } })
    expect(home.writes()).toEqual([])
    await act(async () => void fireEvent.keyDown(field, { key: "Enter" }))
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("set here"))
    fireEvent.change(field, { target: { value: "/srv/other.git" } })
    await act(async () => void fireEvent.blur(field))
    await waitFor(() => expect(home.writes().map((write) => write.value)).toEqual(["/srv/shelf.git", "/srv/other.git"]))
    expect((field as HTMLInputElement).value).toBe("/srv/other.git")
  })

  test("json is many lines saved with Save, and what does not parse is refused before anything is sent", async () => {
    const home = atHome([LAYOUT], ALWAYS)
    await openHome(home.client)
    const area = within(row(LAYOUT.id)).getByRole("textbox", { name: "Layout" })
    fireEvent.change(area, { target: { value: "{ columns: " } })
    await act(async () => void fireEvent.blur(area))
    const leftAlone = home.writes().length
    await press(within(row(LAYOUT.id)).getByRole("button", { name: "Save" }))
    expect(within(row(LAYOUT.id)).getByRole("alert").textContent).toStartWith("This is not JSON, so nothing was sent")
    expect([leftAlone, home.writes()]).toEqual([0, []])
    fireEvent.change(area, { target: { value: '{ "columns": 3 }' } })
    await press(within(row(LAYOUT.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(mark(LAYOUT.id)).toBe("set here"))
    expect(home.writes().map((write) => write.value)).toEqual([{ columns: 3 }])
    expect(within(row(LAYOUT.id)).queryByRole("alert")).toBeNull()
  })

  test("a chosen row offers no way back of its own: choosing the default again writes null and leaves the default shown", async () => {
    const home = atHome([SAFETY], ALWAYS)
    await openHome(home.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "Lets every call through" }))
    await waitFor(() => expect(mark("gate.safety")).toBe("set here"))
    expect(within(row("gate.safety")).queryByRole("button", { name: /^Use / })).toBeNull()
    await press(within(row("gate.safety")).getByRole("radio", { name: "Reviews each call" }))
    await waitFor(() => expect(mark("gate.safety")).toBe(""))
    expect(home.writes().at(-1)!.value).toBeNull()
    expect(within(row("gate.safety")).getByRole("radio", { name: "Reviews each call" }).getAttribute("aria-checked")).toBe("true")
  })

  test("an answer of refused puts its words under the row, and the row shows what the daemon holds", async () => {
    const home = atHome([SAFETY], () => refusedWrite("gate.safety cannot take that value"))
    await openHome(home.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "Lets every call through" }))
    await waitFor(() => expect(within(row("gate.safety")).getByRole("alert").textContent).toBe("gate.safety cannot take that value"))
    expect(mark("gate.safety")).toBe("")
    expect(within(row("gate.safety")).getByRole("radio", { name: "Reviews each call" }).getAttribute("aria-checked")).toBe("true")
  })

  test("a write that waits for a link is not refused: the row says what waits and for which link, and shows what the daemon holds", async () => {
    const home = atHome([SAFETY], () => waiting("call-9", "devbox"))
    await openHome(home.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "Lets every call through" }))
    await waitFor(() => expect(within(row("gate.safety")).getByRole("status").textContent).toBe("A setting for Home waits for the link to devbox."))
    expect(within(row("gate.safety")).queryByRole("alert")).toBeNull()
    expect(mark("gate.safety")).toBe("")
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

const LINKED: Declared = { id: "machines.linked", heading: "Tend", label: "Linked machines", control: { kind: "json" }, default: {} }

type Far = { readonly hosts: Frame; readonly links: readonly MachineLink[]; readonly refuse: (value: Json) => string | null }

const FAR: Far = { hosts: answered({ hosts: ["devbox", "studio"], notes: [] }), links: [], refuse: () => null }

const linkOf = (machine: string, host: string, link: MachineLink["link"], start: MachineLink["start"]): MachineLink => ({ machine, host, link, seen: null, build: null, start, ownHandOff: { kind: "clear" } })

const machineDaemon = (declared: Declared, far: Far, initial: Json | null) => {
  let kept: Json | null = initial
  const listedHere = (): ListedSetting[] => [
    {
      setting: { id: SettingId.spelled(declared.id), path: [], label: declared.label, control: declared.control, value: kept ?? declared.default },
      heading: declared.heading,
      chosen: kept !== null,
      from: kept === null ? { kind: "default" } : { kind: "machine" },
      above: { kind: "default" },
      aboveValue: null,
      default: declared.default,
      items: null,
    },
  ]
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered([]),
      "settings.listHere": () => answered(listedHere()),
      "settings.writeHere": (choice) => {
        const refusal = far.refuse(choice.value)
        if (refusal !== null) return refusedWrite(refusal)
        kept = choice.value
        return answered({ kind: "done", done: { written: choice.id } })
      },
      "machines.hosts": () => far.hosts,
      "machines.links": () => answered(far.links),
    },
  })
  return {
    client,
    writes: () => client.calls.filter((call) => call.name === "settings.writeHere" || call.name === "settings.write").map((call) => [call.name, call.input]),
    asked: (name: string) => client.calls.filter((call) => call.name === name).length,
  }
}

describe("this machine's settings", () => {
  test("its section lists what is this machine's own, and a choice is written to this machine alone, its row carrying no mark", async () => {
    const shown = machineDaemon(SOUND, FAR, null)
    const { view } = await openHome(shown.client)
    expect(mark(SOUND.id)).toBe("")
    await press(view.getByRole("switch", { name: SOUND.label }))
    await waitFor(() => expect(shown.writes()).toEqual([["settings.writeHere", { id: SOUND.id, path: [], value: false }]]))
    await waitFor(() => expect(view.getByRole("switch", { name: SOUND.label }).getAttribute("aria-checked")).toBe("false"))
    expect(mark(SOUND.id)).toBe("")
  })
})

describe("each linked machine's daemon line", () => {
  test("this computer's build is read once for the whole page, and every linked machine's line says it runs another", async () => {
    const onBuild = (machine: string): MachineLink => ({ ...linkOf(machine, machine, { kind: "connected" }, { kind: "steady" }), build: BuildId.spelled("0.1.18+aaaaaaaaaaaa") })
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "machines.links": () => answered([onBuild("devbox"), onBuild("studio")]),
        "daemon.report": () => answered({ build: BuildId.spelled("0.1.19+bbbbbbbbbbbb"), startedAt: "2026-11-11T11:00:00.000Z", phases: [], groups: [] }),
      },
    })
    const view = await pageOn(client, [{ value: "local", label: "the machine you sit at" }, { value: "devbox", label: "devbox" }, { value: "studio", label: "studio" }])
    await waitFor(() => expect(view.getAllByText("Running Tend 0.1.18, another build than this computer (0.1.19)").length).toBe(2))
    expect(client.calls.filter((call) => call.name === "daemon.report").map((call) => call.input)).toEqual([{ machine: "local" }])
  })
})

describe("Home's row on each linked machine", () => {
  test("a linked machine Home is not on offers Move Home here in its group, and one Home runs on names it, never here", async () => {
    const client = fakeClient({ live: [], reachable: true, stream: [], script: { "settings.list": () => answered([]), "machines.links": () => answered([]) } })
    const facts = (home: DaemonFacts["home"]): DaemonFacts => ({ entry: null, atWork: { continues: [], waits: [], judging: 0 }, home })
    const view = await act(async () =>
      renderOnTheMac(
        <ScrollContext.Provider value={fakeScroll()}><TimersContext.Provider value={manualClock(0)}>
          <SettingsPageOn title="Settings" first="signins" onShown={() => {}} call={client.call} here="local" home={HOME} gardens={GARDENS} appearance={await keptAppearance(fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false))} heard={null} secrets={PLAIN} machines={[{ value: "local", label: "the machine you sit at" }, { value: "devbox", label: "devbox" }, { value: "studio", label: "the machine you sit at" }]} daemons={new Map([["devbox", facts({ kind: "elsewhere", on: "local" })], ["studio", facts({ kind: "here" })]])} roles={ROLES} mapRoles={ROLES} now={0} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={null} overlay={null} reviewers={null} />
        </TimersContext.Provider></ScrollContext.Provider>,
      ),
    )
    const group = (machine: string): HTMLElement => document.querySelector(`[data-machine-group="${machine}"]`) as HTMLElement
    expect([within(group("devbox")).getByText("Home runs on the machine you sit at.").textContent, within(group("devbox")).getByRole("button", { name: "Move Home here" }).textContent, within(group("studio")).getByText("Home runs on studio.").textContent, within(group("studio")).queryByRole("button", { name: "Move Home here" })]).toEqual([
      "Home runs on the machine you sit at.",
      "Move Home here",
      "Home runs on studio.",
      null,
    ])
  })
})

describe("Home's row for this machine", () => {
  test("with Home on a linked machine, Machines offers to move Home here first, and the move names this machine", async () => {
    const client = fakeClient({ live: [], reachable: true, stream: [], script: { "settings.list": () => answered([]), "machines.links": () => answered([]), "tendies.moveHome": () => answered({ kind: "done", done: { moved: "local" } }) } })
    const view = await act(async () =>
      renderOnTheMac(
        <ScrollContext.Provider value={fakeScroll()}><TimersContext.Provider value={manualClock(0)}>
          <SettingsPageOn title="Settings" first="signins" onShown={() => {}} call={client.call} here="local" home={HOME} gardens={GARDENS} appearance={await keptAppearance(fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false))} heard={null} secrets={PLAIN} machines={[{ value: "local", label: "local" }, { value: "devbox", label: "the machine you sit at" }]} daemons={new Map([["local", { entry: null, atWork: { continues: [], waits: [], judging: 0 }, home: { kind: "elsewhere", on: "devbox" } }]])} roles={ROLES} mapRoles={ROLES} now={0} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={null} overlay={null} reviewers={null} />
        </TimersContext.Provider></ScrollContext.Provider>,
      ),
    )
    const row = document.querySelector('[data-move-home="local"]') as HTMLElement
    await press(within(row).getByRole("button", { name: "Move Home here" }))
    const titled = view.queryByRole("alertdialog", { name: "Move Home to the machine you sit at?" }) !== null
    await press(view.getByRole("button", { name: "Move Home" }))
    expect([titled, within(row).getByText("Home runs on devbox.").textContent, client.calls.filter((one) => one.name === "tendies.moveHome").map((one) => one.input)]).toEqual([true, "Home runs on devbox.", [{ machine: "local" }]])
  })
})

describe("the machines this one links to", () => {
  const linkedRow = (machine: string): HTMLElement => document.querySelector(`[data-linked-machine="${machine}"]`) as HTMLElement

  const keptLinked = async (kept: Json, far: Far) => {
    const shown = machineDaemon(LINKED, far, kept)
    const opened = await openHome(shown.client)
    await waitFor(() => expect(document.querySelector("[data-linked-machines]")).not.toBeNull())
    return { ...shown, view: opened.view }
  }

  const addMenu = async (view: Awaited<ReturnType<typeof keptLinked>>["view"]) => {
    await waitFor(() => expect(shown(view)).toBe(true))
    await act(async () => openMenu(view.getByRole("button", { name: "Add a machine" })))
    return view.findByRole("menu", { name: "Add a machine" })
  }

  const shown = (view: Awaited<ReturnType<typeof keptLinked>>["view"]): boolean => view.queryByRole("button", { name: "Add a machine" }) !== null

  test("no JSON is shown: with none kept it says no machine is linked yet, beside Add a machine", async () => {
    const { view } = await keptLinked(null, FAR)
    expect([view.queryByRole("textbox"), view.getByText("No machine is linked yet.").textContent, view.getByRole("button", { name: "Add a machine" }).textContent]).toEqual([null, "No machine is linked yet.", "Add a machine"])
  })

  test("Add a machine is drawn as every other add press is, outlined and quiet", async () => {
    const { view } = await keptLinked(null, FAR)
    expect(view.getByRole("button", { name: "Add a machine" }).className).toBe(pressClass("quiet"))
  })

  test("each machine kept is a row with its name, its ssh host and the state of its link in words, a failed one saying why", async () => {
    const links = [linkOf("devbox", "tend-devbox", { kind: "connected" }, { kind: "steady" }), linkOf("studio", "studio", { kind: "down", since: "2026-11-11T11:00:00.000Z" }, { kind: "failed", why: "the ssh host studio did not answer" })]
    await keptLinked({ devbox: "tend-devbox", studio: "studio" }, { ...FAR, links })
    await waitFor(() => expect(within(linkedRow("devbox")).queryByText("connected")).not.toBeNull())
    expect([...document.querySelectorAll("[data-linked-machine]")].map((one) => one.getAttribute("data-linked-machine"))).toEqual(["devbox", "studio"])
    expect([within(linkedRow("devbox")).getByText("devbox").textContent, within(linkedRow("devbox")).getByText("tend-devbox").textContent]).toEqual(["devbox", "tend-devbox"])
    await waitFor(() => expect(within(linkedRow("studio")).queryByText("Tend did not start on studio: the ssh host studio did not answer")).not.toBeNull())
  })

  test("Add a machine lists the ssh hosts not linked yet, and choosing one links it under the host's own name, with nothing typed", async () => {
    const view = (await keptLinked({ box: "devbox" }, FAR))
    const menu = await addMenu(view.view)
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["studio"])
    await press(within(menu).getByRole("menuitem", { name: "studio" }))
    await waitFor(() => expect(linkedRow("studio")).not.toBeNull())
    expect(view.writes().at(-1)).toEqual(["settings.writeHere", { id: LINKED.id, path: [], value: { box: "devbox", studio: "studio" } }])
    expect(view.view.queryByRole("textbox")).toBeNull()
  })

  test("a host's name field draws the app's one focus ring and nothing takes it off", async () => {
    const view = await keptLinked({ studio: "studio-old", box: "devbox" }, FAR)
    await press(within(await addMenu(view.view)).getByRole("menuitem", { name: "studio" }))
    expect(ringOf(view.view.getByRole("textbox", { name: "Name for studio" }))).toEqual([[], false])
  })

  test("a host whose name names a machine already opens an empty field for a name, saying why; a taken name typed there says so in place and writes nothing; a free one is linked to that host", async () => {
    const view = await keptLinked({ studio: "studio-old", box: "devbox" }, FAR)
    await press(within(await addMenu(view.view)).getByRole("menuitem", { name: "studio" }))
    expect(view.view.getByText("studio already names the machine reached by studio-old: give this one a name of its own").textContent).not.toBe("")
    const field = view.view.getByRole("textbox", { name: "Name for studio" }) as HTMLInputElement
    const writes = view.writes().length
    expect(field.value).toBe("")
    await press(view.view.getByRole("button", { name: "Link studio" }))
    await act(async () => void fireEvent.change(field, { target: { value: "box" } }))
    await press(view.view.getByRole("button", { name: "Link studio" }))
    expect([view.view.getByText("box already names the machine reached by devbox: give this one a name of its own").textContent !== "", view.writes().length]).toEqual([true, writes])
    await act(async () => void fireEvent.change(field, { target: { value: "studio" } }))
    await press(view.view.getByRole("button", { name: "Link studio" }))
    expect(view.writes().length).toBe(writes)
    await act(async () => void fireEvent.change(field, { target: { value: "studio-2" } }))
    await press(view.view.getByRole("button", { name: "Link studio" }))
    await waitFor(() => expect(linkedRow("studio-2")).not.toBeNull())
    expect(view.writes().at(-1)).toEqual(["settings.writeHere", { id: LINKED.id, path: [], value: { studio: "studio-old", box: "devbox", "studio-2": "studio" } }])
    expect(view.view.queryByRole("textbox")).toBeNull()
  })

  test("a refusal from the daemon is said whole on the section, with no field for a name, and nothing is kept", async () => {
    const why = "machines.linked names studio, but this daemon was started with neither --ships nor --far, so it has nothing to put on another machine and links none"
    const view = await keptLinked(null, { ...FAR, refuse: (value) => (JSON.stringify(value).includes('"studio":') ? why : null) })
    await press(within(await addMenu(view.view)).getByRole("menuitem", { name: "studio" }))
    await waitFor(() => expect(view.view.queryByText(why)).not.toBeNull())
    expect([view.view.queryByRole("textbox"), document.querySelector("[data-linked-machine]"), view.view.getByText(why).getAttribute("role")]).toEqual([null, null, "alert"])
  })

  test("a kept value the rows cannot read is said whole above the rows they can read", async () => {
    await keptLinked({ devbox: 3, studio: "studio" }, FAR)
    const words = 'What is kept for the linked machines is not each machine\'s name and the ssh host that reaches it, so Tend follows none of them: {"devbox":3,"studio":"studio"}'
    const section = document.querySelector("[data-linked-machines]") as HTMLElement
    expect([within(section).getByText(words).getAttribute("role"), [...section.querySelectorAll("[data-linked-machine]")].map((one) => one.getAttribute("data-linked-machine")), within(section).queryByText("No machine is linked yet.")]).toEqual(["alert", ["studio"], null])
  })

  test("each state of the ssh hosts is said in the menu: none left to add, ~/.ssh/config not there, a refusal whole", async () => {
    const said = async (kept: Json, hosts: Frame): Promise<readonly (string | null)[]> => {
      const view = await keptLinked(kept, { ...FAR, hosts })
      const menu = await addMenu(view.view)
      const words = [...menu.querySelectorAll("[role=menuitem], p, div > span")].map((one) => one.textContent).filter((one) => one !== "")
      cleanup()
      return words
    }
    expect(await said({ devbox: "devbox", studio: "studio" }, FAR.hosts)).toContain("Every ssh host in ~/.ssh/config is linked.")
    expect(await said(null, answered({ hosts: [], notes: ["~/.ssh/config is not there, so no ssh hosts are offered."] }))).toContain("~/.ssh/config is not there, so no ssh hosts are offered.")
    expect(await said(null, failed(400, "invalid", "the ssh hosts are read on the machine you sit at, and devbox is a machine it links"))).toContain("the ssh hosts are read on the machine you sit at, and devbox is a machine it links")
  })

  test("Remove asks first, saying what stops; Cancel keeps it, and confirming takes it from the page and from the links", async () => {
    const view = await keptLinked({ devbox: "tend-devbox", studio: "studio" }, FAR)
    await press(within(linkedRow("devbox")).getByRole("button", { name: "Remove devbox" }))
    const asked = view.view.getByRole("alertdialog", { name: "Remove devbox?" })
    expect(asked.textContent).toContain("Tend stops linking to devbox through the ssh host tend-devbox.")
    expect(asked.textContent).toContain("Tendies on devbox are no longer reached from here.")
    const writes = view.writes().length
    await press(within(asked).getByRole("button", { name: "Cancel" }))
    expect([view.writes().length, linkedRow("devbox") === null]).toEqual([writes, false])
    await press(within(linkedRow("devbox")).getByRole("button", { name: "Remove devbox" }))
    await press(within(view.view.getByRole("alertdialog", { name: "Remove devbox?" })).getByRole("button", { name: "Remove devbox" }))
    await waitFor(() => expect(linkedRow("devbox")).toBeNull())
    expect(view.writes().at(-1)).toEqual(["settings.writeHere", { id: LINKED.id, path: [], value: { studio: "studio" } }])
  })
})

describe("a garden's settings", () => {
  for (const [garden, machine] of [["Home", "the machine you sit at"], ["builder 1", "the machine you sit at"], ["fixer 2", "devbox"]] as const) {
    test(`a folder picker opened in ${garden} heads its known folders with the machine ${garden} is on, as the strip names it, never with a garden's name`, async () => {
      const shown = atHome([FOLDER], ALWAYS)
      await openGarden(shown.client, garden)
      await press(within(row(FOLDER.id)).getByRole("button", { name: "Browse" }))
      const picker = await waitFor(() => within(document.body).getByRole("dialog", { name: FOLDER.label }))
      await waitFor(() => within(picker).getByRole("option", { name: "/srv/shelf" }))
      expect([...picker.querySelectorAll<HTMLElement>('[aria-hidden="true"]')].map((one) => one.textContent).filter((words) => words?.startsWith("Known on"))).toEqual([`Known on ${machine}`])
    })
  }

  test("its listing is read once as the page opens at it, and never polled", async () => {
    const shown = atHome([REPOSITORY], ALWAYS)
    await openGarden(shown.client, "builder 1")
    await act(async () => {})
    expect(shown.gardenLists()).toEqual([BUILDER])
  })

  const chosenAt = async (client: Client, at: TendyId, id: string, value: Json): Promise<void> => void (await client.call("settings.change", { garden: at, changes: [{ id: SettingId.spelled(id), value, was: null }] }))

  const rowsOf = (garden: TendyId): readonly (readonly [string, string])[] => [...gardenShown(garden)!.querySelectorAll<HTMLElement>("[data-setting]")].map((one) => [one.querySelector("span")?.textContent ?? "", one.querySelector("[data-source-mark] > span")?.textContent ?? ""])

  test("a garden holding Safety itself lists that one row, set here, and a press for the rest, which lists them, each as Home", async () => {
    const shown = atHome([SAFETY, REPOSITORY, SOUND], ALWAYS)
    await chosenAt(shown.client, BUILDER, SAFETY.id, "yolo")
    await shownOn(BUILDER, shown.client, null)
    const more = await waitFor(() => within(gardenShown(BUILDER)!).getByRole("button", { name: MORE_AS_HOME }))
    const own = [rowsOf(BUILDER), more.textContent, more.querySelector("svg") !== null]
    await press(more)
    expect([own, rowsOf(BUILDER), within(gardenShown(BUILDER)!).queryByRole("button", { name: MORE_AS_HOME })]).toEqual([
      [[["Safety", "set here"]], "2 more as Home", true],
      [["Safety", "set here"], [REPOSITORY.label, "as Home"], ["Sound", "as Home"]],
      null,
    ])
  })

  test("in a garden inside a garden that holds a setting, its row reads as that garden", async () => {
    const shown = atHome([SOUND], ALWAYS)
    await chosenAt(shown.client, HOME, SOUND.id, true)
    await chosenAt(shown.client, BUILDER, SOUND.id, false)
    await openGarden(shown.client, "fixer 2")
    expect([mark(SOUND.id), within(row(SOUND.id)).getByRole("switch").getAttribute("aria-checked")]).toEqual(["as builder 1", "false"])
  })

  test("picking Home's value on a garden's own row writes null through settings.change, and the row stays listed, reading as Home", async () => {
    const shown = atHome([SAFETY, SOUND], ALWAYS)
    await chosenAt(shown.client, HOME, SAFETY.id, "yolo")
    await chosenAt(shown.client, BUILDER, SAFETY.id, "reviewing")
    await shownOn(BUILDER, shown.client, null)
    await waitFor(() => expect(rowsOf(BUILDER)).toEqual([["Safety", "set here"]]))
    await press(within(row(SAFETY.id)).getByRole("radio", { name: "Lets every call through" }))
    await waitFor(() => expect(rowsOf(BUILDER)).toEqual([["Safety", "as Home"]]))
    expect([shown.client.calls.filter((call) => call.name === "settings.change").at(-1)?.input, within(row(SAFETY.id)).getByRole("radio", { name: "Lets every call through" }).getAttribute("aria-checked")]).toEqual([{ garden: BUILDER, changes: [{ id: SAFETY.id, value: null, was: "reviewing" }] }, "true"])
  })

  test("each row says where its value comes from: nothing at Home's default, set here, as Home, or as the garden above by its name", async () => {
    const shown = atHome([REPOSITORY, SOUND], ALWAYS)
    await openHome(shown.client)
    expect(mark(REPOSITORY.id)).toBe("")
    await typeInto(REPOSITORY.id, "/srv/home.git")
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("set here"))
    await openGarden(shown.client, "builder 1")
    expect([mark(REPOSITORY.id), fieldOf(REPOSITORY.id).value, mark(SOUND.id)]).toEqual(["as Home", "/srv/home.git", "as Home"])
    await typeInto(REPOSITORY.id, "/srv/builder.git")
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("set here"))
    await openGarden(shown.client, "fixer 2")
    expect([mark(REPOSITORY.id), fieldOf(REPOSITORY.id).value]).toEqual(["as builder 1", "/srv/builder.git"])
  })

  test("choosing in a garden writes to that garden's Tendy and leaves Home's as it was; typing Home's value back clears it, with no Use press anywhere", async () => {
    const shown = atHome([REPOSITORY], ALWAYS)
    await openHome(shown.client)
    await typeInto(REPOSITORY.id, "/srv/home.git")
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("set here"))
    await openGarden(shown.client, "builder 1")
    await typeInto(REPOSITORY.id, "/srv/builder.git")
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("set here"))
    const pressesBack = within(row(REPOSITORY.id)).queryByRole("button", { name: /^Use / })
    await typeInto(REPOSITORY.id, "/srv/home.git")
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("as Home"))
    expect([pressesBack, fieldOf(REPOSITORY.id).value, shown.writes().map((write) => [write.tendy, write.value])]).toEqual([
      null,
      "/srv/home.git",
      [
        [HOME, "/srv/home.git"],
        [BUILDER, "/srv/builder.git"],
        [BUILDER, null],
      ],
    ])
  })

  test("in a garden where nothing above chose it, choosing the default clears the garden's own", async () => {
    const shown = atHome([REPOSITORY], ALWAYS)
    await openGarden(shown.client, "builder 1")
    await typeInto(REPOSITORY.id, "/srv/builder.git")
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("set here"))
    await typeInto(REPOSITORY.id, "")
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("as Home"))
    expect(shown.writes().at(-1)?.value).toBeNull()
  })

  test("a garden on a machine not heard from says so once, at the top of its listing", async () => {
    const unheard = (id: string, label: string): ListedSetting => ({ setting: { id: SettingId.spelled(id), path: [], label, control: { kind: "toggle" }, value: true }, heading: "Agents", chosen: false, from: { kind: "unheard", at: INNER }, above: { kind: "unheard", at: INNER }, aboveValue: true, default: true, items: null })
    const client = fakeClient({ live: [], reachable: true, stream: [], script: { "settings.list": () => answered([]), "tendies.settings": () => answered([unheard("agents.sound", "Sound"), unheard("agents.bell", "Bell")]) } })
    await openGarden(client, "fixer 2")
    const said = within(gardenShown(INNER)!).getAllByRole("status").map((one) => one.textContent)
    expect([said, mark("agents.sound"), mark("agents.bell")]).toEqual([["fixer 2 is on a machine not heard from, so these are the defaults until it answers."], "", ""])
  })
})

const WORDS = "made-up-secret-words-3f9"

const secretField = (): HTMLInputElement => within(row(TOKEN.id)).getByLabelText(`${TOKEN.label} value`) as HTMLInputElement

describe("a secret", () => {
  test("with more than one machine, its row says the machine it is given on, before and after it is given", async () => {
    const shown = daemon([TOKEN], ALWAYS, ALWAYS, NO_PICKS, NOT_SERVED)
    await pageSaying(shown.client, { given: "given on devbox", notGiven: "not given on devbox" })
    await waitFor(() => expect(within(row(TOKEN.id)).getByText("not given on devbox")).toBeDefined())
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Enter" }))
    fireEvent.change(secretField(), { target: { value: WORDS } })
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(within(row(TOKEN.id)).getByText("given on devbox")).toBeDefined())
  })

  test("not given, it says so and offers Enter, which opens a password field with Save and Cancel; Save sends it, closes the field and the row says given", async () => {
    const shown = daemon([TOKEN], ALWAYS, ALWAYS, NO_PICKS, NOT_SERVED)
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
    const shown = daemon([TOKEN], ALWAYS, ALWAYS, NO_PICKS, NOT_SERVED)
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
    const shown = daemon([TOKEN], ALWAYS, ALWAYS, NO_PICKS, NOT_SERVED)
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
    const shown = daemon([TOKEN], ALWAYS, () => refusedWrite("the secret github.token was not kept: the keychain is locked"), NO_PICKS, NOT_SERVED)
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
      live: inner.live,
      terminal: inner.terminal,
      call: (name, input) => (name === "settings.write" ? new Promise<void>((resolve) => held.push(resolve)).then(() => inner.call(name, input)) : inner.call(name, input)),
    },
    open: () => held.splice(0).forEach((resolve) => resolve()),
  }
}

describe("saving (ledger 240 #4)", () => {
  test("two edits in flight both land, each carrying its own value", async () => {
    const home = atHome([SAFETY, REPOSITORY], ALWAYS)
    const gated = gatedWrites(home.client)
    await openHome(gated.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "Lets every call through" }))
    const field = within(row(REPOSITORY.id)).getByRole("textbox")
    fireEvent.change(field, { target: { value: "/srv/shelf.git" } })
    await act(async () => void fireEvent.blur(field))
    await act(async () => gated.open())
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("set here"))
    expect(home.writes().map((write) => [write.id, write.value])).toEqual([
      ["gate.safety", "yolo"],
      [REPOSITORY.id, "/srv/shelf.git"],
    ])
    expect(mark("gate.safety")).toBe("set here")
  })

  test("the page prints the edit while it is in flight, and the list read back takes it over", async () => {
    const home = atHome([SAFETY], ALWAYS)
    const gated = gatedWrites(home.client)
    await openHome(gated.client)
    await press(within(row("gate.safety")).getByRole("radio", { name: "Lets every call through" }))
    expect(within(row("gate.safety")).getByRole("radio", { name: "Lets every call through" }).getAttribute("aria-checked")).toBe("true")
    expect(mark("gate.safety")).toBe("set here")
    await act(async () => gated.open())
    await waitFor(() => expect(home.lists()).toBe(2))
    expect(within(row("gate.safety")).getByRole("radio", { name: "Lets every call through" }).getAttribute("aria-checked")).toBe("true")
  })
})

describe("a list", () => {
  const NOTES: Declared = { id: "agents.notes", heading: "Agents", label: "Notes", control: { kind: "list", titledBy: "says", shows: [], starts: { says: "" }, fields: [{ path: ["says"], label: "Says", control: { kind: "text", trims: false }, when: null }] }, default: [{ says: "Keep it short." }] }
  const RUN = { says: "Run the tests.", grants: { kind: "allow", on: "command", pattern: "bun test*" }, role: null, until: "2099-01-01T00:00:00.000Z" }
  const READ = { says: "Read the docs.", grants: { kind: "allow", on: "read", pattern: "/docs/*" }, role: null, until: "2099-01-01T00:00:00.000Z" }
  const DEPLOY = { says: "Never deploy.", grants: { kind: "refuse", on: "command", pattern: "deploy*" }, role: null, until: "2099-01-01T00:00:00.000Z" }

  const chosenFirst = async (shown: Daemon, tendy: TendyId, id: string, value: Json): Promise<void> => {
    await shown.client.call("settings.write", { tendy, id: SettingId.spelled(id), path: [], value })
  }

  const items = (id: string): readonly HTMLElement[] => within(row(id)).queryAllByRole("listitem")

  const seen = (id: string): readonly (readonly [string, string, boolean])[] =>
    items(id).map((item) => [item.querySelector("[data-record-title]")?.textContent ?? "", item.querySelector("[data-source-mark] > span")?.textContent ?? "", within(item).queryByRole("button", { name: "Remove" }) !== null])

  const sent = (shown: Daemon, before: number): readonly Json[] => shown.writes().slice(before).map((write) => write.value)

  test("with no item it is the label and Add, and no rows", async () => {
    await openHome(atHome([DECISIONS], ALWAYS).client)
    expect(within(row(DECISIONS.id)).getByText(DECISIONS.label)).toBeDefined()
    expect(within(row(DECISIONS.id)).getByRole("button", { name: "Add" })).toBeDefined()
    expect(items(DECISIONS.id)).toEqual([])
  })

  test("the garden's own items are rows titled by the declared field, chosen here, each with Remove, and each opens to edit", async () => {
    const shown = atHome([DECISIONS], ALWAYS)
    await chosenFirst(shown, HOME, DECISIONS.id, [RUN, READ])
    await openHome(shown.client)
    expect(seen(DECISIONS.id)).toEqual([
      ["Run the tests.", "set here", true],
      ["Read the docs.", "set here", true],
    ])
    expect(within(row(DECISIONS.id)).getByRole("button", { name: "Run the tests." })).toBeDefined()
  })

  test("items chosen above say where they come from, and have neither Remove nor an edit", async () => {
    const shown = atHome([DECISIONS], ALWAYS)
    await chosenFirst(shown, HOME, DECISIONS.id, [RUN])
    await openGarden(shown.client, "builder 1")
    expect(seen(DECISIONS.id)).toEqual([["Run the tests.", "as Home", false]])
    expect(within(row(DECISIONS.id)).queryByRole("button", { name: "Run the tests." })).toBeNull()
  })

  test("mixed, the garden's own come first, then each garden above, nearest first, then the default's", async () => {
    const shown = atHome([NOTES], ALWAYS)
    await chosenFirst(shown, HOME, NOTES.id, [{ says: "From Home." }])
    await chosenFirst(shown, BUILDER, NOTES.id, [{ says: "From the builder." }])
    await chosenFirst(shown, INNER, NOTES.id, [{ says: "Mine." }])
    await openGarden(shown.client, "fixer 2")
    expect(seen(NOTES.id)).toEqual([
      ["Mine.", "set here", true],
      ["From the builder.", "as builder 1", false],
      ["From Home.", "as Home", false],
      ["Keep it short.", "as Home", false],
    ])
  })

  test("a row with no such field is titled by its item as compact JSON", async () => {
    const shown = atHome([NOTES], ALWAYS)
    await chosenFirst(shown, HOME, NOTES.id, [{ grants: { kind: "readOnlyGit" } }, 7])
    await openHome(shown.client)
    expect(seen(NOTES.id).map(([title]) => title)).toEqual(['{"grants":{"kind":"readOnlyGit"}}', "7", "Keep it short."])
  })

  test("rules a garden keeps in their older shape are the rows they mean, each with Remove, and two sentences say they replace Home's today and that once saved Home's apply here too; at Home nothing is said", async () => {
    const RULES_FIELDS: readonly ItemField[] = [{ path: ["pattern"], label: "Pattern", control: { kind: "text", trims: false }, when: null }]
    const control: Control = { kind: "list", titledBy: "pattern", shows: [], starts: { pattern: "" }, fields: RULES_FIELDS }
    const older = { bash: { allow: ["ls"], deny: ["rm *"] } }
    const rows = [{ kind: "command", tier: "allow", pattern: "ls" }, { kind: "command", tier: "deny", pattern: "rm *" }]
    const listedAt = (at: TendyId, above: From): ListedSetting[] => [
      {
        setting: { id: SettingId.spelled("safety-rules.rules"), path: [], label: "The rules Safety judges every call by", control, value: older },
        heading: "Safety rules",
        chosen: true,
        from: { kind: "chosen", at },
        above,
        aboveValue: [],
        default: [],
        items: rows.map((value): ListItem => ({ value, from: { kind: "chosen", at } })),
      },
    ]
    const client = fakeClient({ live: [], reachable: true, stream: [], script: { "settings.list": () => answered(listedAt(HOME, { kind: "default" })), "tendies.settings": () => answered(listedAt(BUILDER, { kind: "chosen", at: HOME })) } })
    const REPLACES = "These rules replace the ones from Home today. Once they are saved, the ones from Home apply here too."
    await openGarden(client, "builder 1")
    const onGarden = [seen("safety-rules.rules"), within(row("safety-rules.rules")).queryByText(REPLACES) !== null, row("safety-rules.rules").textContent?.includes("bash") ?? true]
    cleanup()
    await openHome(client)
    expect(onGarden).toEqual([[["ls", "set here", true], ["rm *", "set here", true]], true, false])
    expect([seen("safety-rules.rules").length, within(row("safety-rules.rules")).queryByText(REPLACES)]).toEqual([2, null])
  })

  test("a garden's Safety rules say once that they add to the rules of the place above and cannot loosen them, naming that place, whether it is Home, a garden, or a garden keeping older-shape rules; never at Home, never with nothing chosen above, and never beside the sentence that older rules replace what is above", async () => {
    const control: Control = { kind: "list", titledBy: "pattern", shows: [], starts: { pattern: "" }, fields: [{ path: ["pattern"], label: "Pattern", control: { kind: "text", trims: false }, when: null }] }
    const rows = [{ kind: "command", tier: "allow", pattern: "ls" }]
    const older = { bash: { allow: ["ls"] } }
    const listedAt = (at: TendyId, above: From, value: Json): ListedSetting[] => [
      {
        setting: { id: SettingId.spelled("safety-rules.rules"), path: [], label: "The rules Safety judges every call by", control, value },
        heading: "Safety rules",
        chosen: true,
        from: { kind: "chosen", at },
        above,
        aboveValue: [],
        default: [],
        items: rows.map((one): ListItem => ({ value: one, from: { kind: "chosen", at } })),
      },
    ]
    const adds = (): readonly string[] => within(row("safety-rules.rules")).queryAllByText(/^These rules add to /).map((line) => line.textContent ?? "")
    const said = async (section: string, above: From, values: ReadonlyMap<TendyId, Json>): Promise<readonly [readonly string[], boolean]> => {
      const client = fakeClient({ live: [], reachable: true, stream: [], script: { "settings.list": () => answered(listedAt(HOME, { kind: "default" }, rows)), "tendies.settings": ({ tendy }) => answered(listedAt(tendy, above, values.get(tendy) ?? rows)) } })
      await openGarden(client, section)
      const seenThere = [adds(), row("safety-rules.rules").textContent!.includes("These rules replace")] as const
      cleanup()
      return seenThere
    }
    const atHome = async (): Promise<readonly string[]> => {
      const client = fakeClient({ live: [], reachable: true, stream: [], script: { "settings.list": () => answered(listedAt(HOME, { kind: "default" }, rows)) } })
      await openHome(client)
      return adds()
    }
    const underHome = await said("builder 1", { kind: "chosen", at: HOME }, new Map())
    const underGarden = await said("fixer 2", { kind: "chosen", at: BUILDER }, new Map())
    const underOlder = await said("fixer 2", { kind: "chosen", at: BUILDER }, new Map([[BUILDER, older]]))
    const ownOlder = await said("builder 1", { kind: "chosen", at: HOME }, new Map([[BUILDER, older]]))
    const nothingAbove = await said("builder 1", { kind: "default" }, new Map())
    expect([underHome, underGarden, underOlder, ownOlder, nothingAbove, await atHome()]).toEqual([
      [["These rules add to Home's and cannot loosen them."], false],
      [["These rules add to builder 1's and cannot loosen them."], false],
      [["These rules add to builder 1's and cannot loosen them."], false],
      [[], true],
      [[], false],
      [],
    ])
  })

  test("rules a garden keeps in an older shape that cannot be read are one sentence that says so and a press that removes them, and no JSON", async () => {
    const control: Control = { kind: "list", titledBy: "pattern", shows: [], starts: { pattern: "" }, fields: [{ path: ["pattern"], label: "Pattern", control: { kind: "text", trims: false }, when: null }] }
    const broken = { bash: "shred *" }
    const listed: ListedSetting[] = [
      {
        setting: { id: SettingId.spelled("safety-rules.rules"), path: [], label: "The rules Safety judges every call by", control, value: broken },
        heading: "Safety rules",
        chosen: true,
        from: { kind: "chosen", at: BUILDER },
        above: { kind: "chosen", at: HOME },
        aboveValue: [],
        default: [],
        items: [{ value: broken, from: { kind: "chosen", at: BUILDER } }],
      },
    ]
    const client = fakeClient({ live: [], reachable: true, stream: [], script: { "settings.list": () => answered([]), "tendies.settings": () => answered(listed), "settings.change": () => answered({ kind: "done", done: { changed: ["safety-rules.rules"] } }) } })
    await openGarden(client, "builder 1")
    const shown = [row("safety-rules.rules").textContent?.includes("{") ?? true, within(row("safety-rules.rules")).queryByText("These rules cannot be read, because they were kept in an older shape that holds something other than rules.") !== null, items("safety-rules.rules").length]
    await press(within(row("safety-rules.rules")).getByRole("button", { name: "Remove these rules" }))
    expect([shown, client.calls.filter((call) => call.name === "settings.change").map((call) => call.input)]).toEqual([[false, true, 0], [{ garden: BUILDER, changes: [{ id: "safety-rules.rules", value: null, was: [broken] }] }]])
  })

  test("beside Remove these rules on rules that cannot be read, a sentence says every call is refused until then and whose rules apply once they are gone", async () => {
    const control: Control = { kind: "list", titledBy: "pattern", shows: [], starts: { pattern: "" }, fields: [{ path: ["pattern"], label: "Pattern", control: { kind: "text", trims: false }, when: null }] }
    const broken = { bash: "shred *" }
    const listedUnder = (above: From): ListedSetting[] => [
      {
        setting: { id: SettingId.spelled("safety-rules.rules"), path: [], label: "The rules Safety judges every call by", control, value: broken },
        heading: "Safety rules",
        chosen: true,
        from: { kind: "chosen", at: BUILDER },
        above,
        aboveValue: [],
        default: [],
        items: [{ value: broken, from: { kind: "chosen", at: BUILDER } }],
      },
    ]
    const said = async (above: From): Promise<readonly boolean[]> => {
      const client = fakeClient({ live: [], reachable: true, stream: [], script: { "settings.list": () => answered([]), "tendies.settings": () => answered(listedUnder(above)) } })
      await openGarden(client, "builder 1")
      const shown = [
        within(row("safety-rules.rules")).queryByText("Until they are removed, every call here is refused. Once they are removed, the rules from Home apply here.") !== null,
        within(row("safety-rules.rules")).queryByText("Until they are removed, every call here is refused. Once they are removed, no rules apply here, so Safety asks the reviewer about every call.") !== null,
      ]
      cleanup()
      return shown
    }
    expect([await said({ kind: "chosen", at: HOME }), await said({ kind: "default" })]).toEqual([[true, false], [false, true]])
  })

  const entry = (id: string): HTMLElement => row(id).querySelector("[data-list-entry]") as HTMLElement

  const typed = (id: string, label: string): HTMLInputElement => within(entry(id)).getByRole("textbox", { name: label }) as HTMLInputElement

  const type = (id: string, label: string, value: string): void => void fireEvent.change(typed(id, label), { target: { value } })

  const word = (id: string, label: string): string => within(entry(id)).getByRole("button", { name: label }).textContent ?? ""

  const pick = async (id: string, label: string, option: string): Promise<void> => {
    openMenu(within(entry(id)).getByRole("button", { name: label }))
    const item = await waitFor(() => {
      const found = [...document.querySelectorAll("[role=menuitem]")].find((one) => one.textContent === option)
      expect(found).toBeDefined()
      return found as HTMLElement
    })
    await press(item)
  }

  const until = (id: string): HTMLInputElement => within(entry(id)).getByLabelText("Until") as HTMLInputElement

  const WORDS: Readonly<Record<string, string>> = { allow: "Allow", refuse: "Refuse", command: "Commands", read: "File reads" }

  const fill = async (id: string, decision: typeof RUN): Promise<void> => {
    type(id, "Says", decision.says)
    await press(within(entry(id)).getByRole("radio", { name: WORDS[decision.grants.kind] }))
    await pick(id, "On", WORDS[decision.grants.on]!)
    type(id, "Pattern", decision.grants.pattern)
    fireEvent.change(until(id), { target: { value: decision.until.slice(0, 16) } })
  }

  test("Add draws each field of a new item by its kind, as the item starts, and nothing as JSON: Save sends the garden's own items whole with the new one last, Cancel sends nothing", async () => {
    const shown = atHome([DECISIONS], ALWAYS)
    await chosenFirst(shown, HOME, DECISIONS.id, [RUN])
    await openHome(shown.client)
    const before = shown.writes().length
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Add" }))
    expect(within(row(DECISIONS.id)).getByRole("group", { name: `New item for ${DECISIONS.label}` })).toBeDefined()
    expect([typed(DECISIONS.id, "Says").value, typed(DECISIONS.id, "Pattern").value, word(DECISIONS.id, "On"), word(DECISIONS.id, "Role"), until(DECISIONS.id).value]).toEqual(["", "", "Commands", "Every role", ""])
    expect(within(entry(DECISIONS.id)).getByRole("radio", { name: "Allow" }).getAttribute("aria-checked")).toBe("true")
    expect(entry(DECISIONS.id).querySelector("textarea")).toBeNull()
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Cancel" }))
    expect(entry(DECISIONS.id)).toBeNull()
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Add" }))
    await fill(DECISIONS.id, DEPLOY)
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(seen(DECISIONS.id).map(([title]) => title)).toEqual(["Run the tests.", "Never deploy."]))
    expect(sent(shown, before)).toEqual([[RUN, DEPLOY]])
  })

  test("a decision's role is picked from the roles Tend has, by their names, or left as every role", async () => {
    const shown = atHome([DECISIONS], ALWAYS)
    await openHome(shown.client)
    const before = shown.writes().length
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Add" }))
    await fill(DECISIONS.id, RUN)
    await pick(DECISIONS.id, "Role", "Fixer")
    expect(word(DECISIONS.id, "Role")).toBe("Fixer")
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(sent(shown, before)).toEqual([[{ ...RUN, role: "fixer" }]]))
  })

  test("a field kept as JSON that is not JSON is said under the item, which stays open with what was typed, and nothing is sent; a later good save closes it and clears the words", async () => {
    const SHAPES: Declared = { id: "agents.shapes", heading: "Agents", label: "Shapes", control: { kind: "list", titledBy: "name", shows: [], starts: { name: "", shape: {} }, fields: [{ path: ["name"], label: "Name", control: { kind: "text", trims: false }, when: null }, { path: ["shape"], label: "Shape", control: { kind: "json" }, when: null }] }, default: [] }
    const shown = atHome([SHAPES], ALWAYS)
    await openHome(shown.client)
    const before = shown.writes().length
    await press(within(row(SHAPES.id)).getByRole("button", { name: "Add" }))
    type(SHAPES.id, "Name", "wide")
    fireEvent.change(within(entry(SHAPES.id)).getByRole("textbox", { name: "Shape" }), { target: { value: "{ columns: " } })
    await press(within(row(SHAPES.id)).getByRole("button", { name: "Save" }))
    expect(within(entry(SHAPES.id)).getByRole("alert").textContent).toStartWith("Shape: This is not JSON, so nothing was sent")
    expect(within(row(SHAPES.id)).getAllByRole("alert")).toHaveLength(1)
    expect((within(entry(SHAPES.id)).getByRole("textbox", { name: "Shape" }) as HTMLTextAreaElement).value).toBe("{ columns: ")
    expect(sent(shown, before)).toEqual([])
    fireEvent.change(within(entry(SHAPES.id)).getByRole("textbox", { name: "Shape" }), { target: { value: '{ "columns": 3 }' } })
    await press(within(row(SHAPES.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(seen(SHAPES.id).map(([title]) => title)).toEqual(["wide"]))
    expect([entry(SHAPES.id) === null, within(row(SHAPES.id)).queryByRole("alert") === null]).toEqual([true, true])
    expect(sent(shown, before)).toEqual([[{ name: "wide", shape: { columns: 3 } }]])
  })

  test("on a phone every press and choice of a Safety rule being added, and the presses down the side, are as tall as the foot's presses", async () => {
    const shown = atHome([DECISIONS], ALWAYS)
    await openHome(shown.client)
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Add" }))
    expect(shortOnAPhone(document.querySelector<HTMLElement>("[data-settings]")!)).toEqual([])
  })

  test("a whole new item the daemon refuses is said under the item, which stays open with what was chosen; a later good save closes it and clears the words", async () => {
    const REFUSED = "safety-rules.decisions cannot take that value: \"Run the tests.\" (item 1) is not a decision: refuse needs no pattern"
    const shown = atHome([DECISIONS], (choice) => (JSON.stringify(choice.value).includes('"kind":"refuse"') ? refusedWrite(REFUSED) : null))
    await openHome(shown.client)
    const before = shown.writes().length
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Add" }))
    await fill(DECISIONS.id, { ...RUN, grants: { ...RUN.grants, kind: "refuse" } })
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(within(entry(DECISIONS.id)).getByRole("alert").textContent).toBe(REFUSED))
    expect(within(row(DECISIONS.id)).getAllByRole("alert")).toHaveLength(1)
    expect(within(entry(DECISIONS.id)).getByRole("radio", { name: "Refuse" }).getAttribute("aria-checked")).toBe("true")
    expect(items(DECISIONS.id)).toEqual([])
    await press(within(entry(DECISIONS.id)).getByRole("radio", { name: "Allow" }))
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(seen(DECISIONS.id).map(([title]) => title)).toEqual(["Run the tests."]))
    expect([entry(DECISIONS.id) === null, within(row(DECISIONS.id)).queryByRole("alert") === null]).toEqual([true, true])
    expect(sent(shown, before)).toEqual([[{ ...RUN, grants: { ...RUN.grants, kind: "refuse" } }], [RUN]])
  })

  test("a new decision saved with Until left empty sends nothing, and Until says to choose when it ends in words for its picker, not the daemon's", async () => {
    const shown = atHome([DECISIONS], ALWAYS)
    await openHome(shown.client)
    const before = shown.writes().length
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Add" }))
    type(DECISIONS.id, "Says", RUN.says)
    type(DECISIONS.id, "Pattern", RUN.grants.pattern)
    await act(async () => void fireEvent.keyDown(typed(DECISIONS.id, "Pattern"), { key: "Enter" }))
    const said = [...entry(DECISIONS.id).querySelectorAll("[data-field-said]")].map((one) => [one.closest("[data-field]")!.getAttribute("data-field"), one.textContent])
    expect([sent(shown, before), said, within(row(DECISIONS.id)).queryByRole("alert")]).toEqual([[], [["until", "Choose a date and a time."]], null])
    fireEvent.change(until(DECISIONS.id), { target: { value: RUN.until.slice(0, 16) } })
    expect(entry(DECISIONS.id).querySelectorAll("[data-field-said]")).toHaveLength(0)
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(sent(shown, before)).toEqual([[RUN]]))
  })

  test("an own item that the daemon refuses says why under it and stays open with what was typed", async () => {
    const REFUSED = "safety-rules.decisions cannot take that value: \"Read the docs.\" (item 2) is not a decision: grants.pattern needs a pattern"
    const shown = atHome([DECISIONS], (choice) => (JSON.stringify(choice.value).includes('"pattern":" "') ? refusedWrite(REFUSED) : null))
    await chosenFirst(shown, HOME, DECISIONS.id, [RUN, READ])
    await openHome(shown.client)
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Read the docs." }))
    type(DECISIONS.id, "Pattern", " ")
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(within(entry(DECISIONS.id)).getByRole("alert").textContent).toBe(REFUSED))
    expect(typed(DECISIONS.id, "Pattern").value).toBe(" ")
    expect([items(DECISIONS.id).length, items(DECISIONS.id)[1]!.contains(entry(DECISIONS.id)), within(row(DECISIONS.id)).getAllByRole("alert").length]).toEqual([2, true, 1])
  })

  test("a new item that waits for a link is not refused: the item closes and the list says what waits and for which link", async () => {
    const shown = atHome([DECISIONS], () => waiting("call-9", "devbox"))
    await openHome(shown.client)
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Add" }))
    await fill(DECISIONS.id, RUN)
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(within(row(DECISIONS.id)).getByRole("status").textContent).toBe("A setting for Home waits for the link to devbox."))
    expect([entry(DECISIONS.id) === null, within(row(DECISIONS.id)).queryByRole("alert") === null]).toEqual([true, true])
  })

  test("Remove sends the garden's own items whole without that one, and removing the last clears the garden's own so the row reads as Home; items from above are never sent", async () => {
    const shown = atHome([DECISIONS], ALWAYS)
    await chosenFirst(shown, HOME, DECISIONS.id, [DEPLOY])
    await chosenFirst(shown, BUILDER, DECISIONS.id, [RUN, READ])
    await openGarden(shown.client, "builder 1")
    const before = shown.writes().length
    await press(within(items(DECISIONS.id)[0]!).getByRole("button", { name: "Remove" }))
    await waitFor(() => expect(seen(DECISIONS.id)).toEqual([["Read the docs.", "set here", true], ["Never deploy.", "as Home", false]]))
    await press(within(items(DECISIONS.id)[0]!).getByRole("button", { name: "Remove" }))
    await waitFor(() => expect(seen(DECISIONS.id)).toEqual([["Never deploy.", "as Home", false]]))
    expect([shown.writes().slice(before), mark(DECISIONS.id)]).toEqual([
      [
        { tendy: BUILDER, id: SettingId.spelled(DECISIONS.id), path: [], value: [READ] },
        { tendy: BUILDER, id: SettingId.spelled(DECISIONS.id), path: [], value: null },
      ],
      "as Home",
    ])
  })

  test("an own item opens to its fields as it was kept: Save sends the garden's own items whole with that one changed, Cancel sends nothing", async () => {
    const shown = atHome([DECISIONS], ALWAYS)
    await chosenFirst(shown, HOME, DECISIONS.id, [RUN, READ])
    await openHome(shown.client)
    const before = shown.writes().length
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Read the docs." }))
    expect([typed(DECISIONS.id, "Says").value, word(DECISIONS.id, "On"), typed(DECISIONS.id, "Pattern").value, until(DECISIONS.id).value]).toEqual(["Read the docs.", "File reads", "/docs/*", "2099-01-01T00:00"])
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Cancel" }))
    expect(sent(shown, before)).toEqual([])
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Read the docs." }))
    const changed = { ...READ, says: "Read the docs and the notes." }
    type(DECISIONS.id, "Says", changed.says)
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(seen(DECISIONS.id).map(([title]) => title)).toEqual(["Run the tests.", "Read the docs and the notes."]))
    expect(sent(shown, before)).toEqual([[RUN, changed]])
  })

  const drawn = (id: string): readonly string[] => [...entry(id).querySelectorAll("[data-field]")].map((one) => one.getAttribute("data-field") ?? "")

  test("On and Pattern are drawn only while it allows or refuses: read-only git hides them, and what they held is kept as it was", async () => {
    const shown = atHome([DECISIONS], ALWAYS)
    await chosenFirst(shown, HOME, DECISIONS.id, [RUN])
    await openHome(shown.client)
    const before = shown.writes().length
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Run the tests." }))
    expect(drawn(DECISIONS.id)).toEqual(["says", "grants.kind", "grants.on", "grants.pattern", "role", "until"])
    await press(within(entry(DECISIONS.id)).getByRole("radio", { name: "Read-only git" }))
    expect(drawn(DECISIONS.id)).toEqual(["says", "grants.kind", "role", "until"])
    expect([within(entry(DECISIONS.id)).queryByRole("button", { name: "On" }), within(entry(DECISIONS.id)).queryByRole("textbox", { name: "Pattern" })]).toEqual([null, null])
    await press(within(entry(DECISIONS.id)).getByRole("radio", { name: "Refuse" }))
    expect([word(DECISIONS.id, "On"), typed(DECISIONS.id, "Pattern").value]).toEqual(["Commands", "bun test*"])
    await press(within(entry(DECISIONS.id)).getByRole("radio", { name: "Read-only git" }))
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(sent(shown, before)).toEqual([[{ ...RUN, grants: { ...RUN.grants, kind: "readOnlyGit" } }]]))
  })

  test("a decision kept before its fields were declared, with no place for some of them, opens, is drawn, and is written back as it was where nothing was changed", async () => {
    const GIT = { says: "Read-only git.", grants: { kind: "readOnlyGit" }, role: "builder", until: "2099-01-01T00:00:00.000Z" }
    const shown = atHome([DECISIONS], ALWAYS)
    await chosenFirst(shown, HOME, DECISIONS.id, [GIT])
    await openHome(shown.client)
    const before = shown.writes().length
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Read-only git." }))
    expect([within(entry(DECISIONS.id)).getByRole("radio", { name: "Read-only git" }).getAttribute("aria-checked"), word(DECISIONS.id, "Role")]).toEqual(["true", "Builder"])
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(sent(shown, before)).toEqual([[GIT]]))
  })
})

describe("a linked machine's own section (from CredentialSettings.tsx)", () => {
  const listedOn = (declared: Declared, kept: Json | null, given: boolean): ListedSetting => ({
    setting: { id: SettingId.spelled(declared.id), path: [], label: declared.label, control: declared.control, value: kept ?? declared.default },
    heading: declared.heading,
    chosen: kept !== null || given,
    from: kept !== null || given ? { kind: "machine" } : { kind: "default" },
    above: { kind: "default" },
    aboveValue: null,
    default: declared.default,
    items: null,
  })
  const ACCOUNTS = [{ program: "far-pi", shown: "Pi", adapter: "pi", takes: "tag", underWay: [], signsIn: "none", accounts: [{ kind: "own", spent: null }, { kind: "tag", name: "team", reset: null, spent: null }] }]

  const linked = (devbox: "answers" | "away") => {
    const kept = new Map<string, Json>()
    const away = (name: string): Frame => failed(503, "machine", `the link to devbox is down, so ${name} got no answer`)
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "settings.listHere": () => answered([]),
        "accounts.list": ({ machine }) => (machine === "devbox" && devbox === "away" ? away("accounts.list") : answered(machine === "devbox" ? ACCOUNTS : [])),
        "accounts.add": ({ name }) => answered(devbox === "away" ? { kind: "refused", refusal: { kind: { kind: "machine" }, why: "the link to devbox is down, so accounts.add got no answer" } } : { kind: "done", done: { added: name } }),
        "settings.listOn": () => (devbox === "away" ? away("settings.listOn") : answered([listedOn(REPOSITORY, kept.get(REPOSITORY.id) ?? null, false), listedOn(TOKEN, null, true)])),
        "settings.writeOn": (choice) => {
          kept.set(choice.id, choice.value)
          return answered({ kind: "done", done: { written: choice.id } })
        },
        "mcpProxy.list": () => answered([]),
      },
    })
    return { client, called: (name: string) => client.calls.filter((call) => call.name === name).map((call) => call.input) }
  }

  const clock = manualClock(0)
  const timed = (page: ReactElement) => <ScrollContext.Provider value={fakeScroll()}><TimersContext.Provider value={clock}>{page}</TimersContext.Provider></ScrollContext.Provider>

  const openOn = async (client: Client) => {
    const view = await act(async () =>
      renderOnTheMac(timed(<SettingsPageOn title="Settings" first="signins" onShown={() => {}} call={client.call} here="local" home={HOME} gardens={[]} appearance={await keptAppearance(fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false))} heard={null} secrets={PLAIN} machines={[{ value: "local", label: "the machine you sit at" }, { value: "devbox", label: "devbox" }]} daemons={new Map()} roles={[]} mapRoles={[]} now={0} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={null} overlay={null} reviewers={null} />)),
    )
    return view
  }

  test("Machines holds This machine's own settings under its name, then each linked machine under its name with its own settings after it", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "settings.listHere": () => answered([listedOn(SOUND, null, false), { ...listedOn(SOUND, null, false), heading: "Tend", setting: { ...listedOn(SOUND, null, false).setting, id: SettingId.spelled("agents.loud"), label: "Loud" } }]),
        "settings.listOn": () => answered([listedOn(REPOSITORY, null, false)]),
        "accounts.list": () => answered([]),
        "mcpProxy.list": () => answered([]),
      },
    })
    await openOn(client)
    await waitFor(() => expect(row(REPOSITORY.id)).not.toBeNull())
    expect([...document.querySelectorAll('[data-settings-section="machines"] h3')].map((heading) => heading.textContent)).toEqual(["This machine", "Agents", "devbox", "Builder"])
  })

  test("one list of links answers the page: it is asked once a beat, and a linked machine's daemon row picks its own from it without asking again", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "settings.listHere": () => answered([listedOn(LINKED, { devbox: "devbox" }, false)]),
        "settings.listOn": () => answered([]),
        "accounts.list": () => answered([]),
        "mcpProxy.list": () => answered([]),
        "machines.hosts": () => answered({ hosts: [], notes: [] }),
        "machines.links": () => answered([linkOf("devbox", "devbox", { kind: "connected" }, { kind: "steady" })]),
      },
    })
    const asked = (): number => client.calls.filter((one) => one.name === "machines.links").length
    const view = await openOn(client)
    await waitFor(() => expect(document.querySelector('[data-linked-machine="devbox"]')?.textContent).toContain("connected"))
    await act(async () => clock.advance(LINKS_EVERY_MS))
    await waitFor(() => expect(asked()).toBe(2))
    const daemon = document.querySelector('[data-daemon-row="devbox"]') as HTMLElement
    expect([within(daemon).getAllByRole("button").map((one) => one.textContent), asked()]).toEqual([["Stop", "Restart"], 2])
    await act(async () => clock.advance(LINKS_EVERY_MS))
    await waitFor(() => expect(asked()).toBe(3))
  })

  test("on a linked machine's section, its linked machines are rows with no Remove, nothing is offered to add, and the words say machines are linked from the machine you sit at", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "settings.listHere": () => answered([]),
        "accounts.list": () => answered([]),
        "settings.listOn": () => answered([listedOn(LINKED, { studio: "studio" }, false)]),
        "mcpProxy.list": () => answered([]),
        "machines.hosts": () => answered({ hosts: ["attic"], notes: [] }),
      },
    })
    const view = await openOn(client)
    await waitFor(() => expect(document.querySelector('[data-linked-machine="studio"]')).not.toBeNull())
    const section = document.querySelector("[data-linked-machines]") as HTMLElement
    expect([within(section).queryAllByRole("button").map((one) => one.textContent), within(section).getByText("Machines are linked from the machine you sit at, and devbox is a machine it links.").textContent !== "", client.calls.some((one) => one.name === "machines.hosts")]).toEqual([[], true, false])
    expect(view.queryByRole("button", { name: "Add a machine" })).toBeNull()
  })

  test("Sign-ins shows the accounts of each machine, each asked of its own machine", async () => {
    const shown = linked("answers")
    await openOn(shown.client)
    await waitFor(() => expect(document.querySelector('[data-accounts="devbox"]')).not.toBeNull())
    expect([document.querySelector('[data-accounts="local"]') !== null, shown.called("accounts.list")]).toEqual([true, [{ machine: "local" }, { machine: "devbox" }]])
  })

  test("Home's Tendy's switch and keys are this Mac's own and kept to Keyboard: neither This machine nor a linked machine lists them", async () => {
    const OVERLAY_ON: Declared = { id: "overlay.on", heading: "Tend", label: "Home's Tendy over your other windows", control: { kind: "select", options: [{ value: "off", words: "Off" }, { value: "on", words: "On" }] }, default: "off" }
    const OVERLAY_KEYS: Declared = { id: "overlay.keys", heading: "Tend", label: "The keys that open Home's Tendy", control: { kind: "text", trims: true }, default: "Control+Option+Space" }
    const overlaid = [listedOn(OVERLAY_ON, null, false), listedOn(OVERLAY_KEYS, null, false)]
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "settings.listHere": () => answered([listedOn(SOUND, null, false), ...overlaid]),
        "settings.listOn": () => answered([listedOn(REPOSITORY, null, false), ...overlaid]),
        "accounts.list": () => answered([]),
        "mcpProxy.list": () => answered([]),
      },
    })
    const view = await openOn(client)
    await waitFor(() => expect(row(SOUND.id)).not.toBeNull())
    const listed = (): readonly boolean[] => ["overlay.on", "overlay.keys"].map((id) => document.querySelector(`[data-setting="${id}"]`) !== null)
    await waitFor(() => expect(row(REPOSITORY.id)).not.toBeNull())
    expect(listed()).toEqual([false, false])
  })

  test("a linked machine's section shows that machine's own settings and accounts, read and written across the link; a secret there has no press and says where it is entered", async () => {
    const shown = linked("answers")
    const view = await openOn(shown.client)
    await waitFor(() => expect(row(TOKEN.id)).not.toBeNull())
    expect(within(row(TOKEN.id)).queryByRole("button")).toBeNull()
    expect(within(row(TOKEN.id)).getByText("given on devbox")).toBeDefined()
    expect(within(row(TOKEN.id)).getByText("Entered on devbox itself; only whether each is entered reaches here.")).toBeDefined()
    const text = view.getByRole("textbox", { name: REPOSITORY.label })
    await act(async () => void fireEvent.change(text, { target: { value: "/work/tend" } }))
    await act(async () => void fireEvent.blur(text))
    await waitFor(() => expect(shown.called("settings.writeOn")).toEqual([{ machine: "devbox", id: REPOSITORY.id, path: [], value: "/work/tend" }]))
    expect(mark(REPOSITORY.id)).toBe("")
    await waitFor(() => expect(document.querySelector('[data-account-program="far-pi"]')).not.toBeNull())
    await press(view.getByRole("button", { name: "Add key tag" }))
    const field = view.getByRole("textbox", { name: "New Pi key tag name" })
    fireEvent.change(field, { target: { value: "night" } })
    await act(async () => void fireEvent.keyDown(field, { key: "Enter" }))
    expect([shown.called("settings.listOn")[0], shown.called("accounts.list").slice(0, 2), shown.called("accounts.add")]).toEqual([{ machine: "devbox" }, [{ machine: "local" }, { machine: "devbox" }], [{ machine: "devbox", program: "far-pi", name: "night" }]])
  })

  test("a linked machine's MCP servers are its own rows, asked of that machine once however often the app draws the page again", async () => {
    const MCP_PROXY: Declared = { id: "mcpProxy.servers", heading: "Tend", label: "MCP servers", control: MCP_PROXY_SERVERS_LIST, default: [] }
    const servers = [{ name: "notes", url: "https://notes.example.test/mcp", pinned: [] }]
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "settings.listHere": () => answered([]),
        "accounts.list": () => answered([]),
        "settings.listOn": () => answered([{ ...listedOn(MCP_PROXY, servers, false), items: servers.map((value) => ({ value, from: { kind: "machine" } })) }]),
        "mcpProxy.list": () => answered(servers.map((one) => ({ ...one, signedIn: false }))),
      },
    })
    const view = await openOn(client)
    const asked = () => client.calls.filter((call) => call.name === "mcpProxy.list").map((call) => call.input)
    await waitFor(() => expect(asked()).toEqual([{ machine: "devbox" }]))
    const appearance = await keptAppearance(fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false))
    const again = (now: number) =>
      act(async () => void view.rerender(timed(<SettingsPageOn title="Settings" first="signins" onShown={() => {}} call={client.call} here="local" home={HOME} gardens={[]} appearance={appearance} heard={null} secrets={PLAIN} machines={[{ value: "local", label: "the machine you sit at" }, { value: "devbox", label: "devbox" }]} daemons={new Map()} roles={[]} mapRoles={[]} now={now} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={null} overlay={null} reviewers={null} />)))
    await again(1_000)
    await again(2_000)
    expect(asked()).toEqual([{ machine: "devbox" }])
  })

  test("a linked machine that does not answer shows waiting, with the reason on hover, and that its settings appear when it answers; nothing else is drawn", async () => {
    const view = await openOn(linked("away").client)
    const waiting = await view.findByText("waiting")
    expect([waiting.getAttribute("title"), view.getByText("Its settings appear when it answers.").textContent, section("Machines").querySelector("[data-accounts]"), section("Machines").querySelector("[data-setting]")]).toEqual(["the link to devbox is down, so settings.listOn got no answer", "Its settings appear when it answers.", null, null])
  })
})

describe("the kit", () => {
  test("Appearance offers every part of the kit, and pressing it asks for the kit page", async () => {
    const appearance = await keptAppearance(fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false))
    const asked: string[] = []
    const view = await act(async () =>
      renderOnTheMac(
        <ScrollContext.Provider value={fakeScroll()}><TimersContext.Provider value={manualClock(0)}>
          <SettingsPageOn title="Settings" first="signins" onShown={() => {}} call={atHome([], ALWAYS).client.call} here="local" home={HOME} gardens={GARDENS} appearance={appearance} heard={null} secrets={PLAIN} machines={[{ value: "local", label: "the machine you sit at" }]} daemons={new Map()} roles={ROLES} mapRoles={ROLES} now={0} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => asked.push("kit")} updates={null} overlay={null} reviewers={null} />
        </TimersContext.Provider></ScrollContext.Provider>,
      ),
    )
    await press(view.getByRole("button", { name: "Every part of the kit" }))
    expect(asked).toEqual(["kit"])
  })
})

describe("Home's Safety rules are imported whole from a file the person picks", () => {
  const RULE_FIELDS: readonly ItemField[] = [
    { path: ["kind"], label: "Calls", control: { kind: "text", trims: false }, when: null },
    { path: ["tier"], label: "Then", control: { kind: "text", trims: false }, when: null },
    { path: ["pattern"], label: "Pattern", control: { kind: "text", trims: false }, when: null },
  ]
  const RULES: Declared = { id: "safety-rules.rules", heading: "Safety rules", label: "The rules Safety judges every call by", control: { kind: "list", titledBy: "pattern", shows: [], starts: { kind: "command", tier: "allow", pattern: "" }, fields: RULE_FIELDS }, default: [] }
  const OLD = { bash: { allow: ["ls*", "wc*"], deny: ["drop *"], check: ["hg push*"] }, tend: { read: { allow: ["*"], denyAbsolute: ["~/.ssh/*"] } } }
  const picked = async (name: string, text: string): Promise<void> => {
    const input = row("safety-rules.rules").querySelector('input[type="file"]') as HTMLInputElement
    await act(async () => void fireEvent.change(input, { target: { files: [new File([text], name, { type: "application/json" })] } }))
  }
  const openedWith = async (written: Frame) => {
    const home = atHome([RULES], (choice) => (choice.id === "safety-rules.rules" && !Array.isArray(choice.value) ? written : null))
    await home.client.call("settings.write", { tendy: HOME, id: SettingId.spelled("safety-rules.rules"), path: [], value: [{ kind: "command", tier: "allow", pattern: "git *" }] })
    await openHome(home.client)
    return home
  }
  const opened = () => openedWith(answered({ kind: "done", done: { written: "safety-rules.rules" } }))
  const importPress = () => within(row("safety-rules.rules")).queryByRole("button", { name: "Import rules from a file" })
  const writePress = () => within(row("safety-rules.rules")).queryByRole("button", { name: /^(Import these|Replace Home's)/ })
  const wideShown = (): readonly string[] => [...row("safety-rules.rules").querySelectorAll("[data-wide-allows] li")].map((one) => one.textContent ?? "")
  const wideGroups = (): readonly (readonly [string, readonly string[]])[] =>
    [...row("safety-rules.rules").querySelectorAll("[data-wide-allows] [data-wide-kind]")].map((group) => [group.querySelector("p")?.textContent ?? "", [...group.querySelectorAll("li")].map((one) => one.textContent ?? "")] as const)

  test("a picked file in the old shape shows what it holds and what it replaces, and only a second press writes it at Home", async () => {
    const home = await opened()
    const before = home.writes().length
    await press(within(row("safety-rules.rules")).getByRole("button", { name: "Import rules from a file" }))
    await picked("old-rules.json", JSON.stringify(OLD))
    await waitFor(() => expect(within(row("safety-rules.rules")).getByText("old-rules.json holds 3 rules that allow, 2 that refuse and 1 that asks the reviewer.")).toBeTruthy())
    expect(within(row("safety-rules.rules")).queryByText(/^Importing it replaces/)).toBeNull()
    expect([within(row("safety-rules.rules")).getByText("These allow every call of what they name:").tagName, wideGroups()]).toEqual(["P", [["Commands", ["ls*", "wc*"]], ["File reads", ["*"]]]])
    expect(home.writes().length).toBe(before)
    await press(within(row("safety-rules.rules")).getByRole("button", { name: "Replace Home's 1 rule with these 6" }))
    await waitFor(() => expect(home.writes().at(-1)).toEqual({ tendy: HOME, id: SettingId.spelled("safety-rules.rules"), path: [], value: OLD }))
  })

  test("a file that is not JSON, or not in the old shape, is refused in words that say what was read, and nothing is written", async () => {
    const home = await opened()
    const before = home.writes().length
    await press(within(row("safety-rules.rules")).getByRole("button", { name: "Import rules from a file" }))
    await picked("notes.txt", "ls is fine")
    await waitFor(() => expect(within(row("safety-rules.rules")).getByText(/^notes\.txt is not JSON, so no rules were read:/)).toBeTruthy())
    await picked("other.json", JSON.stringify({ reviewer: {}, models: [] }))
    await waitFor(() => expect(within(row("safety-rules.rules")).getByText("other.json holds reviewer and models, and rules are read from its bash and tend sections.")).toBeTruthy())
    await picked("list.json", JSON.stringify(["ls*"]))
    await waitFor(() => expect(within(row("safety-rules.rules")).getByText("list.json holds a list, and rules are read from its bash and tend sections.")).toBeTruthy())
    expect([writePress(), home.writes().length]).toEqual([null, before])
  })

  test("a file that holds no rule is refused in words, with no write press", async () => {
    const home = await opened()
    const before = home.writes().length
    await picked("empty.json", JSON.stringify({ bash: {} }))
    await waitFor(() => expect(within(row("safety-rules.rules")).getByText("empty.json holds no rules; importing it would remove every rule Home has.")).toBeTruthy())
    expect([writePress(), home.writes().length]).toEqual([null, before])
  })

  test("a file the rules reader refuses is refused at the pick in the reader's words, never counted as 0, with no write press", async () => {
    const home = await opened()
    const before = home.writes().length
    await picked("wrong.json", JSON.stringify({ bash: { allow: "x" } }))
    await waitFor(() => expect(within(row("safety-rules.rules")).getByText("wrong.json cannot be read as rules: bash.allow must be a list of patterns")).toBeTruthy())
    expect([writePress(), home.writes().length]).toEqual([null, before])
  })

  test("the pick is kept until the write answers: a refused write leaves the pick and its press in place, with the refusal", async () => {
    const home = await openedWith(refusedWrite("Home is busy writing other rules"))
    await picked("old-rules.json", JSON.stringify(OLD))
    await press(await waitFor(() => within(row("safety-rules.rules")).getByRole("button", { name: "Replace Home's 1 rule with these 6" })))
    await waitFor(() => expect(within(row("safety-rules.rules")).getByText(/Home is busy writing other rules/)).toBeTruthy())
    expect([writePress()?.textContent, within(row("safety-rules.rules")).queryByText("old-rules.json holds 3 rules that allow, 2 that refuse and 1 that asks the reviewer.") !== null]).toEqual(["Replace Home's 1 rule with these 6", true])
    expect(home.writes().at(-1)).toEqual({ tendy: HOME, id: SettingId.spelled("safety-rules.rules"), path: [], value: OLD })
  })

  test("more than twelve rules that allow every call show twelve and a fold that says only how many more, never repeating the heading", async () => {
    await opened()
    const wide = Array.from({ length: 15 }, (_, n) => `tool${n} *`)
    await picked("wide.json", JSON.stringify({ bash: { allow: wide } }))
    await waitFor(() => expect(wideShown().length).toBe(12))
    expect(within(row("safety-rules.rules")).queryAllByText(/allow every call/).length).toBe(1)
    await press(within(row("safety-rules.rules")).getByRole("button", { name: "Show 3 more" }))
    expect(wideGroups()).toEqual([["Commands", wide]])
  })

  test("an open fold closes again on a press of its own, with a glyph, back to twelve", async () => {
    await opened()
    const wide = Array.from({ length: 15 }, (_, n) => `tool${n} *`)
    await picked("wide.json", JSON.stringify({ bash: { allow: wide } }))
    await press(await waitFor(() => within(row("safety-rules.rules")).getByRole("button", { name: "Show 3 more" })))
    const fewer = within(row("safety-rules.rules")).getByRole("button", { name: "Show fewer" })
    expect(fewer.querySelector("svg")).not.toBeNull()
    await press(fewer)
    expect([wideShown().length, within(row("safety-rules.rules")).queryByRole("button", { name: "Show 3 more" }) !== null]).toEqual([12, true])
  })

  test("the fold never hides a rule that allows the most: every bare * shows first, then one rule of each kind, then the file's order", async () => {
    await opened()
    const wide = Array.from({ length: 20 }, (_, n) => `tool${n} *`)
    await picked("wide.json", JSON.stringify({ bash: { allow: wide }, tend: { mcp: { allow: ["mcp__shelf__*"] }, web: { allow: ["*"] }, other: { allow: ["pr-tools *"] }, tend: { allow: ["board.*"] } } }))
    await waitFor(() => expect(wideShown().length).toBe(12))
    expect(wideGroups()).toEqual([
      ["Commands", wide.slice(0, 8)],
      ["Tools of connected servers", ["mcp__shelf__*"]],
      ["Web requests", ["*"]],
      ["A program's own tools", ["pr-tools *"]],
      ["Tend's tools", ["board.*"]],
    ])
  })

  test("more bare * rules than the fold holds are all shown before it", async () => {
    await opened()
    const kinds = ["edit", "read", "web", "mcp", "other", "tend"] as const
    const bare = Object.fromEntries(kinds.map((kind) => [kind, { allow: ["*", "*"] }]))
    await picked("bare.json", JSON.stringify({ bash: { allow: ["*", ...Array.from({ length: 5 }, (_, n) => `tool${n} *`)] }, tend: bare }))
    await waitFor(() => expect(wideShown().filter((one) => one === "*").length).toBe(13))
  })

  test("a rule of every kind that allows every call of what it names is listed under a line naming its kind, and a narrower rule is not", async () => {
    await opened()
    const every = {
      bash: { allow: ["git *", "git status"] },
      tend: { other: { allow: ["pr-tools *"] }, mcp: { allow: ["mcp__shelf__*"] }, tend: { allow: ["board.*"] }, read: { allow: ["*", "~/shelf/*"] }, edit: { allow: ["*"] }, web: { allow: ["*"] } },
    }
    await picked("every.json", JSON.stringify(every))
    await waitFor(() => expect(wideShown().length).toBeGreaterThan(0))
    expect(wideGroups()).toEqual([
      ["Commands", ["git *"]],
      ["File edits", ["*"]],
      ["File reads", ["*"]],
      ["Tools of connected servers", ["mcp__shelf__*"]],
      ["Web requests", ["*"]],
      ["A program's own tools", ["pr-tools *"]],
      ["Tend's tools", ["board.*"]],
    ])
  })

  test("the import press is on Home's Safety rules only: a garden's row does not offer it", async () => {
    const home = await opened()
    expect(importPress()).not.toBeNull()
    cleanup()
    await openGarden(home.client, "builder 1")
    await waitFor(() => expect(row("safety-rules.rules")).not.toBeNull())
    expect(importPress()).toBeNull()
  })
})

import "../test-support/dom"
import { WINDOW_REACH, type GardenReach } from "./kit/offered"
import { CARDS } from "./descriptions/canvas-holds"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, failed, fakeClient, waiting, type Scene, type Script } from "../../../packages/client/src/fake"
import { lines } from "../../../packages/kit/src/part"
import { databasesOn, GARDEN_TEMPLATE, HOME_TEMPLATE, LEAD_TEMPLATE, SAFETY_ON } from "../../../toolkits/board/index"
import { addRegion, AskId, GIVE_CALL, shippedBoard, ToolkitId, HOLDS_NOTHING, lockedBoard, NO_EDITS, PageId, ProgramName, RegionId, RoleId, TendyId, type ArchivedLine, type NewHome, type Row, type SignInOpen, type SignInStarted, type TranscriptRow, type WaitingCall } from "../../../packages/protocol/src/index"
import type { Data, Tendy } from "../../../packages/view/src/index"
import { archivedFixture, CATALOGUE, deletionsFixture, FIXTURE_NOW, fixture, planted, fixtureBodies, fromDevboxFixture, linkDownFixture } from "../../../packages/view/src/fake"
import { manualClock, seqIds } from "../../../packages/world/src/fake"
import type { Every } from "./conversation/transcript"
import type { Outside } from "./transcript/markdown"
import { GardenApp, HOME_OPENING, NOW_EVERY_MS } from "./garden-app"
import { LINKS_EVERY_MS } from "./first-page"
import { openingOf, type Opening, type OpenTab } from "./shell/tabs"
import type { Platform } from "./shell/keys"
import { HOME, opened, split, workspaceOf, workspaceText } from "./shell/layout"
import { TOAST_MS } from "./kit/refusal"
import { FOCUS_RING } from "./kit/primitives"
import { frame, openMenu } from "../test-support/dom"
import { RESTING_APPEARANCE } from "../test-support/appearance"
import { FOUR_KINDS, markBeside, markOf } from "../test-support/program-marks"
import { DESK_SCREENS, MAC } from "../test-support/screens"
import { bubbleOpened } from "../test-support/page"
import { answersBodies } from "../test-support/pages"
import { fakeScroll } from "../test-support/scroll"
import { pickingNothing } from "../test-support/files"
import { revealInBrowser } from "./files/downloads"
import { NO_ALERTS, type Alerts, type AskNote } from "./asks/alerts"
import { paletteHistoryOf, withRun, type PaletteRunRecord } from "../../../packages/view/src/palette-history"
import { startingBoard } from "../../../packages/protocol/test-support/garden-boards"
import { fakeVisibility } from "../test-support/visibility"
import { HOME_RUNS } from "../test-support/home-runs"
import { memoryNotes } from "../test-support/starts"
import { bubblesFolded } from "../test-support/descriptions/ports"
import { fakeStored } from "./stored/fake"
import type { Builds, UpdateSnapshot, UpdatesPort } from "./updates/updates"
import { BUILDS_EVERY_MS } from "./updates/update-settings"

afterEach(cleanup)

const body = () => within(document.body)

const outSeen = async () => {
  const out = await waitFor(() => document.querySelector<HTMLElement>("[data-new-home]") ?? Promise.reject(new Error("no out screen")))
  return { out: out.dataset.homeOut, newHome: out.dataset.newHome, rows: [...out.querySelectorAll<HTMLElement>("[data-out-row]")].map((row) => [row.dataset.outRow, row.dataset.stage]) }
}

const JUNIPER = TendyId.spelled("t-juniper")
const MOSS = TendyId.spelled("t-moss")
const DUSK_OTTER = TendyId.spelled("t-dusk-otter")
const SPROUT = TendyId.spelled("t-sprout")
const REED = TendyId.spelled("t-reed")
const WREN = TendyId.spelled("t-tidal-wren")

type Ticks = { readonly every: Every; readonly tick: (ms: number) => void }

const manualEvery = (): Ticks => {
  const acts = new Set<{ readonly ms: number; readonly act: () => void }>()
  return {
    every: (ms, act) => {
      const entry = { ms, act }
      acts.add(entry)
      return () => acts.delete(entry)
    },
    tick: (ms) => [...acts].filter((entry) => entry.ms === ms).forEach((entry) => entry.act()),
  }
}

const sprout: Tendy = {
  id: SPROUT,
  name: "sprout",
  role: RoleId.spelled("builder"),
  parent: MOSS,
  machine: "local",
  helping: null,
  state: { kind: "idle" },
  proposedName: null,
  line: "",
  standing: { kind: "none" },
  startedAt: "2026-11-11T11:30:00.000Z",
  activeAt: "2026-11-11T11:30:00.000Z",
  board: startingBoard("garden"),
  troubles: [],
  components: [],
  holds: HOLDS_NOTHING,
  readings: [],
}

const HOME_PROPOSAL = "p-home-1"

const homeProposing = (): Data => {
  const data = fixture()
  const proposal = { id: HOME_PROPOSAL, edit: { kind: "remove", region: "databases" }, by: { kind: "person" }, at: "2026-11-11T11:10:00.000Z" } as const
  return { ...data, tendies: data.tendies.map((tendy) => (tendy.id === JUNIPER ? { ...tendy, board: { ...tendy.board, proposals: [proposal] } } : tendy)) }
}

const NO_TRANSCRIPT: Script = { "tendies.transcript": () => answered({ rows: [], older: null, newer: null }), "boards.page": answersBodies(fixtureBodies()), "tendies.picks": () => answered({ entries: [], ladders: ["agents"] }) }

const OWN_ASKS = lines('root = Stack("stack", [asks])', 'asks = Asks("own")')

const describedAs = (data: Data, tendy: TendyId, text: string): Data => ({ ...data, descriptions: data.descriptions.map((one) => (one.tendy === tendy ? { ...one, text } : one)) })

const NARROW_PANE = 390

const mounted = (scene: Partial<Scene>) => mountedOn(scene, HOME_OPENING, { runs: [] })

const mountedWide = (scene: Partial<Scene>) => {
  const mount = mounted(scene)
  mount.scroll.wide = MAC.width
  return mount
}

const mountedIn = (tendy: TendyId, scene: Partial<Scene>) => mountedOn(scene, openingOf([{ kind: "tendy", tendy }], { kind: "tendy", tendy }), { runs: [] })

const narrowIn = (tendy: TendyId, scene: Partial<Scene>) => {
  const mount = mountedIn(tendy, scene)
  mount.scroll.wide = NARROW_PANE
  act(() => mount.scroll.resize())
  return mount
}

type KeptRuns = { runs: readonly PaletteRunRecord[] }

const paletteKept = (kept: KeptRuns, now: () => number): Script => ({
  "palette.history": () => answered(paletteHistoryOf(kept.runs)),
  "palette.record": (run) => {
    kept.runs = withRun(kept.runs, { ...run, at: now() })
    return answered({ recorded: run.row })
  },
})

const NOWHERE_OUTSIDE: Outside = { open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }) }

const mountedOn = (scene: Partial<Scene>, opening: Opening, kept: KeptRuns) => mountedWith(scene, opening, kept, null, "other", WINDOW_REACH, NOWHERE_OUTSIDE)

const mountedWith = (scene: Partial<Scene>, opening: Opening, kept: KeptRuns, updates: UpdatesPort | null, platform: Platform, reach: GardenReach, outside: Outside) => {
  const clock = manualClock(FIXTURE_NOW)
  const client = fakeClient({ live: [], reachable: true, stream: [fixture()], ...scene, script: { ...paletteKept(kept, clock.now), ...(scene.script ?? NO_TRANSCRIPT) } })
  const ticks = manualEvery()
  const scroll = fakeScroll()
  const stashed = new Map<string, string>()
  const stored = fakeStored()
  const view = render(
    <GardenApp
      stashes={(key) => ({ read: () => stashed.get(key) ?? bubblesFolded(key).read(), write: (text) => void stashed.set(key, text) })}
      stored={stored}
      starts={memoryNotes().notes}
      client={client}
      clock={clock}
      every={ticks.every}
      opening={opening}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      outside={outside}
      leaves={{ random: () => 0, still: () => false }}
      appearance={RESTING_APPEARANCE}
      ids={seqIds()}
      scroll={scroll} visibility={fakeVisibility()}
      files={pickingNothing}
      reveal={revealInBrowser}
      alerts={NO_ALERTS}
      updates={updates} overlay={null}
      screens={DESK_SCREENS}
      reach={reach}
      platform={platform}
    />,
  )
  return { view, client, clock, ticks, scroll, stored }
}

const sideTree = (): HTMLElement => within(body().getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" })
const canvas = (): HTMLElement => document.querySelector('[data-page-part="canvas"]') as HTMLElement
const askIn = (id: string): HTMLElement => document.querySelector(`[data-conversation-asks] [data-ask="${id}"]`) as HTMLElement
const talkedTo = async (id: TendyId) => {
  fireEvent.click(await waitFor(() => body().getByRole("button", { name: `Say something to ${nameOf(id)} (S)` })))
}
const cardSaid = (id: TendyId): readonly string[] => (body().queryByRole("heading", { name: nameOf(id), level: 3 })?.closest("article")?.querySelector(":scope > p:last-of-type")?.textContent ?? "").split(" · ")
const ageOn = (id: TendyId): string => cardSaid(id).find((one) => /^\d+[smhdw]$/.test(one))!
const heardOn = (id: TendyId): string | null => cardSaid(id).find((one) => one.startsWith("last heard")) ?? null
const startedWhenActive = (data: Data): Data => ({ ...data, tendies: data.tendies.map((one) => ({ ...one, startedAt: one.activeAt })) })
const selected = (): string => document.querySelector("[data-pane-focused]")?.getAttribute("aria-label") ?? document.querySelector('[role="tab"][aria-selected="true"]')!.textContent!.trim()
const talk = (): HTMLElement => {
  const folded = document.querySelector<HTMLElement>('[data-tendy-press][aria-expanded="false"]')
  if (folded !== null) fireEvent.click(folded)
  return document.querySelector<HTMLElement>("[data-bubble]")!
}
const startPress = (): HTMLElement => within(talk()).getByRole("button", { name: "Start a Tendy (⌘N)" })
const clicked = async (press: HTMLElement) => act(async () => void fireEvent.click(press))
const tendPress = (): HTMLElement => within(talk()).getByRole("button", { name: "Tend: go to what waits on you (T)" })
const nameOf = (id: TendyId): string => fixture().tendies.find((one) => one.id === id)!.name
const gardenLine = (id: TendyId): HTMLElement =>
  (body().getAllByRole("tree", { name: "Gardens" }).reverse().map((tree) => within(tree).queryByRole("treeitem", { name: new RegExp(`^${nameOf(id)}`) })).find((line) => line !== null) ?? null) as HTMLElement
const headed = (words: string): HTMLElement => body().getByRole("heading", { name: words, level: 3 }).closest("section") as HTMLElement
const proposals = (): HTMLElement => document.querySelector("[data-proposals-part]") as HTMLElement
const strip = (): HTMLElement | null => document.querySelector("[data-board-refusal]")
const lostLine = (): HTMLElement | null => document.querySelector("[data-board-lost]")
const waited = (clock: ReturnType<typeof manualClock>, ms: number) => act(async () => clock.advance(ms))
const callsTo = (client: ReturnType<typeof fakeClient>, name: string): readonly unknown[] => client.calls.filter((call) => call.name === name).map((call) => call.input)

const menuOf = async (line: HTMLElement, verb: string) => {
  await act(async () => {
    openMenu(within(line).getByRole("button", { name: "More" }))
    await frame()
  })
  await act(async () => {
    fireEvent.click(body().getByRole("menuitem", { name: verb }))
    await frame()
  })
}

describe("the Settings tab", () => {
  test("holds the settings page, with a section for every Tendy under Home in the order the gardens list draws them, which reads Home's settings and writes them to Home's Tendy", async () => {
    const listed = { setting: { id: "agents.sound", path: [], label: "Sound", value: true, control: { kind: "toggle" } }, heading: "Agents", chosen: false, from: { kind: "default" }, above: { kind: "default" }, default: true, items: null }
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [fixture()],
      script: { ...NO_TRANSCRIPT, "settings.list": () => answered([listed, ...HOME_RUNS]), "settings.change": (asked) => answered({ kind: "done", done: { changed: asked.changes.map((change) => change.id) } }) },
    })
    render(
      <GardenApp
        stashes={bubblesFolded}
        stored={fakeStored()}
        starts={memoryNotes().notes}
        client={client}
        clock={manualClock(FIXTURE_NOW)}
        every={manualEvery().every}
        opening={openingOf([{ kind: "settings" }], { kind: "settings" })}
        viewer={{ timeZone: "UTC", locale: "en-US" }}
        outside={{ open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }) }}
        leaves={{ random: () => 0, still: () => false }}
        appearance={RESTING_APPEARANCE}
        ids={seqIds()}
        scroll={fakeScroll()} visibility={fakeVisibility()}
        files={pickingNothing}
        reveal={revealInBrowser}
        alerts={NO_ALERTS}
        updates={null} overlay={null}
        screens={DESK_SCREENS}
        reach={WINDOW_REACH}
        platform="other"
      />,
    )
    const panel = await body().findByRole("tabpanel", { name: "Settings" })
    expect(within(panel).getByRole("radiogroup", { name: "Theme" })).toBeDefined()
    const tabs = within(within(panel).getByRole("tablist", { name: "Settings" })).getAllByRole("tab").map((tab) => tab.textContent)
    fireEvent.click(within(panel).getByRole("tab", { name: "Home and gardens" }))
    await act(async () => openMenu(panel.querySelector('[data-garden-picker] button[aria-label="Garden"]') as HTMLElement))
    const gardens = await waitFor(() => {
      const found = [...document.querySelectorAll("[role=menuitem]")].map((item) => item.textContent)
      expect(found.length).toBeGreaterThan(1)
      return found
    })
    expect([tabs, gardens]).toEqual([["Appearance", "Keyboard", "Programs and accounts", "Machines", "Phone", "Home and gardens"], ["Home", "Moss", "Linden", "Rowan", "Maple", "Willow", "Thistle", "Fern", "Poppy"]])
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
    fireEvent.click(await within(panel).findByRole("switch", { name: "Sound" }))
    await waitFor(() => expect(callsTo(client, "settings.change")).toEqual([{ garden: JUNIPER, changes: [{ id: "agents.sound", value: false, was: null }] }]))
  })
})

describe("settings opened for the programs", () => {
  test("with no program on, the start's press to the garden's settings opens Home's on Programs and accounts, where the programs are", async () => {
    mounted({ stream: [fixture()] })
    await waitFor(() => gardenLine(MOSS))
    fireEvent.click(startPress())
    const dialog = body().getByRole("dialog", { name: "Start a Tendy in Home" })
    const runs = await within(dialog).findByRole("button", { name: /^Runs on/ })
    await act(async () => fireEvent.click(runs))
    const press = await body().findByRole("button", { name: "Open the garden's settings" })
    await act(async () => fireEvent.click(press))
    expect(document.querySelector('[role="tablist"][aria-label="Settings"] [role="tab"][aria-selected="true"]')?.textContent).toBe("Programs and accounts")
  })
})

describe("settings reopened in the same run", () => {
  test("closed on Machines and opened again from the sidebar, Settings shows Machines", async () => {
    mountedOn({ stream: [fixture()] }, openingOf([{ kind: "settings" }], { kind: "settings" }), { runs: [] })
    const shownTab = (panel: HTMLElement): string | null => within(within(panel).getByRole("tablist", { name: "Settings" })).getAllByRole("tab").find((tab) => tab.getAttribute("aria-selected") === "true")?.textContent ?? null
    const first = await body().findByRole("tabpanel", { name: "Settings" })
    fireEvent.click(within(first).getByRole("tab", { name: "Machines" }))
    await act(async () => fireEvent.click(body().getByRole("button", { name: "Close Settings" })))
    await waitFor(() => expect(body().queryByRole("tabpanel", { name: "Settings" })).toBeNull())
    await act(async () => fireEvent.click(within(document.querySelector<HTMLElement>("[data-shell-side]")!).getByRole("button", { name: /^Settings/ })))
    expect(shownTab(await body().findByRole("tabpanel", { name: "Settings" }))).toBe("Machines")
  })

  test("closed on Willow's settings and opened again from the sidebar, Settings shows Willow's", async () => {
    mountedOn({ stream: [fixture()] }, openingOf([{ kind: "settings" }], { kind: "settings" }), { runs: [] })
    const pickerOf = (panel: HTMLElement): HTMLElement => panel.querySelector<HTMLElement>('[data-garden-picker] button[aria-label="Garden"]')!
    const first = await body().findByRole("tabpanel", { name: "Settings" })
    fireEvent.click(within(first).getByRole("tab", { name: "Home and gardens" }))
    await act(async () => openMenu(pickerOf(first)))
    await act(async () => fireEvent.click(await body().findByRole("menuitem", { name: "Willow" })))
    await act(async () => fireEvent.click(body().getByRole("button", { name: "Close Settings" })))
    await waitFor(() => expect(body().queryByRole("tabpanel", { name: "Settings" })).toBeNull())
    await act(async () => fireEvent.click(within(document.querySelector<HTMLElement>("[data-shell-side]")!).getByRole("button", { name: /^Settings/ })))
    expect(pickerOf(await body().findByRole("tabpanel", { name: "Settings" })).textContent).toBe("Willow")
  })
})

describe("a garden whose automations are off", () => {
  const sectionShown = (panel: HTMLElement): string | null => panel.querySelector('[data-garden-picker] button[aria-label="Garden"]')?.textContent ?? within(within(panel).getByRole("tablist", { name: "Settings" })).getAllByRole("tab").find((tab) => tab.getAttribute("aria-selected") === "true")?.textContent ?? null
  const openSettingsFromBand = async (): Promise<HTMLElement> => {
    fireEvent.click(await waitFor(() => within(body().getByRole("tabpanel")).getByRole("button", { name: "Open settings" })))
    return body().findByRole("tabpanel", { name: "Settings" })
  }

  test("the band's Open settings over its board opens the Settings tab on that garden's section, which reads that garden's settings", async () => {
    const { client } = mountedOn({ stream: [fixture()] }, openingOf([{ kind: "tendy", tendy: MOSS }], { kind: "tendy", tendy: MOSS }), { runs: [] })
    const panel = await openSettingsFromBand()
    expect([selected(), sectionShown(panel)]).toEqual(["Settings", "Moss"])
    await waitFor(() => expect(callsTo(client, "tendies.settings")).toContainEqual({ tendy: MOSS }))
  })

  test("on Home's board it opens Home's section, and a second press after choosing another section opens Home's again", async () => {
    mounted({})
    const panel = await openSettingsFromBand()
    expect(sectionShown(panel)).toBe("Home")
    fireEvent.click(within(panel).getByRole("tab", { name: "Appearance" }))
    fireEvent.click(document.querySelector('[role="tab"][data-tab-id="home"]') as HTMLElement)
    expect(sectionShown(await openSettingsFromBand())).toBe("Home")
  })
})

describe("the Archive tab", () => {
  const CLOVER = TendyId.spelled("t-clover")
  const archived = (): Script => ({ ...NO_TRANSCRIPT, "tendies.archived": () => answered(archivedFixture()) })

  test("a tab whose Tendy left the data offers the archive, whose press opens the Archive tab with the rows tendies.archived answers, read again on each new data frame", async () => {
    const { client } = mounted({ stream: [fixture()], script: archived() })
    fireEvent.click(await waitFor(() => gardenLine(MOSS)))
    expect(selected()).toBe("Moss")
    const before = fixture()
    const left = before.tendies.filter((tendy) => tendy.id !== MOSS && tendy.parent !== MOSS)
    act(() => client.show({ ...before, tendies: left, descriptions: before.descriptions.filter((one) => left.some((tendy) => tendy.id === one.tendy)) }))
    const panel = await body().findByRole("tabpanel")
    expect(panel.textContent).toContain("Moss is no longer here. It may have been archived.")
    expect(callsTo(client, "tendies.archived")).toEqual([{}])

    await act(async () => fireEvent.click(within(panel).getByRole("button", { name: "Open the Archive" })))
    expect(selected()).toBe("Archive")
    const archive = await body().findByRole("tabpanel", { name: "Archive" })
    await waitFor(() => expect([...archive.querySelectorAll("[data-archive-row]")].map((row) => row.getAttribute("data-archive-row"))).toEqual(["t-yarrow", "t-clover", "t-sorrel", "t-bracken"]))
    expect(callsTo(client, "tendies.archived")).toEqual([{}, {}])

    await act(async () => client.show(fixture()))
    expect(callsTo(client, "tendies.archived")).toEqual([{}, {}, {}])
  })

  test("archiving from the sidebar while another garden is in view says so with its Restore, as archiving from its own tab does, and Archive then lists both", async () => {
    const FERN = TendyId.spelled("t-fern")
    const shelf: ArchivedLine[] = []
    const shown = { data: fixture() }
    const ending = (tendy: TendyId): Data => {
      const record = shown.data.tendies.find((one) => one.id === tendy)!
      shelf.unshift({ id: tendy, name: record.name, role: record.role, parent: record.parent, startedAt: record.startedAt, endedAt: "2026-11-11T11:40:00.000Z", endedBy: { kind: "person" }, why: null, kept: true, machine: "local", deletion: null, leaves: { kind: "nothing" } })
      const left = shown.data.tendies.filter((one) => one.id !== tendy && one.parent !== tendy)
      shown.data = { ...shown.data, tendies: left, descriptions: shown.data.descriptions.filter((one) => left.some((each) => each.id === one.tendy)) }
      return shown.data
    }
    const { client } = mountedIn(FERN, { script: { ...NO_TRANSCRIPT, "tendies.end": () => answered({ kind: "done", done: { ended: true } }), "tendies.archived": () => answered(shelf) } })
    await waitFor(() => gardenLine(MOSS))
    expect(selected()).toBe("Fern")

    const answerMoss = client.holds()
    await menuOf(gardenLine(MOSS), "Archive")
    await act(async () => client.show(ending(MOSS)))
    await act(async () => answerMoss())
    await waitFor(() => expect(strip()?.textContent).toContain("Moss is archived."))
    expect(within(strip()!).getByRole("button", { name: "Restore" })).toBeDefined()
    expect(selected()).toBe("Fern")

    const answerFern = client.holds()
    await act(async () => void fireEvent.keyDown(document.body, { key: "e", metaKey: true }))
    await act(async () => client.show(ending(FERN)))
    await act(async () => answerFern())
    await waitFor(() => expect(strip()?.textContent).toContain("Fern is archived."))
    expect(within(strip()!).getByRole("button", { name: "Restore" })).toBeDefined()

    const jump = () => body().getByRole("combobox", { name: "Jump to a garden or a Tendy" })
    await act(async () => void fireEvent.keyDown(document.body, { key: "k", metaKey: true }))
    await act(async () => void fireEvent.change(jump(), { target: { value: "> archive" } }))
    await act(async () => void fireEvent.keyDown(jump(), { key: "Enter" }))
    const archive = await body().findByRole("tabpanel", { name: "Archive" })
    await waitFor(() => expect([...archive.querySelectorAll("[data-archive-row]")].map((row) => row.getAttribute("data-archive-row"))).toEqual(["t-fern", "t-moss"]))
  })

  test("Restore on a row opens the restored Tendy's tab", async () => {
    const client = fakeClient({ live: [], reachable: true, stream: [fixture()], script: { ...archived(), "tendies.restore": () => answered({ kind: "done", done: { restored: CLOVER } }) } })
    render(
      <GardenApp
        stashes={bubblesFolded}
        stored={fakeStored()}
        starts={memoryNotes().notes}
        client={client}
        clock={manualClock(FIXTURE_NOW)}
        every={manualEvery().every}
        opening={openingOf([{ kind: "archive" }], { kind: "archive" })}
        viewer={{ timeZone: "UTC", locale: "en-US" }}
        outside={{ open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }) }}
        leaves={{ random: () => 0, still: () => false }}
        appearance={RESTING_APPEARANCE}
        ids={seqIds()}
        scroll={fakeScroll()} visibility={fakeVisibility()}
        files={pickingNothing}
        reveal={revealInBrowser}
        alerts={NO_ALERTS}
        updates={null} overlay={null}
        screens={DESK_SCREENS}
        reach={WINDOW_REACH}
        platform="other"
      />,
    )
    const row = (await body().findByText("Clover")).closest("[data-archive-row]") as HTMLElement
    await act(async () => fireEvent.click(within(row).getByRole("button", { name: "Restore" })))
    expect(callsTo(client, "tendies.restore")).toEqual([{ tendy: CLOVER }])
    expect(selected()).toBe("Clover")
  })
})

describe("the palette", () => {
  const CLOVER = TendyId.spelled("t-clover")
  const TITLE = "Jump to a garden or a Tendy"
  const jumpBox = () => within(body().getByRole("navigation", { name: "Gardens" })).getByRole("button", { name: /^Jump/ })
  const palette = () => body().queryByRole("dialog", { name: TITLE })
  const field = () => body().getByRole("combobox", { name: TITLE })
  const commandK = (target: Element = document.body) => fireEvent.keyDown(target, { key: "k", metaKey: true })
  const typed = async (words: string) => act(async () => fireEvent.change(field(), { target: { value: words } }))
  const entered = async () => act(async () => fireEvent.keyDown(field(), { key: "Enter" }))
  const archived = (restore: Script["tendies.restore"]): Script => ({ ...NO_TRANSCRIPT, "tendies.archived": () => answered(archivedFixture()), "tendies.restore": restore })
  const labels = () => [...document.querySelectorAll('[role="group"]')].map((group) => [group.getAttribute("aria-label"), [...group.querySelectorAll('[role="option"] > span:nth-child(2)')].map((label) => label.textContent)])

  test("the jump box opens it and a second press closes it, and ⌘K from anywhere on the page does the same", async () => {
    mounted({})
    await waitFor(() => gardenLine(MOSS))
    fireEvent.click(jumpBox())
    expect(palette()).not.toBeNull()
    fireEvent.click(jumpBox())
    expect(palette()).toBeNull()
    await act(async () => commandK(gardenLine(MOSS)))
    expect(palette()).not.toBeNull()
    await act(async () => commandK(field()))
    expect(palette()).toBeNull()
  })

  test("Ctrl+K opens it too; a held key, ⌘⇧K and ⌘⌥K do not", async () => {
    mounted({})
    await waitFor(() => gardenLine(MOSS))
    await act(async () => fireEvent.keyDown(document.body, { key: "K", metaKey: true, shiftKey: true }))
    await act(async () => fireEvent.keyDown(document.body, { key: "k", metaKey: true, altKey: true }))
    await act(async () => fireEvent.keyDown(document.body, { key: "k", metaKey: true, repeat: true }))
    expect(palette()).toBeNull()
    await act(async () => fireEvent.keyDown(document.body, { key: "k", ctrlKey: true }))
    expect(palette()).not.toBeNull()
  })

  test("with nothing typed it lists the three actions, then Home and every Tendy", async () => {
    mounted({})
    await waitFor(() => gardenLine(MOSS))
    await act(async () => commandK())
    expect(labels()).toEqual([
      ["Actions", ["Start a Tendy", "Archive", "Health", "Split right", "Open in its own window"]],
      ["Tendies", ["Home", "Moss", "Linden", "Rowan", "Maple", "Willow", "Fern", "Poppy", "Thistle"]],
    ])
  })

  test("the jump box is ignored while the Start a Tendy dialog is open", async () => {
    mounted({})
    await waitFor(() => gardenLine(MOSS))
    fireEvent.click(startPress())
    expect(body().getByRole("dialog", { name: "Start a Tendy in Home" })).toBeDefined()
    fireEvent.click(jumpBox())
    expect(palette()).toBeNull()
  })

  test("a Tendy's row opens its tab", async () => {
    mounted({})
    await waitFor(() => gardenLine(MOSS))
    await act(async () => commandK())
    await typed("heron")
    await entered()
    expect(palette()).toBeNull()
    expect(selected()).toBe("Rowan")
  })

  test("Start a Tendy opens the dialog for the garden on screen", async () => {
    mounted({})
    fireEvent.click(await waitFor(() => gardenLine(MOSS)))
    await act(async () => commandK())
    await typed("> spawn")
    expect(labels()).toEqual([["Actions", ["Start a Tendy"]]])
    expect(document.querySelector('[role="option"]')!.textContent).toBe("Start a Tendyin Moss")
    await entered()
    expect(palette()).toBeNull()
    expect(body().getByRole("dialog", { name: "Start a Tendy in Moss" })).toBeDefined()
  })

  test("the sidebar's Archive press opens the Archive tab with the rows tendies.archived answers, and stands as the page in view", async () => {
    mounted({ script: { ...NO_TRANSCRIPT, "tendies.archived": () => answered(archivedFixture()) } })
    const foot = await waitFor(() => document.querySelector<HTMLElement>("[data-shell] [data-side-foot]")!)
    await act(async () => fireEvent.click(within(foot).getByRole("button", { name: "Archive" })))
    expect(selected()).toBe("Archive")
    const archive = await body().findByRole("tabpanel", { name: "Archive" })
    await waitFor(() => expect(archive.querySelectorAll("[data-archive-row]").length).toBe(4))
    expect(within(foot).getByRole("button", { name: "Archive" }).getAttribute("aria-current")).toBe("page")
  })

  test("Archive opens the Archive tab", async () => {
    mounted({ script: { ...NO_TRANSCRIPT, "tendies.archived": () => answered(archivedFixture()) } })
    await waitFor(() => gardenLine(MOSS))
    await act(async () => commandK())
    await typed("> archive")
    await entered()
    expect(selected()).toBe("Archive")
    expect(await body().findByRole("tabpanel", { name: "Archive" })).toBeDefined()
  })

  test("an archived Tendy is found by its name, sends one tendies.restore, and opens a tab that reads its name before the data lists it", async () => {
    const { client } = mounted({ script: archived(() => answered({ kind: "done", done: { restored: CLOVER } })) })
    await waitFor(() => gardenLine(MOSS))
    await act(async () => commandK())
    expect(callsTo(client, "tendies.archived")).toEqual([{}])
    await typed("Clover")
    expect(labels()).toEqual([["Archived", ["Clover"]]])
    expect(document.querySelector('[role="option"]')!.textContent).toBe("CloverArchived Builder · restore and open")
    await entered()
    expect(callsTo(client, "tendies.restore")).toEqual([{ tendy: CLOVER }])
    expect(selected()).toBe("Clover")
  })

  test("an archived line whose earlier life was not kept is not offered", async () => {
    mounted({ script: archived(() => answered({ kind: "done", done: {} })) })
    await waitFor(() => gardenLine(MOSS))
    await act(async () => commandK())
    await typed("Bracken")
    expect(body().getByText("No matches")).toBeDefined()
  })

  test("a refused restore shows the daemon's words in the strip and opens nothing", async () => {
    const { client } = mounted({ script: archived(() => answered({ kind: "refused", refusal: { kind: { kind: "gone" }, why: "Moss has ended: restore Moss first" } })) })
    await waitFor(() => gardenLine(MOSS))
    await act(async () => commandK())
    await typed("Clover")
    await entered()
    expect(callsTo(client, "tendies.restore")).toEqual([{ tendy: CLOVER }])
    expect(strip()!.textContent).toContain("Moss has ended: restore Moss first")
    expect(selected()).toBe("Home")
  })

  test("a failed read of the archive lists no archived Tendy and still opens", async () => {
    mounted({ script: { ...NO_TRANSCRIPT, "tendies.archived": () => failed(500, "internal", "the archive did not read") } })
    await waitFor(() => gardenLine(MOSS))
    await act(async () => commandK())
    await typed("Clover")
    expect(palette()).not.toBeNull()
    expect(body().getByText("No matches")).toBeDefined()
    expect(strip()).toBeNull()
  })

  test("a row run before leads as Recent the next time it opens, and still does after the daemon is lost and back", async () => {
    const { client } = mounted({})
    await waitFor(() => gardenLine(MOSS))
    await act(async () => commandK())
    await typed("Fern")
    await entered()
    await act(async () => commandK())
    expect(labels()[0]).toEqual(["Recent", ["Fern"]])
    await act(async () => commandK())
    await act(async () => client.breaks("the daemon ended the data stream"))
    await act(async () => fireEvent.click(await body().findByRole("button", { name: "Try now" })))
    await waitFor(() => expect(lostLine()).toBeNull())
    expect(selected()).toBe("Fern")
    await act(async () => commandK())
    expect(labels()[0]).toEqual(["Recent", ["Fern"]])
  })

  test("a row run is kept by the daemon, so Recent still leads after the page is loaded again", async () => {
    const kept: KeptRuns = { runs: [] }
    const first = mountedOn({}, HOME_OPENING, kept)
    await waitFor(() => gardenLine(MOSS))
    await act(async () => commandK())
    await typed("Fern")
    await entered()
    expect(callsTo(first.client, "palette.record")).toEqual([{ row: "tendy-t-fern", query: "Fern" }])
    await act(async () => first.view.unmount())
    const again = mountedOn({}, HOME_OPENING, kept)
    await waitFor(() => gardenLine(MOSS))
    expect(callsTo(again.client, "palette.history")).toEqual([{}])
    await act(async () => commandK())
    expect(labels()[0]).toEqual(["Recent", ["Fern"]])
    expect(callsTo(again.client, "palette.history")).toEqual([{}, {}])
  })

  test("a history the daemon cannot read says why, and the palette still opens", async () => {
    mounted({ script: { ...NO_TRANSCRIPT, "palette.history": () => failed(400, "invalid", "The ⌘K history kept as palette/runs does not read") } })
    await waitFor(() => gardenLine(MOSS))
    await act(async () => commandK())
    expect(palette()).not.toBeNull()
    expect(await body().findByText("The ⌘K history kept as palette/runs does not read")).toBeDefined()
  })
})

describe("the garden shell on the daemon's data", () => {
  test("opens on Home's board, drawn from the data, with the Tendies the daemon lists, and no shell but the frame", async () => {
    mounted({ stream: [fixture()] })
    expect(await body().findByRole("tabpanel", { name: "Home" })).toBeDefined()
    expect(selected()).toBe("Home")
    expect([...sideTree().querySelectorAll('[role="treeitem"][aria-level="2"]')].map((line) => line.getAttribute("data-garden"))).toEqual([MOSS, TendyId.spelled("t-fern")])
    expect(headed("Databases").textContent).toContain("waiting for room: 8 of 8 are running")
    expect([...document.querySelectorAll("nav, aside")].map((one) => one.getAttribute("aria-label"))).toEqual(["Gardens"])
  })

  test("with Home on devbox and the link to devbox down, every read about Home refused as the daemon refuses it, the window still opens on Home's board", async () => {
    const down = () => failed(503, "machine", "the link to devbox is down, so it got no answer")
    const data = fixture()
    const homeOnDevbox: Data = { ...data, tendies: data.tendies.map((one) => (one.parent === null ? { ...one, machine: "devbox" } : one)), machines: [{ kind: "here", machine: "local", newHome: { kind: "offered" }, unreached: null }, { kind: "connected", machine: "devbox" }] }
    mounted({ stream: [homeOnDevbox], script: { "boards.page": down, "tendies.transcript": down, "settings.list": down, "tendies.picks": down } })
    expect(await body().findByRole("tabpanel", { name: "Home" })).toBeDefined()
    expect(selected()).toBe("Home")
  })

  test("a garden pressed opens its tab and its board, where the conversation region talks to that Tendy", async () => {
    const { client } = mountedWide({ script: { ...NO_TRANSCRIPT, "tendies.say": () => answered({ kind: "done", done: { delivered: true } }) } })
    fireEvent.click(await waitFor(() => gardenLine(MOSS)))
    expect(selected()).toBe("Moss")
    const box = (await within(talk()).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
    expect(within(talk()).getByRole("region", { name: "Conversation with Moss" })).toBeDefined()
    fireEvent.change(box, { target: { value: "put jam on the shelf" } })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(callsTo(client, "tendies.say")).toEqual([{ tendy: MOSS, words: "put jam on the shelf", id: "id-1", goes: "now", files: [] }]))
  })

  test("a Tendy's markdown page is drawn on its canvas when its board is opened", async () => {
    mounted({ stream: [fixture()] })
    fireEvent.click(await waitFor(() => gardenLine(TendyId.spelled("t-dusk-otter"))))
    expect(selected()).toBe("Willow")
    expect(within(canvas()).getByRole("status").textContent).toBe("Loading the page handoff")
    await waitFor(() => expect(canvas().querySelector("[data-drawing-card] header h3")?.textContent).toBe("Rounding handed to review"))
    expect(within(canvas()).getByRole("button", { name: /Copy/ })).toBeDefined()
  })

  test("a draft is kept per Tendy while the page is open: it survives stepping out to Home and back, and nothing is sent", async () => {
    const { client } = mountedWide({})
    fireEvent.click(await waitFor(() => gardenLine(MOSS)))
    fireEvent.change(await within(talk()).findByRole("textbox", { name: "Message" }), { target: { value: "half a thought" } })
    fireEvent.click(within(body().getByRole("navigation", { name: "Where you are" })).getByRole("button", { name: "Home" }))
    await waitFor(() => expect(selected()).toBe("Home"))
    expect(body().queryByRole("complementary", { name: "Talk" })).toBeNull()
    fireEvent.click(await waitFor(() => gardenLine(MOSS)))
    const box = (await within(talk()).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
    expect(box.value).toBe("half a thought")
    expect(callsTo(client, "tendies.say")).toEqual([])
  })

  test("the conversation's paperclip opens the picker, and with nothing picked the strip under the board says nothing", async () => {
    mountedWide({})
    fireEvent.click(await waitFor(() => gardenLine(MOSS)))
    fireEvent.click(await within(talk()).findByRole("button", { name: "Attach a file" }))
    await act(async () => {})
    expect(strip()).toBeNull()
  })

  test("Start a Tendy on Home offers the roles a Tendy may be given, in the order the daemon lists them, starts one under Home's Tendy on its machine with what it is for, and opens it once the daemon lists it", async () => {
    const { client } = mounted({ stream: [fixture()], script: { ...NO_TRANSCRIPT, "tendies.start": () => answered({ kind: "done", done: { started: SPROUT } }) } })
    await waitFor(() => gardenLine(MOSS))
    fireEvent.click(startPress())
    const dialog = body().getByRole("dialog", { name: "Start a Tendy in Home" })
    await act(async () => openMenu(within(dialog).getByRole("button", { name: "Builder" })))
    expect(body().getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Builder", "Fixer", "Gardener", "Plan", "Reviewer"])
    await act(async () => fireEvent.click(body().getByRole("menuitem", { name: "Builder" })))
    await within(dialog).findByRole("button", { name: "Runs on: The garden's fallbacks" })
    fireEvent.input(within(dialog).getByRole("textbox", { name: "What it is for" }), { target: { value: "Add the products test" } })
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })))

    expect(callsTo(client, "tendies.picks")).toContainEqual({ kind: "start", parent: JUNIPER, role: "builder", machine: "local" })
    expect(callsTo(client, "tendies.start")).toEqual([{ role: "builder", parent: JUNIPER, name: null, brief: "Add the products test", machine: "local", route: null, once: null }])
    expect(body().queryByRole("dialog")).toBeNull()
    const before = fixture()
    act(() => client.show(planted(before, [sprout])))
    await waitFor(() => expect(selected()).toBe("sprout"))
  })

  test("a Tendy started from Home opens its garden in a new tab beside Home, and Home stays in its own tab", async () => {
    const { client } = mounted({ stream: [fixture()], script: { ...NO_TRANSCRIPT, "tendies.start": () => answered({ kind: "done", done: { started: SPROUT } }) } })
    await waitFor(() => gardenLine(MOSS))
    fireEvent.click(startPress())
    const dialog = body().getByRole("dialog", { name: "Start a Tendy in Home" })
    await within(dialog).findByRole("button", { name: "Runs on: The garden's fallbacks" })
    fireEvent.input(within(dialog).getByRole("textbox", { name: "What it is for" }), { target: { value: "Add the products test" } })
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })))
    act(() => client.show(planted(fixture(), [sprout])))
    await waitFor(() => expect(selected()).toBe("sprout"))
    expect(body().getAllByRole("tab").map((tab) => [tab.textContent!.trim(), tab.getAttribute("aria-selected")])).toEqual([["Home", "false"], ["sprout", "true"]])
  })

  test.each([
    ["Basil", "Basil"],
    ["", "New Tendy"],
  ])("a Tendy started with the name %p typed shows %p on its new tab before the daemon's data names it, never its id", async (typed, shown) => {
    mounted({ stream: [fixture()], script: { ...NO_TRANSCRIPT, "tendies.start": () => answered({ kind: "done", done: { started: SPROUT } }) } })
    await waitFor(() => gardenLine(MOSS))
    fireEvent.click(startPress())
    const dialog = body().getByRole("dialog", { name: "Start a Tendy in Home" })
    await within(dialog).findByRole("button", { name: "Runs on: The garden's fallbacks" })
    fireEvent.input(within(dialog).getByRole("textbox", { name: "Name" }), { target: { value: typed } })
    fireEvent.input(within(dialog).getByRole("textbox", { name: "What it is for" }), { target: { value: "Add the products test" } })
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })))
    expect(body().getAllByRole("tab").map((tab) => tab.textContent!.trim())).toEqual(["Home", shown])
  })

  test("⌘N opens Start a Tendy from the archive's search field, in Home; in the sheet and in Jump ⌘N and ⌘T are swallowed and open nothing more", async () => {
    mountedOn({ stream: [fixture()] }, openingOf([{ kind: "archive" }], { kind: "archive" }), { runs: [] })
    const search = await body().findByRole("textbox", { name: "Search the archive" })
    search.focus()
    await act(async () => void fireEvent.keyDown(search, { key: "n", metaKey: true }))
    const dialog = await body().findByRole("dialog", { name: "Start a Tendy in Home" })
    const own = within(dialog).getByRole("textbox", { name: "What it is for" })
    own.focus()
    const inSheet = [fireEvent.keyDown(own, { key: "n", metaKey: true }), fireEvent.keyDown(own, { key: "t", metaKey: true })]
    const sheets = body().getAllByRole("dialog").map((one) => one.getAttribute("aria-label"))
    await act(async () => void fireEvent.keyDown(own, { key: "Escape" }))
    await act(async () => void fireEvent.keyDown(search, { key: "k", metaKey: true }))
    const jump = body().getByRole("combobox", { name: "Jump to a garden or a Tendy" })
    const inJump = [fireEvent.keyDown(jump, { key: "n", metaKey: true }), fireEvent.keyDown(jump, { key: "t", metaKey: true })]
    expect([inSheet, sheets, inJump, body().queryByRole("dialog", { name: "Start a Tendy in Home" }), body().getAllByRole("tab").length]).toEqual([[false, false], ["Start a Tendy in Home"], [false, false], null, 2])
  })

  test("on a Mac ⌃N, ⌃T, ⌃B, ⌃K and ⌃W in a field are left to the field and open nothing, and ⌘N still starts a Tendy", async () => {
    mountedWith({ stream: [fixture()] }, openingOf([{ kind: "archive" }], { kind: "archive" }), { runs: [] }, null, "mac", WINDOW_REACH, NOWHERE_OUTSIDE)
    const search = await body().findByRole("textbox", { name: "Search the archive" })
    search.focus()
    const tabs = body().getAllByRole("tab").length
    const given: boolean[] = []
    await act(async () => void ["n", "t", "b", "k", "w"].forEach((key) => given.push(fireEvent.keyDown(search, { key, ctrlKey: true }))))
    const left = [given, body().queryAllByRole("dialog").length, body().queryByRole("combobox", { name: "Jump to a garden or a Tendy" }) !== null, body().queryAllByRole("tab").length, body().queryByRole("navigation", { name: "Gardens" }) !== null]
    await act(async () => void fireEvent.keyDown(search, { key: "n", metaKey: true }))
    expect([left, body().queryByRole("dialog", { name: "Start a Tendy in Home" }) !== null]).toEqual([[[true, true, true, true, true], 0, false, tabs, true], true])
  })

  test("⌘T shows Home in a tab: in a new tab beside the garden in view when no tab holds Home, by bringing its tab into view when one does, and with a notice when Home is already in view", async () => {
    mounted({})
    await waitFor(() => gardenLine(MOSS))
    fireEvent.click(gardenLine(MOSS))
    await waitFor(() => expect(selected()).toBe("Moss"))
    const tabsShown = () => body().getAllByRole("tab").map((tab) => [tab.textContent!.trim(), tab.getAttribute("aria-selected")])
    await act(async () => void fireEvent.keyDown(document.body, { key: "t", metaKey: true }))
    const opened = tabsShown()
    fireEvent.click(body().getByRole("tab", { name: /^Moss/ }))
    await act(async () => void fireEvent.keyDown(document.body, { key: "t", metaKey: true }))
    const broughtBack = tabsShown()
    await act(async () => void fireEvent.keyDown(document.body, { key: "t", metaKey: true }))
    expect([opened, broughtBack, tabsShown(), strip()?.textContent]).toEqual([[["Moss", "false"], ["Home", "true"]], [["Moss", "false"], ["Home", "true"]], [["Moss", "false"], ["Home", "true"]], "Home is already open in this tab."])
  })

  test("Start a Tendy does not offer a role that is not pickable, such as one a toolkit starts by handing it a part, and offers the same kind of role when it is", async () => {
    const data = fixture()
    const handedOnly = { id: RoleId.spelled("loop-worker"), name: "Loop worker", palette: "role-6", offeredFirst: false, pickable: false, worksIn: "folder" } as const
    const free = { id: RoleId.spelled("note-taker"), name: "Note taker", palette: "role-1", offeredFirst: false, pickable: true, worksIn: "folder" } as const
    const listed = [...data.roles, handedOnly, free]
    mounted({ stream: [{ ...data, roles: listed, machineRoles: data.machineRoles.map((one) => (one.machine === "local" ? { ...one, roles: listed } : one)) }] })
    await waitFor(() => gardenLine(MOSS))
    fireEvent.click(startPress())
    const dialog = body().getByRole("dialog", { name: "Start a Tendy in Home" })
    await act(async () => openMenu(within(dialog).getByRole("button", { name: "Builder" })))
    const offered = body().getAllByRole("menuitem").map((item) => item.textContent)
    expect([offered.includes("Loop worker"), offered.includes("Note taker")]).toEqual([false, true])
  })

  test("Start a Tendy offers the roles in the daemon's order, Tend's own first, then your folder's, and starts a role of your folder when it is chosen", async () => {
    const data = fixture()
    const alder = { id: RoleId.spelled("alder-keeper"), name: "Alder keeper", palette: "role-5", offeredFirst: false, pickable: true, worksIn: "folder" } as const
    const listed = [...data.roles, alder]
    const { client } = mounted({ stream: [{ ...data, roles: listed, machineRoles: data.machineRoles.map((one) => (one.machine === "local" ? { ...one, roles: listed } : one)) }], script: { ...NO_TRANSCRIPT, "tendies.start": () => answered({ kind: "done", done: { started: SPROUT } }) } })
    await waitFor(() => gardenLine(MOSS))
    fireEvent.click(startPress())
    const dialog = body().getByRole("dialog", { name: "Start a Tendy in Home" })
    await act(async () => openMenu(within(dialog).getByRole("button", { name: "Builder" })))
    const offered = body().getAllByRole("menuitem").map((item) => item.textContent)
    await act(async () => fireEvent.click(body().getByRole("menuitem", { name: "Alder keeper" })))
    await within(dialog).findByRole("button", { name: "Runs on: The garden's fallbacks" })
    fireEvent.input(within(dialog).getByRole("textbox", { name: "What it is for" }), { target: { value: "Prune the hedges" } })
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })))
    expect([offered, callsTo(client, "tendies.start").map((start) => (start as { readonly role: string }).role)]).toEqual([["Builder", "Fixer", "Gardener", "Plan", "Reviewer", "Alder keeper"], ["alder-keeper"]])
  })

  test("the frame's Start a Tendy starts one in the garden on screen, and a refused start stays in the dialog with the daemon's words", async () => {
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.start": () => failed(404, "unknown", "no procedure tendies.start") } })
    fireEvent.click(await waitFor(() => gardenLine(MOSS)))
    fireEvent.click(startPress())
    const dialog = body().getByRole("dialog", { name: "Start a Tendy in Moss" })
    await within(dialog).findByRole("button", { name: "Runs on: The garden's fallbacks" })
    fireEvent.input(within(dialog).getByRole("textbox", { name: "What it is for" }), { target: { value: "Tidy the README" } })
    await act(async () => fireEvent.keyDown(within(dialog).getByRole("textbox", { name: "What it is for" }), { key: "Enter", metaKey: true }))
    expect(callsTo(client, "tendies.start")).toEqual([{ role: "builder", parent: MOSS, name: null, brief: "Tidy the README", machine: "local", route: null, once: null }])
    expect(within(dialog).getByText("no procedure tendies.start")).toBeDefined()
  })

  test("a Builder spawned where no repository is chosen asks for one; the one given is kept for that garden before the start, a refused write stays in the dialog in the daemon's words with nothing started, and a write that waits for a link says in the informing tone that nothing was started", async () => {
    const spawned = async (write: () => ReturnType<typeof answered>) => {
      const data = fixture()
      const none = { ...data, repositories: data.repositories.map((one) => ({ ...one, repository: "", from: { kind: "default" }, above: { kind: "default" } }) as const) }
      const { client, view } = mounted({ stream: [none], script: { ...NO_TRANSCRIPT, "settings.write": write, "tendies.start": () => answered({ kind: "done", done: { started: SPROUT } }) } })
      await waitFor(() => gardenLine(MOSS))
      fireEvent.click(startPress())
      const dialog = body().getByRole("dialog", { name: "Start a Tendy in Home" })
      await within(dialog).findByRole("button", { name: "Runs on: The garden's fallbacks" })
      fireEvent.input(within(dialog).getByRole("textbox", { name: "What it is for" }), { target: { value: "Add the products test" } })
      const waited = within(dialog).getByRole("button", { name: /^Start/ }).getAttribute("aria-disabled") === "true"
      fireEvent.click(within(dialog).getByRole("button", { name: "Choose a repository" }))
      const picker = body().getByRole("dialog", { name: "The repository Home's Tendies work in" })
      fireEvent.change(within(picker).getByRole("searchbox"), { target: { value: "git@github.com:you/shelf.git" } })
      await act(async () => fireEvent.click(within(picker).getByRole("button", { name: "Choose git@github.com:you/shelf.git" })))
      await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })))
      const shown = { order: client.calls.map((call) => call.name).filter((name) => name === "settings.write" || name === "tendies.start"), writes: callsTo(client, "settings.write"), starts: callsTo(client, "tendies.start").length, open: body().queryByRole("dialog", { name: "Start a Tendy in Home" }) !== null, words: dialog.textContent, told: within(dialog).queryByRole("status")?.textContent ?? null }
      view.unmount()
      return { waited, ...shown }
    }
    const why = '"git@github.com:you/shelf.git" is not a repository git can fetch: name a folder from the root, like /Users/you/code, or the address git fetches it from'
    const kept = await spawned(() => answered({ kind: "done", done: { written: "repository" } }))
    const refused = await spawned(() => answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } }))
    expect([kept.waited, kept.order, kept.writes, kept.open]).toEqual([true, ["settings.write", "tendies.start"], [{ tendy: JUNIPER, id: "repository", path: [], value: "git@github.com:you/shelf.git" }], false])
    expect([refused.starts, refused.open, refused.words?.includes(why)]).toEqual([0, true, true])
    const held = await spawned(() => waiting("c-1", "devbox"))
    expect([held.starts, held.open, held.told]).toEqual([0, true, "The repository waits for the link to devbox, so nothing was started: start it again once devbox is linked."])
  })

  test("a name typed in the spawn dialog goes with the start, and a name the daemon refuses stays in the dialog with its words", async () => {
    const why = "Thistle is taken by Thistle: type a name no other Tendy here goes by."
    const { client } = mounted({ stream: [fixture()], script: { ...NO_TRANSCRIPT, "tendies.start": () => answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } }) } })
    await waitFor(() => gardenLine(MOSS))
    fireEvent.click(startPress())
    const dialog = body().getByRole("dialog", { name: "Start a Tendy in Home" })
    const name = within(dialog).getByRole("textbox", { name: "Name" }) as HTMLInputElement
    fireEvent.input(name, { target: { value: "Thistle" } })
    await within(dialog).findByRole("button", { name: "Runs on: The garden's fallbacks" })
    fireEvent.input(within(dialog).getByRole("textbox", { name: "What it is for" }), { target: { value: "Add the products test" } })
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })))
    expect(callsTo(client, "tendies.start")).toEqual([{ role: "builder", parent: JUNIPER, name: "Thistle", brief: "Add the products test", machine: "local", route: null, once: null }])
    expect([within(dialog).getByText(why) !== null, name.value]).toEqual([true, "Thistle"])
  })

  test("a name a Tendy proposed is a row in Needs you in its own garden whose Keep sends tendies.keepName and whose Drop sends tendies.dropName, and the row leaves once the data holds no proposal", async () => {
    const { client } = mountedIn(REED, { stream: [fixture()], script: { ...NO_TRANSCRIPT, "tendies.keepName": () => answered({ kind: "done", done: { name: "rate limiter" } }), "tendies.dropName": () => answered({ kind: "done", done: { dropped: "rate limiter" } }) } })
    const row = await waitFor(() => proposals().querySelector(`[data-name="name-${REED}"]`) as HTMLElement)
    expect(within(row).getByText("Proposes the name “rate limiter”")).toBeDefined()
    await act(async () => {
      fireEvent.click(within(row).getByRole("button", { name: "Keep" }))
      await frame()
    })
    expect([callsTo(client, "tendies.keepName"), strip()]).toEqual([[{ tendy: REED }], null])
    const before = fixture()
    act(() => client.show({ ...before, tendies: before.tendies.map((tendy) => (tendy.id === REED ? { ...tendy, name: "rate limiter", proposedName: null } : tendy)) }))
    expect(proposals().querySelector(`[data-name="name-${REED}"]`)).toBeNull()
    act(() => client.show(before))
    const again = await waitFor(() => proposals().querySelector(`[data-name="name-${REED}"]`) as HTMLElement)
    await act(async () => {
      fireEvent.click(within(again).getByRole("button", { name: "Drop" }))
      await frame()
    })
    expect(callsTo(client, "tendies.dropName")).toEqual([{ tendy: REED }])
  })

  test("a deletion a Tendy proposed is a row in Needs you in the proposer's garden whose Delete sends tendies.forget and whose Keep sends tendies.dropDeletion, and the row leaves once the data holds no proposal", async () => {
    const clover = TendyId.spelled("t-clover")
    const { client } = mountedIn(MOSS, { stream: [deletionsFixture()], script: { ...NO_TRANSCRIPT, "tendies.forget": () => answered({ kind: "done", done: { forgotten: clover } }), "tendies.dropDeletion": () => answered({ kind: "done", done: { dropped: clover } }) } })
    const row = await waitFor(() => proposals().querySelector(`[data-deletion="deletion-${clover}"]`) as HTMLElement)
    expect([within(row).getByText("Moss proposes deleting Clover for good") !== null, within(row).getByText("Its checkout stays at /worktrees/t-clover: 2 commits are not pushed.") !== null]).toEqual([true, true])
    await act(async () => {
      fireEvent.click(within(row).getByRole("button", { name: "Delete" }))
      await frame()
    })
    expect([callsTo(client, "tendies.forget"), strip()]).toEqual([[{ tendy: clover }], null])
    const before = deletionsFixture()
    act(() => client.show({ ...before, deletions: before.deletions.filter((line) => line.id !== clover) }))
    expect(proposals().querySelector(`[data-deletion="deletion-${clover}"]`)).toBeNull()
    act(() => client.show(before))
    const again = await waitFor(() => proposals().querySelector(`[data-deletion="deletion-${clover}"]`) as HTMLElement)
    await act(async () => {
      fireEvent.click(within(again).getByRole("button", { name: "Keep" }))
      await frame()
    })
    expect(callsTo(client, "tendies.dropDeletion")).toEqual([{ tendy: clover }])
  })

  test("a refused Keep shows the daemon's words in the strip and leaves the row free to press again", async () => {
    const why = "rate limiter is taken by Fern: type a name no other Tendy here goes by."
    const { client } = mountedIn(REED, { stream: [fixture()], script: { ...NO_TRANSCRIPT, "tendies.keepName": () => answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } }) } })
    const row = await waitFor(() => proposals().querySelector(`[data-name="name-${REED}"]`) as HTMLElement)
    await act(async () => {
      fireEvent.click(within(row).getByRole("button", { name: "Keep" }))
      await frame()
    })
    await waitFor(() => expect(strip()!.textContent).toContain(why))
    expect([(within(row).getByRole("button", { name: "Drop" }) as HTMLButtonElement).disabled, callsTo(client, "tendies.keepName")]).toEqual([false, [{ tendy: REED }]])
  })

  test("files a Tendy gave are read from this daemon, offered as Downloads (n) in its row's menu, and Retry's refusal shows in the strip", async () => {
    const record = (id: string, kind: "done" | "failed") => {
      const common = { id, give: `g-${id}`, machine: "devbox", tendy: MOSS, named: "Moss", name: `${id}.csv`, label: null, bytes: 10, at: "2026-11-19T10:00:00.000Z" }
      return kind === "done" ? { ...common, kind, path: `/Users/person/Downloads/Tend/moss/${id}.csv` } : { ...common, kind, cause: "The link to devbox closed." }
    }
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "downloads.list": () => answered([record("a", "done"), record("b", "failed")]), "downloads.retry": () => failed(400, "invalid", "b.csv is still downloading.") } })
    await waitFor(() => gardenLine(MOSS))
    await waitFor(() => expect(callsTo(client, "downloads.list").length).toBeGreaterThan(0))
    await menuOf(gardenLine(MOSS), "Downloads (2)")
    const dialog = body().getByRole("dialog", { name: "Downloads from Moss" })
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Retry" }))
      await frame()
    })
    expect(callsTo(client, "downloads.retry")).toEqual([{ id: "b" }])
    await waitFor(() => expect(strip()?.textContent).toContain("b.csv is still downloading."))
  })

  test("a row's menu acts through the daemon's own calls, and a refusal shows in the strip under the board until it leaves", async () => {
    const { client, clock } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.end": () => answered({ kind: "done", done: { ended: true } }) } })
    await waitFor(() => gardenLine(MOSS))
    await menuOf(gardenLine(MOSS), "Archive")
    expect(callsTo(client, "tendies.end")).toEqual([{ tendy: MOSS, why: "Archived from its row's menu." }])
    await waitFor(() => expect(strip()?.textContent).toContain("Moss is archived."))

    await act(async () => {
      openMenu(within(gardenLine(MOSS)).getByRole("button", { name: "More" }))
      await frame()
    })
    await act(async () => {
      fireEvent.click(body().getByRole("menuitem", { name: /^Role/ }))
      await frame()
    })
    await act(async () => {
      fireEvent.click(body().getByRole("menuitemradio", { name: "Fixer" }))
      await frame()
    })
    expect(callsTo(client, "tendies.takeRole")).toEqual([{ tendy: MOSS, role: "fixer" }])
    await waitFor(() => expect(strip()!.textContent).toContain("no procedure tendies.takeRole"))
    act(() => clock.advance(TOAST_MS))
    expect(strip()).toBeNull()
  })

  test("archiving a garden from this window forgets what was seen in it, so its fact leaves the store", async () => {
    const { stored } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.end": () => answered({ kind: "done", done: { ended: true } }) } })
    await stored.write(`tend.canvas.seen.${MOSS}`, { plan: "2026-11-11T11:18:00.000Z" })
    await waitFor(() => gardenLine(MOSS))
    await menuOf(gardenLine(MOSS), "Archive")
    await waitFor(() => expect(strip()?.textContent).toContain("Moss is archived."))
    expect(await stored.read(`tend.canvas.seen.${MOSS}`)).toEqual({ kind: "read", value: null })
  })

  test("a bubble that covers the whole canvas shows the ask and answers it there, at 1440 as at 380; at reading size the ask is on the canvas only, the bubble names no question and its first line says the Tendy waits", async () => {
    const ask = fixture().asks[0]!
    const answering = { ...NO_TRANSCRIPT, "asks.answer": (input: { readonly ask: string; readonly replies: unknown }) => answered({ ask: input.ask, by: "person", at: "2026-11-11T11:00:00.000Z", replies: input.replies, undoUntil: "2026-11-11T11:00:10.000Z" }) }
    const wide = mountedIn(WREN, { stream: [fixture()], script: answering as Script })
    wide.scroll.wide = 1440
    wide.scroll.tall = 900
    act(() => wide.scroll.resize())
    await talkedTo(WREN)
    const bubble = () => document.querySelector<HTMLElement>("[data-bubble]")!
    const reading = [bubble().querySelector("[data-conversation-asks]"), within(bubble()).getByRole("textbox", { name: "Message" }).getAttribute("placeholder"), bubble().querySelector("[data-state-words]")?.textContent, document.querySelector(`[data-ask="${ask.id}"]`) !== null]
    fireEvent.click(within(bubble()).getByRole("button", { name: "Make it bigger" }))
    fireEvent.click(within(bubble()).getByRole("button", { name: "Make it bigger" }))
    const card = await waitFor(() => bubble().querySelector<HTMLElement>(`[data-conversation-asks] [data-ask="${ask.id}"]`)!)
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "B · Per plan" }))
      await frame()
    })
    const wideAnswered = callsTo(wide.client, "asks.answer").length
    cleanup()
    const narrow = narrowIn(WREN, { stream: [fixture()], script: answering as Script })
    await talkedTo(WREN)
    const phoneCard = await waitFor(() => bubble().querySelector<HTMLElement>(`[data-conversation-asks] [data-ask="${ask.id}"]`)!)
    await act(async () => {
      fireEvent.click(within(phoneCard).getByRole("button", { name: "B · Per plan" }))
      await frame()
    })
    expect([reading, wideAnswered, callsTo(narrow.client, "asks.answer").length]).toEqual([[null, "Answer, or steer…", "Needs you · 10m", true], 1, 1])
  })

  test("an open ask is a card in its Tendy's conversation, whose lettered option answers it through asks.answer, and which leaves with the next frame", async () => {
    const ask = fixture().asks[0]!
    const { client } = narrowIn(WREN, { stream: [fixture()], script: { ...NO_TRANSCRIPT, "asks.answer": (input) => answered({ ask: input.ask, by: "person", at: "2026-11-11T11:00:00.000Z", replies: input.replies, undoUntil: "2026-11-11T11:00:10.000Z" }) },
    })
    await talkedTo(WREN)
    const card = await waitFor(() => askIn(ask.id) as HTMLElement)
    expect(within(card).getByText("Linden")).toBeDefined()
    expect(within(card).getByText("Cap per endpoint, or per plan?")).toBeDefined()
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "B · Per plan" }))
      await frame()
    })
    expect(callsTo(client, "asks.answer")).toEqual([{ ask: ask.id, version: ask.version, replies: [{ kind: "picked", labels: ["Per plan"], words: "" }] }])
    await waitFor(() => expect(strip()?.textContent).toContain("You answered Linden."))
    act(() => client.show({ ...fixture(), asks: fixture().asks.filter((each) => each.id !== ask.id) }))
    expect(askIn(ask.id)).toBeNull()
  })

  test("a program's ask is cleared through asks.dismiss, and a clearing that waits for a link holds the card as an answer does", async () => {
    const ask = { ...fixture().asks[0]!, askedBy: "program" as const }
    const { client } = narrowIn(WREN, { stream: [fixture()], script: { ...NO_TRANSCRIPT, "asks.dismiss": () => waiting("call-d", "devbox") } })
    act(() => client.show({ ...fixture(), asks: [ask, ...fixture().asks.slice(1)] }))
    const card = () => askIn(ask.id) as HTMLElement
    await talkedTo(WREN)
    await waitFor(() => card())
    await act(async () => {
      fireEvent.click(within(card()).getByRole("button", { name: /^Clear without answering/ }))
    })
    await act(async () => {
      fireEvent.click(within(document.body.querySelector<HTMLElement>('[role="alertdialog"]')!).getByRole("button", { name: "Clear" }))
      await frame()
    })
    expect([callsTo(client, "asks.dismiss"), strip()]).toEqual([[{ ask: ask.id }], null])
    act(() =>
      client.show({
        ...fixture(),
        asks: [ask, ...fixture().asks.slice(1)],
        waiting: [{ id: "call-d", procedure: "asks.dismiss", about: { kind: "kept", what: "ask", id: ask.id }, machine: "devbox", at: "2026-11-11T11:29:00.000Z", hand: { kind: "person" }, from: { kind: "person" }, refused: null }],
      }),
    )
    expect(within(card()).getByRole("status").textContent).toBe("Your answer waits for the link to devbox.")
    expect((within(card()).getByRole("button", { name: /^Clear without answering/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  test("a refused answer shows in the strip and leaves the card free to press again", async () => {
    const ask = fixture().asks[0]!
    const { client } = narrowIn(WREN, { stream: [fixture()], script: { ...NO_TRANSCRIPT, "asks.answer": () => failed(409, "refused", "That ask was already answered.") } })
    await talkedTo(WREN)
    const card = await waitFor(() => askIn(ask.id) as HTMLElement)
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "A · Per endpoint" }))
      await frame()
    })
    await waitFor(() => expect(strip()!.textContent).toContain("That ask was already answered."))
    expect((within(card).getByRole("button", { name: "B · Per plan" }) as HTMLButtonElement).disabled).toBe(false)
    expect(callsTo(client, "asks.answer")).toEqual([{ ask: ask.id, version: ask.version, replies: [{ kind: "picked", labels: ["Per endpoint"], words: "" }] }])
  })

  test("Needs you in the garden of the Tendy a call is about lists each call that waits and each refused when it landed, and Drop sends waiting.drop with its id", async () => {
    const { client } = mountedIn(REED, { stream: [fixture()], script: { ...NO_TRANSCRIPT, "waiting.drop": () => answered({ kind: "done", done: { dropped: true } }) } })
    const line = await waitFor(() => proposals().querySelector('[data-waiting-call="call-1"]') as HTMLElement)
    expect(line.textContent).toContain("Words to Thistle")
    expect(within(proposals().querySelector('[data-waiting-call="call-2"]') as HTMLElement).getByRole("alert").textContent).toBe("Refused on devbox: Thistle has ended on devbox")
    await act(async () => {
      fireEvent.click(within(line).getByRole("button", { name: "Drop Words to Thistle" }))
      await frame()
    })
    expect(callsTo(client, "waiting.drop")).toEqual([{ id: "call-1" }])
    expect(strip()).toBeNull()
  })

  test("a refused drop shows the daemon's words in the strip as an error and leaves the line free to press again", async () => {
    const { client } = mountedIn(REED, { stream: [fixture()], script: { ...NO_TRANSCRIPT, "waiting.drop": () => failed(404, "unknown", "nothing waits as call-1") } })
    const line = await waitFor(() => proposals().querySelector('[data-waiting-call="call-1"]') as HTMLElement)
    await act(async () => {
      fireEvent.click(within(line).getByRole("button", { name: "Drop Words to Thistle" }))
      await frame()
    })
    await waitFor(() => expect(strip()!.textContent).toBe("nothing waits as call-1"))
    expect(strip()!.querySelector("[data-tone]")!.getAttribute("data-tone")).toBe("error")
    await act(async () => {
      fireEvent.click(within(line).getByRole("button", { name: "Drop Words to Thistle" }))
      await frame()
    })
    expect(callsTo(client, "waiting.drop")).toHaveLength(2)
  })

  test("an answer that waits is not thrown: the card holds its presses and says so once the data lists it, and is free again once it was refused when it landed", async () => {
    const ask = fixture().asks[0]!
    const answering = (refused: WaitingCall["refused"]): Data => ({
      ...fixture(),
      waiting: [{ id: "call-9", procedure: "asks.answer", about: { kind: "kept", what: "ask", id: ask.id }, machine: "devbox", at: "2026-11-11T11:29:00.000Z", hand: { kind: "person" }, from: { kind: "person" }, refused }],
    })
    const { client } = narrowIn(WREN, { stream: [fixture()], script: { ...NO_TRANSCRIPT, "asks.answer": () => waiting("call-9", "devbox") } })
    const card = () => askIn(ask.id) as HTMLElement
    await talkedTo(WREN)
    await waitFor(() => card())
    await act(async () => {
      fireEvent.click(within(card()).getByRole("button", { name: "A · Per endpoint" }))
      await frame()
    })
    expect(strip()).toBeNull()
    act(() => client.show(answering(null)))
    expect(within(card()).getByRole("status").textContent).toBe("Your answer waits for the link to devbox.")
    expect((within(card()).getByRole("button", { name: "B · Per plan" }) as HTMLButtonElement).disabled).toBe(true)
    act(() => client.show(answering({ kind: { kind: "gone" }, why: "the ask was withdrawn" })))
    expect(within(card()).queryByRole("status")).toBeNull()
    expect((within(card()).getByRole("button", { name: "B · Per plan" }) as HTMLButtonElement).disabled).toBe(false)
    expect(callsTo(client, "asks.answer")).toEqual([{ ask: ask.id, version: ask.version, replies: [{ kind: "picked", labels: ["Per endpoint"], words: "" }] }])
  })

  test("a change from a row's menu that waits informs in the strip with what waits and for which link; a refusal stays an error", async () => {
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.end": () => waiting("call-9", "devbox") } })
    await waitFor(() => gardenLine(MOSS))
    await menuOf(gardenLine(MOSS), "Archive")
    await waitFor(() => expect(strip()!.textContent).toBe("End Moss waits for the link to devbox."))
    expect(strip()!.querySelector("[data-tone]")!.getAttribute("data-tone")).toBe("info")
    await menuOf(gardenLine(MOSS), "Start over")
    await waitFor(() => expect(strip()!.textContent).toContain("no procedure tendies.startOver"))
    expect(strip()!.querySelector("[data-tone]")!.getAttribute("data-tone")).toBe("error")
    expect(callsTo(client, "tendies.end")).toHaveLength(1)
  })

  test("a rename that waits closes the field and informs in the strip", async () => {
    mounted({ script: { ...NO_TRANSCRIPT, "tendies.rename": () => waiting("call-9", "devbox") } })
    await waitFor(() => gardenLine(MOSS))
    await menuOf(gardenLine(MOSS), "Rename")
    const box = within(gardenLine(MOSS)).getByRole("textbox", { name: "Tendy name" })
    fireEvent.change(box, { target: { value: "bramble" } })
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }))
    await waitFor(() => expect(strip()!.textContent).toBe("Rename Moss waits for the link to devbox."))
    expect(strip()!.querySelector("[data-tone]")!.getAttribute("data-tone")).toBe("info")
    expect(within(gardenLine(MOSS)).queryByRole("textbox")).toBeNull()
  })

  test("Rename from a row's menu opens the row's name in place, selected, sends tendies.rename with what was typed, closes on done, and the row reads the new name once the data holds it", async () => {
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.rename": () => answered({ kind: "done", done: { renamed: true } }) } })
    await waitFor(() => gardenLine(MOSS))
    await menuOf(gardenLine(MOSS), "Rename")
    const box = within(gardenLine(MOSS)).getByRole("textbox", { name: "Tendy name" }) as HTMLInputElement
    expect([box.value, document.activeElement === box, box.selectionStart, box.selectionEnd, box.getAttribute("autocapitalize"), box.getAttribute("spellcheck")]).toEqual(["Moss", true, 0, 4, "off", "false"])
    fireEvent.change(box, { target: { value: "Moss two" } })
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }))

    expect(callsTo(client, "tendies.rename")).toEqual([{ tendy: MOSS, name: "Moss two" }])
    expect(within(gardenLine(MOSS)).queryByRole("textbox")).toBeNull()
    expect(strip()).toBeNull()
    const before = fixture()
    act(() => client.show({ ...before, tendies: before.tendies.map((tendy) => (tendy.id === MOSS ? { ...tendy, name: "Moss two" } : tendy)) }))
    expect(gardenLine(MOSS).textContent).toContain("Moss two")
  })

  test("a refused rename keeps the field open on what was typed, with the daemon's words beside it", async () => {
    const { client } = mounted({})
    await waitFor(() => gardenLine(MOSS))
    await menuOf(gardenLine(MOSS), "Rename")
    const box = within(gardenLine(MOSS)).getByRole("textbox", { name: "Tendy name" }) as HTMLInputElement
    fireEvent.change(box, { target: { value: "Moss two" } })
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }))

    expect(callsTo(client, "tendies.rename")).toEqual([{ tendy: MOSS, name: "Moss two" }])
    await waitFor(() => expect(within(gardenLine(MOSS)).getByRole("alert").textContent).toBe("no procedure tendies.rename"))
    expect(within(gardenLine(MOSS)).getByRole("textbox", { name: "Tendy name" })).toBe(box)
    expect(box.value).toBe("Moss two")
    expect(strip()).toBeNull()
  })

  test("a refused rename's words go as soon as the name in the field is another one, the field sizes to the name and does not shrink beside them, and it shows the name's start when it loses the focus", async () => {
    const empty = "A name cannot be empty: type the name Moss should go by."
    mounted({ script: { ...NO_TRANSCRIPT, "tendies.rename": (input) => (input.name === "" ? answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: empty } }) : answered({ kind: "done", done: { name: input.name } })) } })
    await waitFor(() => gardenLine(MOSS))
    await menuOf(gardenLine(MOSS), "Rename")
    const box = within(gardenLine(MOSS)).getByRole("textbox", { name: "Tendy name" }) as HTMLInputElement
    fireEvent.change(box, { target: { value: "" } })
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }))
    await waitFor(() => expect(within(gardenLine(MOSS)).getByRole("alert").textContent).toBe(empty))
    fireEvent.change(box, { target: { value: "Moss of the far east pond" } })
    const after = [within(gardenLine(MOSS)).queryByRole("alert")?.textContent ?? null, ["[field-sizing:content]", "shrink-0"].filter((one) => !box.classList.contains(one))]
    box.scrollLeft = 40
    fireEvent.blur(box)
    expect([...after, box.scrollLeft]).toEqual([null, [], 0])
  })

  test("a rename whose call fails before the daemon answers keeps the field open with what failed, and Enter sends it again", async () => {
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.rename": () => { throw new Error("the socket closed") } } })
    await waitFor(() => gardenLine(MOSS))
    await menuOf(gardenLine(MOSS), "Rename")
    const box = within(gardenLine(MOSS)).getByRole("textbox", { name: "Tendy name" }) as HTMLInputElement
    fireEvent.change(box, { target: { value: "Moss two" } })
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }))
    await waitFor(() => expect(within(gardenLine(MOSS)).getByRole("alert").textContent).toBe("The name was not sent: the call failed before the daemon answered: the socket closed"))
    expect(box.value).toBe("Moss two")
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }))
    expect(callsTo(client, "tendies.rename")).toEqual([{ tendy: MOSS, name: "Moss two" }, { tendy: MOSS, name: "Moss two" }])
  })

  test("Start over from a row's menu sends tendies.startOver at once, and a refusal shows in the strip", async () => {
    const { client } = mounted({})
    await waitFor(() => gardenLine(MOSS))
    await menuOf(gardenLine(MOSS), "Start over")
    expect(callsTo(client, "tendies.startOver")).toEqual([{ tendy: MOSS }])
    await waitFor(() => expect(strip()!.textContent).toContain("no procedure tendies.startOver"))
  })

  test("a Grows in choice sends tendies.adopt with the garden chosen, and a refusal shows in the strip", async () => {
    const { client } = mounted({})
    await waitFor(() => gardenLine(MOSS))
    await act(async () => {
      openMenu(within(gardenLine(MOSS)).getByRole("button", { name: "More" }))
      await frame()
    })
    await act(async () => {
      fireEvent.click(body().getByRole("menuitem", { name: /^Grows in/ }))
      await frame()
    })
    await act(async () => {
      fireEvent.click(body().getByRole("menuitemradio", { name: "Fern" }))
      await frame()
    })
    expect(callsTo(client, "tendies.adopt")).toEqual([{ tendy: MOSS, parent: TendyId.spelled("t-fern") }])
    await waitFor(() => expect(strip()!.textContent).toContain("no procedure tendies.adopt"))
  })

  test("Drop, Discard and Lock layout on Home's board each name the board by Home's Tendy, and a board the daemon changed leaves the strip empty", async () => {
    const changed = () => answered({ kind: "changed" })
    const { client } = mounted({ stream: [homeProposing()], script: { ...NO_TRANSCRIPT, "boards.drop": changed, "boards.discard": changed, "boards.lock": changed } })
    const proposed = await waitFor(() => document.querySelector(`[data-proposals="databases"] [data-proposal="${HOME_PROPOSAL}"]`) as HTMLElement)
    const layout = document.querySelector('[data-layout="changes"]') as HTMLElement

    fireEvent.click(proposed.closest<HTMLElement>("[data-card]")!)
    await act(async () => {
      fireEvent.click(within(document.body).getByRole("button", { name: /^Drop what / }))
      fireEvent.click(within(layout).getByRole("button", { name: "Discard" }))
      fireEvent.click(within(layout).getByRole("button", { name: "Lock layout" }))
      await frame()
    })
    const board = { kind: "tendy", tendy: JUNIPER }
    expect(callsTo(client, "boards.drop")).toEqual([{ board, proposal: HOME_PROPOSAL }])
    expect(callsTo(client, "boards.discard")).toEqual([{ board }])
    expect(callsTo(client, "boards.lock")).toEqual([{ board }])
    expect(strip()).toBeNull()
  })

  test("a refused layout change shows the daemon's reasons in the strip", async () => {
    mounted({ stream: [homeProposing()], script: { ...NO_TRANSCRIPT, "boards.lock": () => answered({ kind: "refused", reasons: ["The board changed since you looked.", "Look again first."] }) } })
    const layout = await waitFor(() => document.querySelector('[data-layout="changes"]') as HTMLElement)

    await act(async () => {
      fireEvent.click(within(layout).getByRole("button", { name: "Lock layout" }))
      await frame()
    })
    expect(strip()!.textContent).toBe("The board changed since you looked. Look again first.")
  })

  test("a Drop the daemon does not answer says why beside the card's bar, where Keep says its refusal, and the strip stays empty", async () => {
    mounted({ stream: [homeProposing()] })
    const proposed = await waitFor(() => document.querySelector(`[data-proposals="databases"] [data-proposal="${HOME_PROPOSAL}"]`) as HTMLElement)

    fireEvent.click(proposed.closest<HTMLElement>("[data-card]")!)
    await act(async () => {
      fireEvent.click(within(document.body).getByRole("button", { name: /^Drop what / }))
      await frame()
    })
    const said = await waitFor(() => document.querySelector<HTMLElement>("[data-card-bar] [role=alert]")!.textContent)
    expect([said?.includes("no procedure boards.drop"), strip()]).toEqual([true, null])
  })

  test("a start over the daemon does says so in the strip with one press that brings the earlier conversation back, and the press closes the strip once it is brought back", async () => {
    const done = () => answered({ kind: "done", done: { startedOver: MOSS, setAside: true } })
    const back = () => answered({ kind: "done", done: { broughtBack: MOSS } })
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.startOver": done, "tendies.bringBack": back } })
    await waitFor(() => gardenLine(MOSS))
    await menuOf(gardenLine(MOSS), "Start over")
    expect(callsTo(client, "tendies.startOver")).toEqual([{ tendy: MOSS }])
    await waitFor(() => expect(strip()?.textContent).toBe("Moss started over in a new conversation.Bring back the earlier conversation"))
    await act(async () => fireEvent.click(within(strip()!).getByRole("button", { name: "Bring back the earlier conversation" })))
    expect(callsTo(client, "tendies.bringBack")).toEqual([{ tendy: MOSS }])
    await waitFor(() => expect(strip()).toBeNull())
  })

  test("a start over on a linked machine's older daemon, whose answer says nothing of setting aside, says so in the strip and never asks that daemon to bring anything back", async () => {
    const done = () => answered({ kind: "done", done: { startedOver: MOSS } })
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.startOver": done } })
    await waitFor(() => gardenLine(MOSS))
    await menuOf(gardenLine(MOSS), "Start over")
    await waitFor(() => expect(strip()?.textContent).toBe("Moss started over in a new conversation."))
    expect([within(strip()!).queryAllByRole("button").length, callsTo(client, "tendies.bringBack")]).toEqual([0, []])
  })

  test("a start over that set nothing aside says so in the strip and offers no press to bring anything back", async () => {
    const done = () => answered({ kind: "done", done: { startedOver: MOSS, setAside: false } })
    mounted({ script: { ...NO_TRANSCRIPT, "tendies.startOver": done } })
    await waitFor(() => gardenLine(MOSS))
    await menuOf(gardenLine(MOSS), "Start over")
    await waitFor(() => expect(strip()?.textContent).toBe("Moss started over in a new conversation."))
    expect(within(strip()!).queryAllByRole("button").map((one) => one.textContent)).toEqual([])
  })

  test("ages follow the clock handed in", async () => {
    const { clock, ticks } = mounted({ stream: [startedWhenActive(fixture())] })
    await waitFor(() => gardenLine(MOSS))
    expect(ageOn(MOSS)).toBe("10m")
    clock.advance(2 * 60 * 60_000)
    act(() => ticks.tick(NOW_EVERY_MS))
    expect(ageOn(MOSS)).toBe("2h")
  })

  test("the page's ages move once a minute, so nothing redraws at rest in between", async () => {
    const { clock, ticks } = mounted({ stream: [startedWhenActive(fixture())] })
    await waitFor(() => gardenLine(MOSS))
    clock.advance(2 * 60 * 60_000)
    act(() => ticks.tick(1_000))
    expect(ageOn(MOSS)).toBe("10m")
    act(() => ticks.tick(60_000))
    expect(ageOn(MOSS)).toBe("2h")
  })

  describe("before and without the data", () => {
    test("says it is connecting until the data arrives", () => {
      mounted({ stream: [] })
      expect(body().getByRole("status").textContent).toBe("Connecting to Tend.")
    })

    test("says the daemon is not reachable and tries again when asked", async () => {
      const { client } = mounted({ reachable: false })
      expect((await body().findByRole("heading", { name: "The daemon is not reachable" })).tagName).toBe("H1")
      await act(async () => fireEvent.click(body().getByRole("button", { name: "Try now" })))
      expect(await body().findByRole("heading", { name: "The daemon is not reachable" })).toBeDefined()
      expect(client.dials()).toBe(2)
      expect(client.calls).toEqual([])
    })

    test("a first dial that fails shows the not-reachable page and still dials again by itself, and the board comes once one answers", async () => {
      const { client, clock } = mounted({ reachable: false })
      expect((await body().findByRole("alert")).textContent).toBe("nothing answers at the daemon's address")
      expect(body().getByRole("status").textContent).toBe("Trying again.")
      await waited(clock, 1_000)
      expect(client.dials()).toBe(2)
      expect(body().getByRole("heading", { name: "The daemon is not reachable" })).toBeDefined()
      client.reaches(true)
      await waited(clock, 2_000)
      expect(await waitFor(() => gardenLine(MOSS))).toBeDefined()
      expect(lostLine()).toBeNull()
    })

    test("data with no root on a linked machine, before Home's first listing, is unheard: the machine you sit at rows not connected, and no new Home is offered", async () => {
      mounted({ stream: [{ ...fromDevboxFixture(), tendies: [] }] })
      expect(await outSeen()).toEqual({ out: "unheard", newHome: "waits", rows: [["local", "notConnected"]] })
    })
  })

  describe("the first page, on the machine you sit at before Home is started", () => {
    const ALONE: Data = { ...fixture(), tendies: [], machines: [{ kind: "here", machine: "local", newHome: { kind: "offered" }, unreached: null }] }
    const TWO: Data = { ...fixture(), tendies: [], machines: [{ kind: "here", machine: "local", newHome: { kind: "offered" }, unreached: null }, { kind: "connected", machine: "devbox" }] }
    const STUDIO_DOWN: Data = { ...fixture(), tendies: [], machines: [{ kind: "here", machine: "local", newHome: { kind: "offered" }, unreached: null }, { kind: "notConnected", machine: "studio", lastConnected: null, reach: { kind: "trying" }, redials: true }] }
    const STUDIO_UP: Data = { ...fixture(), tendies: [], machines: [{ kind: "here", machine: "local", newHome: { kind: "offered" }, unreached: null }, { kind: "connected", machine: "studio" }] }
    const MISSING = "~/.ssh/config is not there, so no ssh hosts are offered."
    const DOWN = { kind: "down", since: "2026-11-11T11:00:00.000Z" }
    const question = () => body().findByRole("heading", { name: "Where should Home run?" })
    const programsQuestion = () => body().findByRole("heading", { name: "Which programs should Tendies use?" })
    const mainPress = () => body().getByRole("button", { name: /^(Start Home|Connect to)/ })
    const inputsOf = (calls: readonly { readonly name: string; readonly input: unknown }[], name: string) => calls.filter((call) => call.name === name).map((call) => call.input)
    const placeRows = () => [...document.querySelectorAll("[data-place]")].map((row) => [row.getAttribute("data-place"), row.querySelector('[role="radio"]')!.getAttribute("aria-label")])
    const rowOf = (machine: string): HTMLElement => body().getByRole("radio", { name: machine }).closest("[data-place]") as HTMLElement
    const hostsAre = (hosts: readonly string[], notes: readonly string[] = []): Script => ({ "machines.hosts": () => answered({ hosts, notes }) })
    const linkOf = (machine: string, link: unknown, start: unknown) => ({ machine, host: `${machine}-host`, link, seen: null, build: null, start, ownHandOff: { kind: "clear" } })
    const linkedHere = (value: unknown): Script => ({ "settings.listHere": () => answered([{ setting: { id: "machines.linked", path: [], label: "Linked machines", value, control: { kind: "json" } }, heading: "Tend", chosen: true, from: { kind: "machine" }, above: { kind: "default" }, default: {}, items: null }]) })
    const DONE = () => answered({ kind: "done", done: {} })

    const FERN_AWAY = TendyId.spelled("t-fern")
    const LOFT_UNHEARD = { kind: "notConnected", machine: "the loft", lastConnected: null, reach: { kind: "trying" }, redials: true } as const
    const WAITS_ON_LOFT = { kind: "waiting", machines: ["the loft"] } as const
    const OFFERED = { kind: "offered" } as const
    const awayTo = (loft: Data["machines"][number], newHome: NewHome): Data => ({ ...ALONE, machines: [{ kind: "here", machine: "local", newHome, unreached: null }, loft], homesAway: [{ home: FERN_AWAY, to: { kind: "machine", machine: "the loft" } }] })
    const outPress = (name: string) => body().getByRole("button", { name })
    const LINKS_READ: Script = { ...NO_TRANSCRIPT, "machines.links": () => answered([]) }

    test("away to a machine not heard from: its row is not connected, Try again restarts it, and no new Home is offered", async () => {
      const { client } = mounted({ stream: [awayTo(LOFT_UNHEARD, WAITS_ON_LOFT)], script: { ...NO_TRANSCRIPT, "machines.press": () => answered({ kind: "done", done: { restarted: "the loft" } }) } })
      expect(await outSeen()).toEqual({ out: "away", newHome: "waits", rows: [["the loft", "notConnected"]] })
      await act(async () => void fireEvent.click(outPress("Try again")))
      expect(inputsOf(client.calls, "machines.press")).toEqual([{ machine: "the loft", verb: "restart" }])
    })

    test("away with no machine named still rows each linked machine", async () => {
      mounted({ stream: [{ ...awayTo(LOFT_UNHEARD, WAITS_ON_LOFT), homesAway: [{ home: FERN_AWAY, to: { kind: "unnamed" } }] }] })
      expect(await outSeen()).toEqual({ out: "away", newHome: "waits", rows: [["the loft", "notConnected"]] })
    })

    test("a connected machine the daemon still waits on is not offered a new Home", async () => {
      mounted({ stream: [awayTo(LOFT_EMPTY, WAITS_ON_LOFT)], script: LINKS_READ })
      expect(await outSeen()).toEqual({ out: "away", newHome: "waits", rows: [["the loft", "connected"]] })
    })

    const LOFT_EMPTY = { kind: "connected", machine: "the loft" } as const
    const HOME_SHOWN = fixture().tendies.find((one) => one.parent === null)!.id
    const homeShown = (away: TendyId): Data => ({ ...fixture(), machines: [{ kind: "here", machine: "local", newHome: { kind: "runs", machine: "local" }, unreached: null }, LOFT_EMPTY], homesAway: [{ home: away, to: { kind: "machine", machine: "the loft" } }] })
    const homeBack = (): Data => homeShown(HOME_SHOWN)
    const homeNew = (): Data => homeShown(FERN_AWAY)

    test("once the daemon offers a new Home, the machine holds none, and the press leads to where Home should run", async () => {
      mounted({ stream: [awayTo(LOFT_EMPTY, OFFERED)], script: LINKS_READ })
      expect(await outSeen()).toEqual({ out: "away", newHome: "offered", rows: [["the loft", "holdsNoHome"]] })
      await act(async () => void fireEvent.click(outPress("Start a new, empty Home")))
      expect(await question()).toBeDefined()
    })

    test("with no machine linked, the screen rows none and offers a new Home", async () => {
      mounted({ stream: [{ ...ALONE, homesAway: [{ home: FERN_AWAY, to: { kind: "unnamed" } }] }], script: LINKS_READ })
      expect(await outSeen()).toEqual({ out: "away", newHome: "offered", rows: [] })
    })

    test("the old Home coming back while the place page is up ends the setup and shows Home, never its programs step", async () => {
      const { client, clock } = mounted({ stream: [awayTo(LOFT_EMPTY, OFFERED)], script: LINKS_READ })
      const anew = await body().findByRole("button", { name: "Start a new, empty Home" })
      await act(async () => void fireEvent.click(anew))
      await question()
      await act(async () => client.show(homeBack()))
      await waited(clock, 0)
      expect([
        body().queryAllByRole("tree", { name: "Gardens" }).length > 0,
        body().queryByRole("heading", { name: "Where should Home run?" }),
        body().queryByRole("heading", { name: "Which programs should Tendies use?" }),
      ]).toEqual([true, null, null])
    })

    test("the old Home that came back and is moved away again shows the screen out of Home, not the setup left behind", async () => {
      const { client, clock } = mounted({ stream: [awayTo(LOFT_EMPTY, OFFERED)], script: LINKS_READ })
      await act(async () => void fireEvent.click(await body().findByRole("button", { name: "Start a new, empty Home" })))
      await question()
      await act(async () => client.show(homeBack()))
      await waited(clock, 0)
      await act(async () => client.show(awayTo(LOFT_EMPTY, OFFERED)))
      expect(await outSeen()).toEqual({ out: "away", newHome: "offered", rows: [["the loft", "holdsNoHome"]] })
    })

    test("the Home this setup started goes on to its programs step", async () => {
      const { client } = mounted({ stream: [awayTo(LOFT_EMPTY, OFFERED)], script: { ...LINKS_READ, "tendies.startHome": () => answered({ kind: "done", done: { started: "t-home" } }) } })
      const anew = await body().findByRole("button", { name: "Start a new, empty Home" })
      await act(async () => void fireEvent.click(anew))
      await question()
      await act(async () => void fireEvent.click(mainPress()))
      await act(async () => client.show(homeNew()))
      expect(await programsQuestion()).toBeDefined()
    })

    test("a Start refused in words leaves the setup placing, so the old Home coming back afterwards ends it and shows Home", async () => {
      const why = "The loft could not start Home."
      const { client, clock } = mounted({ stream: [awayTo(LOFT_EMPTY, OFFERED)], script: { ...LINKS_READ, "tendies.startHome": () => answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } }) } })
      const anew = await body().findByRole("button", { name: "Start a new, empty Home" })
      await act(async () => void fireEvent.click(anew))
      await question()
      await act(async () => void fireEvent.click(mainPress()))
      expect((await body().findByRole("alert")).textContent).toBe(why)
      await act(async () => client.show(homeBack()))
      await waited(clock, 0)
      expect([
        body().queryAllByRole("tree", { name: "Gardens" }).length > 0,
        body().queryByRole("heading", { name: "Where should Home run?" }),
        body().queryByRole("heading", { name: "Which programs should Tendies use?" }),
      ]).toEqual([true, null, null])
    })

    test("a machine only the links name, whose start failed, has Try again on its row", async () => {
      const shed = linkOf("the shed", DOWN, { kind: "failed", why: "the ssh host the shed did not answer" })
      mounted({ stream: [awayTo(LOFT_EMPTY, OFFERED)], script: { ...NO_TRANSCRIPT, "machines.links": () => answered([shed]) } })
      const row = await waitFor(() => document.querySelector<HTMLElement>('[data-out-row="the shed"]') ?? Promise.reject(new Error("no row for the shed")))
      expect([row.dataset.stage, within(row).queryByRole("button", { name: "Try again" }) !== null]).toEqual(["failed", true])
    })

    test("the out screen reads the links again only while a row is connecting or failed", async () => {
      const readsOver = async (link: unknown, stage: string): Promise<number> => {
        const { client, ticks } = mounted({ stream: [awayTo(LOFT_EMPTY, WAITS_ON_LOFT)], script: { ...NO_TRANSCRIPT, "machines.links": () => answered([link]) } })
        await waitFor(async () => expect((await outSeen()).rows).toEqual([["the loft", stage]]))
        await act(async () => ticks.tick(LINKS_EVERY_MS))
        await act(async () => ticks.tick(LINKS_EVERY_MS))
        const reads = inputsOf(client.calls, "machines.links").length
        cleanup()
        return reads
      }
      const reads = [await readsOver(linkOf("the loft", { kind: "connected" }, { kind: "steady" }), "connected"), await readsOver(linkOf("the loft", DOWN, { kind: "starting" }), "connecting"), await readsOver(linkOf("the loft", DOWN, { kind: "failed", why: "the disk is full" }), "failed")]
      expect(reads).toEqual([1, 3, 3])
    })

    test("Machine settings opens the machines with no Home and no tabs, and Back comes back to the screen", async () => {
      mounted({ stream: [awayTo(LOFT_UNHEARD, WAITS_ON_LOFT)], script: { ...NO_TRANSCRIPT, "settings.listHere": () => answered([]), "code.yours": () => answered({ kind: "unnamed", from: "here" }) } })
      await outSeen()
      await act(async () => void fireEvent.click(outPress("Machine settings")))
      await waitFor(() => expect(document.querySelector('[data-machine-group="the loft"]')).not.toBeNull())
      expect([body().queryAllByRole("tab").length, body().queryByRole("alert")]).toEqual([0, null])
      await act(async () => void fireEvent.click(outPress("Back")))
      expect((await outSeen()).out).toBe("away")
    })

    test("with this machine alone, it asks where Home should run, offers this machine chosen, and one press with a glyph", async () => {
      mounted({ stream: [ALONE] })
      expect(await question()).toBeDefined()
      const choices = body().getAllByRole("radio")
      expect(choices.map((one) => [one.getAttribute("aria-label"), one.getAttribute("aria-checked")])).toEqual([["This machine", "true"]])
      expect([mainPress().textContent, mainPress().querySelector("svg")?.dataset.glyph]).toEqual(["Start Home here", "sprout"])
      expect(document.querySelector("[data-home-out]")).toBeNull()
    })

    test("a connected linked machine is a choice that says so, and the press starts Home on the one chosen", async () => {
      const { client } = mounted({ stream: [TWO], script: { ...NO_TRANSCRIPT, "machines.links": () => answered([linkOf("devbox", { kind: "connected" }, { kind: "steady" })]), "tendies.startHome": () => answered({ kind: "done", done: { started: "t-home" } }) } })
      await question()
      await waitFor(() => expect(body().getAllByRole("radio").map((one) => one.textContent)).toEqual(["This machine", "devboxconnected"]))
      await act(async () => void fireEvent.click(body().getByRole("radio", { name: "devbox" })))
      expect(mainPress().textContent).toBe("Start Home on devbox")
      await act(async () => void fireEvent.click(mainPress()))
      expect(inputsOf(client.calls, "tendies.startHome")).toEqual([{ machine: "devbox" }])
    })

    test("a refused start says the daemon's words under the press, and choosing again clears them", async () => {
      const why = "Home already runs on devbox. Moving it to another machine is not built."
      mounted({ stream: [TWO], script: { ...NO_TRANSCRIPT, "tendies.startHome": () => answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } }) } })
      await question()
      await act(async () => void fireEvent.click(mainPress()))
      expect((await body().findByRole("alert")).textContent).toBe(why)
      await act(async () => void fireEvent.click(body().getByRole("radio", { name: "devbox" })))
      expect(body().queryByRole("alert")).toBeNull()
    })

    test("with no ssh hosts found, it offers this machine and says why in the read's own words, and the hosts are asked once", async () => {
      const { client, ticks } = mounted({ stream: [ALONE], script: { ...NO_TRANSCRIPT, ...hostsAre([], [MISSING]) } })
      await question()
      expect(await body().findByText(MISSING)).toBeDefined()
      ticks.tick(LINKS_EVERY_MS)
      ticks.tick(NOW_EVERY_MS)
      expect([placeRows(), inputsOf(client.calls, "machines.hosts").length]).toEqual([[["here", "This machine"]], 1])
    })

    test("with ssh hosts, each not yet linked is offered under this machine and the linked ones, and choosing one makes the press read Connect to it", async () => {
      const { client } = mounted({ stream: [TWO], script: { ...NO_TRANSCRIPT, ...hostsAre(["devbox", "studio", "attic"]) } })
      await question()
      await waitFor(() => expect(placeRows()).toEqual([["here", "This machine"], ["linked", "devbox"], ["host", "studio"], ["host", "attic"]]))
      await act(async () => void fireEvent.click(body().getByRole("radio", { name: "attic" })))
      expect([mainPress().textContent, mainPress().querySelector("svg") !== null]).toEqual(["Connect to attic", true])
      expect(inputsOf(client.calls, "settings.writeHere")).toEqual([])
    })

    test("Connect to X writes that host alone into machines.linked, beside what is linked, name and alias the same, and starts nothing", async () => {
      const { client } = mounted({ stream: [TWO], script: { ...NO_TRANSCRIPT, ...hostsAre(["studio", "attic"]), ...linkedHere({ devbox: "devbox-host" }), "settings.writeHere": DONE } })
      await question()
      await act(async () => void fireEvent.click(await body().findByRole("radio", { name: "studio" })))
      await act(async () => void fireEvent.click(mainPress()))
      await waitFor(() => expect(inputsOf(client.calls, "settings.writeHere")).toEqual([{ id: "machines.linked", path: [], value: { devbox: "devbox-host", studio: "studio" } }]))
      expect(inputsOf(client.calls, "tendies.startHome")).toEqual([])
    })

    test("each stage of the first connection shows on its row in the link's words as the page reads it again, and Start Home on X waits until it is connected", async () => {
      const at: { link: unknown } = { link: linkOf("studio", DOWN, { kind: "asking" }) }
      const { client, ticks } = mounted({ stream: [STUDIO_DOWN], script: { ...NO_TRANSCRIPT, "machines.links": () => answered([at.link]), "tendies.startHome": DONE } })
      await question()
      await act(async () => void fireEvent.click(body().getByRole("radio", { name: "studio" })))
      const seen: (readonly [string | null, string | null, boolean])[] = []
      const look = async (link: unknown, words: string) => {
        at.link = link
        await act(async () => ticks.tick(LINKS_EVERY_MS))
        await waitFor(() => expect(within(rowOf("studio")).getByRole("status").textContent).toBe(words))
        seen.push([within(rowOf("studio")).getByRole("status").textContent, mainPress().textContent, (mainPress() as HTMLButtonElement).disabled])
      }
      await look(linkOf("studio", DOWN, { kind: "asking" }), "asking studio what it runs")
      await look(linkOf("studio", DOWN, { kind: "placing", build: "tracer.4" }), "putting Tend tracer.4 on studio")
      await look(linkOf("studio", DOWN, { kind: "starting" }), "starting Tend on studio")
      expect(seen).toEqual([
        ["asking studio what it runs", "Start Home on studio", true],
        ["putting Tend tracer.4 on studio", "Start Home on studio", true],
        ["starting Tend on studio", "Start Home on studio", true],
      ])
      at.link = linkOf("studio", { kind: "connected" }, { kind: "steady" })
      await act(async () => client.show(STUDIO_UP))
      await waitFor(() => expect(within(rowOf("studio")).getByText("connected")).toBeDefined())
      expect([mainPress().textContent, (mainPress() as HTMLButtonElement).disabled]).toEqual(["Start Home on studio", false])
      await act(async () => void fireEvent.click(mainPress()))
      expect(inputsOf(client.calls, "tendies.startHome")).toEqual([{ machine: "studio" }])
    })

    test("a failed connection says why on its row with a way to try again, which starts Tend there again", async () => {
      const why = "Tend did not start on studio: the ssh host studio did not answer"
      const { client } = mounted({ stream: [STUDIO_DOWN], script: { ...NO_TRANSCRIPT, "machines.links": () => answered([linkOf("studio", DOWN, { kind: "failed", why: "the ssh host studio did not answer" })]), "machines.press": DONE } })
      await question()
      expect(await within(rowOf("studio")).findByText(why)).toBeDefined()
      const again = within(rowOf("studio")).getByRole("button", { name: "Try again" })
      expect(again.querySelector("svg")).not.toBeNull()
      await act(async () => void fireEvent.click(again))
      expect(inputsOf(client.calls, "machines.press")).toEqual([{ machine: "studio", verb: "restart" }])
    })

    test("a linked machine is let go from its row with one press that takes it alone out of machines.linked", async () => {
      const { client } = mounted({ stream: [STUDIO_DOWN], script: { ...NO_TRANSCRIPT, ...linkedHere({ devbox: "devbox-host", studio: "studio" }), "settings.writeHere": DONE } })
      await question()
      const letGo = within(rowOf("studio")).getByRole("button", { name: "Let go of studio" })
      expect(letGo.querySelector("svg")).not.toBeNull()
      await act(async () => void fireEvent.click(letGo))
      await waitFor(() => expect(inputsOf(client.calls, "settings.writeHere")).toEqual([{ id: "machines.linked", path: [], value: { devbox: "devbox-host" } }]))
    })

    describe("once Home is started, the programs found", () => {
      const homeOn = (machine: string): Data => ({ ...fixture(), tendies: fixture().tendies.map((one) => (one.parent === null ? { ...one, machine } : one)) })
      const keptAs = (id: string, value: unknown) => ({ setting: { id, path: [], label: id, value, control: { kind: "json" } }, heading: "Tend", chosen: true, from: { kind: "chosen", at: "t-juniper" }, above: { kind: "default" }, default: [], items: null })
      const listedAre = (programs: unknown, ladders: unknown): Script => ({ "settings.list": () => answered([keptAs("programs", programs), keptAs("models.ladders", ladders)]) })
      const ON = { name: "claude-code", kind: "claude-code", machine: "local", executable: "/usr/local/bin/claude", on: true }
      const LADDER = { name: "agents", rungs: [{ program: "claude-code", credential: { kind: "own" }, model: null, effort: null }], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["rest"] }
      const mainOn = (program: string) => [
        { kind: "accounts", name: "Standard", applies: { kind: "everything" }, start: "account-1", cards: [{ id: "account-1", program, credential: { kind: "own" }, serves: [{ kind: "default" }], restore: true, at: { x: 0, y: 0 } }], lines: [] },
        { kind: "models", name: "Standard", applies: { kind: "everything" }, start: "model-1", cards: [{ id: "model-1", target: { kind: "default" }, effort: null, at: { x: 0, y: 0 } }], lines: [] },
      ]
      const QUESTION = "Which programs should Tendies use?"
      const SAFETY_QUESTION = "Should Safety check each call?"
      const GO_ON = "Go on to Safety"
      const SAYS = "Safety checks each call a Tendy makes before it runs: first by your rules, then by a reviewer, a second Tendy that reads the call and allows or refuses it."
      const SKIPPED = "Skipped, every call a Tendy makes runs unchecked. Safety can be turned on later in Settings › Home and gardens."
      const safetyQuestion = () => body().findByRole("heading", { name: SAFETY_QUESTION })
      const WRITTEN = (input: unknown) => answered({ kind: "done", done: { written: (input as { readonly id: string }).id } })
      const CALLED: Readonly<Record<string, string>> = { "claude-code": "Claude Code", codex: "Codex", opencode: "OpenCode", pi: "Pi" }
      const found = (adapter: string, path: string) => ({ kind: "found", adapter, called: CALLED[adapter] ?? adapter, path })
      const missing = (adapter: string) => ({ kind: "missing", adapter, called: adapter })
      const programRows = () => [...document.querySelectorAll("[data-program]")].map((row) => [row.getAttribute("data-program"), row.textContent])
      const startedThen = async (client: ReturnType<typeof fakeClient>, data: Data) => {
        await question()
        await act(async () => client.show(data))
        return programsQuestion()
      }

      test("on the machine you sit at: each found program by name, machine and path, none chosen for the person, and the line about settings", async () => {
        const { client } = mounted({ stream: [ALONE], script: { ...NO_TRANSCRIPT, ...listedAre([], []), "machines.programs": () => answered([found("claude-code", "/usr/local/bin/claude"), missing("pi"), missing("codex"), found("opencode", "/opt/bin/opencode")]) } })
        await startedThen(client, homeOn("local"))
        await waitFor(() => expect(programRows()).toEqual([["local:claude-code", "Claude Code on this machine/usr/local/bin/claudeAdd"], ["local:opencode", "OpenCode on this machine/opt/bin/opencodeAdd"]]))
        expect([inputsOf(client.calls, "machines.programs"), inputsOf(client.calls, "settings.write"), body().getByText("Programs can be added later in settings.").tagName]).toEqual([[{ machine: "local" }], [], "P"])
      })

      test("each found program is drawn with the mark of its kind before its name", async () => {
        const all = [found("claude-code", "/c"), found("codex", "/x"), found("pi", "/p"), found("opencode", "/o")]
        const { client } = mounted({ stream: [ALONE], script: { ...NO_TRANSCRIPT, ...listedAre([], []), "machines.programs": () => answered(all) } })
        await startedThen(client, homeOn("local"))
        await waitFor(() => expect(document.querySelectorAll("[data-program]").length).toBe(4))
        expect([...document.querySelectorAll("[data-program]")].map(markBeside)).toEqual(FOUR_KINDS.map(markOf))
        expect(body().getByRole("button", { name: "Add Pi on this machine" })).toBeDefined()
      })

      test("on two machines when Home runs elsewhere, Home's first; one already listed says so, and a press adds another with what every entry has", async () => {
        const listed = [{ name: "claude-code", kind: "claude-code", machine: "devbox", executable: "/home/fern/.local/bin/claude", on: true }]
        const programs = (input: unknown) => answered((input as { readonly machine: string }).machine === "devbox" ? [found("claude-code", "/home/fern/.local/bin/claude")] : [found("pi", "/usr/local/bin/pi")])
        const { client } = mounted({ stream: [TWO], script: { ...NO_TRANSCRIPT, ...listedAre(listed, [LADDER]), "machines.programs": programs, "settings.write": DONE } })
        await startedThen(client, { ...homeOn("devbox"), machines: TWO.machines })
        await waitFor(() => expect(programRows().map(([key]) => key)).toEqual(["devbox:claude-code", "local:pi"]))
        expect(within(document.querySelector('[data-program="devbox:claude-code"]') as HTMLElement).getByText("Added")).toBeDefined()
        const add = body().getByRole("button", { name: "Add Pi on this machine" })
        expect(add.querySelector("svg")).not.toBeNull()
        await act(async () => void fireEvent.click(add))
        await waitFor(() => expect(inputsOf(client.calls, "settings.write")).toEqual([{ tendy: "t-juniper", id: "programs", path: [], value: [...listed, { name: "pi", kind: "pi", machine: "local", executable: "/usr/local/bin/pi", on: true }] }]))
      })

      test("the page stays on the programs step after Home is known, until Go on to Safety leaves it for the Safety step", async () => {
        const { client } = mounted({ stream: [ALONE], script: { ...NO_TRANSCRIPT, ...listedAre([], []), "machines.programs": () => answered([missing("claude-code")]) } })
        await startedThen(client, fixture())
        expect(await body().findByText("No program Tend has an adapter for was found on this machine.")).toBeDefined()
        expect(body().queryByRole("tabpanel", { name: "Home" })).toBeNull()
        const next = body().getByRole("button", { name: GO_ON })
        expect(next.querySelector("svg")).not.toBeNull()
        await act(async () => void fireEvent.click(next))
        expect(await safetyQuestion()).toBeDefined()
        expect([body().queryByRole("heading", { name: QUESTION }), body().queryByRole("tabpanel", { name: "Home" })]).toEqual([null, null])
      })

      describe("then the Safety step", () => {
        const OFFER = { id: "fern-large", name: "Fern Large", efforts: [], defaultEffort: null, preferred: false, route: null, price: null, context: null, output: null, reasoning: null, images: null }
        const PICKS = { entries: [{ name: "claude-code", kind: "claude-code", shown: "Claude Code", on: true, models: { listed: { models: [OFFER], at: "2026-11-11T11:00:00.000Z" }, failed: null }, accounts: [] }], ladders: [] }
        const REVIEWER_MAPS = ["accounts", "models"].map((kind) => ({ kind, name: "safety-reviewer", applies: { kind: "roles", roles: ["safety-reviewer"] } }))
        const setUpPress = () => body().getByRole("button", { name: "Set up Safety" })
        const skipPress = () => body().getByRole("button", { name: "Skip Safety" })
        const onSafety = async (script: Script) => {
          const mounting = mounted({ stream: [ALONE], script: { ...NO_TRANSCRIPT, ...listedAre([ON], []), "machines.programs": () => answered([found("claude-code", "/usr/local/bin/claude")]), "tendies.picks": () => answered(PICKS), "settings.write": WRITTEN, ...script } })
          await startedThen(mounting.client, homeOn("local"))
          await act(async () => void fireEvent.click(body().getByRole("button", { name: GO_ON })))
          await safetyQuestion()
          return mounting
        }

        test("comes after the programs step and says what Safety is, with nothing chosen and nothing written", async () => {
          const { client } = await onSafety({})
          const step = document.querySelector("[data-first-page]") as HTMLElement
          expect(step.getAttribute("data-first-page")).toBe("safety")
          expect(within(step).getByText(SAYS).tagName).toBe("P")
          expect(within(step).getByText("Nothing is chosen yet.")).toBeDefined()
          expect([setUpPress().hasAttribute("disabled"), skipPress().hasAttribute("disabled"), body().getByText("Choose what the reviewer runs on first.").tagName]).toEqual([true, false, "P"])
          expect([setUpPress(), skipPress(), body().getByRole("button", { name: "Choose what the reviewer runs on" })].map((press) => press.querySelector("svg") !== null)).toEqual([true, true, true])
          expect([document.querySelectorAll('[aria-checked="true"], [aria-pressed="true"]').length, inputsOf(client.calls, "settings.write")]).toEqual([0, []])
        })

        test("Set up Safety, once the reviewer's program and model are picked, writes the reviewer's map and Reviews each call, then opens Home", async () => {
          const { client } = await onSafety({})
          await act(async () => void fireEvent.click(body().getByRole("button", { name: "Choose what the reviewer runs on" })))
          const picker = await body().findByRole("dialog", { name: "What the reviewer runs on" })
          expect(within(picker).queryByText("What the reviewer runs on")).toBeNull()
          await act(async () => void fireEvent.click(within(picker).getByRole("option", { name: /^Claude Code/ })))
          await act(async () => void fireEvent.click(within(picker).getByRole("option", { name: "Fern Large" })))
          expect(body().getByText("Claude Code · Fern Large · no effort setting")).toBeDefined()
          await act(async () => void fireEvent.click(setUpPress()))
          await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull())
          expect(inputsOf(client.calls, "tendies.picks")[0]).toEqual({ kind: "garden", garden: "t-juniper", machine: "local" })
          expect(inputsOf(client.calls, "settings.write")).toEqual([
            { tendy: "t-juniper", id: "models.ladders", path: [], value: REVIEWER_MAPS.map((map) => expect.objectContaining(map)) },
            { tendy: "t-juniper", id: "gate.safety", path: [], value: "reviewing" },
            { tendy: "t-juniper", id: "first-run", path: [], value: "answered" },
          ])
        })

        test("Skip says beforehand that every call runs unchecked and where to turn Safety on, writes Lets every call through, then opens Home", async () => {
          const { client } = await onSafety({})
          expect(body().getByText(SKIPPED).tagName).toBe("P")
          await act(async () => void fireEvent.click(skipPress()))
          await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull())
          expect([inputsOf(client.calls, "settings.write"), body().queryByRole("heading", { name: SAFETY_QUESTION })]).toEqual([[{ tendy: "t-juniper", id: "gate.safety", path: [], value: "yolo" }, { tendy: "t-juniper", id: "first-run", path: [], value: "answered" }], null])
        })

        test("a refused write stays on the step and says the daemon's words", async () => {
          const why = "gate.safety is chosen in Home's settings, on the machine Home runs on"
          await onSafety({ "settings.write": () => answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } }) })
          await act(async () => void fireEvent.click(skipPress()))
          expect((await body().findByRole("alert")).textContent).toBe(why)
          expect(body().getByRole("heading", { name: SAFETY_QUESTION })).toBeDefined()
        })

        test("Back returns to the programs step", async () => {
          await onSafety({})
          await act(async () => void fireEvent.click(body().getByRole("button", { name: "Back to programs" })))
          expect(await programsQuestion()).toBeDefined()
        })
      })

      test("until Home's settings are read no program is offered, so a press never writes over what Home keeps", async () => {
        const { client } = mounted({ stream: [ALONE], script: { ...NO_TRANSCRIPT, "machines.programs": () => answered([found("claude-code", "/usr/local/bin/claude")]) } })
        await startedThen(client, homeOn("local"))
        await waitFor(() => expect(inputsOf(client.calls, "machines.programs")).toHaveLength(1))
        await act(async () => frame())
        expect([programRows(), body().getByRole("status").textContent, body().getByRole("button", { name: GO_ON }).tagName]).toEqual([[], "Looking for programs.", "BUTTON"])
      })

      test("a press, where Home keeps no fallback map, adds the program and then the map main that serves every role on it", async () => {
        const { client } = mounted({ stream: [ALONE], script: { ...NO_TRANSCRIPT, ...listedAre([], []), "machines.programs": () => answered([found("claude-code", "/usr/local/bin/claude")]), "settings.write": WRITTEN } })
        await startedThen(client, homeOn("local"))
        await act(async () => void fireEvent.click(await body().findByRole("button", { name: "Add Claude Code on this machine" })))
        await waitFor(() =>
          expect(inputsOf(client.calls, "settings.write")).toEqual([
            { tendy: "t-juniper", id: "programs", path: [], value: [ON] },
            { tendy: "t-juniper", id: "models.ladders", path: [], value: mainOn("claude-code") },
          ]),
        )
      })

      test("a program listed while no fallback map is kept is offered again, and its press adds the map alone", async () => {
        const { client } = mounted({ stream: [ALONE], script: { ...NO_TRANSCRIPT, ...listedAre([ON], []), "machines.programs": () => answered([found("claude-code", "/usr/local/bin/claude")]), "settings.write": WRITTEN } })
        await startedThen(client, homeOn("local"))
        await act(async () => void fireEvent.click(await body().findByRole("button", { name: "Add Claude Code on this machine" })))
        await waitFor(() => expect(inputsOf(client.calls, "settings.write")).toEqual([{ tendy: "t-juniper", id: "models.ladders", path: [], value: mainOn("claude-code") }]))
      })

      test("a refused ladder says the daemon's words under the press", async () => {
        const why = "models.ladders cannot take that value: the ladder main's rung 1 names the program claude-code, which is not listed under Programs for this garden: list it there first"
        const write = (input: unknown) => ((input as { readonly id: string }).id === "models.ladders" ? answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } }) : WRITTEN(input))
        const { client } = mounted({ stream: [ALONE], script: { ...NO_TRANSCRIPT, ...listedAre([], []), "machines.programs": () => answered([found("claude-code", "/usr/local/bin/claude")]), "settings.write": write } })
        await startedThen(client, homeOn("local"))
        await act(async () => void fireEvent.click(await body().findByRole("button", { name: "Add Claude Code on this machine" })))
        expect((await body().findByRole("alert")).textContent).toBe(why)
      })

      test("a window opened on a Home with no program on opens on the programs step until Safety is skipped", async () => {
        for (const [programs, ladders] of [[[], [LADDER]], [[{ ...ON, on: false }], [LADDER]]] as const) {
          mounted({ stream: [fixture()], script: { ...NO_TRANSCRIPT, ...listedAre(programs, ladders), "machines.programs": () => answered([found("claude-code", "/usr/local/bin/claude")]), "settings.write": WRITTEN } })
          expect(await programsQuestion()).toBeDefined()
          await act(async () => void fireEvent.click(body().getByRole("button", { name: GO_ON })))
          await act(async () => void fireEvent.click(await body().findByRole("button", { name: "Skip Safety" })))
          await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull())
          expect(body().queryByRole("heading", { name: QUESTION })).toBeNull()
          cleanup()
        }
      })

      test("first run answered in one window with no program added, a second window on that Home opens on the board, and a Home started but not yet answered still asks", async () => {
        const kept = [keptAs("programs", []), keptAs("models.ladders", [LADDER])]
        const write = (input: unknown) => {
          const { id, value } = input as { readonly id: string; readonly value: unknown }
          kept.push(keptAs(id, value))
          return WRITTEN(input)
        }
        const script = { ...NO_TRANSCRIPT, "settings.list": () => answered(kept), "machines.programs": () => answered([found("claude-code", "/usr/local/bin/claude")]), "settings.write": write }
        mounted({ stream: [fixture()], script })
        expect(await programsQuestion()).toBeDefined()
        await act(async () => void fireEvent.click(body().getByRole("button", { name: GO_ON })))
        await act(async () => void fireEvent.click(await body().findByRole("button", { name: "Skip Safety" })))
        await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull())
        cleanup()
        const { client } = mounted({ stream: [fixture()], script })
        await waitFor(() => expect(inputsOf(client.calls, "settings.list").length).toBeGreaterThan(0))
        await act(async () => frame())
        expect([body().queryByRole("heading", { name: QUESTION })?.textContent ?? null, body().queryByRole("tabpanel", { name: "Home" }) === null]).toEqual([null, false])
        cleanup()
        mounted({ stream: [fixture()], script: { ...script, "settings.list": () => answered([keptAs("gate.safety", "yolo"), keptAs("programs", []), keptAs("models.ladders", [LADDER])]) } })
        expect(await programsQuestion()).toBeDefined()
      })

      test("a window opened on a Home that can answer goes to the board and never draws the programs step", async () => {
        const drawn: string[] = []
        const watch = new MutationObserver(() => {
          if (document.body.textContent?.includes(QUESTION)) drawn.push(QUESTION)
        })
        watch.observe(document.body, { childList: true, subtree: true, characterData: true })
        const { client } = mounted({ stream: [fixture()], script: { ...NO_TRANSCRIPT, ...listedAre([ON], [LADDER]) } })
        await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull())
        await waitFor(() => expect(inputsOf(client.calls, "settings.list")).toHaveLength(1))
        await act(async () => frame())
        watch.disconnect()
        expect(drawn).toEqual([])
      })

      test("a window opened, or reloaded, on a Home that keeps a program on but no Accounts map goes to the board, as every window does", async () => {
        for (const ladders of [[], [{ ...LADDER, rungs: [] }]]) {
          mounted({ stream: [fixture()], script: { ...NO_TRANSCRIPT, ...listedAre([ON], ladders), "machines.programs": () => answered([found("pi", "/usr/local/bin/pi")]) } })
          await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull())
          await act(async () => frame())
          expect(body().queryByRole("heading", { name: QUESTION })).toBeNull()
          cleanup()
        }
      })

      test("a window opened, or reloaded, after Home is started, whose settings cannot be read, goes to the board", async () => {
        mounted({ stream: [fixture()] })
        await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull())
        expect([body().queryByRole("heading", { name: "Where should Home run?" }), body().queryByRole("heading", { name: "Which programs should Tendies use?" })]).toEqual([null, null])
      })
    })
  })

  describe("when the daemon goes away after the board was shown", () => {
    const LOST_WORDS = "Tend has not been reachable since 11:30 AM. Trying again."

    const goneAway = () => goneAwayOn({})
    const goneAwayOn = async (scene: Partial<Scene>) => {
      const shown = mounted(scene)
      await waitFor(() => gardenLine(MOSS))
      shown.client.reaches(false)
      await act(async () => shown.client.breaks("the daemon ended the data stream"))
      return shown
    }

    test("keeps the board and says, in one line under it, since when Tend is not reachable and that the page is trying again", async () => {
      await goneAway()
      expect(gardenLine(MOSS)).toBeDefined()
      expect(body().queryByRole("heading", { name: "The daemon is not reachable" })).toBeNull()
      expect(within(lostLine()!).getByRole("status").textContent).toBe(LOST_WORDS)
      expect(within(lostLine()!).getByRole("button", { name: "Try now" }).querySelector("svg")).not.toBeNull()
    })

    test("while Tend is not reachable the sidebar's foot no longer says a machine is in reach, and says it again once the link is back", async () => {
      const shown = mounted({})
      await waitFor(() => gardenLine(MOSS))
      const footSays = (): string => document.querySelector("[data-side-foot]")?.textContent ?? "no foot"
      const before = footSays()
      shown.client.reaches(false)
      await act(async () => shown.client.breaks("the daemon ended the data stream"))
      const lost = [lostLine() !== null, footSays()]
      shown.client.reaches(true)
      for (let second = 0; second < 3; second += 1) await waited(shown.clock, 1_000)
      await waitFor(() => expect(lostLine()).toBeNull())
      expect([before.includes("in reach"), lost[0], String(lost[1]).includes("in reach"), String(lost[1]).includes("Settings"), footSays().includes("in reach")]).toEqual([true, true, false, true, true])
    })

    test("a stream the daemon ends cleanly is lost the same way", async () => {
      const { client } = mounted({})
      await waitFor(() => gardenLine(MOSS))
      client.reaches(false)
      await act(async () => client.ends())
      expect(within(lostLine()!).getByRole("status").textContent).toBe(LOST_WORDS)
    })

    test("dials again after 1 and 2 seconds, and every 3 seconds after that", async () => {
      const { client, clock } = await goneAway()
      for (const wait of [1_000, 2_000, 3_000, 3_000, 3_000]) {
        const dialed = client.dials()
        await waited(clock, wait - 1)
        expect(client.dials()).toBe(dialed)
        await waited(clock, 1)
        expect(client.dials()).toBe(dialed + 1)
      }
    })

    test("however long the daemon was away, the board comes back within 3 seconds of it answering again", async () => {
      const { client, clock } = await goneAway()
      for (let second = 0; second < 60; second += 1) await waited(clock, 1_000)
      expect(lostLine()).not.toBeNull()
      client.reaches(true)
      for (let second = 0; second < 3; second += 1) await waited(clock, 1_000)
      await waitFor(() => expect(lostLine()).toBeNull())
      expect(gardenLine(MOSS)).toBeDefined()
    })

    test("data arriving takes the line away, and the next loss starts again at 1 second", async () => {
      const { client, clock } = await goneAway()
      await waited(clock, 1_000)
      await waited(clock, 2_000)
      client.reaches(true)
      await waited(clock, 4_000)
      await waitFor(() => expect(lostLine()).toBeNull())
      client.reaches(false)
      await act(async () => client.breaks("the daemon ended the data stream"))
      expect(lostLine()).not.toBeNull()
      const dialed = client.dials()
      await waited(clock, 999)
      expect(client.dials()).toBe(dialed)
      await waited(clock, 1)
      expect(client.dials()).toBe(dialed + 1)
    })

    test("Try now dials at once and the wait it cut short dials nothing", async () => {
      const { client, clock } = await goneAway()
      const dialed = client.dials()
      await act(async () => fireEvent.click(within(lostLine()!).getByRole("button", { name: "Try now" })))
      expect(client.dials()).toBe(dialed + 1)
      await waited(clock, 1_000)
      expect(client.dials()).toBe(dialed + 1)
    })

    test("a page that is closed while it waits leaves no timer and dials nothing more", async () => {
      const { client, clock, view } = await goneAway()
      const dialed = client.dials()
      await act(async () => view.unmount())
      expect(clock.pending()).toEqual([])
      await waited(clock, 60_000)
      expect(client.dials()).toBe(dialed)
    })

    test("a page closed while its stream is live leaves no timer and dials nothing more", async () => {
      const { client, clock, view } = mounted({})
      await waitFor(() => gardenLine(MOSS))
      await act(async () => view.unmount())
      expect(clock.pending()).toEqual([])
      await waited(clock, 60_000)
      expect(client.dials()).toBe(1)
    })

    test("ages on the board keep following the page's clock while the line shows, and the line keeps the time Tend was lost", async () => {
      const { clock, ticks } = await goneAwayOn({ stream: [startedWhenActive(fixture())] })
      await waited(clock, 60 * 60_000)
      await waited(clock, 60 * 60_000)
      act(() => ticks.tick(NOW_EVERY_MS))
      expect(ageOn(MOSS)).toBe("2h")
      expect(within(lostLine()!).getByRole("status").textContent).toBe(LOST_WORDS)
    })

    test("the garden in view stays in view through the loss and after the daemon is back, with no press", async () => {
      const { client, clock } = mounted({})
      await waitFor(() => gardenLine(MOSS))
      fireEvent.click(gardenLine(MOSS))
      client.reaches(false)
      await act(async () => client.breaks("the daemon ended the data stream"))
      expect(selected()).toBe("Moss")
      client.reaches(true)
      await waited(clock, 1_000)
      await waitFor(() => expect(lostLine()).toBeNull())
      expect(selected()).toBe("Moss")
    })

    test("a draft typed before the loss is in its box while the line shows and after the daemon is back", async () => {
      const { client, clock } = mountedWide({})
      fireEvent.click(await waitFor(() => gardenLine(MOSS)))
      fireEvent.change(await within(talk()).findByRole("textbox", { name: "Message" }), { target: { value: "half a thought" } })
      client.reaches(false)
      await act(async () => client.breaks("the daemon ended the data stream"))
      expect((within(talk()).getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("half a thought")
      client.reaches(true)
      await waited(clock, 1_000)
      await waitFor(() => expect(lostLine()).toBeNull())
      expect((within(talk()).getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("half a thought")
    })
  })
})

describe("where a new Tendy runs, and what is as last heard", () => {
  const EMBER = TendyId.spelled("t-ember")
  const STARTED = { ...NO_TRANSCRIPT, "tendies.start": () => answered({ kind: "done", done: { started: SPROUT } }) }
  const LAST = "last heard 5m ago"
  const connectedFromDevbox = (): Data => ({ ...fromDevboxFixture(), machines: [{ kind: "here", machine: "devbox", newHome: { kind: "offered" }, unreached: null }, { kind: "connected", machine: "local" }] })
  const spawnOnHome = async (): Promise<HTMLElement> => {
    await waitFor(() => gardenLine(MOSS))
    fireEvent.click(startPress())
    return body().getByRole("dialog", { name: "Start a Tendy in Home" })
  }
  const startWith = async (dialog: HTMLElement) => {
    await within(dialog).findByRole("button", { name: "Runs on: The garden's fallbacks" })
    fireEvent.input(within(dialog).getByRole("textbox", { name: "What it is for" }), { target: { value: "Add the products test" } })
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })))
  }
  const choose = async (dialog: HTMLElement, from: string, to: string) => {
    await act(async () => openMenu(within(dialog).getByRole("button", { name: from })))
    const offered = body().getAllByRole("menuitem").map((item) => item.textContent)
    await act(async () => fireEvent.click(body().getByRole("menuitem", { name: to })))
    return offered
  }

  test("with one machine the dialog offers no choice of where, and starts on the parent's machine", async () => {
    const { client } = mounted({ script: STARTED, stream: [{ ...fixture(), machines: [{ kind: "here", machine: "local", newHome: { kind: "offered" }, unreached: null }] }] })
    const dialog = await spawnOnHome()
    expect(within(dialog).queryByText("Machine")).toBeNull()
    await startWith(dialog)
    expect(callsTo(client, "tendies.start")).toEqual([{ role: "builder", parent: JUNIPER, name: null, brief: "Add the products test", machine: "local", route: null, once: null }])
  })

  test("with two it offers each machine, the parent's chosen at first, and the start goes to the machine chosen", async () => {
    const { client } = mounted({ stream: [fixture()], script: STARTED })
    const dialog = await spawnOnHome()
    expect(await choose(dialog, "the machine you sit at · this machine", "devbox")).toEqual(["the machine you sit at · this machine", "devbox"])
    await startWith(dialog)
    expect(callsTo(client, "tendies.start")).toEqual([{ role: "builder", parent: JUNIPER, name: null, brief: "Add the products test", machine: "devbox", route: null, once: null }])
  })

  test("a Tendy spawned under one on devbox has devbox chosen at first", async () => {
    const { client } = mountedOn({ script: STARTED }, openingOf([{ kind: "tendy", tendy: EMBER }], { kind: "tendy", tendy: EMBER }), { runs: [] })
    await waitFor(() => expect(selected()).toBe("Poppy"))
    fireEvent.click(startPress())
    const dialog = body().getByRole("dialog", { name: "Start a Tendy in Poppy" })
    expect(within(dialog).getByRole("button", { name: "devbox" })).toBeDefined()
    await startWith(dialog)
    expect(callsTo(client, "tendies.start")).toEqual([{ role: "builder", parent: EMBER, name: null, brief: "Add the products test", machine: "devbox", route: null, once: null }])
  })

  test("a machine whose link is down is still offered and says so, and choosing it is answered by the daemon's refusal, in the dialog", async () => {
    const why = "the link to devbox is down, so tendies.start got no answer"
    mounted({ script: { ...NO_TRANSCRIPT, "tendies.start": () => failed(503, "machine", why) }, stream: [linkDownFixture()] })
    const dialog = await spawnOnHome()
    expect(await choose(dialog, "the machine you sit at · this machine", `devbox · ${LAST}`)).toEqual(["the machine you sit at · this machine", `devbox · ${LAST}`])
    await startWith(dialog)
    expect(within(dialog).getByText(why)).toBeDefined()
  })

  test("from devbox with the link to Home down, Home's Tendies say they are as last heard, and a frame in which the link is back removes the words", async () => {
    const { client } = mounted({ stream: [fromDevboxFixture()] })
    await waitFor(() => gardenLine(MOSS))
    expect(heardOn(MOSS)).toEqual(LAST)
    act(() => client.show(connectedFromDevbox()))
    await waitFor(() => expect(heardOn(MOSS)).toBeNull())
  })

  test("the settings page read from devbox says above Home's settings that they are as last heard, and when, until the link is back", async () => {
    const { client } = mountedOn({ stream: [fromDevboxFixture()] }, openingOf([{ kind: "settings" }], { kind: "settings" }), { runs: [] })
    const panel = await body().findByRole("tabpanel", { name: "Settings" })
    fireEvent.click(within(panel).getByRole("tab", { name: "Home and gardens" }))
    const line = () => panel.querySelector("[data-heard]")
    expect([line()?.textContent, line()?.querySelector("svg") !== null]).toEqual(["Home's settings as last heard 5m ago.", true])
    act(() => client.show(connectedFromDevbox()))
    await waitFor(() => expect(line()).toBeNull())
  })

  test("the settings page at Home says nothing new while a link to another machine is down", async () => {
    mountedOn({ stream: [linkDownFixture()] }, openingOf([{ kind: "settings" }], { kind: "settings" }), { runs: [] })
    const panel = await body().findByRole("tabpanel", { name: "Settings" })
    fireEvent.click(within(panel).getByRole("tab", { name: "Home and gardens" }))
    expect(panel.querySelector("[data-heard]")).toBeNull()
  })
})

describe("a question from a Tendy you are not looking at", () => {
  const EMBER = TendyId.spelled("t-ember")
  const askFrom = (data: Data, from: TendyId, id: string, words: string): Data => ({
    ...data,
    asks: [...data.asks, { ...data.asks[0]!, id: AskId.spelled(id), from, questions: [{ question: words, options: [], several: false, ownWords: "shown" }] }],
  })

  const alerted = (opening: Opening, alerts: (world: Alerted) => Alerts) => {
    const client = fakeClient({ live: [], reachable: true, script: NO_TRANSCRIPT, stream: [fixture()] })
    const world: Alerted = { notes: [], focused: true, listeners: new Set() }
    render(
      <GardenApp
        stashes={bubblesFolded}
        stored={fakeStored()}
        starts={memoryNotes().notes}
        client={client}
        clock={manualClock(FIXTURE_NOW)}
        every={manualEvery().every}
        opening={opening}
        viewer={{ timeZone: "UTC", locale: "en-US" }}
        outside={{ open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }) }}
        leaves={{ random: () => 0, still: () => false }}
        appearance={RESTING_APPEARANCE}
        ids={seqIds()}
        scroll={fakeScroll()} visibility={fakeVisibility()}
        files={pickingNothing}
        reveal={revealInBrowser}
        alerts={alerts(world)}
        updates={null} overlay={null}
        screens={DESK_SCREENS}
        reach={WINDOW_REACH}
        platform="other"
      />,
    )
    const show = (data: Data) => act(async () => client.show(data))
    return { client, world, show }
  }

  type Alerted = { readonly notes: AskNote[]; focused: boolean; readonly listeners: Set<() => void> }

  const mainAlerts = (world: Alerted): Alerts => ({
    kind: "main",
    notifier: { notify: async (note) => void world.notes.push(note) },
    focus: {
      focused: () => world.focused,
      onFocus: (listener) => {
        world.listeners.add(listener)
        return () => world.listeners.delete(listener)
      },
    },
  })

  const notices = () => [...document.querySelectorAll<HTMLElement>("[data-ask-notice]")]

  test("a refusal Safety raised, which waits as an assumption, raises a corner notice as any ask does, and Tend goes to it next", async () => {
    const refused = (data: Data): Data => ({
      ...data,
      waiting: [],
      asks: [{ ...fixture().asks[0]!, id: AskId.spelled("ask-refused"), from: EMBER, questions: [{ question: 'Safety refused "make deploy-docs": let it run?', options: ["Allow once", "Always allow", "Refuse"].map((label) => ({ label, consequence: label, lean: false, whole: null })), several: false, ownWords: "none" }], wait: { kind: "assumption", assumption: "it did not run" } }],
    })
    const { show } = alerted(HOME_OPENING, mainAlerts)
    await waitFor(() => expect(document.querySelector("[data-app]")).not.toBeNull())
    await show({ ...fixture(), waiting: [], asks: [] })
    await show(refused(describedAs(fixture(), JUNIPER, OWN_ASKS)))
    const said = notices().map((notice) => notice.textContent ?? "")
    await clicked(tendPress())
    expect([said.length, said[0]?.includes('Safety refused "make deploy-docs"'), selected()]).toEqual([1, true, "Poppy"])
  })

  test("the main window tells the system once when a machine crosses into out of reach and once when it is back; a window of one board tells nothing", async () => {
    const away = (alerting: boolean): Data => ({ ...linkDownFixture(), machines: [{ kind: "here", machine: "local", newHome: { kind: "offered" }, unreached: null }, { kind: "notConnected", machine: "devbox", lastConnected: null, reach: { kind: "down", since: "2026-11-11T11:00:00.000Z", cause: "no connection could be opened", alerting }, redials: true }] })
    const main = alerted(HOME_OPENING, mainAlerts)
    await waitFor(() => expect(document.querySelector("[data-app]")).not.toBeNull())
    await main.show(away(false))
    await main.show(away(true))
    await main.show(fixture())
    expect(main.world.notes).toEqual([
      { title: "devbox is out of reach", body: "devbox has been out of reach since 11:00 AM: no connection could be opened." },
      { title: "devbox is back", body: "Tend reaches it again." },
    ])
    cleanup()
    const board = alerted(HOME_OPENING, () => NO_ALERTS)
    await waitFor(() => expect(document.querySelector("[data-app]")).not.toBeNull())
    await board.show(away(true))
    await board.show(fixture())
    expect(board.world.notes).toEqual([])
  })

  test("raises a corner notice whose Open shows that Tendy's tab with its ask card on the page, and none for a Tendy shown in a pane", async () => {
    const { show } = alerted(openingOf([{ kind: "tendy", tendy: MOSS }], { kind: "tendy", tendy: MOSS }), mainAlerts)
    await waitFor(() => expect(document.querySelector("[data-app]")).not.toBeNull())
    await show(askFrom(fixture(), MOSS, "ask-moss", "Seen already?"))
    expect(notices()).toHaveLength(0)
    await show(askFrom(askFrom(fixture(), MOSS, "ask-moss", "Seen already?"), EMBER, "ask-ember", "Which branch on devbox?"))
    const notice = notices()[0]!
    expect(notices()).toHaveLength(1)
    expect(notice.textContent).toContain("Which branch on devbox?")
    await act(async () => fireEvent.click(within(notice).getByRole("button", { name: "Open" })))
    await frame()
    expect(selected()).toBe(fixture().tendies.find((one) => one.id === EMBER)!.name)
    expect(document.querySelector("[data-asks]")!.textContent).toContain("Which branch on devbox?")
  })

  test("with the window away it posts to the system, and coming back to several opens Home, where Needs you lists them, a far Tendy's too", async () => {
    const { world, show } = alerted(HOME_OPENING, mainAlerts)
    await waitFor(() => expect(document.querySelector("[data-app]")).not.toBeNull())
    await act(async () => fireEvent.click(within(document.querySelector<HTMLElement>("[data-shell-side]")!).getByRole("button", { name: "Settings" })))
    world.focused = false
    await show(askFrom(askFrom(fixture(), EMBER, "ask-ember", "Which branch on devbox?"), MOSS, "ask-moss", "Ship it?"))
    const ember = fixture().tendies.find((one) => one.id === EMBER)!.name
    expect(world.notes).toEqual([
      { title: ember, body: "Waiting: Which branch on devbox?" },
      { title: fixture().tendies.find((one) => one.id === MOSS)!.name, body: "Waiting: Ship it?" },
    ])
    world.focused = true
    await act(async () => world.listeners.forEach((listener) => listener()))
    await frame()
    expect(selected()).toBe("Home")
    expect(notices()).toHaveLength(0)
    expect(document.querySelector("[data-plots]")!.textContent).toContain("Which branch on devbox?")
  })

  test("an ask's notice sits in the frame over the garden, not fixed to the window, and Start a Tendy still opens its sheet", async () => {
    const { show } = alerted(HOME_OPENING, mainAlerts)
    await waitFor(() => expect(document.querySelector("[data-app]")).not.toBeNull())
    await show(askFrom(fixture(), EMBER, "ask-ember", "Which branch on devbox?"))
    const notice = notices()[0]!
    const place = notice.closest<HTMLElement>("[data-shell-toast]")
    expect([place?.closest("[data-shell]") !== null, notice.closest(".fixed") === null]).toEqual([true, true])
    fireEvent.click(startPress())
    expect(body().getByRole("dialog", { name: "Start a Tendy in Home" })).toBeDefined()
  })

  test("a tab in a window of its own raises no corner notice and posts nothing", async () => {
    const { show } = alerted(openingOf([], { kind: "home" }), () => NO_ALERTS)
    await waitFor(() => expect(document.querySelector("[data-app]")).not.toBeNull())
    await show(askFrom(fixture(), EMBER, "ask-ember", "Which branch on devbox?"))
    expect(notices()).toHaveLength(0)
    expect(document.querySelector("[data-ask-notices]")).toBeNull()
  })
})

describe("an ended Tendy's conversation", () => {
  const YARROW = TendyId.spelled("t-yarrow")
  const BRACKEN = TendyId.spelled("t-bracken")
  const RECEIPT = { id: "0a13cbcf", name: "sheet.csv", bytes: 2048 }
  const at = "2026-11-11T11:00:00.000Z"
  const rowsFor = (from: number, to: number): Row[] =>
    Array.from({ length: to - from }, (_, index) => ({ n: from + index, at, row: { kind: "agent", words: `line ${from + index}`, ended: { kind: "whole" } } satisfies TranscriptRow }))
  const gave: Row = { n: 60, at, row: { kind: "tool", tool: GIVE_CALL, input: { kind: "said", input: { path: "/work/sheet.csv" } }, output: JSON.stringify({ kind: "done", done: RECEIPT }), outcome: { kind: "done" }, cut: { kind: "whole" }, edits: NO_EDITS } }
  const record = { kind: "done", id: "d-1", give: RECEIPT.id, machine: "devbox", tendy: YARROW, named: "Yarrow", name: "sheet.csv", label: null, bytes: 2048, at, path: "/Users/person/Downloads/Tend/yarrow/sheet.csv" }

  const archiveOpen = async (script: Script) => {
    const client = fakeClient({ live: [], reachable: true, stream: [fixture()], script: { ...NO_TRANSCRIPT, "tendies.archived": () => answered(archivedFixture()), ...script } })
    render(
      <GardenApp
        stashes={bubblesFolded}
        stored={fakeStored()}
        starts={memoryNotes().notes}
        client={client}
        clock={manualClock(FIXTURE_NOW)}
        every={manualEvery().every}
        opening={openingOf([{ kind: "archive" }], { kind: "archive" })}
        viewer={{ timeZone: "UTC", locale: "en-US" }}
        outside={{ open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }) }}
        leaves={{ random: () => 0, still: () => false }}
        appearance={RESTING_APPEARANCE}
        ids={seqIds()}
        scroll={fakeScroll()} visibility={fakeVisibility()}
        files={pickingNothing}
        reveal={revealInBrowser}
        alerts={NO_ALERTS}
        updates={null} overlay={null}
        screens={DESK_SCREENS}
        reach={WINDOW_REACH}
        platform="other"
      />,
    )
    await waitFor(() => expect(document.querySelector('[data-archive-row="t-yarrow"]')).not.toBeNull())
    return client
  }

  const read = async (tendy: TendyId) => {
    await act(async () => fireEvent.click(within(document.querySelector(`[data-archive-row="${tendy}"]`) as HTMLElement).getByRole("button", { name: "Read" })))
    await waitFor(() => expect(document.querySelector("[data-ended]")).not.toBeNull())
    await act(async () => frame())
  }

  test("Read opens its tab: its rows, read only, with earlier pages as a live one pages, and in place of the box who ended it, when and why, with Restore", async () => {
    const client = await archiveOpen({
      "tendies.transcript": (input) => {
        const asked = (input as { readonly at: { readonly kind: string; readonly row: number } | null }).at
        if (asked === null) return answered({ rows: [...rowsFor(50, 60), gave], older: { kind: "before", row: 50 }, newer: null })
        return answered({ rows: rowsFor(40, 50), older: null, newer: { kind: "after", row: 49 } })
      },
      "downloads.list": () => answered([record]),
      "tendies.restore": () => answered({ kind: "done", done: { restored: YARROW } }),
    })
    await read(YARROW)
    const surface = document.querySelector("[data-ended]") as HTMLElement
    expect(selected()).toBe("Yarrow")
    expect(surface.textContent).toContain("line 59")
    expect(surface.querySelector("[data-ended-line]")!.textContent).toContain("Yarrow was archived 10m ago by itself: Nothing left to fix.")
    expect([surface.querySelector("textarea"), surface.querySelector("[data-conversation-asks]"), within(surface).queryByRole("button", { name: /Edit|Steer now|Send/ })]).toEqual([null, null, null])
    await waitFor(() => expect(within(surface).getByRole("button", { name: "Download again" })).toBeDefined())
    await act(async () => fireEvent.click(within(surface).getByRole("button", { name: /earlier/i })))
    await waitFor(() => expect(surface.textContent).toContain("line 40"))
    expect(callsTo(client, "tendies.transcript")).toEqual([{ tendy: YARROW, at: null }, { tendy: YARROW, at: { kind: "before", row: 50 } }])
    await act(async () => fireEvent.click(within(surface.querySelector("[data-ended-line]") as HTMLElement).getByRole("button", { name: "Restore" })))
    expect(callsTo(client, "tendies.restore")).toEqual([{ tendy: YARROW }])
  })

  test("a switch in its rows names each program as its garden's list shows it, read from the machine it ran on", async () => {
    const switched: Row = { n: 3, at, row: { kind: "switched", from: { program: ProgramName.spelled("claude-box"), credential: null, model: "opus-x", effort: null }, to: { program: ProgramName.spelled("pi-box"), credential: null, model: null, effort: null }, caveats: [] } }
    const entry = (name: string, kind: string, shown: string) => ({ name, kind, shown, on: true, models: null, accounts: [] })
    const client = await archiveOpen({
      "tendies.transcript": () => answered({ rows: [switched], older: null, newer: null }),
      "tendies.picks": () => answered({ entries: [entry("claude-box", "claude-code", "Claude Code"), entry("pi-box", "pi", "Pi")], ladders: [] }),
    })
    await read(YARROW)
    const surface = document.querySelector("[data-ended]") as HTMLElement
    await waitFor(() => expect(surface.querySelector("[data-switch-routes]")?.textContent).toBe("Claude Code · opus-x→Pi · the program's own choice"))
    expect(callsTo(client, "tendies.picks")).toContainEqual({ kind: "garden", garden: "t-fern", machine: "devbox" })
  })

  test("a Tendy whose earlier life was not kept is read with no Restore, and one neither live nor archived keeps today's words", async () => {
    await archiveOpen({ "tendies.transcript": () => answered({ rows: rowsFor(0, 3), older: null, newer: null }) })
    await read(BRACKEN)
    const line = document.querySelector("[data-ended-line]") as HTMLElement
    expect(within(line).queryByRole("button", { name: "Restore" })).toBeNull()
    expect(line.textContent).toContain("Archived before Tend kept what a restore needs")
  })
})

describe("a machine out of reach, on the page", () => {
  const REACH_CAUSE = "no connection could be opened"
  const outOf = (data: Data, alerting: boolean): Data => ({
    ...data,
    machines: data.machines.map((one) => (one.kind === "notConnected" && one.reach.kind === "down" ? { ...one, reach: { ...one.reach, alerting } } : one)),
  })
  const banners = (): readonly string[] => [...document.querySelectorAll("[data-out-of-reach]")].map((one) => one.textContent ?? "")
  const EMBER = TendyId.spelled("t-ember")

  test("an alerting machine draws its banner above the board, whose press redials that machine and shows a refusal in the strip", async () => {
    const { client } = mounted({ stream: [outOf(linkDownFixture(), true)], script: { ...NO_TRANSCRIPT, "machines.press": () => failed(409, "invalid", "Tend links no machine devbox") } })
    await waitFor(() => expect(banners()).toEqual([`devbox has been out of reach since 11:25 AM: ${REACH_CAUSE}.Try again now`]))
    expect(document.querySelector("[data-out-of-reach]")!.compareDocumentPosition(body().getByRole("tabpanel", { name: "Home" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await act(async () => void fireEvent.click(body().getByRole("button", { name: "Try again now" })))
    expect(callsTo(client, "machines.press")).toEqual([{ machine: "devbox", verb: "reconnect" }])
    await waitFor(() => expect(strip()?.textContent).toContain("Tend links no machine devbox"))
  })

  test("nothing is drawn for a machine away less than ten minutes, and the machine you sit at draws the machine you sit at without the press", async () => {
    mounted({ stream: [outOf(linkDownFixture(), false)] })
    await waitFor(() => gardenLine(MOSS))
    expect(banners()).toEqual([])
    cleanup()
    mounted({ stream: [outOf(fromDevboxFixture(), true)] })
    await waitFor(() => expect(banners()).toEqual(["the machine you sit at has been out of reach since 11:25 AM: it has not reached this machine again."]))
    expect(body().queryByRole("button", { name: "Try again now" })).toBeNull()
  })

  test("a conversation with a Tendy on a machine away past two minutes says so, with Retry, in place of its own line's banner", async () => {
    const { client } = mountedOn({ stream: [outOf(linkDownFixture(), false)], script: { ...NO_TRANSCRIPT, "machines.press": () => answered({ kind: "done", done: { redialled: "devbox" } }) } }, openingOf([{ kind: "tendy", tendy: EMBER }], { kind: "tendy", tendy: EMBER }), { runs: [] })
    fireEvent.click(await body().findByRole("button", { name: "Say something to Poppy (S)" }))
    const conversation = await body().findByRole("region", { name: "Conversation with Poppy" })
    await waitFor(() => expect(within(conversation).getByRole("alert").textContent).toBe("devbox is unreachable. This chat stopped updating.Retry"))
    await act(async () => void fireEvent.click(within(conversation).getByRole("button", { name: "Retry" })))
    expect(callsTo(client, "machines.press")).toEqual([{ machine: "devbox", verb: "reconnect" }])
  })

  test("a signed-out machine's Sign in, once the daemon gives the page's address, draws its link above the frame, and the link opens that address through the window", async () => {
    const PAGE = "https://sign-in.example.test/authorize?client=box"
    const STARTED: SignInStarted = { key: "k-box", page: { kind: "anywhere", url: PAGE }, code: { kind: "asked" } }
    const signedOut = (data: Data): Data => ({
      ...data,
      machines: data.machines.map((one) => (one.kind === "notConnected" && one.reach.kind === "down" ? { ...one, reach: { kind: "signedOut", since: one.reach.since, cause: "its sign-in has run out", alerting: true } } : one)),
    })
    const opened: string[] = []
    let open: SignInOpen | null = null
    const script: Script = {
      ...NO_TRANSCRIPT,
      "machines.signIn.underWay": () => answered(open),
      "machines.signIn.begin": () => {
        open = { started: STARTED, standing: { step: 0, status: { kind: "waiting" } } }
        return answered(STARTED)
      },
    }
    const { clock } = mountedWith({ stream: [signedOut(linkDownFixture())], script }, HOME_OPENING, { runs: [] }, null, "other", WINDOW_REACH, { ...NOWHERE_OUTSIDE, open: (href) => void opened.push(href) })
    await act(async () => void fireEvent.click(await body().findByRole("button", { name: "Sign in" })))
    await waited(clock, 2_000)
    const link = body().queryByRole("link", { name: "Open the sign-in page" })
    const drawn = { failed: document.querySelector("[data-could-not-draw]")?.textContent ?? null, link: link?.getAttribute("href") ?? null, frame: document.querySelector("[data-frame-host]") !== null }
    expect(drawn).toEqual({ failed: null, link: PAGE, frame: true })
    await act(async () => void fireEvent.click(body().getByRole("link", { name: "Open the sign-in page" })))
    expect(opened).toEqual([PAGE])
  })
})

describe("an update line that cannot draw", () => {
  test("costs only its own line: the out-of-reach banner and the frame still stand", async () => {
    const unreadable = {
      revision: 1,
      get phase(): "idle" {
        throw new Error("the snapshot cannot be read")
      },
      currentVersion: "0.1.1", version: null, token: null, downloaded: null, total: null, message: null, notes: null, staged: null, waiting: null, kept: null,
    } satisfies UpdateSnapshot
    const port: UpdatesPort = { state: async () => unreadable, install: async () => unreadable, switchNow: async () => unreadable, retry: async () => unreadable, subscribe: async () => () => {}, builds: async () => ({ kind: "same", build: "0.1.1+aaaaaaaaaaaa" }), restart: async () => {} }
    const away: Data = { ...linkDownFixture(), machines: linkDownFixture().machines.map((one) => (one.kind === "notConnected" && one.reach.kind === "down" ? { ...one, reach: { ...one.reach, alerting: true } } : one)) }
    mountedWith({ stream: [away] }, HOME_OPENING, { runs: [] }, port, "other", WINDOW_REACH, NOWHERE_OUTSIDE)
    await waitFor(() => expect(document.querySelector("[data-could-not-draw]")).not.toBeNull())
    expect({
      line: document.querySelector("[data-could-not-draw]")?.textContent,
      banner: document.querySelector('[data-out-of-reach="devbox"]') !== null,
      home: body().queryByRole("tabpanel", { name: "Home" }) !== null,
      window: document.querySelector("[data-could-not-draw-window]"),
    }).toEqual({ line: "The update line could not draw: the snapshot cannot be read", banner: true, home: true, window: null })
  })
})

describe("leaving", () => {
  const PALE_RUSH = TendyId.spelled("t-pale-rush")
  const FERN = TendyId.spelled("t-fern")
  const tabNames = (): readonly string[] => [...document.querySelectorAll('[role="tab"]')].map((one) => one.textContent?.trim() ?? "")
  const REFUSED = "Thistle is still starting: end it once it has started"

  test("Archive takes a Tendy off the page before the daemon answers and closes its tab; a refusal brings them back, but not the tab", async () => {
    const { client } = mountedOn({ script: { ...NO_TRANSCRIPT, "tendies.end": () => failed(409, "invalid", REFUSED) } }, openingOf([{ kind: "tendy", tendy: REED }], { kind: "home" }), { runs: [] })
    await waitFor(() => expect(gardenLine(REED)).not.toBeNull())
    expect(tabNames()).toContain("Thistle")
    const release = client.holds()
    await menuOf(gardenLine(REED), "Archive")
    expect([gardenLine(REED) === null, tabNames().includes("Thistle")]).toEqual([true, false])
    await act(async () => release())
    await waitFor(() => expect(gardenLine(REED)).not.toBeNull())
    expect([strip()?.textContent?.includes(REFUSED), tabNames().includes("Thistle")]).toEqual([true, false])
  })

  test("an answer that waits brings it back, and an ended Tendy stays gone once the data no longer lists it", async () => {
    const ending = { answer: waiting("call-9", "devbox") }
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.end": () => ending.answer } })
    await waitFor(() => expect(gardenLine(REED)).not.toBeNull())
    await menuOf(gardenLine(REED), "Archive")
    await waitFor(() => expect(gardenLine(REED)).not.toBeNull())
    ending.answer = answered({ kind: "done", done: { ended: REED } })
    const release = client.holds()
    await menuOf(gardenLine(REED), "Archive")
    expect(gardenLine(REED)).toBeNull()
    await act(async () => release())
    expect(gardenLine(REED)).toBeNull()
    const without = fixture()
    await act(async () => client.show({ ...without, tendies: without.tendies.filter((one) => one.id !== REED && one.id !== PALE_RUSH) }))
    expect(gardenLine(REED)).toBeNull()
  })

  test("a Tendy with Tendies under it that are not its helpers stays on the page, and the daemon's refusal says why", async () => {
    const UNDER = "Fern has Tendies under it that have not ended: Poppy"
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.end": () => failed(409, "invalid", UNDER) } })
    await waitFor(() => expect(gardenLine(FERN)).not.toBeNull())
    const release = client.holds()
    await menuOf(gardenLine(FERN), "Archive")
    expect(gardenLine(FERN)).not.toBeNull()
    await act(async () => release())
    await waitFor(() => expect(strip()?.textContent).toContain(UNDER))
  })
})

describe("a Tendy's terminal in its tab", () => {
  const shellSaid = (said: readonly string[]): Script["terminals.read"] => {
    const reads = [...said.map((text) => answered({ kind: "output", chunks: [btoa(text)] })), answered({ kind: "closed" })]
    return () => reads.shift() ?? answered({ kind: "closed" })
  }
  const TERMINAL: Script = { ...NO_TRANSCRIPT, "terminals.open": () => answered({ machine: "local" }), "terminals.read": shellSaid(["Moss$ "]), "tendies.end": () => answered({ kind: "done", done: { ended: MOSS } }) }

  test("a row's Open terminal opens the Tendy's terminal in a tab named for it, on a fresh lease; a shell that exits shows closed with Retry; archiving the Tendy closes the tab", async () => {
    const { client } = mounted({ script: TERMINAL })
    await waitFor(() => gardenLine(MOSS))
    await menuOf(gardenLine(MOSS), "Open terminal")

    await waitFor(() => expect(selected()).toBe("Terminal · Moss"))
    await waitFor(() => expect(document.querySelector("[data-terminal-state]")?.getAttribute("data-terminal-state")).toBe("closed"))
    const [opened] = callsTo(client, "terminals.open") as readonly { readonly tendy: string; readonly lease: string; readonly rows: number; readonly cols: number }[]
    expect([opened!.tendy, /^id-\d+$/.test(opened!.lease)]).toEqual([MOSS, true])
    expect(callsTo(client, "terminals.read").every((input) => JSON.stringify(input) === JSON.stringify({ tendy: MOSS, lease: opened!.lease }))).toBe(true)
    expect(within(body().getByRole("tabpanel", { name: "Terminal · Moss" })).getByRole("status").textContent).toContain("closed · ")
    expect(within(body().getByRole("tabpanel", { name: "Terminal · Moss" })).getByRole("button", { name: "Retry" })).toBeDefined()

    await act(async () => {
      fireEvent.click(body().getByRole("tab", { name: /^Home/ }))
      await frame()
    })
    await menuOf(gardenLine(MOSS), "Archive")
    await waitFor(() => expect(body().queryByRole("tab", { name: /Terminal · Moss/ })).toBeNull())
  })

  test("the terminal tab of Home is named Home, and a terminal tab whose Tendy is gone is dropped from a kept layout", async () => {
    const terminal = { kind: "terminal", tendy: JUNIPER } as const
    const gone = { kind: "terminal", tendy: TendyId.spelled("t-gone") } as const
    const kept = JSON.stringify({ panes: { kind: "leaf", id: 1, tabs: [{ kind: "home" }, terminal, gone], active: terminal, trail: { entries: [terminal], at: 0 } }, focus: 1, minted: 1, tree: "shown" })
    mountedOn({ script: TERMINAL }, { ...HOME_OPENING, place: { read: () => kept, write: () => {} } }, { runs: [] })
    await waitFor(() => expect(selected()).toBe("Terminal · Home"))
    await waitFor(() => expect(body().getAllByRole("tab").map((tab) => tab.textContent!.trim())).toEqual(["Home", "Terminal · Home"]))
  })
})

describe("the frame round the gardens", () => {
  const frameOf = () => document.querySelector("[data-shell]") as HTMLElement
  const DESCRIBED = 'root = Stack("stack", [Press("Ship it", "check", @Do("Ship the kitchen now."))])'
  const describing = (): Data => ({ ...fixture(), descriptions: [{ tendy: MOSS, text: DESCRIBED, kit: 1 }] })

  test("the tree of gardens sits at its side with Jump at its top, the gardens in their tabs in its body, and the garden's Tendy in its corner", async () => {
    mounted({})
    expect(await body().findByRole("navigation", { name: "Gardens" })).toBeDefined()
    expect(within(sideTree()).getByRole("treeitem", { name: "Home" }).getAttribute("aria-current")).toBe("page")
    expect(within(body().getByRole("navigation", { name: "Gardens" })).getByRole("button", { name: /^Jump/ })).toBeDefined()
    expect(within(within(frameOf()).getByRole("main")).getByRole("tabpanel", { name: "Home" })).toBeDefined()
    expect(await within(frameOf()).findByRole("button", { name: "Say something to Juniper (S)" })).toBeDefined()
  })

  test("Home's Tendy called Tendy is Tendy wherever its own name shows, and the place stays Home in the tree, the path and the tab", async () => {
    mountedIn(MOSS, { stream: [{ ...fixture(), tendies: fixture().tendies.map((one) => (one.id === JUNIPER ? { ...one, name: "Tendy" } : one)) }], script: NO_TRANSCRIPT })
    expect(await body().findByRole("navigation", { name: "Gardens" })).toBeDefined()
    const where = within(frameOf()).getByRole("navigation", { name: "Where you are" })
    expect(where.textContent).toBe("Home")
    fireEvent.click(body().getByRole("tab", { name: /^Home/ }))
    expect([within(sideTree()).getAllByRole("treeitem", { name: "Home" }).length, within(within(frameOf()).getByRole("main")).getAllByRole("tabpanel", { name: "Home" }).length]).toEqual([1, 1])
    fireEvent.click(await within(frameOf()).findByRole("button", { name: "Say something to Tendy (S)" }))
    expect(body().getByRole("dialog", { name: "Talking to Tendy" })).toBeDefined()
    expect(within(sideTree()).queryByRole("treeitem", { name: "Tendy" })).toBeNull()
  })

  test("a garden pressed in the tree opens its tab, and the path and the bar follow it", async () => {
    mounted({})
    fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
    expect(selected()).toBe("Moss")
    const path = within(frameOf()).getByRole("navigation", { name: "Where you are" })
    expect(within(path).getAllByRole("button").map((step) => step.textContent)).toEqual(["Home"])
    expect(await within(frameOf()).findByRole("button", { name: "Say something to Moss (S)" })).toBeDefined()
  })

  test("with Settings, Health, the kit, the archive or a terminal in view, no line says where you are and the tree marks no garden as where you are", async () => {
    const pages: readonly OpenTab[] = [{ kind: "settings" }, { kind: "health" }, { kind: "kit" }, { kind: "archive" }, { kind: "terminal", tendy: MOSS }]
    const said: (readonly string[])[] = []
    for (const page of pages) {
      mountedOn({}, openingOf([page], page), { runs: [] })
      await waitFor(() => expect(frameOf().querySelector('nav[aria-label="Gardens"]')).not.toBeNull())
      await act(async () => {})
      const path = frameOf().querySelector('nav[aria-label="Where you are"]')
      const gardenHere = frameOf().querySelector('nav[aria-label="Gardens"]')!.querySelector('[role="treeitem"][aria-current="page"]') !== null
      said.push([selected(), path === null ? "no path" : "a path", gardenHere ? "a garden here" : "no garden here"])
      cleanup()
    }
    expect(said).toEqual([
      ["Settings", "no path", "no garden here"],
      ["Health", "no path", "no garden here"],
      ["The kit", "no path", "no garden here"],
      ["Archive", "no path", "no garden here"],
      ["Terminal · Moss", "no path", "no garden here"],
    ])
  })

  test("the bubble holds the garden's own conversation, and what is sent there reaches that Tendy", async () => {
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.say": () => answered({ kind: "done", done: { delivered: true } }) } })
    fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
    fireEvent.click(await within(frameOf()).findByRole("button", { name: "Say something to Moss (S)" }))
    const talk = body().getByRole("dialog", { name: "Talking to Moss" })
    expect(within(talk).getByRole("region", { name: "Conversation with Moss" })).toBeDefined()
    const box = (await within(talk).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: "put jam on the shelf" } })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(callsTo(client, "tendies.say")).toEqual([{ tendy: MOSS, words: "put jam on the shelf", id: "id-1", goes: "now", files: [] }]))
  })

  test("on a far machine that holds Home while the machine that dials it has never connected, the page shows Home and what is sent reaches a Tendy", async () => {
    const data = fromDevboxFixture()
    const far: Data = {
      ...data,
      tendies: data.tendies.map((one) => (one.parent === null ? { ...one, machine: "devbox" } : one)),
      machines: [{ kind: "here", machine: "devbox", newHome: { kind: "runs", machine: "devbox" }, unreached: null }, { kind: "notConnected", machine: "local", lastConnected: null, reach: { kind: "trying" }, redials: false }],
    }
    const { client } = mounted({ stream: [far], script: { ...NO_TRANSCRIPT, "tendies.say": () => answered({ kind: "done", done: { delivered: true } }) } })
    fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
    expect(document.querySelector("[data-home-out]")).toBeNull()
    fireEvent.click(await within(frameOf()).findByRole("button", { name: "Say something to Moss (S)" }))
    const box = (await within(body().getByRole("dialog", { name: "Talking to Moss" })).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: "put jam on the shelf" } })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(callsTo(client, "tendies.say")).toEqual([{ tendy: MOSS, words: "put jam on the shelf", id: "id-1", goes: "now", files: [] }]))
  })

  test("with Home out of reach, Home's machine rows to try again, the garden here opens and takes words, the other is faint, and Move Home here claims Home", async () => {
    const data = fixture()
    const home = data.tendies.find((one) => one.parent === null)!
    const gardens = data.tendies.filter((one) => one.parent === home.id).map((one) => ({ id: one.id, name: one.name, role: one.role, stands: one.id === MOSS ? ("here" as const) : ("faint" as const) }))
    const away: Data = {
      ...data,
      machines: [
        { kind: "here", machine: "devbox", newHome: { kind: "runs", machine: "local" }, unreached: { on: "local", gardens, movable: true } },
        { kind: "notConnected", machine: "local", lastConnected: null, reach: { kind: "down", since: "2026-11-11T11:25:00.000Z", cause: "no route", alerting: true }, redials: true },
      ],
    }
    const { client } = mounted({ stream: [away], script: { ...NO_TRANSCRIPT, "machines.links": () => answered([]), "tendies.say": () => answered({ kind: "done", done: { delivered: true } }), "tendies.claimHome": () => answered({ kind: "done", done: { claimed: "devbox" } }) } })
    const out = await outSeen()
    const screen = document.querySelector<HTMLElement>("[data-home-out]")!
    const stands = [...screen.querySelectorAll<HTMLElement>("[data-out-garden]")].map((one) => [one.dataset.outGarden, one.dataset.stands])
    await act(async () => void fireEvent.click(body().getByRole("button", { name: "Move Home here" })))
    expect([out, screen.dataset.moveHere, stands, callsTo(client, "tendies.claimHome")]).toEqual([
      { out: "unreached", newHome: "waits", rows: [["local", "notConnected"]] },
      "offered",
      [["t-moss", "here"], ["t-fern", "faint"]],
      [{}],
    ])
    fireEvent.click(screen.querySelector<HTMLElement>('[data-out-garden="t-moss"]')!)
    fireEvent.click(await within(frameOf()).findByRole("button", { name: "Say something to Moss (S)" }))
    const box = (await within(body().getByRole("dialog", { name: "Talking to Moss" })).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: "put jam on the shelf" } })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(callsTo(client, "tendies.say")).toEqual([{ tendy: MOSS, words: "put jam on the shelf", id: "id-1", goes: "now", files: [] }]))
  })

  test("a garden whose Tendy wrote a description is drawn from it, and a press there reaches that Tendy", async () => {
    const { client } = mounted({ stream: [describing()], script: { ...NO_TRANSCRIPT, "gardens.press": () => answered({ kind: "done", done: { told: MOSS } }) } })
    fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
    fireEvent.click(await within(within(frameOf()).getByRole("main")).findByRole("button", { name: "Ship it" }))
    await waitFor(() => expect(callsTo(client, "gardens.press")).toEqual([{ tendy: MOSS, word: "Ship it", what: "Ship the kitchen now.", done: { kind: "pressed" } }]))
  })

  test("a press the daemon refuses says why in the strip", async () => {
    mounted({ stream: [describing()], script: { ...NO_TRANSCRIPT, "gardens.press": () => answered({ kind: "refused", refusal: { kind: { kind: "denied" }, why: "That press is not in Moss's description any more." } }) } })
    fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
    fireEvent.click(await within(within(frameOf()).getByRole("main")).findByRole("button", { name: "Ship it" }))
    await waitFor(() => expect(strip()?.textContent).toContain("That press is not in Moss's description any more."))
  })

  test("a Tendy's Overlay dims only its garden's panel, and Esc or a press on the dim puts it away until its text changes, still telling the Tendy", async () => {
    const covering = 'root = Stack("stack", [Overlay("Tend needs you to sign in again", @Do("closed"), [Text("Your session expired.")])])'
    const { client } = mounted({ stream: [{ ...fixture(), descriptions: [{ tendy: MOSS, text: covering, kit: 1 }] }], script: { ...NO_TRANSCRIPT, "gardens.press": () => answered({ kind: "done", done: { told: MOSS } }) } })
    fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
    const dialog = await body().findByRole("dialog", { name: "Tend needs you to sign in again" })
    const dim = dialog.closest<HTMLElement>("[data-dimmed]")!
    expect(dim.getAttribute("data-dimmed")).toBe("garden")
    expect(dim.closest('[role="tabpanel"]')).not.toBeNull()
    fireEvent.keyDown(dialog, { key: "Escape" })
    expect(body().queryByRole("dialog", { name: "Tend needs you to sign in again" })).toBeNull()
    await waitFor(() => expect(callsTo(client, "gardens.press")).toHaveLength(1))
    expect(within(sideTree()).getByRole("treeitem", { name: "Home" })).toBeDefined()
  })

  test("a Tendy's Toast is placed in its garden's panel, not over the window", async () => {
    const toasting = 'root = Stack("stack", [Toast("Answered.", "Take back", "retry", @Do("Take it back."), @Do("Let it stand."))])'
    mounted({ stream: [{ ...fixture(), descriptions: [{ tendy: MOSS, text: toasting, kit: 1 }] }], script: NO_TRANSCRIPT })
    fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
    const toast = (await body().findByText("Answered.")).closest<HTMLElement>("[data-toast]")!
    expect(toast.getAttribute("data-toast")).toBe("garden")
    expect(toast.closest('[role="tabpanel"]')).not.toBeNull()
  })

  test("a Tendy's Overlay put away by a press on the dim comes back once its description's text changes", async () => {
    const covering = (said: string) => `root = Stack("stack", [Overlay("${said}", @Do("closed"), [Text("Here.")])])`
    const { client } = mounted({ stream: [{ ...fixture(), descriptions: [{ tendy: MOSS, text: covering("First"), kit: 1 }] }], script: { ...NO_TRANSCRIPT, "gardens.press": () => answered({ kind: "done", done: { told: MOSS } }) } })
    fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
    const dialog = await body().findByRole("dialog", { name: "First" })
    fireEvent.click(dialog.closest<HTMLElement>("[data-dimmed]")!)
    expect(body().queryByRole("dialog", { name: "First" })).toBeNull()
    await waitFor(() => expect(callsTo(client, "gardens.press")).toHaveLength(1))
    act(() => client.show({ ...fixture(), descriptions: [{ tendy: MOSS, text: covering("Second"), kit: 1 }] }))
    expect(await body().findByRole("dialog", { name: "Second" })).toBeDefined()
  })

  test("a Tendy part in a Tendy's description is its corner, drawn once, a Theme there seats nothing, and S opens that one bubble", async () => {
    const seating = 'root = Stack("stack", [Tendy(), Theme()])'
    mounted({ stream: [{ ...fixture(), descriptions: [{ tendy: MOSS, text: seating, kit: 1 }] }], script: NO_TRANSCRIPT })
    fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
    const main = within(frameOf()).getByRole("main")
    await within(main).findByRole("button", { name: "Say something to Moss (S)" })
    expect(within(main).getAllByRole("button", { name: "Say something to Moss (S)" })).toHaveLength(1)
    expect(within(main).queryByRole("button", { name: /^(Dark|Light)$/ })).toBeNull()
    act(() => {
      fireEvent.keyDown(document.body, { key: "s" })
    })
    const talk = body().getAllByRole("dialog", { name: "Talking to Moss" })
    expect(talk).toHaveLength(1)
    expect(within(talk[0]!).getByRole("region", { name: "Conversation with Moss" })).toBeDefined()
  })

  test("an Outlet in a Tendy's description seats nothing, so the garden is drawn once", async () => {
    const seating = 'root = Stack("stack", [Press("Ship it", "check", @Do("Ship the kitchen now.")), Outlet()])'
    mounted({ stream: [{ ...fixture(), descriptions: [{ tendy: MOSS, text: seating, kit: 1 }] }], script: NO_TRANSCRIPT })
    fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
    await within(within(frameOf()).getByRole("main")).findByRole("button", { name: "Ship it" })
    expect(frameOf().querySelectorAll("[data-described]")).toHaveLength(1)
    expect(within(frameOf()).getAllByRole("button", { name: "Ship it" })).toHaveLength(1)
  })
})

describe("what waits on the person in the garden in view is always drawn", () => {
  const FERN = TendyId.spelled("t-fern")
  const WREN = TendyId.spelled("t-tidal-wren")
  const main = () => within(document.querySelector<HTMLElement>("[data-shell]")!).getByRole("main")
  const shown = (data: Data, descriptions: Data["descriptions"]): Data => ({ ...data, descriptions })

  test("the templates draw every region: Home's Databases by the Listed they hold for it, and Moss's Plan that nothing else in them draws", async () => {
    mounted({ stream: [shown(fixture(), [{ tendy: JUNIPER, text: HOME_TEMPLATE, kit: 1 }, { tendy: MOSS, text: GARDEN_TEMPLATE, kit: 1 }])] })
    await waitFor(() => expect(within(main()).queryByRole("region", { name: "Databases" }) === null).toBe(false))
    expect(main().querySelector('[data-region-part="databases"]') === null).toBe(true)
    cleanup()
    mountedIn(MOSS, { stream: [shown(fixture(), [{ tendy: MOSS, text: GARDEN_TEMPLATE, kit: 1 }])] })
    await waitFor(() => expect(main().querySelector('[data-region-part="plan"]')).not.toBeNull())
  })

  test("a change proposed to a region a template's own part draws says what it changes, and its card's own Drop drops that one change", async () => {
    const { client } = mountedIn(FERN, { stream: [shown(fixture(), [{ tendy: FERN, text: GARDEN_TEMPLATE, kit: 1 }])], script: { ...NO_TRANSCRIPT, "boards.drop": () => answered({ kind: "done", done: { dropped: "p-pairing-1" } }) } })
    const change = await waitFor(() => main().querySelector<HTMLElement>('[data-proposals="canvas"]')!)
    expect(change.textContent).toBe('Proposed by Fern · removes "Page"')
    fireEvent.click(change.closest<HTMLElement>("[data-card]")!)
    fireEvent.click(within(document.body).getByRole("button", { name: 'Drop what Fern proposed: removes "Page"' }))
    await waitFor(() => expect(callsTo(client, "boards.drop")).toEqual([{ board: { kind: "tendy", tendy: FERN }, proposal: "p-pairing-1" }]))
  })

  test("while a Keep is awaited its press shows that it is going, both of the bar's change presses are off, and a second press sends nothing", async () => {
    const { client } = mountedIn(FERN, { stream: [shown(fixture(), [{ tendy: FERN, text: GARDEN_TEMPLATE, kit: 1 }])], script: { ...NO_TRANSCRIPT, "boards.keep": () => answered({ kind: "changed" }) } })
    const change = await waitFor(() => main().querySelector<HTMLElement>('[data-proposals="canvas"]')!)
    fireEvent.click(change.closest<HTMLElement>("[data-card]")!)
    const keep = within(document.body).getByRole("button", { name: 'Keep what Fern proposed: removes "Page"' })
    const drop = within(document.body).getByRole("button", { name: 'Drop what Fern proposed: removes "Page"' })
    const release = client.holds()
    await act(async () => void fireEvent.click(keep))
    const going = [keep.getAttribute("aria-busy"), keep.hasAttribute("disabled"), drop.hasAttribute("disabled"), keep.querySelector("[data-loader]") !== null]
    await act(async () => void fireEvent.click(keep))
    await act(async () => release())
    expect([going, callsTo(client, "boards.keep").length]).toEqual([["true", true, true, true], 1])
  })

  test("a Keep the daemon refuses is said beside the card's bar in the daemon's words, and the change stays proposed", async () => {
    mountedIn(FERN, { stream: [shown(fixture(), [{ tendy: FERN, text: GARDEN_TEMPLATE, kit: 1 }])], script: { ...NO_TRANSCRIPT, "boards.keep": () => answered({ kind: "refused", reasons: ["The board changed since you looked."] }) } })
    const change = await waitFor(() => main().querySelector<HTMLElement>('[data-proposals="canvas"]')!)
    fireEvent.click(change.closest<HTMLElement>("[data-card]")!)
    fireEvent.click(within(document.body).getByRole("button", { name: 'Keep what Fern proposed: removes "Page"' }))
    const said = await waitFor(() => {
      const found = document.querySelector<HTMLElement>("[data-card-bar] [role=alert]")
      expect(found).not.toBeNull()
      return found!
    })
    expect([said.textContent, strip(), main().querySelector('[data-proposals="canvas"]') !== null]).toEqual(["The board changed since you looked.", null, true])
  })

  test("a description that draws only its own words still draws its garden's question, the name its Tendy proposes, and its regions after it", async () => {
    const data = { ...fixture(), tendies: fixture().tendies.map((one) => (one.id === WREN ? { ...one, proposedName: "wren-two" } : one)) }
    mountedIn(WREN, { stream: [shown(data, [{ tendy: WREN, text: 'root = Stack("stack", [Markdown("My PR dashboard")])', kit: 1 }])] })
    expect(await within(main()).findByText("My PR dashboard")).toBeDefined()
    expect(within(main()).getByRole("heading", { name: "Cap per endpoint, or per plan?" })).toBeDefined()
    expect(within(main()).getByText("Proposes the name “wren-two”")).toBeDefined()
    expect(within(main()).getAllByRole("button", { name: /Keep/ }).length).toBeGreaterThan(0)
  })
})

describe("the design's keys", () => {
  const frameOf = () => document.querySelector("[data-shell]") as HTMLElement
  const gardenOf = () => frameOf().querySelector("[data-shell-body]") as HTMLElement
  const PLOTS = lines('root = Stack("stack", [moss, fern])', 'moss = Plot("t-moss", [Tie("waits for the rate limiter to land", "t-reed")])', 'fern = Plot("t-fern", [])')
  const plotted = (): Data => ({ ...fixture(), descriptions: [{ tendy: JUNIPER, text: PLOTS, kit: 1 }] })
  const pressed = async (key: string, target: Element = document.body) => act(async () => void fireEvent.keyDown(target, { key }))
  const placed = (element: Element, left: number, top: number) => {
    Object.assign(element, { getBoundingClientRect: () => ({ left, top, right: left + 300, bottom: top + 200, width: 300, height: 200, x: left, y: top }) })
  }
  const plots = async () => {
    await waitFor(() => expect(gardenOf().querySelectorAll("article[data-stop]")).toHaveLength(2))
    const [moss, fern] = [...gardenOf().querySelectorAll<HTMLElement>("article[data-stop]")]
    placed(moss!, 0, 0)
    placed(fern!, 320, 0)
    for (const line of gardenOf().querySelectorAll("button[data-stop]")) placed(line, 10, 120)
    viewed(0)
    return { moss: moss!, fern: fern! }
  }
  const viewed = (top: number) => {
    Object.assign(gardenOf(), { getBoundingClientRect: () => ({ left: 0, top, right: 1200, bottom: top + 800, width: 1200, height: 800, x: 0, y: top }) })
  }

  test("S opens the bubble as pressing the Tendy does, C opens the start, K the kit and / the jump", async () => {
    mounted({ script: NO_TRANSCRIPT })
    await waitFor(() => within(frameOf()).getByRole("button", { name: "Say something to Juniper (S)" }))
    await pressed("s")
    expect(body().getByRole("dialog", { name: "Talking to Juniper" })).toBeDefined()
    fireEvent.click(within(frameOf()).getAllByRole("button", { name: "Fold Juniper's bubble (Esc)" })[0]!)
    expect(body().queryByRole("dialog", { name: "Talking to Juniper" })).toBeNull()
    await pressed("c", gardenOf())
    expect(body().getByRole("dialog", { name: "Start a Tendy in Home" })).toBeDefined()
    fireEvent.click(within(body().getByRole("dialog", { name: "Start a Tendy in Home" })).getByRole("button", { name: /Cancel/ }))
    await pressed("/", gardenOf())
    expect(body().getByRole("dialog", { name: "Jump to a garden or a Tendy" })).toBeDefined()
    await pressed("Escape", body().getByRole("combobox", { name: "Jump to a garden or a Tendy" }))
    await pressed("k", gardenOf())
    expect(selected()).toBe("The kit")
  })

  test("in a narrow bubble a Tendy's questions above the composer scroll and give way, so the composer is never pushed out of a short bubble", async () => {
    narrowIn(TendyId.spelled("t-tidal-wren"), { script: NO_TRANSCRIPT })
    await waitFor(() => within(frameOf()).getByRole("button", { name: "Say something to Linden (S)" }))
    await pressed("s")
    const talk = body().getByRole("dialog", { name: "Talking to Linden" })
    const asks = await waitFor(() => talk.querySelector<HTMLElement>("[data-conversation-asks]")!)
    const fixed: string[] = []
    for (let at = talk.querySelector<HTMLElement>("[data-composer]")!.parentElement; at !== null && at !== talk; at = at.parentElement) if (at.className.split(" ").includes("flex-none")) fixed.push(at.tagName)
    expect([fixed, asks.className.split(" ").includes("overflow-y-auto")]).toEqual([[], true])
  })

  test("in the bubble only the transcript scrolls: the composer stays at the bubble's foot however little room the keyboard leaves", async () => {
    mounted({ script: NO_TRANSCRIPT })
    await waitFor(() => within(frameOf()).getByRole("button", { name: "Say something to Juniper (S)" }))
    await pressed("s")
    const talk = body().getByRole("dialog", { name: "Talking to Juniper" })
    const composer = await waitFor(() => talk.querySelector<HTMLElement>("[data-composer-column]")!)
    const scrollers: string[] = []
    for (let at = composer.parentElement; at !== null && at !== talk; at = at.parentElement) if (at.className.split(" ").includes("overflow-y-auto")) scrollers.push(at.tagName)
    expect([scrollers, talk.querySelector('[role="log"]')!.className.split(" ").includes("overflow-y-auto")]).toEqual([[], true])
  })

  test("[ turns the gardens at the side away from what the width gives and back, as the collapse glyph and the pin in the sidebar that comes in do", async () => {
    const { clock } = mounted({ script: NO_TRANSCRIPT })
    await waitFor(frameOf)
    const side = () => frameOf().querySelector("[data-side]")!.getAttribute("data-side")
    const seen: (string | null)[] = []
    await pressed("[", gardenOf())
    seen.push(side())
    await pressed("[", gardenOf())
    seen.push(side())
    fireEvent.click(within(frameOf()).getByRole("button", { name: "Collapse the sidebar (⌘B)" }))
    seen.push(side())
    await act(async () => void fireEvent.transitionEnd(within(frameOf()).getByRole("navigation", { name: "Gardens" })))
    await act(async () => void fireEvent.pointerMove(frameOf().querySelector<HTMLElement>("[data-shell-pane]")!))
    await act(async () => void fireEvent.pointerOver(frameOf().querySelector<HTMLElement>("[data-side-edge]")!))
    await waited(clock, 120)
    fireEvent.click(within(frameOf()).getByRole("button", { name: "Keep the sidebar open (⌘B)" }))
    seen.push(side())
    expect(seen).toEqual(["turned", "by width", "turned", "by width"])
  })

  test("arrows move between the plots by where they sit, and L goes along the focused one's tie", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT })
    const { moss, fern } = await plots()
    await pressed("ArrowDown", gardenOf())
    expect(document.activeElement).toBe(moss)
    await pressed("ArrowRight", moss)
    expect(document.activeElement).toBe(fern)
    await pressed("ArrowLeft", fern)
    expect(document.activeElement).toBe(moss)
    await pressed("l", moss)
    expect(selected()).toBe("Thistle")
  })

  test("with nothing focused and every stop scrolled out of view, an arrow is left to the page to scroll", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT })
    await plots()
    viewed(2000)
    const left = await act(async () => fireEvent.keyDown(gardenOf(), { key: "ArrowDown" }))
    expect([left, document.activeElement]).toEqual([true, document.body])
  })

  test("inside an ask the single keys are the ask's: C and R open nothing", async () => {
    const WREN = TendyId.spelled("t-tidal-wren")
    mountedIn(WREN, { stream: [{ ...fixture(), descriptions: [{ tendy: WREN, text: GARDEN_TEMPLATE, kit: 1 }] }], script: NO_TRANSCRIPT })
    const option = await within(gardenOf()).findByRole("radio", { name: /Per plan/ })
    option.focus()
    await pressed("c", option)
    await pressed("r", option)
    expect(body().queryByRole("dialog")).toBeNull()
  })

  test("Enter steps into the focused plot", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT })
    const { fern } = await plots()
    fern.focus()
    await pressed("Enter", fern)
    expect(selected()).toBe("Fern")
  })

  test("an arrow with no stop in the garden is left alone, so the page scrolls", async () => {
    mountedIn(DUSK_OTTER, { stream: [describedAs(fixture(), DUSK_OTTER, 'root = Stack("stack", [Markdown("Nothing to step through.")])')], script: NO_TRANSCRIPT })
    await waitFor(frameOf)
    expect(gardenOf().querySelectorAll("[data-stop]")).toHaveLength(0)
    expect(fireEvent.keyDown(gardenOf(), { key: "ArrowDown" })).toBe(true)
    expect(fireEvent.keyDown(document.body, { key: "ArrowUp" })).toBe(true)
  })

  test("an arrow with no stop that way is left alone, and focus stays", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT })
    const { moss, fern } = await plots()
    moss.focus()
    expect(fireEvent.keyDown(moss, { key: "ArrowUp" })).toBe(true)
    expect(document.activeElement).toBe(moss)
    fern.focus()
    expect(fireEvent.keyDown(fern, { key: "ArrowRight" })).toBe(true)
    expect(document.activeElement).toBe(fern)
  })

  test("a control in the garden that uses arrows keeps them: a slider, a select, a radio group, a tab list and a scrolled region", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT })
    const { moss } = await plots()
    const held = document.createElement("div")
    held.innerHTML = '<input type="range" /><select><option>a</option><option>b</option></select><div role="radiogroup"><button role="radio">a</button></div><div role="tablist"><button role="tab">a</button></div><div tabindex="0" data-scrolled style="overflow:auto">long</div>'
    moss.append(held)
    for (const control of [held.querySelector("input")!, held.querySelector("select")!, held.querySelector('[role="radio"]')!, held.querySelector('[role="tab"]')!, held.querySelector("[data-scrolled]")!]) {
      ;(control as HTMLElement).focus()
      expect([control.outerHTML.slice(0, 24), fireEvent.keyDown(control, { key: "ArrowDown" }), fireEvent.keyDown(control, { key: "ArrowRight" })]).toEqual([control.outerHTML.slice(0, 24), true, true])
      expect(document.activeElement).toBe(control as HTMLElement)
    }
  })

  test("Space opens a focused stop, and anywhere else it is left alone so the page scrolls", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT })
    const { fern } = await plots()
    expect(fireEvent.keyDown(gardenOf(), { key: " " })).toBe(true)
    const scrolled = document.createElement("div")
    scrolled.tabIndex = 0
    gardenOf().append(scrolled)
    scrolled.focus()
    expect(fireEvent.keyDown(scrolled, { key: " " })).toBe(true)
    fern.focus()
    await pressed(" ", fern)
    expect(selected()).toBe("Fern")
  })

  test("Space or Enter on a stop with nothing to open is left alone", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT })
    const { fern } = await plots()
    fern.querySelector("[data-opens]")!.remove()
    fern.focus()
    expect(fireEvent.keyDown(fern, { key: " " })).toBe(true)
    expect(fireEvent.keyDown(fern, { key: "Enter" })).toBe(true)
  })

  test("T goes to the next line that needs you, and on round; N does nothing", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT })
    await plots()
    const needs = [...gardenOf().querySelectorAll<HTMLElement>("[data-need]")]
    expect(needs.length).toBeGreaterThan(1)
    await pressed("n", gardenOf())
    expect(document.activeElement).not.toBe(needs[0]!)
    await pressed("t", gardenOf())
    expect(document.activeElement).toBe(needs[0]!)
    await pressed("t", needs[0]!)
    expect(document.activeElement).toBe(needs[1]!)
  })

  test("on a page that is no garden no Tendy stands to talk to, and Esc there stops no run", async () => {
    const working = { ...fixture(), tendies: fixture().tendies.map((one) => (one.id === JUNIPER ? { ...one, state: { kind: "working" as const, verb: "tidying" } } : one)) }
    const { client } = mounted({ stream: [working], script: { ...NO_TRANSCRIPT, "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }) } })
    await waitFor(() => within(frameOf()).getByRole("navigation", { name: "Gardens" }))
    await act(async () => void fireEvent.keyDown(document.body, { key: ",", metaKey: true }))
    await waitFor(() => expect(selected()).toBe("Settings"))
    expect(within(frameOf()).queryByRole("button", { name: "Say something to Juniper (S)" })).toBeNull()
    await pressed("Escape")
    expect(callsTo(client, "tendies.stop")).toEqual([])
  })

  test("the app's own toast sits in the frame over the garden, never inside the bubble, and takes no room from the frame", async () => {
    const REFUSING = 'root = Stack("stack", [Press("Ship it", "check", @Do("Ship the kitchen now."))])'
    mounted({ stream: [{ ...fixture(), descriptions: [{ tendy: MOSS, text: REFUSING, kit: 1 }] }], script: { ...NO_TRANSCRIPT, "gardens.press": () => answered({ kind: "refused", refusal: { kind: { kind: "denied" }, why: "That press is not here any more." } }) } })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    fireEvent.click(await within(gardenOf()).findByRole("button", { name: "Ship it" }))
    await waitFor(() => expect(strip()).not.toBeNull())
    const place = strip()!.closest<HTMLElement>("[data-shell-toast]")!
    expect([place.classList.contains("absolute"), place.classList.contains("pointer-events-none"), strip()!.closest("[data-bubble]"), strip()!.querySelector<HTMLElement>('[role="status"]')!.classList.contains("pointer-events-auto")]).toEqual([true, true, null, true])
  })

  test("a toast owns Esc while it is open: Esc puts it away and stops no run", async () => {
    const REFUSING = 'root = Stack("stack", [Press("Ship it", "check", @Do("Ship the kitchen now."))])'
    const { client } = mounted({ stream: [{ ...fixture(), descriptions: [{ tendy: MOSS, text: REFUSING, kit: 1 }] }], script: { ...NO_TRANSCRIPT, "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }), "gardens.press": () => answered({ kind: "refused", refusal: { kind: { kind: "denied" }, why: "That press is not here any more." } }) } })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    fireEvent.click(await within(gardenOf()).findByRole("button", { name: "Ship it" }))
    await waitFor(() => expect(strip()?.textContent).toContain("That press is not here any more."))
    await pressed("Escape")
    expect(strip()).toBeNull()
    expect(callsTo(client, "tendies.stop")).toEqual([])
  })

  test("Esc stops a live run first; with nothing running it steps out to the garden around", async () => {
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }) } })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    await pressed("Escape", gardenOf())
    await waitFor(() => expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: MOSS }]))
    expect(selected()).toBe("Moss")
    fireEvent.click(within(within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" })).getByRole("treeitem", { name: "Fern" }))
    await pressed("Escape", gardenOf())
    expect(selected()).toBe("Home")
    expect(callsTo(client, "tendies.stop")).toHaveLength(1)
  })

  test("Esc while Moss's stop is under way goes on down its ladder: the selected card clears, then Esc steps out to the garden above, and no second stop is sent", async () => {
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }) } })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    await pressed("Escape", gardenOf())
    await waitFor(() => expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: MOSS }]))
    const card = await waitFor(() => gardenOf().querySelector<HTMLElement>("[data-card]")!)
    fireEvent.click(card)
    await pressed("Escape", card)
    const cleared = gardenOf().querySelector("[data-selected]")
    await pressed("Escape", gardenOf())
    expect([cleared, selected(), callsTo(client, "tendies.stop").length]).toEqual([null, "Home", 1])
  })

  test("Esc clears a selected card before it stops Moss's run; the next Esc stops it", async () => {
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }) } })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    const card = await waitFor(() => gardenOf().querySelector<HTMLElement>("[data-card]")!)
    fireEvent.click(card)
    const chosen = card.hasAttribute("data-selected")
    await pressed("Escape", card)
    expect([chosen, gardenOf().querySelector("[data-selected]"), callsTo(client, "tendies.stop")]).toEqual([true, null, []])
    await pressed("Escape", gardenOf())
    await waitFor(() => expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: MOSS }]))
  })

  const selectedInMoss = async () => {
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    const card = await waitFor(() => gardenOf().querySelector<HTMLElement>("[data-card]")!)
    fireEvent.click(card)
    return card
  }

  test("with a card selected and the focus on Moss's press with the bubble open, Esc folds the bubble and the card stays selected; the next Esc clears it", async () => {
    const resting = { ...fixture(), tendies: fixture().tendies.map((one) => (one.id === MOSS ? { ...one, state: { kind: "idle" as const } } : one)) }
    mounted({ stream: [resting], script: NO_TRANSCRIPT })
    const card = await selectedInMoss()
    fireEvent.click(await within(frameOf()).findByRole("button", { name: "Say something to Moss (S)" }))
    await waitFor(() => body().getByRole("dialog", { name: "Talking to Moss" }))
    const press = frameOf().querySelector<HTMLElement>("[data-tendy-press]")!
    press.focus()
    await pressed("Escape", press)
    const folded = [body().queryByRole("dialog", { name: "Talking to Moss" }) !== null, card.hasAttribute("data-selected")]
    await pressed("Escape", press)
    expect([folded, card.hasAttribute("data-selected"), selected()]).toEqual([[false, true], false, "Moss"])
  })

  test("Esc in the bubble's / menu closes the menu and leaves the card selected; an Esc on the card then clears it", async () => {
    mounted({})
    const card = await selectedInMoss()
    const box = (await within(talk()).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: "/" } })
    const menu = () => document.querySelector('[role="listbox"][aria-label="Commands"]') !== null
    const opened = menu()
    await pressed("Escape", box)
    const after = [menu(), card.hasAttribute("data-selected")]
    await pressed("Escape", card)
    expect([opened, after, card.hasAttribute("data-selected")]).toEqual([true, [false, true], false])
  })

  test("Esc in a Tendy's rename field cancels the rename and leaves the card selected; the next Esc clears it", async () => {
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.rename": () => answered({ kind: "done", done: { renamed: true } }) } })
    const card = await selectedInMoss()
    await menuOf(gardenLine(MOSS), "Rename")
    const box = within(gardenLine(MOSS)).getByRole("textbox", { name: "Tendy name" })
    fireEvent.change(box, { target: { value: "Moss two" } })
    await pressed("Escape", box)
    const after = [gardenLine(MOSS).querySelector("input") !== null, callsTo(client, "tendies.rename"), card.hasAttribute("data-selected")]
    await pressed("Escape", document.activeElement ?? document.body)
    expect([after, card.hasAttribute("data-selected")]).toEqual([[false, [], true], false])
  })

  test("Esc in a card's comment box closes the box and leaves the card selected; the next Esc clears it", async () => {
    mounted({})
    const card = await selectedInMoss()
    await pressed("m", card)
    const box = within(document.querySelector<HTMLElement>("[data-card-bar]")!).getByRole("textbox", { name: "Comment" })
    await pressed("Escape", box)
    const after = [document.querySelector("[data-card-bar] textarea, [data-card] textarea") !== null, card.hasAttribute("data-selected")]
    await pressed("Escape", document.activeElement ?? document.body)
    expect([after, card.hasAttribute("data-selected")]).toEqual([[false, true], false])
  })

  test("a kept proposal that adds Pantry reads as that card: its name in its head and once that nothing is drawn on it yet, never the canvas's own empty words, and the focus stays on it", async () => {
    const pantry = { id: "pantry", title: "Pantry", area: { column: 1, row: 40, columns: 12, rows: 1 }, component: "canvas", source: { name: "garden.canvas", params: {} } } as const
    const proposal = { id: "p-moss-1", edit: { kind: "add", region: pantry }, by: { kind: "tendy", tendy: MOSS }, at: "2026-11-11T11:10:00.000Z" } as const
    const mossIn = (data: Data, change: (tendy: Tendy) => Tendy): Data => ({ ...data, tendies: data.tendies.map((tendy) => (tendy.id === MOSS ? change(tendy) : tendy)) })
    const proposed = mossIn(fixture(), (tendy) => ({ ...tendy, board: { ...tendy.board, proposals: [proposal] } }))
    const kept = mossIn(fixture(), (tendy) => {
      const added = addRegion(tendy.board.template, pantry as never, CATALOGUE)
      if (added.kind !== "template") throw new Error(added.reasons.join("\n"))
      return { ...tendy, board: lockedBoard(added.template) }
    })
    const { client } = mounted({ stream: [proposed], script: { ...NO_TRANSCRIPT, "boards.keep": () => answered({ kind: "changed" }) } })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    fireEvent.click(await waitFor(() => gardenOf().querySelector<HTMLElement>('[data-card="pantry"]')!))
    await act(async () => void fireEvent.click(within(document.body).getByRole("button", { name: 'Keep what Moss proposed: adds "Pantry"' })))
    await act(async () => client.show(kept))
    await waitFor(() => expect(gardenOf().querySelector("[data-proposal]")).toBeNull())
    const card = gardenOf().querySelector<HTMLElement>('[data-card="pantry"]')!
    const said = (words: string) => gardenOf().textContent!.split(words).length - 1
    expect([card.querySelector("h3")?.textContent ?? null, said("Nothing is drawn on it yet."), said("Nothing is drawn on this board yet."), document.activeElement === card]).toEqual(["Pantry", 1, 0, true])
  })

  test("a card Moss proposed and drew on is drawn as that card while it waits, its head saying who proposed it and its bar holding Keep and Drop, with no proposal line beside it; after Keep it is the same card", async () => {
    const pantry = { id: "pantry", title: "Pantry", area: { column: 1, row: 40, columns: 12, rows: 1 }, component: "canvas", source: { name: "garden.canvas", params: {} } } as const
    const proposal = { id: "p-moss-1", edit: { kind: "add", region: pantry }, by: { kind: "tendy", tendy: MOSS }, at: "2026-11-11T11:10:00.000Z" } as const
    const base = fixture()
    const drawn: Data["drawn"] = [...base.drawn, { by: MOSS, region: RegionId.spelled("pantry"), view: { kind: "prose", markdown: "Flour and oats on the top shelf." }, made: { kind: "tendy", tendy: MOSS }, at: null }]
    const mossIn = (change: (tendy: Tendy) => Tendy): Data => ({ ...base, drawn, tendies: base.tendies.map((tendy) => (tendy.id === MOSS ? change(tendy) : tendy)) })
    const kept = mossIn((tendy) => {
      const added = addRegion(tendy.board.template, pantry as never, CATALOGUE)
      if (added.kind !== "template") throw new Error(added.reasons.join("\n"))
      return { ...tendy, board: lockedBoard(added.template) }
    })
    const { client } = mounted({ stream: [mossIn((tendy) => ({ ...tendy, board: { ...tendy.board, proposals: [proposal] } }))], script: { ...NO_TRANSCRIPT, "boards.keep": () => answered({ kind: "changed" }) } })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    const card = await waitFor(() => gardenOf().querySelector<HTMLElement>('[data-card="pantry"]')!)
    const said = (words: string) => gardenOf().textContent!.split(words).length - 1
    const seen = () => [card.querySelector("header")?.textContent ?? null, card.querySelector("[data-prose]")?.textContent ?? null]
    const waiting = [seen(), gardenOf().querySelector("[data-proposals]") === null, said("Proposed by Moss"), said("Flour and oats on the top shelf.")]
    fireEvent.click(card)
    await act(async () => void fireEvent.click(within(document.body).getByRole("button", { name: 'Keep what Moss proposed: adds "Pantry"' })))
    await act(async () => client.show(kept))
    await waitFor(() => expect(gardenOf().querySelector('[data-card="pantry"] header')?.textContent).toBe("Pantry · Moss drew this"))
    const after = gardenOf().querySelector<HTMLElement>('[data-card="pantry"]')!
    expect([waiting, callsTo(client, "boards.keep").length, after.querySelector("[data-prose]")?.textContent ?? null, said("Proposed by Moss")]).toEqual([[["Pantry · Proposed by Moss", "Flour and oats on the top shelf."], true, 1, 1], 1, "Flour and oats on the top shelf.", 0])
  })

  test("a card Moss proposed with nothing drawn on it yet has the same shape: its head saying who proposed it, that nothing is drawn on it under the head, Keep and Drop on its bar, and no proposal line beside it", async () => {
    const attic = { id: "attic", title: "Attic", area: { column: 1, row: 40, columns: 12, rows: 1 }, component: "canvas", source: { name: "garden.canvas", params: {} } } as const
    const proposal = { id: "p-moss-1", edit: { kind: "add", region: attic }, by: { kind: "tendy", tendy: MOSS }, at: "2026-11-11T11:10:00.000Z" } as const
    const base = fixture()
    mounted({ stream: [{ ...base, tendies: base.tendies.map((tendy) => (tendy.id === MOSS ? { ...tendy, board: { ...tendy.board, proposals: [proposal] } } : tendy)) }], script: NO_TRANSCRIPT })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    const card = await waitFor(() => gardenOf().querySelector<HTMLElement>('[data-card="attic"]')!)
    const said = (words: string) => gardenOf().textContent!.split(words).length - 1
    fireEvent.click(card)
    const presses = ['Keep what Moss proposed: adds "Attic"', 'Drop what Moss proposed: adds "Attic"'].map((name) => within(document.body).queryAllByRole("button", { name }).length)
    expect([card.querySelector("header")?.textContent ?? null, said("Nothing is drawn on it yet."), gardenOf().querySelector("[data-proposals]") === null, said("Proposed by Moss"), presses]).toEqual(["Attic · Proposed by Moss", 1, true, 1, [1, 1]])
  })

  test("a selected card that goes takes its selection with it: after Drop on Moss's proposed Pantry the next Esc stops Moss's run", async () => {
    const proposal = { id: "p-moss-1", edit: { kind: "add", region: { id: "pantry", title: "Pantry", area: { column: 1, row: 40, columns: 12, rows: 1 }, component: "canvas", source: { name: "garden.canvas", params: {} } } }, by: { kind: "tendy", tendy: MOSS }, at: "2026-11-11T11:10:00.000Z" } as const
    const proposing = (data: Data, proposals: readonly (typeof proposal)[]): Data => ({ ...data, tendies: data.tendies.map((tendy) => (tendy.id === MOSS ? { ...tendy, board: { ...tendy.board, proposals } } : tendy)) })
    const { client } = mounted({ stream: [proposing(fixture(), [proposal])], script: { ...NO_TRANSCRIPT, "boards.drop": () => answered({ kind: "changed" }), "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }) } })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    const card = await waitFor(() => gardenOf().querySelector<HTMLElement>('[data-card="pantry"]')!)
    fireEvent.click(card)
    await act(async () => void fireEvent.click(within(document.body).getByRole("button", { name: 'Drop what Moss proposed: adds "Pantry"' })))
    await act(async () => client.show(proposing(fixture(), [])))
    await waitFor(() => expect(gardenOf().querySelector('[data-card="pantry"]')).toBeNull())
    await pressed("Escape", gardenOf())
    await waitFor(() => expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: MOSS }]))
  })

  test("Esc with the bubble folded and the bubble's Stop are one stopper for Moss: after either, the other holds its Stop Moss and no second stop is sent", async () => {
    const stopping = () => answered({ kind: "stopped", withdrawn: [] })
    const intoMoss = async () => fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    const opened = async () => {
      fireEvent.click(await within(frameOf()).findByRole("button", { name: "Say something to Moss (S)" }))
      return within(body().getByRole("dialog", { name: "Talking to Moss" }))
    }
    const folded = mounted({ script: { ...NO_TRANSCRIPT, "tendies.stop": stopping } })
    await intoMoss()
    await pressed("Escape", gardenOf())
    await waitFor(() => expect(callsTo(folded.client, "tendies.stop")).toEqual([{ tendy: MOSS }]))
    const shown = await (await opened()).findByRole("button", { name: "Stop Moss" })
    fireEvent.click(shown)
    const afterEsc = callsTo(folded.client, "tendies.stop").length
    cleanup()
    const inBubble = mounted({ script: { ...NO_TRANSCRIPT, "tendies.stop": stopping } })
    await intoMoss()
    const bubbled = await opened()
    fireEvent.click(await bubbled.findByRole("button", { name: "Stop Moss (Esc)" }))
    await waitFor(() => expect(callsTo(inBubble.client, "tendies.stop")).toEqual([{ tendy: MOSS }]))
    await bubbled.findByRole("button", { name: "Stop Moss" })
    fireEvent.click(within(frameOf()).getAllByRole("button", { name: /^Fold Moss's bubble/ })[0]!)
    await pressed("Escape", gardenOf())
    expect([afterEsc, callsTo(inBubble.client, "tendies.stop").length]).toEqual([1, 1])
  })

  test("the person's Stop reads at rest in the sidebar and in the bubble's head as soon as the daemon answers, with no step that says stopping", async () => {
    const withLinden = (state: Data["tendies"][number]["state"]): Data => ({ ...fixture(), tendies: fixture().tendies.map((one) => (one.id === WREN ? { ...one, state } : one)) })
    const daemon: { show: (data: Data) => void } = { show: () => {} }
    const { client } = mounted({ stream: [withLinden({ kind: "working", verb: "working" })], script: { ...NO_TRANSCRIPT, "tendies.stop": () => {
      daemon.show(withLinden({ kind: "idle" }))
      return answered({ kind: "stopped", withdrawn: [] })
    } } })
    daemon.show = client.show
    fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
    fireEvent.click(await waitFor(() => within(sideTree()).getByRole("treeitem", { name: "Linden" })))
    await waitFor(() => expect(selected()).toBe("Linden"))
    const read = () => [within(sideTree()).getByRole("treeitem", { name: "Linden" }).textContent, talk().querySelector("[data-state-words]")?.textContent]
    const before = read()
    fireEvent.click(within(talk()).getByRole("button", { name: /^Stop Linden/ }))
    await waitFor(() => expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: WREN }]))
    await act(async () => {})
    expect([before, read(), /stopping/i.test(document.body.textContent ?? "")]).toEqual([["Linden", "Working · 10m"], ["Linden", "Idle · 10m"], false])
  })

  test("Stop is offered while a Tendy's turn is held open by its program's ask, and sends the stop; a Tendy resting on its own ask offers none", async () => {
    const programAsked = { ...fixture(), asks: fixture().asks.map((ask) => (ask.id === "ask-cap" ? { ...ask, askedBy: "program" as const, context: "Pi asks" } : ask)) }
    const stopIn = () => within(talk()).queryByRole("button", { name: "Stop Linden" })
      const intoWren = async () => {
      fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
      fireEvent.click(await waitFor(() => within(sideTree()).getByRole("treeitem", { name: "Linden" })))
    }
    const { client } = mounted({ stream: [programAsked], script: { ...NO_TRANSCRIPT, "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }) } })
    await intoWren()
    await waitFor(() => expect(selected()).toBe("Linden"))
    expect(stopIn()?.hasAttribute("disabled")).toBe(false)
    fireEvent.click(stopIn()!)
    await waitFor(() => expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: TendyId.spelled("t-tidal-wren") }]))
    cleanup()
    mounted({ stream: [fixture()], script: NO_TRANSCRIPT })
    await intoWren()
    await waitFor(() => expect(selected()).toBe("Linden"))
    expect(stopIn()).toBeNull()
  })

  test("Esc never stops a Tendy that waits on the person: with its ask open, Esc in the bubble's composer folds the bubble, sends no stop and the ask stays; its Stop and its fold then say whether Esc acts", async () => {
    const programAsked = { ...fixture(), asks: fixture().asks.map((ask) => (ask.id === "ask-cap" ? { ...ask, askedBy: "program" as const, context: "Pi asks" } : ask)) }
    const { client } = mounted({ stream: [programAsked], script: { ...NO_TRANSCRIPT, "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }) } })
    fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
    fireEvent.click(await waitFor(() => within(sideTree()).getByRole("treeitem", { name: "Linden" })))
    await waitFor(() => expect(selected()).toBe("Linden"))
    const bubble = talk()
    const stop = within(bubble).getByRole("button", { name: /^Stop Linden/ })
    const fold = frameOf().querySelector<HTMLElement>("[data-tendy-press]")!
    const said = [stop.getAttribute("aria-label"), fold.getAttribute("aria-label")]
    const box = await within(bubble).findByRole("textbox", { name: "Message" })
    await pressed("Escape", box)
    expect([said, callsTo(client, "tendies.stop"), body().queryByRole("dialog", { name: "Talking to Linden" }), client.calls.some((call) => call.name === "asks.dismiss")]).toEqual([["Stop Linden", "Fold Linden's bubble (Esc)"], [], null, false])
  })

  test("the bubble opens with the focus in its composer", async () => {
    mounted({ script: NO_TRANSCRIPT })
    fireEvent.click(await waitFor(() => within(frameOf()).getByRole("button", { name: "Say something to Juniper (S)" })))
    const box = await within(body().getByRole("dialog", { name: "Talking to Juniper" })).findByRole("textbox", { name: "Message" })
    await waitFor(() => expect(document.activeElement).toBe(box))
  })

  test("in the bubble Esc stops the live run and the bubble stays; once nothing runs the next Esc folds it and gives the keyboard to the Tendy", async () => {
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }) } })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    fireEvent.click(await within(frameOf()).findByRole("button", { name: "Say something to Moss (S)" }))
    const box = await within(body().getByRole("dialog", { name: "Talking to Moss" })).findByRole("textbox", { name: "Message" })
    await pressed("Escape", box)
    await waitFor(() => expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: MOSS }]))
    const stayed = body().queryByRole("dialog", { name: "Talking to Moss" }) !== null
    act(() => client.show({ ...fixture(), tendies: fixture().tendies.map((one) => (one.id === MOSS ? { ...one, state: { kind: "idle" as const } } : one)) }))
    await pressed("Escape", box)
    expect([stayed, body().queryByRole("dialog", { name: "Talking to Moss" }), document.activeElement?.getAttribute("aria-label"), callsTo(client, "tendies.stop")]).toEqual([true, null, "Say something to Moss (S)", [{ tendy: MOSS }]])
  })

  test("while Moss's run is live the fold press names no key and Esc stops; with the stop under way it names Esc and Esc folds the bubble", async () => {
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }) } })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    fireEvent.click(await within(frameOf()).findByRole("button", { name: "Say something to Moss (S)" }))
    const box = await within(body().getByRole("dialog", { name: "Talking to Moss" })).findByRole("textbox", { name: "Message" })
    const tipOfFold = async () => {
      const fold = frameOf().querySelector<HTMLElement>("[data-tendy-press]")!
      await act(async () => void fireEvent.focus(fold))
      const tip = body().queryByRole("tooltip")?.textContent
      await act(async () => void fireEvent.blur(fold))
      await waitFor(() => expect(body().queryByRole("tooltip")).toBeNull())
      return [fold.getAttribute("aria-label"), tip]
    }
    const live = await tipOfFold()
    await pressed("Escape", box)
    await waitFor(() => expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: MOSS }]))
    const stayed = body().queryByRole("dialog", { name: "Talking to Moss" }) !== null
    const stopping = await tipOfFold()
    await pressed("Escape", box)
    expect([live, stayed, stopping, body().queryByRole("dialog", { name: "Talking to Moss" }), callsTo(client, "tendies.stop")]).toEqual([["Fold Moss's bubble", "Fold Moss's bubble"], true, ["Fold Moss's bubble (Esc)", "Fold Moss's bubble (Esc)"], null, [{ tendy: MOSS }]])
  })

  test("with Moss's stop under way, Esc on the fold press folds the bubble once its words are put away, and sends no second stop", async () => {
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }) } })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    fireEvent.click(await within(frameOf()).findByRole("button", { name: "Say something to Moss (S)" }))
    const box = await within(body().getByRole("dialog", { name: "Talking to Moss" })).findByRole("textbox", { name: "Message" })
    await pressed("Escape", box)
    await waitFor(() => expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: MOSS }]))
    const fold = frameOf().querySelector<HTMLElement>("[data-tendy-press]")!
    fold.focus()
    await pressed("Escape", fold)
    await pressed("Escape", fold)
    expect([body().queryByRole("dialog", { name: "Talking to Moss" }), selected(), callsTo(client, "tendies.stop")]).toEqual([null, "Moss", [{ tendy: MOSS }]])
  })

  test("stepping into a garden from the tree replaces Home in place, so no tab strip is drawn, and Out steps back to Home in the same place", async () => {
    mounted({ script: NO_TRANSCRIPT })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Fern" }))
    expect([selected(), frameOf().querySelector('[role="tablist"]')]).toEqual(["Fern", null])
    fireEvent.click(within(frameOf()).getByRole("button", { name: "Out" }))
    expect([selected(), frameOf().querySelector('[role="tablist"]')]).toEqual(["Home", null])
  })

  test("with nothing running, Esc in the garden folds the bubble first and gives the keyboard to the Tendy, whose words show; Esc puts the words away and the next steps out to the garden around", async () => {
    mounted({ script: NO_TRANSCRIPT })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Fern" }))
    await pressed("s", gardenOf())
    expect(body().getByRole("dialog", { name: "Talking to Fern" })).toBeDefined()
    await pressed("Escape", gardenOf())
    const folded = [body().queryByRole("dialog", { name: "Talking to Fern" }), selected(), document.activeElement?.getAttribute("aria-label"), body().queryByRole("tooltip")?.textContent]
    await pressed("Escape", document.activeElement!)
    const quiet = [body().queryByRole("tooltip"), selected()]
    await pressed("Escape", gardenOf())
    expect([folded, quiet, selected()]).toEqual([[null, "Fern", "Say something to Fern (S)", "Say something to Fern (S)"], [null, "Fern"], "Home"])
  })

  test("the jump offers the garden's keys as actions", async () => {
    mounted({ script: NO_TRANSCRIPT })
    await waitFor(frameOf)
    await pressed("/", gardenOf())
    const field = body().getByRole("combobox", { name: "Jump to a garden or a Tendy" })
    await act(async () => void fireEvent.change(field, { target: { value: "> the kit" } }))
    await act(async () => void fireEvent.keyDown(field, { key: "Enter" }))
    expect(selected()).toBe("The kit")
  })

  test("Tab in the bubble's empty field is left to the page, so the keyboard moves on; with words and a live run Tab queues them after it", async () => {
    const { client } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.say": () => answered({ kind: "done", done: { delivered: true } }) } })
    fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
    fireEvent.click(await within(frameOf()).findByRole("button", { name: "Say something to Moss (S)" }))
    const box = (await within(body().getByRole("dialog", { name: "Talking to Moss" })).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
    const left = fireEvent.keyDown(box, { key: "Tab" })
    fireEvent.change(box, { target: { value: "then the shelf" } })
    const queued = fireEvent.keyDown(box, { key: "Tab" })
    await waitFor(() => expect(callsTo(client, "tendies.say")).toHaveLength(1))
    expect([left, queued, callsTo(client, "tendies.say")]).toEqual([true, false, [{ tendy: MOSS, words: "then the shelf", id: "id-1", goes: "after", files: [] }]])
  })

  test("the letters t, c, s, r, k, l, [ and / typed in the bubble's field are written there and start nothing; once Esc leaves the field, C and T act", async () => {
    const LETTERS = ["t", "c", "s", "r", "k", "l", "[", "/"]
    mounted({ script: NO_TRANSCRIPT })
    fireEvent.click(await waitFor(() => within(frameOf()).getByRole("button", { name: "Say something to Juniper (S)" })))
    const box = (await within(body().getByRole("dialog", { name: "Talking to Juniper" })).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
    const written = LETTERS.map((key) => fireEvent.keyDown(box, { key }))
    fireEvent.change(box, { target: { value: LETTERS.join("") } })
    await act(async () => {})
    expect({
      written,
      value: box.value,
      where: selected(),
      opened: [body().queryByRole("dialog", { name: "Start a Tendy in Home" }), body().queryByRole("dialog", { name: "Tend" }), body().queryByRole("dialog", { name: "Jump to a garden or a Tendy" })],
      side: frameOf().querySelector("[data-side]")!.getAttribute("data-side"),
      focus: document.activeElement === box,
    }).toEqual({ written: LETTERS.map(() => true), value: "tcsrkl[/", where: "Home", opened: [null, null, null], side: "by width", focus: true })
    await pressed("Escape", box)
    expect([body().queryByRole("dialog", { name: "Talking to Juniper" }), document.activeElement?.getAttribute("aria-label")]).toEqual([null, "Say something to Juniper (S)"])
    await pressed("c", document.activeElement!)
    expect(body().getByRole("dialog", { name: "Start a Tendy in Home" })).toBeDefined()
    fireEvent.click(within(body().getByRole("dialog", { name: "Start a Tendy in Home" })).getByRole("button", { name: /Cancel/ }))
    await pressed("t")
    expect([selected(), document.activeElement?.getAttribute("data-need")]).toEqual(["Home", "you"])
  })
})

describe("Tend goes to the next thing that needs you", () => {
  const frameOf = () => document.querySelector("[data-shell]") as HTMLElement
  const gardenOf = () => frameOf().querySelector("[data-shell-body]") as HTMLElement
  const next = tendPress
  const dialog = () => body().queryByRole("dialog", { name: "Tend" })
  const PLOTS = lines('root = Stack("stack", [moss])', 'moss = Plot("t-moss", [])')
  const stepped = async (name: string) => fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name }))

  test("the press at the top goes to the first line that needs you in the garden in view", async () => {
    mounted({ stream: [{ ...fixture(), descriptions: [{ tendy: JUNIPER, text: PLOTS, kit: 1 }] }], script: NO_TRANSCRIPT })
    await waitFor(() => expect(gardenOf().querySelectorAll("[data-need]").length).toBeGreaterThan(0))
    await clicked(next())
    expect(document.activeElement).toBe(gardenOf().querySelector("[data-need]"))
    expect(dialog()).toBeNull()
  })

  test("with nothing waiting in this garden it says where the nearest one is, and Go there opens it", async () => {
    mounted({ script: NO_TRANSCRIPT })
    await stepped("Fern")
    await clicked(next())
    expect(dialog()?.textContent).toContain("Nothing in this garden needs you.")
    expect(dialog()?.textContent).toContain("The nearest other one is Linden's, in Moss.")
    await act(async () => void fireEvent.click(within(dialog()!).getByRole("button", { name: /^Go there/ })))
    expect(dialog()).toBeNull()
    expect(selected()).toBe("Linden")
  })

  test("Stay here, or Esc, leaves you where you are", async () => {
    mounted({ script: NO_TRANSCRIPT })
    await stepped("Fern")
    await act(async () => void fireEvent.keyDown(gardenOf(), { key: "t" }))
    fireEvent.click(within(dialog()!).getByRole("button", { name: /^Stay here/ }))
    expect(dialog()).toBeNull()
    await act(async () => void fireEvent.keyDown(gardenOf(), { key: "t" }))
    fireEvent.keyDown(within(dialog()!).getByRole("button", { name: /^Stay here/ }), { key: "Escape" })
    expect(dialog()).toBeNull()
    expect(selected()).toBe("Fern")
  })

  test("a question waiting inside this garden but not drawn here opens where it was asked", async () => {
    mounted({ stream: [describedAs(fixture(), TendyId.spelled("t-quiet-heron"), OWN_ASKS)], script: NO_TRANSCRIPT })
    await stepped("Moss")
    fireEvent.click(within(sideTree()).getByRole("treeitem", { name: "Rowan" }))
    await clicked(next())
    expect(dialog()).toBeNull()
    expect(selected()).toBe("Maple")
  })

  test("the gardens' foot holds the machines, Settings, the Archive, the kit and a press for the other theme", async () => {
    mounted({ script: NO_TRANSCRIPT })
    const foot = await waitFor(() => frameOf().querySelector<HTMLElement>("[data-side-foot]")!)
    expect(within(foot).getAllByRole("button").map((button) => button.textContent?.trim())).toEqual(expect.arrayContaining(["Settings⌘,", "Archive", "The kitK", "Dark"]))
  })

  test("T in a garden whose own question has no options goes to that question", async () => {
    const WREN = TendyId.spelled("t-tidal-wren")
    const written = { ...fixture(), asks: fixture().asks.map((ask) => (ask.from === WREN ? { ...ask, questions: ask.questions.map((question) => ({ ...question, options: [], ownWords: "shown" as const })) } : ask)), descriptions: [{ tendy: WREN, text: GARDEN_TEMPLATE, kit: 1 }] }
    mountedIn(WREN, { stream: [written], script: NO_TRANSCRIPT })
    const garden = await waitFor(() => document.querySelector<HTMLElement>("[data-shell] [data-shell-body]")!)
    await within(garden).findByRole("heading", { name: "Cap per endpoint, or per plan?" })
    await act(async () => void fireEvent.keyDown(garden, { key: "t" }))
    expect(document.activeElement?.closest("[data-need]")).not.toBeNull()
    expect(dialog()).toBeNull()
  })

  test("with nothing waiting anywhere it says so, and offers only to stay", async () => {
    mounted({ stream: [{ ...fixture(), asks: [], waiting: [], deletions: [], tendies: fixture().tendies.map((one) => ({ ...one, proposedName: null })) }], script: NO_TRANSCRIPT })
    await stepped("Fern")
    await clicked(next())
    expect(dialog()?.textContent).toContain("Nothing anywhere else does either.")
    expect(within(dialog()!).queryByRole("button", { name: /^Go there/ })).toBeNull()
  })
})

describe("the toast's undo", () => {
  const press = async (name: string): Promise<void> => {
    await act(async () => {
      fireEvent.click(within(strip()!).getByRole("button", { name }))
      await frame()
    })
  }

  test("a started Tendy's toast offers Call back, which archives it, and the archive's toast offers Restore, which brings it back", async () => {
    const { client } = mounted({ stream: [fixture()], script: {
        ...NO_TRANSCRIPT,
        "tendies.start": () => answered({ kind: "done", done: { started: SPROUT } }),
        "tendies.end": () => answered({ kind: "done", done: { ended: true } }),
        "tendies.restore": () => answered({ kind: "done", done: { restored: SPROUT } }),
      },
    })
    await waitFor(() => gardenLine(MOSS))
    fireEvent.click(startPress())
    const dialog = body().getByRole("dialog", { name: "Start a Tendy in Home" })
    await act(async () => openMenu(within(dialog).getByRole("button", { name: "Builder" })))
    await act(async () => fireEvent.click(body().getByRole("menuitem", { name: "Builder" })))
    await within(dialog).findByRole("button", { name: "Runs on: The garden's fallbacks" })
    fireEvent.input(within(dialog).getByRole("textbox", { name: "What it is for" }), { target: { value: "Add the products test" } })
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })))
    await waitFor(() => expect(strip()?.textContent).toContain("Started a Tendy in Home."))
    act(() => client.show(planted(fixture(), [sprout])))

    await press("Call back")
    expect(callsTo(client, "tendies.end")).toEqual([{ tendy: SPROUT, why: "Called back from the toast after it started." }])
    await waitFor(() => expect(strip()?.textContent).toContain("sprout is archived."))

    await press("Restore")
    expect(callsTo(client, "tendies.restore")).toEqual([{ tendy: SPROUT }])
  })

  test("an answer's toast offers Take back, which tells the asker the person withdrew it", async () => {
    const ask = fixture().asks[0]!
    const { client } = narrowIn(WREN, { stream: [fixture()], script: {
        ...NO_TRANSCRIPT,
        "asks.answer": (input) => answered({ ask: input.ask, by: "person", at: "2026-11-11T11:00:00.000Z", replies: input.replies, undoUntil: "2026-11-11T11:00:00.000Z" }),
        "tendies.say": () => answered({ kind: "done", done: { delivered: true } }),
      },
    })
    await talkedTo(WREN)
    const card = await waitFor(() => askIn(ask.id) as HTMLElement)
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "B · Per plan" }))
      await frame()
    })
    await waitFor(() => expect(strip()?.textContent).toContain("You answered Linden."))

    await press("Take back")
    expect(callsTo(client, "tendies.say")).toEqual([{ tendy: ask.from, words: 'I take back my answer to "Cap per endpoint, or per plan?". Treat it as unanswered, and ask me again if you still need it.', id: "id-1", goes: "now", files: [] }])
    expect(strip()?.textContent).toContain("Told Linden you took the answer back.")
  })

  test("an answer to a program's question offers no Take back, since the answer has gone to the program", async () => {
    const ask = { ...fixture().asks[0]!, askedBy: "program" as const }
    narrowIn(WREN, {
      stream: [{ ...fixture(), asks: [ask, ...fixture().asks.slice(1)] }],
      script: { ...NO_TRANSCRIPT, "asks.answer": (input) => answered({ ask: input.ask, by: "person", at: "2026-11-11T11:00:00.000Z", replies: input.replies, undoUntil: "2026-11-11T11:00:00.000Z" }) },
    })
    await talkedTo(WREN)
    const card = await waitFor(() => askIn(ask.id) as HTMLElement)
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "B · Per plan" }))
      await frame()
    })
    await waitFor(() => expect(strip()?.textContent).toContain("You answered Linden."))
    expect(within(strip()!).queryByRole("button", { name: "Take back" })).toBeNull()
  })

  test("an archive from a row's menu offers Restore, and the toast still leaves on its own", async () => {
    const { client, clock } = mounted({ script: { ...NO_TRANSCRIPT, "tendies.end": () => answered({ kind: "done", done: { ended: true } }) } })
    await waitFor(() => gardenLine(MOSS))
    await menuOf(gardenLine(MOSS), "Archive")
    expect(callsTo(client, "tendies.end")).toEqual([{ tendy: MOSS, why: "Archived from its row's menu." }])
    await waitFor(() => expect(within(strip()!).getByRole("button", { name: "Restore" })).toBeDefined())
    act(() => clock.advance(TOAST_MS))
    expect(strip()).toBeNull()
  })
})

describe("a Tendy's name renames in place, and every way to rename opens that one field", () => {
  const FERN_GARDEN = TendyId.spelled("t-fern")
  const frameOf = () => document.querySelector("[data-shell]") as HTMLElement
  const head = () => frameOf().querySelector<HTMLElement>("[data-shell-body] header")!
  const sideLine = (tendy: TendyId) => frameOf().querySelector<HTMLElement>(`[data-shell-side] [role="treeitem"][data-garden="${tendy}"]`)!
  const templated = (data: Data): Data => ({ ...data, descriptions: data.tendies.map((one) => ({ tendy: one.id, kit: 1, text: one.parent === null ? HOME_TEMPLATE : GARDEN_TEMPLATE })) })
  const TAKEN = "Thistle is taken by Thistle: type a name no other Tendy here goes by."
  const RENAMES: Script = { ...NO_TRANSCRIPT, "tendies.rename": (input) => (input.name === "Thistle" ? answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: TAKEN } }) : answered({ kind: "done", done: { name: input.name } })) }
  const shownName = (place: HTMLElement, name: string) => [...place.querySelectorAll<HTMLElement>("[data-name-in-place]")].find((one) => one.textContent === name)!
  const field = (place: HTMLElement) => within(place).queryByRole("textbox", { name: "Tendy name" }) as HTMLInputElement | null
  const doubled = async (place: HTMLElement, name: string) => {
    const shown = shownName(place, name)
    const picksWord = fireEvent.mouseDown(shown, { detail: 2 })
    await act(async () => void fireEvent.doubleClick(shown))
    return picksWord
  }
  const typed = (place: HTMLElement, name: string) => fireEvent.change(field(place)!, { target: { value: name } })
  const keyed = async (place: HTMLElement, key: string) => act(async () => void fireEvent.keyDown(field(place)!, { key }))
  const left = async (place: HTMLElement) => act(async () => void fireEvent.blur(field(place)!))
  const hintOf = (press: HTMLElement): string | null => press.querySelector("kbd")?.textContent ?? null

  const PLACES: readonly { readonly where: string; readonly at: TendyId; readonly tendy: TendyId; readonly name: string; readonly place: () => HTMLElement }[] = [
    { where: "the garden's title", at: MOSS, tendy: MOSS, name: "Moss", place: () => within(head()).getByRole("heading", { level: 1 }) },
    { where: "the Tendy line under Home's title", at: JUNIPER, tendy: JUNIPER, name: "Juniper", place: head },
    { where: "a sidebar row", at: JUNIPER, tendy: FERN_GARDEN, name: "Fern", place: () => sideLine(FERN_GARDEN) },
  ]

  for (const { where, at, tendy, name, place } of PLACES) {
    test(`double-clicking ${where} opens the name in a field there; Esc and an unchanged name send nothing, a refusal keeps the field open with the daemon's words, and Enter or leaving sends the new name once`, async () => {
      const { client } = (at === JUNIPER ? mounted : (scene: Partial<Scene>) => mountedIn(at, scene))({ stream: [templated(fixture())], script: RENAMES })
      await waitFor(() => shownName(place(), name))
      const picksWord = await doubled(place(), name)
      const box = field(place())!
      expect([picksWord, box.value, document.activeElement === box, box.selectionStart, box.selectionEnd]).toEqual([false, name, true, 0, name.length])
      typed(place(), "brand new")
      await keyed(place(), "Escape")
      expect([field(place()), shownName(place(), name) === undefined]).toEqual([null, false])
      await doubled(place(), name)
      await left(place())
      expect([callsTo(client, "tendies.rename"), field(place())]).toEqual([[], null])
      await doubled(place(), name)
      typed(place(), "Thistle")
      await keyed(place(), "Enter")
      await waitFor(() => expect(within(place()).getByRole("alert").textContent).toBe(TAKEN))
      expect(field(place())?.value).toBe("Thistle")
      typed(place(), "brand new")
      const box2 = field(place())!
      await act(async () => {
        fireEvent.keyDown(box2, { key: "Enter" })
        fireEvent.blur(box2)
      })
      expect(callsTo(client, "tendies.rename")).toEqual([{ tendy, name: "Thistle" }, { tendy, name: "brand new" }])
      await waitFor(() => expect(field(place())).toBeNull())
      await doubled(place(), name)
      typed(place(), "brand newer")
      await left(place())
      expect(callsTo(client, "tendies.rename").at(-1)).toEqual({ tendy, name: "brand newer" })
    })
  }

  test("after a refused rename by key, leaving the field for another press keeps focus there once the new name is kept, never back on the name", async () => {
    mountedIn(MOSS, { stream: [templated(fixture())], script: RENAMES })
    const name = await waitFor(() => within(head()).getByRole("button", { name: "Rename Moss" }))
    await act(async () => void fireEvent.click(name, { detail: 0 }))
    typed(head(), "Thistle")
    await keyed(head(), "Enter")
    await waitFor(() => expect(within(head()).getByRole("alert").textContent).toBe(TAKEN))
    typed(head(), "Rowan")
    const elsewhere = sideLine(FERN_GARDEN)
    await act(async () => {
      elsewhere.focus()
      fireEvent.blur(field(head())!)
    })
    await waitFor(() => expect(field(head())).toBeNull())
    expect(document.activeElement).toBe(elsewhere)
  })

  test("a rename to an empty name refused as the field is left closes it: the head shows the name as it was, no field and no refusal, and the composer keeps the focus", async () => {
    const EMPTY = "A Tendy needs a name: type one."
    const { client } = mountedIn(MOSS, { stream: [templated(fixture())], script: { ...RENAMES, "tendies.rename": (input) => (input.name === "" ? answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: EMPTY } }) : answered({ kind: "done", done: { name: input.name } })) } })
    const name = await waitFor(() => within(head()).getByRole("button", { name: "Rename Moss" }))
    await act(async () => void fireEvent.click(name, { detail: 0 }))
    typed(head(), "")
    await act(async () => void fireEvent.click(await body().findByRole("button", { name: "Say something to Moss (S)" })))
    const composer = document.activeElement
    expect(callsTo(client, "tendies.rename")).toEqual([{ tendy: MOSS, name: "" }])
    await waitFor(() => expect(field(head())).toBeNull())
    expect([within(head()).getByRole("heading", { level: 1 }).textContent, within(head()).queryByRole("alert"), document.activeElement === composer, composer?.tagName]).toEqual(["Moss", null, true, "TEXTAREA"])
  })

  test("an empty name refused by Enter and refused again in the same words as the field is left closes it on the name as it was", async () => {
    const EMPTY = "A Tendy needs a name: type one."
    const { client } = mountedIn(MOSS, { stream: [templated(fixture())], script: { ...RENAMES, "tendies.rename": (input) => (input.name === "" ? answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: EMPTY } }) : answered({ kind: "done", done: { name: input.name } })) } })
    const name = await waitFor(() => within(head()).getByRole("button", { name: "Rename Moss" }))
    await act(async () => void fireEvent.click(name, { detail: 0 }))
    typed(head(), "")
    await keyed(head(), "Enter")
    await waitFor(() => expect(within(head()).getByRole("alert").textContent).toBe(EMPTY))
    await act(async () => void fireEvent.click(await body().findByRole("button", { name: "Say something to Moss (S)" })))
    expect(callsTo(client, "tendies.rename")).toEqual([{ tendy: MOSS, name: "" }, { tendy: MOSS, name: "" }])
    await waitFor(() => expect(field(head())).toBeNull())
    expect([within(head()).getByRole("heading", { level: 1 }).textContent, within(head()).queryByRole("alert")]).toEqual(["Moss", null])
  })

  test("an empty name refused by Enter leaves the field as wide as the name it opened on, with the refusal beside or under it", async () => {
    const EMPTY = "A Tendy needs a name: type one."
    mountedIn(MOSS, { stream: [templated(fixture())], script: { ...RENAMES, "tendies.rename": (input) => (input.name === "" ? answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: EMPTY } }) : answered({ kind: "done", done: { name: input.name } })) } })
    const name = await waitFor(() => within(head()).getByRole("button", { name: "Rename Moss" }))
    await act(async () => void fireEvent.click(name, { detail: 0 }))
    const opened = (field(head()) as HTMLInputElement).size
    typed(head(), "")
    await keyed(head(), "Enter")
    await waitFor(() => expect(within(head()).getByRole("alert").textContent).toBe(EMPTY))
    const box = field(head()) as HTMLInputElement
    expect([opened, box.size, box.parentElement === within(head()).getByRole("alert").parentElement, box.parentElement!.classList.contains("flex-wrap")]).toEqual([4, 4, true, true])
  })

  for (const { answer, sent } of [{ answer: "a refusal", sent: "Thistle" }, { answer: "a kept name", sent: "Rowan" }]) test(`${answer} that arrives after another Tendy's name was opened leaves that field open, with what is typed and the focus in it`, async () => {
    const { client } = mountedIn(MOSS, { stream: [templated(fixture())], script: RENAMES })
    const name = await waitFor(() => within(head()).getByRole("button", { name: "Rename Moss" }))
    await act(async () => void fireEvent.click(name, { detail: 0 }))
    typed(head(), sent)
    const lets = client.holds()
    await left(head())
    await doubled(sideLine(FERN_GARDEN), "Fern")
    typed(sideLine(FERN_GARDEN), "Fernleaf")
    await act(async () => {
      lets()
      await frame()
    })
    expect(callsTo(client, "tendies.rename")).toEqual([{ tendy: MOSS, name: sent }])
    const fern = field(sideLine(FERN_GARDEN))
    expect([fern?.value, document.activeElement === fern, field(head()), within(head()).queryByRole("alert")]).toEqual(["Fernleaf", true, null, null])
  })

  test("a single click on a sidebar row still steps into its garden at once, and Home's place name opens no field", async () => {
    mounted({ script: RENAMES })
    await waitFor(() => sideLine(MOSS))
    await act(async () => void fireEvent.click(sideLine(MOSS)))
    expect(selected()).toBe("Moss")
    await act(async () => void fireEvent.doubleClick(within(sideLine(JUNIPER)).getByText("Home")))
    expect(field(sideLine(JUNIPER))).toBeNull()
  })

  test("one press on the head's name, or Enter on it, opens its field with the name selected, and its tooltip says Rename Moss (R)", async () => {
    mountedIn(MOSS, { stream: [templated(fixture())], script: RENAMES })
    const name = await waitFor(() => within(head()).getByRole("button", { name: "Rename Moss" }))
    await act(async () => void fireEvent.focus(name))
    const tip = body().queryByRole("tooltip")?.textContent
    await act(async () => void fireEvent.click(name, { detail: 1 }))
    const pressed = field(head())!
    const byPress = [pressed.value, document.activeElement === pressed, pressed.selectionStart, pressed.selectionEnd]
    await keyed(head(), "Escape")
    const again = within(head()).getByRole("button", { name: "Rename Moss" })
    again.focus()
    await act(async () => {
      fireEvent.keyDown(again, { key: "Enter" })
      fireEvent.click(again, { detail: 0 })
    })
    const entered = field(head())!
    expect([tip, byPress, [entered.value, document.activeElement === entered, entered.selectionStart, entered.selectionEnd]]).toEqual(["Rename Moss (R)", ["Moss", true, 0, 4], ["Moss", true, 0, 4]])
  })

  test("a double-click on the head's name opens its field once, with the name selected, each press landing on what is under the pointer", async () => {
    const { client } = mountedIn(MOSS, { stream: [templated(fixture())], script: RENAMES })
    await waitFor(() => within(head()).getByRole("button", { name: "Rename Moss" }))
    const under = (): HTMLElement => field(head()) ?? within(head()).getByRole("button", { name: "Rename Moss" })
    await act(async () => {
      fireEvent.mouseDown(under(), { detail: 1 })
      fireEvent.click(under(), { detail: 1 })
    })
    await act(async () => {
      fireEvent.mouseDown(under(), { detail: 2 })
      fireEvent.click(under(), { detail: 2 })
      fireEvent.doubleClick(under(), { detail: 2 })
    })
    const opened = field(head())!
    expect([opened.value, document.activeElement === opened, opened.selectionStart, opened.selectionEnd, callsTo(client, "tendies.rename")]).toEqual(["Moss", true, 0, 4, []])
  })

  test("the head's name field draws the app's one focus ring and nothing takes it off", async () => {
    mountedIn(MOSS, { stream: [templated(fixture())], script: RENAMES })
    const name = await waitFor(() => within(head()).getByRole("button", { name: "Rename Moss" }))
    await act(async () => void fireEvent.click(name, { detail: 1 }))
    const opened = field(head())!
    expect([FOCUS_RING.split(" ").filter((one) => !opened.classList.contains(one)), opened.classList.contains("outline-none")]).toEqual([[], false])
  })

  test("the head of the garden in view holds no Rename press, and R there still opens the head's own field", async () => {
    const { client } = mountedIn(MOSS, { stream: [templated(fixture())], script: RENAMES })
    await waitFor(() => within(head()).getByRole("heading", { level: 1, name: "Moss" }))
    expect(within(head()).queryByRole("button", { name: "Rename" }) === null ? "no Rename press" : "a Rename press").toBe("no Rename press")
    await act(async () => void fireEvent.keyDown(frameOf().querySelector<HTMLElement>("[data-shell-body]")!, { key: "r" }))
    expect([field(within(head()).getByRole("heading", { level: 1 }))?.value, body().queryByRole("dialog") === null]).toEqual(["Moss", true])
    typed(head(), "Moss two")
    await keyed(head(), "Enter")
    expect(callsTo(client, "tendies.rename")).toEqual([{ tendy: MOSS, name: "Moss two" }])
  })

  test("R in the garden opens the head's field, at Home on the Tendy line under the place", async () => {
    mounted({ stream: [templated(fixture())], script: RENAMES })
    await waitFor(() => within(head()).getByRole("heading", { level: 1, name: "Home" }))
    await act(async () => void fireEvent.keyDown(frameOf().querySelector<HTMLElement>("[data-shell-body]")!, { key: "r" }))
    expect([field(head())?.value, within(head()).getByRole("heading", { level: 1 }).textContent]).toEqual(["Juniper", "Home"])
  })

  test("R on a focused sidebar row opens that row's field", async () => {
    mounted({ script: RENAMES })
    const line = await waitFor(() => sideLine(MOSS))
    line.focus()
    await act(async () => void fireEvent.keyDown(line, { key: "r" }))
    expect(field(sideLine(MOSS))?.value).toBe("Moss")
  })

  test("a sidebar row's menu offers Rename with its glyph and R, and it opens that row's field", async () => {
    const { client } = mounted({ script: RENAMES })
    const line = await waitFor(() => sideLine(MOSS))
    await act(async () => {
      openMenu(within(line).getByRole("button", { name: "More" }))
      await frame()
    })
    const item = body().getAllByRole("menuitem").find((one) => one.textContent?.startsWith("Rename"))!
    expect([item.querySelector("svg") !== null, hintOf(item)]).toEqual([true, "R"])
    await act(async () => fireEvent.click(item))
    expect(field(sideLine(MOSS))?.value).toBe("Moss")
    typed(sideLine(MOSS), "Moss two")
    await keyed(sideLine(MOSS), "Enter")
    expect(callsTo(client, "tendies.rename")).toEqual([{ tendy: MOSS, name: "Moss two" }])
  })

  test("the jump palette offers Rename with R, and it opens the head's field of the garden in view", async () => {
    mountedIn(MOSS, { stream: [templated(fixture())], script: RENAMES })
    await waitFor(() => within(head()).getByRole("heading", { level: 1, name: "Moss" }))
    await act(async () => fireEvent.keyDown(document.body, { key: "k", metaKey: true }))
    await act(async () => fireEvent.change(body().getByRole("combobox", { name: "Jump to a garden or a Tendy" }), { target: { value: "rename" } }))
    const option = body().getAllByRole("option").find((one) => one.textContent?.startsWith("Rename"))!
    expect(hintOf(option)).toBe("R")
    await act(async () => fireEvent.click(option))
    expect(field(within(head()).getByRole("heading", { level: 1 }))?.value).toBe("Moss")
  })
})

describe("a press on a garden's board reaches the daemon through the page", () => {
  const PLAN = "plan"
  const merge = { kind: "press", label: "Merge", tool: "pr.merge", input: { pr: 42 }, open: ["method"], glyph: null } as const
  const ping = { kind: "press", label: "Ping", tool: "pr.ping", input: {}, open: [], glyph: null } as const
  const pressing = (): Data => {
    const data = fixture()
    return { ...data, drawn: data.drawn.map((one) => (one.by === MOSS && one.region === PLAN ? { ...one, view: { kind: "stack", items: [ping, merge] } } : one)) }
  }
  const pressScript: Script = {
    ...NO_TRANSCRIPT,
    "boards.fields": () => answered([{ name: "method", required: true, says: null, takes: { kind: "choice", of: ["squash", "rebase"] } }]),
    "boards.press": () => answered({ kind: "done", done: { merged: 42 } }),
  }
  const planButton = (name: string): HTMLElement => within(headed("Plan")).getByRole("button", { name })

  test("a region's press with no open field sends boards.press with the board, the region, its place, its label, its tool and its input, and shows that it ran", async () => {
    const { client } = mountedIn(MOSS, { stream: [pressing()], script: pressScript })
    await waitFor(() => planButton("Ping"))
    await act(async () => fireEvent.click(planButton("Ping")))
    await waitFor(() => expect(callsTo(client, "boards.press")).toEqual([{ board: { kind: "tendy", tendy: MOSS }, region: PLAN, at: 0, label: "Ping", tool: "pr.ping", input: {} }]))
    await waitFor(() => expect(headed("Plan").querySelector('[data-press="0"] [data-ran]')?.getAttribute("aria-hidden")).toBeNull())
  })

  test("a press with an open field asks boards.fields what it takes, then sends what is chosen in it", async () => {
    const { client } = mountedIn(MOSS, { stream: [pressing()], script: pressScript })
    await waitFor(() => expect(headed("Plan").querySelector("select")).not.toBeNull())
    expect(callsTo(client, "boards.fields")).toEqual([{ board: { kind: "tendy", tendy: MOSS }, tool: "pr.merge" }])
    fireEvent.change(headed("Plan").querySelector("select")!, { target: { value: "rebase" } })
    await act(async () => fireEvent.click(planButton("Merge")))
    await waitFor(() => expect(callsTo(client, "boards.press")).toEqual([{ board: { kind: "tendy", tendy: MOSS }, region: PLAN, at: 1, label: "Merge", tool: "pr.merge", input: { pr: 42, method: "rebase" } }]))
  })

  test("a press the daemon refuses says why under it", async () => {
    mountedIn(MOSS, { stream: [pressing()], script: { ...pressScript, "boards.press": () => answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "pr 42 is closed" } }) } })
    await waitFor(() => planButton("Ping"))
    await act(async () => fireEvent.click(planButton("Ping")))
    await waitFor(() => expect(headed("Plan").querySelector("[data-press-refused]")?.textContent).toBe("pr 42 is closed"))
  })

  test("the repository line's way back writes the garden's own repository as settings.write, and a refusal is told on the line", async () => {
    const data = fixture()
    const own = { ...data, repositories: data.repositories.map((one) => (one.garden === MOSS ? { ...one, from: { kind: "chosen", at: MOSS } as const } : one)) }
    const { client } = mountedIn(MOSS, { stream: [own], script: { ...NO_TRANSCRIPT, "settings.write": () => answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "the shelf is gone" } }) } })
    const line = await waitFor(() => document.querySelector("[data-repository-line]") as HTMLElement)
    fireEvent.click(within(line).getByRole("button", { name: /^Repository: shelf/ }))
    await act(async () => fireEvent.click(within(body().getByRole("dialog")).getByRole("button", { name: "Use Home's repository: shelf" })))
    await waitFor(() => expect(callsTo(client, "settings.write")).toEqual([{ tendy: MOSS, id: "repository", path: [], value: null }]))
    await waitFor(() => expect(within(document.querySelector("[data-repository-line]") as HTMLElement).getByRole("alert").textContent).toBe("the shelf is gone"))
  })

  test("the repository chip at the head's end browses the garden's own machine as folders.list", async () => {
    const { client } = mountedIn(MOSS, { stream: [fixture()], script: { ...NO_TRANSCRIPT, "folders.list": () => answered({ at: "/Users/you", folders: ["code"], known: [] }) } })
    const line = await waitFor(() => document.querySelector("[data-head-cluster] [data-repository-line]") as HTMLElement)
    fireEvent.click(within(line).getByRole("button", { name: /^Repository: shelf/ }))
    await waitFor(() => body().getByRole("option", { name: "code" }))
    expect(callsTo(client, "folders.list")[0]).toEqual({ on: { kind: "garden", garden: MOSS }, at: "/Users/you/code/shelf" })
  })
})

describe("each pane says where it is, under its tabs", () => {
  const LINDEN = TendyId.spelled("t-tidal-wren")
  const LINDEN_TAB = { kind: "tendy", tendy: LINDEN } as const
  const frameOf = () => document.querySelector("[data-shell]") as HTMLElement
  const topOf = () => frameOf().querySelector<HTMLElement>("[data-shell-top]")!
  const templated = (data: Data): Data => ({ ...data, descriptions: data.tendies.map((one) => ({ tendy: one.id, kit: 1, text: one.parent === null ? HOME_TEMPLATE : GARDEN_TEMPLATE })) })
  const described = { stream: [templated(fixture())], script: NO_TRANSCRIPT }

  const panelOf = (name: string) => document.querySelector<HTMLElement>(`[role="tabpanel"][aria-label="${name}"]`)!
  const lineIn = (place: HTMLElement) => place.querySelector<HTMLElement>('nav[aria-label="Where you are"]')
  const stepsIn = (place: HTMLElement) => [...(lineIn(place)?.querySelectorAll("button") ?? [])].map((step) => step.textContent)

  const MOSS_TAB = { kind: "tendy", tendy: MOSS } as const
  const FERN_TAB = { kind: "tendy", tendy: TendyId.spelled("t-fern") } as const
  const TANSY_TAB = { kind: "tendy", tendy: TendyId.spelled("t-pale-rush") } as const
  const splitOpening = (left: OpenTab, right: OpenTab): Opening => {
    const splitting = split(opened(workspaceOf([HOME], HOME), left), "right", { width: 0, height: 0 })
    if (splitting.kind !== "split") throw new Error("the split was refused")
    const kept = workspaceText(opened(splitting.workspace, right))
    return { ...HOME_OPENING, place: { read: () => kept, write: () => {} } }
  }
  const panes = () => [...document.querySelectorAll<HTMLElement>("[data-pane]")]
  const shownIn = () => panes().map((pane) => pane.getAttribute("aria-label"))
  const pressedIn = async (place: HTMLElement) => {
    await act(async () => {
      fireEvent.pointerDown(place)
      fireEvent.click(place)
    })
  }

  test("the top bar holds what belongs to the window: no path and no Out", async () => {
    mountedIn(LINDEN, described)
    await waitFor(() => expect(selected()).toBe("Linden"))
    expect({ path: within(topOf()).queryByRole("navigation", { name: "Where you are" }) !== null, out: within(topOf()).queryByRole("button", { name: "Out" }) !== null }).toEqual({ path: false, out: false })
  })

  test("a garden two levels down shows the gardens around it in its pane, in order, each going there, and not its own name; Home shows no line", async () => {
    mountedIn(LINDEN, described)
    await waitFor(() => expect(selected()).toBe("Linden"))
    await act(async () => {})
    const panel = panelOf("Linden")
    expect(stepsIn(panel)).toEqual(["Home", "Moss"])
    fireEvent.click(within(lineIn(panel)!).getByRole("button", { name: "Moss" }))
    await waitFor(() => expect(selected()).toBe("Moss"))
    expect(stepsIn(panelOf("Moss"))).toEqual(["Home"])
    fireEvent.click(within(lineIn(panelOf("Moss"))!).getByRole("button", { name: "Home" }))
    await waitFor(() => expect(selected()).toBe("Home"))
    expect(document.querySelector('nav[aria-label="Where you are"]')).toBeNull()
  })

  test("with a split, each pane's line is about its own tab, and pressing a step moves that pane only", async () => {
    mountedOn(described, splitOpening(LINDEN_TAB, MOSS_TAB), { runs: [] })
    await waitFor(() => expect(shownIn()).toEqual(["Linden", "Moss"]))
    await act(async () => {})
    expect(panes().map(stepsIn)).toEqual([["Home", "Moss"], ["Home"]])
    await pressedIn(within(lineIn(panes()[0]!)!).getByRole("button", { name: "Home" }))
    expect(shownIn()).toEqual(["Home", "Moss"])
    expect(panes().map(stepsIn)).toEqual([[], ["Home"]])
  })

  test("Out in a pane steps that pane out, and Esc steps out the pane that has the focus", async () => {
    mountedOn(described, splitOpening(TANSY_TAB, FERN_TAB), { runs: [] })
    await waitFor(() => expect(shownIn()).toEqual(["Safety reviewer for Thistle", "Fern"]))
    await act(async () => {})
    const out = within(panes()[0]!).queryByRole("button", { name: "Out" })
    expect(out === null ? "no Out in the pane" : "Out in the pane").toBe("Out in the pane")
    await pressedIn(out!)
    expect(shownIn()).toEqual(["Thistle", "Fern"])
    await act(async () => void fireEvent.keyDown(frameOf().querySelector("[data-shell-body]")!, { key: "Escape" }))
    expect(shownIn()).toEqual(["Moss", "Fern"])
  })

  test("a Settings tab shows no line saying where you are", async () => {
    mountedOn(described, openingOf([LINDEN_TAB, { kind: "settings" }], { kind: "settings" }), { runs: [] })
    await waitFor(() => expect(selected()).toBe("Settings"))
    await act(async () => {})
    expect(document.querySelector('nav[aria-label="Where you are"]') === null ? "no line" : "a line").toBe("no line")
  })

  const stripsIn = (place: HTMLElement) => [...place.querySelectorAll<HTMLElement>("[data-garden-strip]")]
  const headless = (data: Data): Data => ({ ...data, descriptions: data.descriptions.map((one) => (one.tendy === LINDEN ? { ...one, text: 'root = Stack("stack", [Regions()])' } : one)) })

  test("a garden has one strip under its tabs, first in its body, whether its description names the head or not", async () => {
    for (const data of [templated(fixture()), headless(templated(fixture()))]) {
      mountedIn(LINDEN, { stream: [data], script: NO_TRANSCRIPT })
      await waitFor(() => expect(selected()).toBe("Linden"))
      await act(async () => {})
      const panel = panelOf("Linden")
      const strips = stripsIn(panel)
      const scroller = strips[0]!.closest<HTMLElement>(".overflow-y-auto")!
      expect({
        strips: strips.length,
        lines: document.querySelectorAll('nav[aria-label="Where you are"]').length,
        first: strips[0]!.contains(panel.querySelector("button, h1, h2, h3, nav, p, section")),
        tight: [/\bfirst:pt-/.test(scroller.className), strips[0]!.className.split(" ").includes("min-h-7")],
      }).toEqual({ strips: 1, lines: 1, first: true, tight: [false, true] })
      cleanup()
    }
  })

  test("a garden's strip and Home's have the room above them under the tabs that a Settings page's first row has", async () => {
    const topOf = (element: HTMLElement) => element.className.split(" ").filter((one) => one.startsWith("pt-") || one.startsWith("py-")).join(" ")
    mountedIn(LINDEN, { stream: [templated(fixture())], script: NO_TRANSCRIPT })
    await waitFor(() => expect(selected()).toBe("Linden"))
    await act(async () => {})
    const garden = topOf(stripsIn(panelOf("Linden"))[0]!.closest<HTMLElement>(".overflow-y-auto")!)
    cleanup()
    mountedOn(described, HOME_OPENING, { runs: [] })
    await waitFor(() => expect(selected()).toBe("Home"))
    await act(async () => {})
    const home = topOf(stripsIn(panelOf("Home"))[0]!.closest<HTMLElement>(".overflow-y-auto")!)
    cleanup()
    mountedOn(described, openingOf([LINDEN_TAB, { kind: "settings" }], { kind: "settings" }), { runs: [] })
    await waitFor(() => expect(selected()).toBe("Settings"))
    const settings = topOf(panelOf("Settings"))
    expect({ garden, home }).toEqual({ garden: settings, home: settings })
  })

  test("Home has the same strip: its name and its Tendy, no back and no path", async () => {
    mountedOn(described, HOME_OPENING, { runs: [] })
    await waitFor(() => expect(selected()).toBe("Home"))
    await act(async () => {})
    const strips = stripsIn(panelOf("Home"))
    expect([strips.length, within(strips[0]!).getByRole("heading", { level: 1 }).textContent, within(strips[0]!).queryByRole("button", { name: /^Out/ })]).toEqual([1, "Home", null])
  })

  test("a garden's head prints its name once, and Home's head keeps the place as its title and its Tendy under it", async () => {
    mountedIn(LINDEN, described)
    await waitFor(() => expect(selected()).toBe("Linden"))
    await act(async () => {})
    const headOf = (name: string) => panelOf(name).querySelector<HTMLElement>("header")!
    expect([headOf("Linden").querySelector("h1")?.textContent, within(headOf("Linden")).getAllByText("Linden").length]).toEqual(["Linden", 1])
    fireEvent.click(body().getByRole("tab", { name: /^Home/ }))
    await waitFor(() => expect(selected()).toBe("Home"))
    expect([headOf("Home").querySelector("h1")?.textContent, within(headOf("Home")).getAllByText("Juniper").length]).toEqual(["Home", 1])
  })

  test("with a Settings tab up, the sidebar's Settings row reads as where you are, and with a garden up it does not", async () => {
    mountedOn(described, openingOf([LINDEN_TAB, { kind: "settings" }], { kind: "settings" }), { runs: [] })
    await waitFor(() => expect(selected()).toBe("Settings"))
    const settingsRow = () => within(frameOf().querySelector<HTMLElement>("[data-shell-side]")!).getByRole("button", { name: /^Settings/ })
    expect(settingsRow().getAttribute("aria-current")).toBe("page")
    fireEvent.click(body().getByRole("tab", { name: /^Linden/ }))
    await waitFor(() => expect(selected()).toBe("Linden"))
    expect(settingsRow().getAttribute("aria-current")).toBeNull()
  })

  test("with a Settings tab up no Tendy stands in a corner, and T and C there call nothing and open nothing; back on a garden tab that garden's Tendy stands in it", async () => {
    const { client } = mountedOn(described, openingOf([LINDEN_TAB, { kind: "settings" }], { kind: "settings" }), { runs: [] })
    await waitFor(() => expect(selected()).toBe("Settings"))
    await act(async () => {})
    const called = client.calls.length
    await act(async () => void fireEvent.keyDown(frameOf().querySelector("[data-shell-body]")!, { key: "t" }))
    await act(async () => void fireEvent.keyDown(frameOf().querySelector("[data-shell-body]")!, { key: "c" }))
    expect([document.querySelector("[data-tendy-press]") === null ? "no Tendy" : "a Tendy", client.calls.slice(called).map((call) => call.name), body().queryAllByRole("dialog").map((one) => one.getAttribute("aria-label") ?? one.textContent?.slice(0, 40)), selected()]).toEqual(["no Tendy", [], [], "Settings"])
    fireEvent.click(body().getByRole("tab", { name: /^Linden/ }))
    await waitFor(() => expect(selected()).toBe("Linden"))
    expect((await within(frameOf()).findByRole("button", { name: "Say something to Linden (S)" })).querySelector("[data-sprite]")).not.toBeNull()
  })

  const sideOf = () => within(frameOf()).getByRole("navigation", { name: "Gardens" })
  const before = (first: Node, second: Node): boolean => (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

  test("with the sidebar open there is no top band and Jump sits in the sidebar under its one-row head; with it collapsed on the desktop window there is no band either", async () => {
    mountedIn(LINDEN, described)
    await waitFor(() => expect(selected()).toBe("Linden"))
    await act(async () => {})
    const head = sideOf().querySelector<HTMLElement>("[data-side-head]")
    expect(head === null ? "no head row" : [head.querySelector("[data-wordmark]") !== null, within(head).getAllByRole("button").map((press) => press.getAttribute("aria-label"))]).toEqual([true, ["Collapse the sidebar (⌘B)"]])
    const jump = within(sideOf()).getByRole("button", { name: /^Jump/ })
    expect([before(head!, jump), before(jump, within(sideOf()).getByRole("tree", { name: "Gardens" }))]).toEqual([true, true])
    expect(topOf().className.split(" ")).toEqual(expect.arrayContaining(["hidden", "@max-[720px]/shell:flex"]))
    fireEvent.click(within(head!).getByRole("button", { name: "Collapse the sidebar (⌘B)" }))
    expect([topOf().className.split(" ").includes("hidden"), within(topOf()).queryAllByRole("button")]).toEqual([true, []])
  })

  test("⌘B on a wide window hides the sidebar and shows it again, the garden and its tabs staying, and Jump and the tab keys still work with it hidden", async () => {
    mountedOn(described, openingOf([MOSS_TAB, FERN_TAB], FERN_TAB), { runs: [] })
    await waitFor(() => expect(selected()).toBe("Fern"))
    await act(async () => {})
    const commandB = () => act(async () => void fireEvent.keyDown(document.body, { key: "b", metaKey: true }))
    const hidden = () => frameOf().querySelector("[data-side]")!.getAttribute("data-side") === "turned"
    const seen: (readonly [boolean, string])[] = [[hidden(), selected()]]
    await commandB()
    seen.push([hidden(), selected()])
    await act(async () => void fireEvent.keyDown(document.body, { key: "k", metaKey: true }))
    const jump = body().queryByRole("combobox", { name: "Jump to a garden or a Tendy" }) !== null
    await act(async () => void fireEvent.keyDown(body().getByRole("combobox", { name: "Jump to a garden or a Tendy" }), { key: "Escape" }))
    await act(async () => void fireEvent.keyDown(document.body, { key: "{", metaKey: true, shiftKey: true }))
    seen.push([hidden(), selected()])
    await commandB()
    seen.push([hidden(), selected()])
    expect([seen, jump]).toEqual([
      [
        [false, "Fern"],
        [true, "Fern"],
        [true, "Moss"],
        [false, "Moss"],
      ],
      true,
    ])
  })

  test("when the window crosses the width that switches the layout, either way, the sidebar goes back to following the width: hidden with ⌘B on a wide window it is no sheet once narrow and shown again once wide", async () => {
    const mount = mountedOn(described, openingOf([FERN_TAB], FERN_TAB), { runs: [] })
    await waitFor(() => expect(selected()).toBe("Fern"))
    const sized = (width: number) => act(async () => {
      mount.scroll.wide = width
      mount.scroll.resize()
    })
    const commandB = () => act(async () => void fireEvent.keyDown(document.body, { key: "b", metaKey: true }))
    const side = () => frameOf().querySelector("[data-side]")!.getAttribute("data-side")
    await sized(MAC.width)
    await commandB()
    const seen = [side()]
    await sized(700)
    seen.push(side())
    await sized(MAC.width)
    seen.push(side())
    await sized(700)
    await commandB()
    seen.push(side())
    await sized(MAC.width)
    seen.push(side())
    expect(seen).toEqual(["turned", "by width", "by width", "turned", "by width"])
  })

  test("a garden's bubble holds Tend with the garden's Tendy, and Tend there does what T does", async () => {
    mountedOn(described, openingOf([FERN_TAB], FERN_TAB), { runs: [] })
    await waitFor(() => expect(selected()).toBe("Fern"))
    const tendDialog = () => body().queryByRole("dialog", { name: "Tend" })?.textContent ?? null
    await clicked(tendPress())
    const pressed = tendDialog()
    fireEvent.click(within(body().getByRole("dialog", { name: "Tend" })).getByRole("button", { name: /^Stay here/ }))
    await act(async () => void fireEvent.keyDown(frameOf().querySelector("[data-shell-body]")!, { key: "t" }))
    expect([pressed?.includes("Nothing in this garden needs you."), pressed === tendDialog(), selected()]).toEqual([true, true, "Fern"])
  })

  test("a terminal tab has no corner of its own: S there opens its Tendy's garden with the bubble open, and what is said there goes to that Tendy", async () => {
    const terminal = { kind: "terminal", tendy: LINDEN } as const
    const script: Script = { ...NO_TRANSCRIPT, "terminals.open": () => answered({ machine: "local" }), "terminals.read": () => answered({ kind: "closed" }), "tendies.say": () => answered({ kind: "done", done: { delivered: true } }) }
    const { client } = mountedOn({ ...described, script }, openingOf([LINDEN_TAB, terminal], terminal), { runs: [] })
    await waitFor(() => expect(selected()).toBe("Terminal · Linden"))
    await act(async () => {})
    const cornered = document.querySelector("[data-tendy-press]")
    await act(async () => void fireEvent.keyDown(document.body, { key: "s" }))
    const box = (await within(await body().findByRole("dialog", { name: "Talking to Linden" })).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
    expect([cornered, selected()]).toEqual([null, "Linden"])
    fireEvent.change(box, { target: { value: "list the shelf" } })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(callsTo(client, "tendies.say").map((said) => (said as { tendy: TendyId }).tendy)).toEqual([LINDEN]))
  })

  test("with a split, each pane's own Tendy stands in its corner, and S opens the focused pane's bubble", async () => {
    mountedOn(described, splitOpening(LINDEN_TAB, MOSS_TAB), { runs: [] })
    await waitFor(() => expect(shownIn()).toEqual(["Linden", "Moss"]))
    await act(async () => {})
    const standing = panes().map((pane) => pane.querySelector("[data-tendy-press]")?.getAttribute("aria-label"))
    await act(async () => void fireEvent.keyDown(document.body, { key: "s" }))
    const first = [selected(), panes().map((pane) => pane.querySelector("[data-bubble]")?.getAttribute("aria-label") ?? null)]
    await pressedIn(panes()[0]!)
    await act(async () => void fireEvent.keyDown(document.body, { key: "s" }))
    expect([standing, first, [selected(), panes()[0]!.querySelector("[data-bubble]")?.getAttribute("aria-label")]]).toEqual([
      ["Say something to Linden (S)", "Say something to Moss (S)"],
      ["Moss", [null, "Talking to Moss"]],
      ["Linden", "Talking to Linden"],
    ])
  })
})

describe("the Databases region", () => {
  const FERN = TendyId.spelled("t-fern")
  const WREN = TendyId.spelled("t-tidal-wren")
  const main = () => within(document.querySelector<HTMLElement>("[data-shell]")!).getByRole("main")
  const leases = { name: "databases.leases", params: {} }
  const releaseOf = (tendy: TendyId) => ({ label: "Release", tool: "databases.releaseFor", input: { tendy }, open: [], glyph: "trash" as const })
  const wrenRow = {
    id: WREN,
    title: "Linden",
    end: "database only",
    word: "ready",
    tone: "ok" as const,
    address: "127.0.0.1:54322",
    opens: WREN,
    asks: { question: "Release Linden's database?", says: "It is stopped and removed with all its data, and nothing of it is left. Linden is not told; it asks for a new one when it needs one." },
    press: releaseOf(WREN),
    group: "Databases",
    tags: [],
    progress: null,
  }
  const holding = (tendy: TendyId, value: unknown) => (one: Tendy): Tendy =>
    one.id === tendy ? { ...one, board: lockedBoard({ ...one.board.template, regions: [...one.board.template.regions, databasesOn(4)] }), readings: [{ source: leases, every: 60_000, read: { at: "2026-11-11T11:30:00.000Z", kind: "read", value: value as never } }] } : one
  const data = (): Data => {
    const base = fixture()
    return { ...base, tendies: base.tendies.map(holding(MOSS, { from: "Databases", groups: [{ name: "Databases", waits: false }], items: [wrenRow] })).map(holding(FERN, { from: "Databases", kind: "not here" })), descriptions: [{ tendy: MOSS, text: GARDEN_TEMPLATE, kit: 1 }, { tendy: FERN, text: GARDEN_TEMPLATE, kit: 1 }] }
  }
  const databases = () => {
    const sheet = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Details"]')
    const item = body().queryByRole("menuitem", { name: /^Details/ })
    if (sheet === null && item === null) openMenu(within(main()).getByRole("button", { name: /^More for / }))
    if (sheet === null && item !== null) fireEvent.click(item)
    return within(body().getByRole("dialog", { name: "Details" })).getByRole("region", { name: "Databases" })
  }

  test("a garden that holds one lists it under Databases: who holds it, its state, what it needs and where it is reached, and no id", async () => {
    mountedIn(MOSS, { stream: [data()], script: NO_TRANSCRIPT })
    const row = await waitFor(() => databases().querySelector<HTMLElement>("[data-list-row]")!)
    expect([within(row).getByRole("button", { name: "Linden" }) !== null, row.textContent?.includes("ready"), row.textContent?.includes("database only"), row.textContent?.includes("127.0.0.1:54322"), row.textContent?.includes(WREN)]).toEqual([true, true, true, true, false])
  })

  test("pressing its holder goes to that Tendy", async () => {
    mountedIn(MOSS, { stream: [data()], script: NO_TRANSCRIPT })
    fireEvent.click(await waitFor(() => within(databases()).getByRole("button", { name: "Linden" })))
    await waitFor(() => expect(selected()).toBe("Linden"))
  })

  test("Release asks once, saying what is lost, and only its yes sends the press; Cancel sends nothing", async () => {
    const { client } = mountedIn(MOSS, { stream: [data()], script: { ...NO_TRANSCRIPT, "boards.press": () => answered({ kind: "done", done: { lease: { kind: "leaving", needs: "db" } } }) } })
    fireEvent.click(await waitFor(() => within(databases()).getByRole("button", { name: "Release" })))
    const asked = body().getByRole("alertdialog", { name: "Release Linden's database?" })
    expect(asked.textContent).toContain("It is stopped and removed with all its data, and nothing of it is left.")
    fireEvent.click(within(asked).getByRole("button", { name: "Cancel" }))
    expect([body().queryByRole("alertdialog") === null, callsTo(client, "boards.press")]).toEqual([true, []])
    fireEvent.click(within(databases()).getByRole("button", { name: "Release" }))
    fireEvent.click(within(body().getByRole("alertdialog")).getByRole("button", { name: "Release" }))
    await waitFor(() => expect(callsTo(client, "boards.press")).toEqual([{ board: { kind: "tendy", tendy: MOSS }, region: "databases", at: 0, label: "Release", tool: "databases.releaseFor", input: { tendy: WREN } }]))
  })

  test("a garden that holds none shows no Databases region at all", async () => {
    mountedIn(FERN, { stream: [data()], script: NO_TRANSCRIPT })
    await waitFor(() => expect(main().querySelector("[data-described]")).not.toBeNull())
    expect([within(main()).queryByRole("region", { name: "Databases" }) === null, within(main()).queryByText("Databases") === null, main().querySelector("[data-list-row]") === null]).toEqual([true, true, true])
  })
})

describe("an ask Safety's refusal raised", () => {
  const CONTEXT = 'moss made a call, and Safety refused it: Its reviewer did not answer within 40 s, so the call is refused.\n\nThe call, as made: "make deploy-docs" in "/work/moss"'
  const refusalAsk = () => ({
    ...fixture().asks[0]!,
    id: AskId.spelled("ask-refused"),
    version: 1,
    changes: [],
    from: MOSS,
    context: CONTEXT,
    questions: [
      {
        question: 'Safety refused "make deploy-docs": let it run?',
        options: [
          { label: "Allow once", consequence: "moss may make this exact call once more, and is told so.", lean: false, whole: null },
          { label: "Always allow", consequence: "Safety allows this exact call from now on, as your decision in Settings › Safety rules, where you can remove it; it may run once now.", lean: false, whole: null },
          { label: "Refuse", consequence: "The refusal stands.", lean: false, whole: null },
        ],
        several: false,
        ownWords: "none" as const,
      },
    ],
    wait: { kind: "assumption" as const, assumption: 'Safety refused "make deploy-docs" and it did not run, so make it again exactly as made only if this answer allows it' },
  })
  const shown = (): Data => ({ ...fixture(), asks: [refusalAsk()] })
  const card = () => askIn("ask-refused") as HTMLElement

  test("shows on the blocked Tendy's garden with the call and Safety's reason whole, its lines and indents kept, and its answer reaches the daemon", async () => {
    const { client } = narrowIn(MOSS, { stream: [shown()], script: { ...NO_TRANSCRIPT, "asks.answer": (input) => answered({ ask: input.ask, by: "person", at: "2026-11-11T11:00:00.000Z", replies: input.replies, undoUntil: "2026-11-11T11:00:10.000Z" }) } })
    await talkedTo(MOSS)
    await waitFor(() => card())
    const body = card().querySelector("[data-ask-why]")
    expect([card().querySelector("p")?.textContent, body?.textContent, body?.className.includes("whitespace-pre-wrap")]).toEqual(['Safety refused "make deploy-docs": let it run?', CONTEXT, true])
    await act(async () => {
      fireEvent.click(within(card()).getByRole("button", { name: "A · Allow once" }))
      await frame()
    })
    expect(callsTo(client, "asks.answer")).toEqual([{ ask: "ask-refused", version: 1, replies: [{ kind: "picked", labels: ["Allow once"], words: "" }] }])
  })

  test("an Always allow the daemon refuses shows its words and leaves the ask to answer again", async () => {
    const words = "This call's words would read as a pattern (*, {cwd} or ~/), so Always allow would let through more than this call. Allow it once, or add the decision you mean in Settings › Safety rules."
    narrowIn(MOSS, { stream: [shown()], script: { ...NO_TRANSCRIPT, "asks.answer": () => failed(409, "invalid", words) } })
    await talkedTo(MOSS)
    await waitFor(() => card())
    await act(async () => {
      fireEvent.click(within(card()).getByRole("button", { name: "B · Always allow" }))
      await frame()
    })
    await waitFor(() => expect(strip()!.textContent).toContain(words))
    expect((within(card()).getByRole("button", { name: "A · Allow once" }) as HTMLButtonElement).disabled).toBe(false)
  })
})

describe("a garden opens on its board with its Tendy in the corner", () => {
  const shell = () => document.querySelector<HTMLElement>("[data-shell]")!
  const main = () => within(shell()).getByRole("main")
  const said = { ...NO_TRANSCRIPT, "tendies.say": () => answered({ kind: "done", done: { delivered: true } }) }
  const described = (data: Data, texts: readonly (readonly [TendyId, string])[]): Data => ({ ...data, descriptions: texts.map(([tendy, text]) => ({ tendy, text, kit: 1 })) })
  const wide = async (scroll: ReturnType<typeof fakeScroll>) => {
    scroll.wide = 1200
    await act(async () => scroll.resize())
  }
  const HOME_PARTS: (string | null)[] = ["Home", "Growing here", "Databases"]
  const boardColumn = () => main().querySelector<HTMLElement>("[data-board-column]")
  const bubble = () => main().querySelector<HTMLElement>("[data-bubble]")

  const BARE = "Nothing is drawn on this board yet."
  const bare = (): Data => {
    const base = fixture()
    return described({ ...base, waiting: [], tendies: base.tendies.map((one) => (one.id === REED ? { ...one, proposedName: null, board: lockedBoard({ ...one.board.template, regions: one.board.template.regions.filter((region) => region.id !== "canvas") }) } : one)) }, [[REED, LEAD_TEMPLATE]])
  }

  test("at a wide width no rule parts the board from its bubble, and a board with nothing on it says so once", async () => {
    const { scroll } = mountedIn(REED, { stream: [bare()], script: NO_TRANSCRIPT })
    await wide(scroll)
    const opened = await bubbleOpened(main())
    const laid = main().querySelector<HTMLElement>("[data-conversation]")!
    expect([within(laid).queryAllByRole("separator").length, within(boardColumn()!).getAllByText(BARE).length, within(opened).queryByText(BARE)]).toEqual([0, 1, null])
  })

  test("an empty board and a Builder's empty canvas say the same words, once", async () => {
    const builder = mountedIn(REED, { stream: [described(fixture(), [[REED, GARDEN_TEMPLATE]])].map((data) => ({ ...data, drawn: data.drawn.filter((one) => one.by !== REED) })), script: NO_TRANSCRIPT })
    await wide(builder.scroll)
    await waitFor(() => expect(within(boardColumn()!).getAllByText(BARE).length).toBe(1))
  })

  test("a board with something on it does not say it is empty, and a Builder's garden says only that nothing is drawn on its canvas yet", async () => {
    const { scroll } = mountedIn(MOSS, { stream: [described(fixture(), [[MOSS, LEAD_TEMPLATE]])], script: NO_TRANSCRIPT })
    await wide(scroll)
    await waitFor(() => expect(within(boardColumn()!).getByRole("region", { name: "Working here" })).toBeDefined())
    expect(within(main()).queryByText(BARE)).toBeNull()
    cleanup()
    const builder = mountedIn(REED, { stream: [described(fixture(), [[REED, GARDEN_TEMPLATE]])].map((data) => ({ ...data, drawn: data.drawn.filter((one) => one.by !== REED) })), script: NO_TRANSCRIPT })
    await wide(builder.scroll)
    await waitFor(() => expect(within(boardColumn()!).getAllByText(BARE).length).toBe(1))
  })

  test("a lead's garden draws its canvas in the board column, wide and narrow: with nothing drawn it says so once, and with a page it shows the page", async () => {
    const empty = (): Data => {
      const base = fixture()
      return described({ ...base, drawn: base.drawn.filter((one) => one.by !== REED) }, [[REED, LEAD_TEMPLATE]])
    }
    const seen: unknown[] = []
    for (const widened of [true, false]) {
      const bare = mountedIn(REED, { stream: [empty()], script: NO_TRANSCRIPT })
      if (widened) await wide(bare.scroll)
      await waitFor(() => expect(within(boardColumn()!).getByText(BARE)).toBeDefined())
      seen.push([widened, within(main()).getAllByText(BARE).length, main().querySelector("[data-tendy-press]") !== null])
      cleanup()
      const paged = mountedIn(DUSK_OTTER, { stream: [described(fixture(), [[DUSK_OTTER, LEAD_TEMPLATE]])], script: NO_TRANSCRIPT })
      if (widened) await wide(paged.scroll)
      await waitFor(() => expect(boardColumn()!.querySelector("[data-drawing-card] header h3")?.textContent).toBe("Rounding handed to review"))
      seen.push([widened, within(main()).queryByText(BARE), main().querySelector("[data-tendy-press]") !== null])
      cleanup()
    }
    expect(seen).toEqual([
      [true, 1, true],
      [true, null, true],
      [false, 1, true],
      [false, null, true],
    ])
  })

  test("a Fixer's garden is a canvas with its Tendy in the corner: with no pull-request list yet nothing names a region, and with one its list stands on the canvas as a card", async () => {
    const LANDABLE = { id: "landable", title: "Pull requests", area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "bound-list", source: { name: "pr.landable", params: {} } } as const
    const fixerWith = (listed: boolean): Data => {
      const base = fixture()
      return { ...base, drawn: base.drawn.filter((one) => one.by !== DUSK_OTTER), tendies: base.tendies.map((one) => (one.id === DUSK_OTTER && listed ? { ...one, board: lockedBoard({ ...one.board.template, regions: [...one.board.template.regions, LANDABLE] }), readings: [{ source: LANDABLE.source, every: 60_000, read: { at: "2026-11-11T11:30:00.000Z", kind: "read" as const, value: { from: "Pull requests", groups: [{ name: "Pull requests", waits: false }], items: [] } } }] } : one)) }
    }
    const seen: unknown[] = []
    for (const listed of [false, true]) {
      const { scroll } = mountedIn(DUSK_OTTER, { stream: [fixerWith(listed)], script: NO_TRANSCRIPT })
      await wide(scroll)
      await waitFor(() => expect(main().querySelector("[data-tendy-press]")).not.toBeNull())
      const canvas = main().querySelector<HTMLElement>("[data-conversation]")
      const card = canvas?.querySelector<HTMLElement>('[data-card="landable"]') ?? null
      seen.push([listed, canvas?.querySelector("[data-tendy-press]") !== null, /no region by that name/.test(main().textContent ?? ""), /\blandable\b/.test(main().textContent ?? ""), card === null ? null : card.textContent?.includes("Pull requests"), card === null ? null : card.matches(CARDS) || card.querySelector(CARDS) !== null, within(main()).queryAllByText(BARE).length])
      cleanup()
    }
    expect(seen).toEqual([
      [false, true, false, false, null, null, 1],
      [true, true, false, false, true, true, 0],
    ])
  })

  test("a canvas that holds a card does not say nothing is drawn on it, an ask's card or another drawing's alike, wide and narrow", async () => {
    const asked = { ...fixture().asks[0]!, id: AskId.spelled("ask-moss"), from: MOSS }
    const unpaged = (data: Data, kept: (one: Data["drawn"][number]) => boolean): Data => ({ ...data, drawn: data.drawn.filter(kept) })
    const askOnly = (): Data => unpaged({ ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [asked] }, (one) => one.by !== MOSS)
    const planOnly = (): Data => unpaged({ ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [] }, (one) => one.by !== MOSS || one.region === "plan")
    const nothing = (): Data => unpaged({ ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [] }, (one) => one.by !== MOSS)
    const seen: unknown[] = []
    for (const widened of [true, false]) {
      for (const [name, data] of [["ask", askOnly], ["plan", planOnly], ["nothing", nothing]] as const) {
        const { scroll } = mountedIn(MOSS, { stream: [data()], script: NO_TRANSCRIPT })
        if (widened) await wide(scroll)
        await waitFor(() => expect(main().querySelector("[data-tendy-press]")).not.toBeNull())
        await waitFor(() => expect(main().querySelector("[data-page], [data-region-part], [data-ask]") !== null || within(main()).queryByText(BARE) !== null).toBe(true))
        seen.push([widened, name, main().querySelector('[data-ask="ask-moss"]') !== null, within(main()).queryAllByText(BARE).length])
        cleanup()
      }
    }
    expect(seen).toEqual([
      [true, "ask", true, 0],
      [true, "plan", false, 0],
      [true, "nothing", false, 1],
      [false, "ask", true, 0],
      [false, "plan", false, 0],
      [false, "nothing", false, 1],
    ])
  })

  test("a lead's garden with no Tendies draws no Working here, and with one draws it first in the board column", async () => {
    const { scroll } = mountedIn(REED, { stream: [described(fixture(), [[REED, LEAD_TEMPLATE]])], script: NO_TRANSCRIPT })
    await wide(scroll)
    await waitFor(() => expect(boardColumn()).not.toBeNull())
    expect(within(main()).queryByRole("region", { name: "Working here" })).toBeNull()
    expect(within(main()).queryByText("No Tendy works here yet.")).toBeNull()
    cleanup()
    const again = mountedIn(MOSS, { stream: [described(fixture(), [[MOSS, LEAD_TEMPLATE]])], script: NO_TRANSCRIPT })
    await wide(again.scroll)
    await waitFor(() => expect(boardColumn()).not.toBeNull())
    const work = within(boardColumn()!).getByRole("region", { name: "Working here" })
    expect(boardColumn()!.querySelector("section[aria-label]")).toBe(work)
  })

  test("a lead's board that holds a note, or Tendies working there, does not say nothing is drawn on it, wide and narrow", async () => {
    const NOTED = [LEAD_TEMPLATE.replace("[asks, waiting, regions, work]", "[asks, waiting, regions, plan, work]"), 'plan = Card([Title("The order"), Markdown("1. Mossfield")])'].join("\n")
    const seen: unknown[] = []
    for (const widened of [true, false]) {
      for (const [who, text] of [[REED, NOTED], [MOSS, LEAD_TEMPLATE]] as const) {
        const data = described(fixture(), [[who, text]])
        const leading = { ...data, tendies: data.tendies.map((one) => (one.id === who ? { ...one, board: shippedBoard("lead") } : one)), drawn: data.drawn.filter((one) => one.by !== who) }
        const { scroll } = mountedIn(who, { stream: [leading], script: NO_TRANSCRIPT })
        if (widened) await wide(scroll)
        await waitFor(() => expect(main().querySelector("article, [data-tendies]")).not.toBeNull())
        seen.push([widened, who, within(main()).queryAllByText(BARE).length])
        cleanup()
      }
    }
    expect(seen).toEqual([
      [true, REED, 0],
      [true, MOSS, 0],
      [false, REED, 0],
      [false, MOSS, 0],
    ])
  })

  test("folded, a garden's body holds its board and its Tendy, no conversation; S opens the bubble with the cursor in its composer, and what is typed there reaches the Tendy", async () => {
    const { client, scroll } = mountedIn(MOSS, { stream: [described(fixture(), [[MOSS, GARDEN_TEMPLATE]])], script: said })
    await wide(scroll)
    await waitFor(() => expect(main().querySelector("[data-tendy-press]")).not.toBeNull())
    expect([boardColumn()!.querySelector('[data-region-part="plan"]') !== null, within(main()).queryByRole("region", { name: "Conversation with Moss" }), shell().querySelector("[data-shell-foot]")]).toEqual([true, null, null])
    await act(async () => void fireEvent.keyDown(document.body, { key: "s" }))
    const box = (await within(bubble()!).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
    expect([document.activeElement === box, within(bubble()!).getByRole("region", { name: "Conversation with Moss" }) !== null]).toEqual([true, true])
    fireEvent.change(box, { target: { value: "put jam on the shelf" } })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(callsTo(client, "tendies.say")).toEqual([{ tendy: MOSS, words: "put jam on the shelf", id: "id-1", goes: "now", files: [] }]))
  })

  test("a Gardener's garden shows no Say… press of its own (its Tendies' cards keep theirs), and Choose a repository, Open terminal and Details sit in one cluster at the end of its strip", async () => {
    const { scroll } = mountedIn(MOSS, { stream: [described(fixture(), [[MOSS, LEAD_TEMPLATE]])], script: NO_TRANSCRIPT })
    await wide(scroll)
    await waitFor(() => expect(main().querySelector("[data-garden-strip] [data-head-cluster]")).not.toBeNull())
    const cluster = main().querySelector<HTMLElement>("[data-garden-strip] [data-head-cluster]")!
    const more = within(cluster).getByRole("button", { name: /^More for Moss/ })
    await act(async () => {
      openMenu(more)
      await frame()
    })
    expect({
      say: [main().querySelector(`[data-say="${MOSS}"]`), within(main().querySelector<HTMLElement>("[data-garden-strip]")!).queryByRole("button", { name: /^Say…/ })],
      chip: cluster.querySelector("[data-repository-line]") !== null,
      terminal: within(cluster).queryByRole("button", { name: "Open terminal" }) !== null,
      outside: [...main().querySelectorAll("button")].filter((press) => !cluster.contains(press) && /^(Open terminal|Details|Change the repository|Choose a repository)/.test(press.textContent!.trim())).length,
      details: body().queryByRole("menuitem", { name: /^Details/ }) !== null,
    }).toEqual({ say: [null, null], chip: true, terminal: true, outside: 0, details: true })
  })

  test("the line the Tendy last said shows nowhere in its garden outside its transcript, with the bubble folded or open", async () => {
    const said = "Slice 3 is up; the rounding cap waits on you."
    mountedIn(MOSS, { stream: [described(fixture(), [[MOSS, GARDEN_TEMPLATE]])], script: NO_TRANSCRIPT })
    await waitFor(() => expect(main().querySelector("[data-tendy-press]")).not.toBeNull())
    const behind = document.body.textContent!.includes(said)
    const opened = await bubbleOpened(main())
    await waitFor(() => expect(opened.querySelector("[data-standing]")).not.toBeNull())
    expect([fixture().tendies.find((one) => one.id === MOSS)!.line, behind, document.body.textContent!.includes(said)]).toEqual([said, false, false])
  })

  test("with the bubble open at a wide width, a question its Tendy asks is drawn once, where the garden's asks are, and not again in the bubble", async () => {
    const asked = { ...fixture().asks[0]!, id: AskId.spelled("ask-moss"), from: MOSS }
    const { scroll } = mountedIn(MOSS, { stream: [{ ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [asked] }], script: NO_TRANSCRIPT })
    await wide(scroll)
    const opened = await bubbleOpened(main())
    await waitFor(() => expect(opened.querySelector('[aria-label="Message"]')).not.toBeNull())
    expect([main().querySelectorAll('[data-ask="ask-moss"]').length, opened.querySelector("[data-conversation-asks]")]).toEqual([1, null])
  })

  test("with the bubble open beside a garden that draws its asks, the bubble names the ask on one line that leads to the card, and answering from the card works", async () => {
    const asked = { ...fixture().asks[0]!, id: AskId.spelled("ask-moss"), from: MOSS }
    const answering = { ...NO_TRANSCRIPT, "asks.answer": (input: { readonly ask: string; readonly replies: unknown }) => answered({ ask: input.ask, by: "person", at: "2026-11-11T11:00:00.000Z", replies: input.replies, undoUntil: "2026-11-11T11:00:10.000Z" }) }
    const { client, scroll } = mountedIn(MOSS, { stream: [{ ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [asked] }], script: answering })
    await wide(scroll)
    const opened = await bubbleOpened(main())
    await waitFor(() => expect(opened.querySelector('[aria-label="Message"]')).not.toBeNull())
    expect(main().querySelectorAll('[data-ask="ask-moss"]')).toHaveLength(1)
    expect(opened.querySelector("[data-conversation-asks]")).toBeNull()
    const link = within(opened).getByRole("button", { name: asked.questions[0]!.question })
    expect(link.querySelector("[data-glyph]")).not.toBeNull()
    fireEvent.click(link)
    const card = main().querySelector<HTMLElement>('[data-ask="ask-moss"]')!
    expect(document.activeElement).toBe(card)
    await act(async () => {
      fireEvent.click(within(card).getByRole("radio", { name: /^B Per plan/ }))
      await frame()
    })
    expect(callsTo(client, "asks.answer")).toEqual([{ ask: asked.id, version: asked.version, replies: [{ kind: "picked", labels: ["Per plan"], words: "" }] }])
  })

  test("at a wide width what waits on the person comes first in the board column, and the open bubble is not part of that column", async () => {
    const asked = { ...fixture().asks[0]!, id: AskId.spelled("ask-moss"), from: MOSS }
    const { scroll } = mountedIn(MOSS, { stream: [{ ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [asked] }], script: NO_TRANSCRIPT })
    await wide(scroll)
    const opened = await bubbleOpened(main())
    await waitFor(() => expect(opened.querySelector('[aria-label="Message"]')).not.toBeNull())
    expect(boardColumn()!.contains(opened)).toBe(false)
    const asks = main().querySelectorAll("[data-asks]")
    expect([asks.length, boardColumn()!.querySelector("section") === asks[0], boardColumn()!.contains(main().querySelector('[data-ask="ask-moss"]'))]).toEqual([1, true, true])
  })

  test("a bubble open when the garden widens stays open, with its draft and the cursor in its composer", async () => {
    const kept = { ...NO_TRANSCRIPT, "tendies.keepDraft": () => answered({ kind: "done", done: { kept: true } }) }
    const { scroll } = mountedIn(REED, { stream: [described(fixture(), [[REED, GARDEN_TEMPLATE]])], script: kept })
    const opened = await bubbleOpened(main())
    const typed = (await within(opened).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
    fireEvent.change(typed, { target: { value: "half a thought" } })
    await wide(scroll)
    const box = within(bubble()!).getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement
    expect([box === typed, document.activeElement === box, box.value]).toEqual([true, true, "half a thought"])
  })

  test("each garden keeps its own bubble: one left open is open again on coming back, and another garden's stays folded", async () => {
    mounted({ stream: [described(fixture(), [[MOSS, GARDEN_TEMPLATE], [REED, GARDEN_TEMPLATE]])], script: NO_TRANSCRIPT })
    fireEvent.click(within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }))
    await bubbleOpened(main())
    fireEvent.click(within(sideTree()).getByRole("treeitem", { name: "Thistle" }))
    await waitFor(() => within(main()).getByRole("button", { name: "Say something to Thistle (S)" }))
    const there = bubble()
    fireEvent.click(within(sideTree()).getByRole("treeitem", { name: "Moss" }))
    await waitFor(() => within(main()).getAllByRole("button", { name: "Fold Moss's bubble" }))
    expect([there, bubble()?.getAttribute("aria-label")]).toEqual([null, "Talking to Moss"])
  })

  test("at a narrow width what waits on the person still sits on top of the board", async () => {
    const asked = { ...fixture().asks[0]!, id: AskId.spelled("ask-moss"), from: MOSS }
    mountedIn(MOSS, { stream: [{ ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [asked] }], script: NO_TRANSCRIPT })
    await waitFor(() => expect(main().querySelector('[data-region-part="plan"]')).not.toBeNull())
    const asks = main().querySelector("[data-asks]")!
    expect([bubble(), asks.compareDocumentPosition(main().querySelector('[data-region-part="plan"]')!) & Node.DOCUMENT_POSITION_FOLLOWING]).toEqual([null, Node.DOCUMENT_POSITION_FOLLOWING])
  })

  const readBackShort = (log: HTMLElement, scroll: ReturnType<typeof fakeScroll>) => {
    scroll.close = false
    scroll.at = { row: 0, offset: -300 }
    fireEvent.scroll(log)
    scroll.at = { row: 0, offset: -60 }
    fireEvent.scroll(log)
  }

  test("in the bubble, a message sent after reading back and coming back short of the end brings the conversation to its end", async () => {
    const { client, scroll } = mountedIn(MOSS, { stream: [described(fixture(), [[MOSS, GARDEN_TEMPLATE]])], script: said })
    await wide(scroll)
    const opened = await bubbleOpened(main())
    const box = (await within(opened).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
    const log = within(opened).getByRole("log")
    readBackShort(log, scroll)
    const read = scroll.bottoms.count
    fireEvent.change(box, { target: { value: "put jam on the shelf" } })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(callsTo(client, "tendies.say")).toHaveLength(1))
    expect([scroll.bottoms.count > read, scroll.bottomed.at(-1) === log]).toEqual([true, true])
  })

  const WREN = TendyId.spelled("t-tidal-wren")
  const leases = { name: "databases.leases", params: {} }
  const refused = { name: "safety-rules.refused", params: {} }
  const wrenRow = { id: WREN, title: "Linden", end: "database only", word: "ready", tone: "ok" as const, address: "127.0.0.1:54322", opens: WREN, asks: { question: "Release Linden's database?", says: "It is stopped and removed with all its data." }, press: { label: "Release", tool: "databases.releaseFor", input: { tendy: WREN }, open: [], glyph: "trash" as const }, group: "Databases", tags: [], progress: null }
  const refusedRow = { id: "refused-1", title: "make deploy-docs", end: "Linden", word: "refused", tone: "plain" as const, address: null, opens: WREN, asks: null, press: null, group: "Safety", tags: [], progress: null }
  const detailed = (): Data => {
    const base = fixture()
    return {
      ...base,
      tendies: base.tendies.map((one): Tendy => {
        if (one.id === WREN) return { ...one, holds: { toolkits: [{ toolkit: ToolkitId.spelled("follow-ups"), name: "Follow-ups", from: [{ kind: "garden", at: MOSS }] }], listeners: [], looking: { kind: "looks" } } }
        if (one.id !== MOSS) return one
        const readings = [{ source: leases, every: 60_000, read: { at: "2026-11-11T11:30:00.000Z", kind: "read", value: { from: "Databases", groups: [{ name: "Databases", waits: false }], items: [wrenRow] } as never } }, { source: refused, every: 60_000, read: { at: "2026-11-11T11:30:00.000Z", kind: "read", value: { from: "Safety", groups: [{ name: "Safety", waits: false }], items: [refusedRow] } as never } }] as const
        return { ...one, board: lockedBoard({ ...one.board.template, regions: [...one.board.template.regions, databasesOn(4), { ...SAFETY_ON, area: { ...SAFETY_ON.area, row: 5 } }] }), readings }
      }),
      descriptions: [{ tendy: MOSS, text: LEAD_TEMPLATE, kit: 1 }],
    }
  }

  test("Held here, the calls Safety refused and Databases are not in a garden's body, and Details in More at the head's end opens them", async () => {
    mountedIn(MOSS, { stream: [detailed()], script: NO_TRANSCRIPT })
    const more = await waitFor(() => within(main()).getByRole("button", { name: /^More for Moss/ }))
    const named = (name: string) => within(main()).queryByRole("region", { name })
    expect([named("Held here"), named("Databases"), named("Safety"), main().querySelector("header")!.contains(more)]).toEqual([null, null, null, true])
    expect(within(main()).getByRole("button", { name: /^Open terminal/ })).toBeDefined()
    await act(async () => {
      openMenu(more)
      await frame()
    })
    await act(async () => {
      fireEvent.click(body().getByRole("menuitem", { name: /^Details/ }))
      await frame()
    })
    const opened = body().getByRole("dialog", { name: "Details" })
    expect([within(opened).queryByRole("region", { name: "Held here" }) !== null, within(opened).getByRole("region", { name: "Databases" }).textContent?.includes("Linden"), within(opened).getByRole("region", { name: "Safety" }).textContent?.includes("make deploy-docs")]).toEqual([true, true, true])
    fireEvent.click(within(opened).getByRole("button", { name: /^Close/ }))
    expect(body().queryByRole("dialog", { name: "Details" })).toBeNull()
  })

  test("Home's Tendy and its bubble stand below Home's head strip, as a garden's do, so the bubble never covers its presses", async () => {
    const { scroll } = mounted({ stream: [described(fixture(), [[JUNIPER, HOME_TEMPLATE]])], script: NO_TRANSCRIPT })
    await wide(scroll)
    await waitFor(() => expect(main().querySelector("[data-garden-strip]")).not.toBeNull())
    scroll.boxOf = (element) => (element.hasAttribute("data-garden-strip") ? { x: 32, y: 6, width: 900, height: 28 } : { x: 0, y: 0, width: 0, height: 0 })
    await act(async () => scroll.resize())
    expect(main().querySelector<HTMLElement>("[data-tendy-alone]")!.style.top).toBe("46px")
  })

  test("Home's bubble also stands below the row that holds Home's Cards and Rows presses, so neither press is half under it", async () => {
    const { scroll } = mounted({ stream: [described(fixture(), [[JUNIPER, HOME_TEMPLATE]])], script: NO_TRANSCRIPT })
    await wide(scroll)
    await waitFor(() => expect(within(main()).queryByRole("radiogroup", { name: "Show gardens as" })).not.toBeNull())
    const toggle = within(main()).getByRole("radiogroup", { name: "Show gardens as" })
    scroll.boxOf = (element) => {
      if (element.hasAttribute("data-garden-strip")) return { x: 32, y: 6, width: 900, height: 28 }
      if (element.contains(toggle)) return { x: 32, y: 48, width: 900, height: 28 }
      return { x: 0, y: 0, width: 0, height: 0 }
    }
    await act(async () => scroll.resize())
    expect(main().querySelector<HTMLElement>("[data-tendy-alone]")!.style.top).toBe("88px")
  })

  test("a note Home's Tendy put above the gardens pushes the Cards and Rows row down, and the bubble still stands under the head strip alone, so at its tallest it reaches the top of the board", async () => {
    const NOTED = HOME_TEMPLATE.replace("[head, asks, waiting, gardens", "[head, note, asks, waiting, gardens") + '\nnote = Markdown("## The shelf for Fern")'
    const { scroll } = mounted({ stream: [described(fixture(), [[JUNIPER, NOTED]])], script: NO_TRANSCRIPT })
    await wide(scroll)
    await waitFor(() => expect(within(main()).queryByRole("radiogroup", { name: "Show gardens as" })).not.toBeNull())
    const toggle = within(main()).getByRole("radiogroup", { name: "Show gardens as" })
    scroll.boxOf = (element) => {
      if (element.hasAttribute("data-garden-strip")) return { x: 32, y: 6, width: 900, height: 28 }
      if (element.contains(toggle)) return { x: 32, y: 300, width: 900, height: 32 }
      return { x: 0, y: 0, width: 0, height: 0 }
    }
    await act(async () => scroll.resize())
    expect(main().querySelector<HTMLElement>("[data-tendy-alone]")!.style.top).toBe("46px")
  })

  test("a note put above the gardens while Home is open moves the bubble's top up to the head strip as the board under the head grows", async () => {
    const { scroll } = mounted({ stream: [described(fixture(), [[JUNIPER, HOME_TEMPLATE]])], script: NO_TRANSCRIPT })
    await wide(scroll)
    await waitFor(() => expect(within(main()).queryByRole("radiogroup", { name: "Show gardens as" })).not.toBeNull())
    const toggle = within(main()).getByRole("radiogroup", { name: "Show gardens as" })
    const strip = main().querySelector<HTMLElement>("[data-garden-strip]")!
    const rowAt = { y: 48 }
    scroll.boxOf = (element) => {
      if (element.hasAttribute("data-garden-strip")) return { x: 32, y: 6, width: 900, height: 28 }
      if (element.contains(toggle)) return { x: 32, y: rowAt.y, width: 900, height: 28 }
      return { x: 0, y: 0, width: 0, height: 0 }
    }
    await act(async () => scroll.resize())
    const before = main().querySelector<HTMLElement>("[data-tendy-alone]")!.style.top
    rowAt.y = 300
    await act(async () => scroll.resizeWhere((element) => element.contains(strip) && element.contains(toggle)))
    expect([before, main().querySelector<HTMLElement>("[data-tendy-alone]")!.style.top]).toEqual(["88px", "46px"])
  })

  test("Home's page is unchanged at a wide width: its own parts in their order, no conversation in its body, and Home's Tendy folded in its corner", async () => {
    const { scroll } = mounted({ stream: [described(fixture(), [[JUNIPER, HOME_TEMPLATE]])], script: NO_TRANSCRIPT })
    await wide(scroll)
    await waitFor(() => expect(within(main()).queryByRole("region", { name: "Growing here" })).not.toBeNull())
    const named = [...main().querySelectorAll("section[aria-label]")].map((one) => one.getAttribute("aria-label"))
    expect(named).toEqual(HOME_PARTS)
    expect([bubble(), boardColumn(), within(main()).queryByRole("button", { name: "Say something to Juniper (S)" }) !== null]).toEqual([null, null, true])
  })
})

describe("a window whose page is older than its daemon", () => {
  const newer = () => ({ ...fixture(), almanacs: [{ theme: "dusk" }] })
  const idle: UpdateSnapshot = { revision: 1, phase: "idle", currentVersion: "0.1.1", version: null, token: null, downloaded: null, total: null, message: null, notes: null, staged: null, waiting: null, kept: null }
  const answering = (first: Builds) => {
    const told = { builds: first }
    const port: UpdatesPort = { state: async () => idle, install: async () => idle, switchNow: async () => idle, retry: async () => idle, subscribe: async () => () => {}, builds: async () => told.builds, restart: async () => {} }
    return { told, port }
  }

  test("left open with its board, says the app and the daemon run two builds once the daemon comes back with a part the page does not know", async () => {
    const daemon = answering({ kind: "same", build: "0.1.1+aaaaaaaaaaaa" })
    const shown = mountedWith({}, HOME_OPENING, { runs: [] }, daemon.port, "other", WINDOW_REACH, NOWHERE_OUTSIDE)
    await waitFor(() => gardenLine(MOSS))
    daemon.told.builds = { kind: "differ", window: "0.1.1+aaaaaaaaaaaa", daemon: "0.1.2+bbbbbbbbbbbb" }
    shown.client.reaches(false)
    await act(async () => shown.client.breaks("the daemon ended the data stream"))
    shown.client.show(newer())
    shown.client.reaches(true)
    await waited(shown.clock, 1_000)
    await waited(shown.clock, 2_000)
    await waited(shown.clock, 2_000)
    expect((await body().findByRole("alert")).textContent).toBe("This app runs Tend 0.1.1; the daemon it reached runs 0.1.2. Restart this app to open the build that is installed.Restart")
    expect([document.body.textContent?.includes("almanacs"), body().queryByRole("button", { name: "Reload" }), lostLine()]).toEqual([false, null, null])
  })

  test("with the builds the same, reads the refusal as it always has and goes on trying", async () => {
    const daemon = answering({ kind: "same", build: "0.1.1+aaaaaaaaaaaa" })
    const { client, clock } = mountedWith({ stream: [newer()] }, HOME_OPENING, { runs: [] }, daemon.port, "other", WINDOW_REACH, NOWHERE_OUTSIDE)
    expect((await body().findByRole("alert")).textContent).toBe("a line of the data stream does not apply: the whole line names a part, almanacs, that the document does not have")
    await waited(clock, 1_000)
    expect([body().getByRole("heading", { name: "The daemon is not reachable" }) !== null, body().getByRole("button", { name: "Try now" }) !== null, body().queryByRole("button", { name: "Reload" }), client.dials()]).toEqual([true, true, null, 2])
  })
})

describe("a Tendy on a linked machine", () => {
  const ALDER = TendyId.spelled("t-alder")
  const BRACKEN = TendyId.spelled("t-bracken")
  const SIFTER = { id: RoleId.spelled("loam-sifter"), name: "Loam sifter", palette: "role-4", offeredFirst: false, pickable: true, worksIn: "folder" } as const
  const growing = (id: TendyId, name: string, machine: string): Tendy => ({ ...sprout, id, name, role: SIFTER.id, parent: JUNIPER, machine })
  const linked = (): Data => {
    const base = planted(fixture(), [growing(ALDER, "Alder", "devbox"), growing(BRACKEN, "Bracken", "local")])
    return { ...base, machineRoles: [{ machine: "local", roles: base.roles }, { machine: "devbox", roles: [...base.roles, SIFTER] }] }
  }
  const plotWords = (name: string) => {
    const plot = body().queryAllByRole("article").find((card) => within(card).queryByRole("button", { name }) !== null) ?? null
    return plot === null ? null : [plot.querySelector("[data-plot-who]")!.textContent, plot.querySelector("[data-sprite]")!.getAttribute("data-sprite")]
  }
  const headChip = () => {
    const chip = document.querySelector("header [data-role-chip]")
    return chip === null ? null : [chip.textContent, chip.getAttribute("data-role-chip")]
  }

  test("in a role only that machine lists reads the role's name in its own look on its card on Home, and the same role on this machine reads not loaded in the muted look", async () => {
    mounted({ stream: [linked()] })
    await waitFor(() => expect(plotWords("Alder")).not.toBeNull())
    expect([plotWords("Alder"), plotWords("Bracken")]).toEqual([["Loam sifter", "role-4"], ["Loam sifter, not loaded", "unlisted"]])
  })

  test("in a role only that machine lists has a head chip that reads the role's name in its own look, and the same role on this machine's chip reads not loaded in the muted look", async () => {
    mountedIn(ALDER, { stream: [linked()] })
    await waitFor(() => expect(headChip()).not.toBeNull())
    expect(headChip()).toEqual(["Loam sifter", "role-4"])
    cleanup()
    mountedIn(BRACKEN, { stream: [linked()] })
    await waitFor(() => expect(headChip()).not.toBeNull())
    expect(headChip()).toEqual(["Loam sifter, not loaded", "unlisted"])
  })

  test("Start a Tendy in its garden offers a role only that machine lists, and not a role only this machine lists", async () => {
    const WEEDER = { ...SIFTER, id: RoleId.spelled("bramble-weeder"), name: "Bramble weeder" }
    const held = linked()
    mountedIn(ALDER, { stream: [{ ...held, machineRoles: held.machineRoles.map((one) => (one.machine === "local" ? { ...one, roles: [...one.roles, WEEDER] } : one)) }] })
    await waitFor(() => expect(headChip()).not.toBeNull())
    fireEvent.click(startPress())
    const dialog = body().getByRole("dialog", { name: "Start a Tendy in Alder" })
    await act(async () => openMenu(within(dialog).getByRole("button", { name: "Builder" })))
    const offered = body().getAllByRole("menuitem").map((item) => item.textContent)
    expect([offered.includes("Loam sifter"), offered.includes("Bramble weeder")]).toEqual([true, false])
  })

  test("Start a Tendy in its garden with a role only that machine lists, which works in a repository, asks for a repository on that machine", async () => {
    const DIGGER = { ...SIFTER, id: RoleId.spelled("root-digger"), name: "Root digger", worksIn: "worktree" } as const
    const held = linked()
    mountedIn(ALDER, { stream: [{ ...held, machineRoles: held.machineRoles.map((one) => (one.machine === "devbox" ? { ...one, roles: [...one.roles, DIGGER] } : one)) }] })
    await waitFor(() => expect(headChip()).not.toBeNull())
    fireEvent.click(startPress())
    const dialog = body().getByRole("dialog", { name: "Start a Tendy in Alder" })
    await act(async () => openMenu(within(dialog).getByRole("button", { name: "Builder" })))
    await act(async () => fireEvent.click(body().getByRole("menuitem", { name: "Root digger" })))
    fireEvent.click(within(dialog).getByRole("button", { name: "Choose a repository" }))
    expect(body().getByRole("dialog", { name: "The repository Alder's Tendies work in" }).textContent).toContain("devbox")
  })

  test("Start a Tendy in a garden on this machine: a repository picked here is cleared when the Tendy is moved to the linked machine, the picker then lists that machine's folders, and only the path picked there is sent", async () => {
    const DIGGER = { ...SIFTER, id: RoleId.spelled("root-digger"), name: "Root digger", worksIn: "worktree" } as const
    const held = linked()
    const listed = (input: unknown) => {
      const asked = input as { readonly on: { readonly machine: string }; readonly at: string | null }
      const far = asked.on.machine === "devbox"
      return answered({ at: asked.at ?? (far ? "/home/you" : "/Users/you"), folders: [far ? "burrow" : "meadow"], known: [] })
    }
    const { client } = mountedIn(BRACKEN, {
      stream: [{ ...held, machineRoles: held.machineRoles.map((one) => ({ ...one, roles: [...one.roles, DIGGER] })) }],
      script: { ...NO_TRANSCRIPT, "folders.list": listed, "settings.write": () => answered({ kind: "done", done: { written: "repository" } }), "tendies.start": () => answered({ kind: "done", done: { started: SPROUT } }) },
    })
    await waitFor(() => expect(headChip()).not.toBeNull())
    fireEvent.click(startPress())
    const dialog = body().getByRole("dialog", { name: "Start a Tendy in Bracken" })
    await act(async () => openMenu(within(dialog).getByRole("button", { name: "Builder" })))
    await act(async () => fireEvent.click(body().getByRole("menuitem", { name: "Root digger" })))
    const picked = async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: /^(Choose a repository|Change)$/ }))
      const option = await waitFor(() => body().getAllByRole("option").find((one) => !(one.textContent ?? "").startsWith("Up to"))!)
      const listedFirst = option.textContent
      await act(async () => fireEvent.click(option))
      const picker = document.querySelector<HTMLElement>("[data-folder-picker]")!
      const take = await waitFor(() => within(picker).getAllByRole("button").find((press) => press.textContent?.startsWith("Choose"))!)
      await act(async () => fireEvent.click(take))
      return listedFirst
    }
    const first = await picked()
    const here = within(dialog).queryByText("/Users/you/meadow") !== null
    await act(async () => openMenu(within(dialog).getByRole("button", { name: /this machine/ })))
    await act(async () => fireEvent.click(body().getByRole("menuitem", { name: /^devbox/ })))
    const cleared = [within(dialog).queryByText("/Users/you/meadow") !== null, within(dialog).queryByRole("button", { name: "Choose a repository" }) !== null]
    const then = await picked()
    fireEvent.input(within(dialog).getByRole("textbox", { name: "What it is for" }), { target: { value: "Dig the far bed" } })
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })))
    await waitFor(() => expect(callsTo(client, "tendies.start")).toHaveLength(1))
    const browsed = callsTo(client, "folders.list").map((one) => (one as { readonly on: unknown }).on)
    const written = callsTo(client, "settings.write").map((one) => (one as { readonly value: unknown }).value)
    expect([first, here, cleared, then, browsed.at(-1), written, (callsTo(client, "tendies.start")[0] as { readonly machine: string }).machine]).toEqual(["meadow", true, [false, true], "burrow", { kind: "machine", machine: "devbox" }, ["/home/you/burrow"], "devbox"])
  })
})

describe("an ask that names a page", () => {
  const CAP = AskId.spelled("ask-cap")
  const CANVAS = RegionId.spelled("canvas")
  const namingNotes = (data: Data): Data => ({
    ...data,
    asks: data.asks.map((one) => (one.id === CAP ? { ...one, argument: { kind: "page", region: CANVAS } } : one)),
    drawn: [...data.drawn, { by: WREN, region: CANVAS, view: { kind: "page", tendy: WREN, page: PageId.spelled("rounding-notes") }, made: { kind: "tendy", tendy: WREN }, at: null }],
  })
  const helping = (parent: TendyId) => (data: Data): Data => describedAs({ ...data, tendies: data.tendies.map((one) => (one.id === WREN ? { ...one, parent, role: RoleId.spelled("safety-reviewer"), helping: ToolkitId.spelled("safety-rules") } : one)) }, parent, OWN_ASKS)
  const shown = () => {
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    return [focused?.getAttribute("data-card") ?? null, focused?.closest(".outline-accent") !== null && focused !== null]
  }
  const showPress = async () => waitFor(() => body().getAllByRole("button", { name: "Show Rounding notes" })[0]!)

  test("pressed on its card on Home, which a helper of Home's asks, Show opens the asker's garden in the pane in view with that page's card brought in and marked", async () => {
    mounted({ stream: [helping(JUNIPER)(namingNotes(fixture()))] })
    await clicked(await showPress())
    await waitFor(() => expect([selected(), ...shown()]).toEqual(["Safety reviewer for Home", "canvas", true]))
  })

  test("pressed on its card in another garden the asker helps, Show opens the asker's garden with that card brought in and marked", async () => {
    mountedIn(MOSS, { stream: [helping(MOSS)(namingNotes(fixture()))] })
    await clicked(await showPress())
    await waitFor(() => expect([selected(), ...shown()]).toEqual(["Safety reviewer for Moss", "canvas", true]))
  })

  test("pressed in the asker's own garden, Show only brings the card in and marks it, the same tab staying in view", async () => {
    mountedIn(WREN, { stream: [namingNotes(fixture())] })
    const before = selected()
    await clicked(await showPress())
    await waitFor(() => expect([before, selected(), ...shown()]).toEqual(["Linden", "Linden", "canvas", true]))
  })

  const openedFromReviewers = async (reviewed: string) => {
    await clicked(within(document.querySelector<HTMLElement>("[data-shell-side]")!).getByRole("button", { name: /^Settings/ }))
    const panel = await body().findByRole("tabpanel", { name: "Settings" })
    await clicked(within(panel).getByRole("tab", { name: "Home and gardens" }))
    const row = await waitFor(() => [...panel.querySelectorAll<HTMLElement>("[data-reviewer]")].find((one) => one.querySelector("span")?.textContent === reviewed)!)
    await clicked(within(row).getByRole("button", { name: "Open its conversation" }))
    await act(async () => {})
  }

  test("pressed and then left before the asker's canvas was ever drawn, Show is forgotten: the asker opened later from Settings' reviewers neither moves its canvas nor marks the card", async () => {
    mountedIn(MOSS, { stream: [helping(MOSS)(namingNotes(fixture()))] })
    const show = await showPress()
    await act(async () => {
      fireEvent.click(show)
      fireEvent.click(document.querySelector<HTMLElement>(`[data-shell-side] [role="treeitem"][data-garden="${MOSS}"]`)!)
    })
    const left = selected()
    await openedFromReviewers("Moss")
    const world = document.querySelector<HTMLElement>("[data-board-column]")
    expect([left, selected(), ...shown(), world?.style.transform.startsWith("translate(24px, 24px)")]).toEqual(["Moss", "Safety reviewer for Moss", null, false, true])
  })

  test("opened from Settings' reviewers, a reviewer opens with its conversation open and its judged calls in view, its empty board said once", async () => {
    const ROWS: readonly Row[] = [{ n: 0, at: "2026-11-11T11:31:00.000Z", row: { kind: "agent", words: "Allowed: it reads the pond log.", ended: { kind: "whole" } } }]
    const bare = fixture()
    mountedIn(MOSS, { stream: [helping(MOSS)({ ...bare, drawn: bare.drawn.filter((one) => one.by !== WREN), asks: [] })], live: [{ kind: "stand", epoch: "e-1", n: 1, page: { rows: ROWS, older: null, newer: null }, open: [], queued: [] }] })
    await openedFromReviewers("Moss")
    const bubble = await body().findByRole("dialog", { name: /^Talking to / })
    await waitFor(() => within(bubble).getByText("Allowed: it reads the pond log."))
    const empty = [...document.querySelectorAll("[data-board-column] p")].filter((line) => line.textContent === "Nothing is drawn on this board yet.")
    expect([selected(), bubble.getAttribute("aria-label"), empty.length]).toEqual(["Safety reviewer for Moss", "Talking to Safety reviewer for Moss", 1])
  })

  test("pressed with the asker's garden in a second pane, Show focuses that pane and brings the card in there, marked", async () => {
    const splitting = split(opened(workspaceOf([HOME], HOME), { kind: "tendy", tendy: WREN }), "right", { width: 0, height: 0 })
    if (splitting.kind !== "split") throw new Error("the split was refused")
    const kept = workspaceText(opened(splitting.workspace, { kind: "tendy", tendy: MOSS }))
    mountedOn({ stream: [helping(MOSS)(namingNotes(fixture()))] }, { ...HOME_OPENING, place: { read: () => kept, write: () => {} } }, { runs: [] })
    await waitFor(() => expect(selected()).toBe("Moss"))
    await clicked(await showPress())
    await waitFor(() => expect([selected(), ...shown(), document.querySelectorAll("[data-pane]").length]).toEqual(["Safety reviewer for Moss", "canvas", true, 2]))
  })

  test("an ask naming a page of words offers Show and the page's name on its card, and the press brings that page's card in, marked", async () => {
    const pond = PageId.spelled("pond-notes")
    const data = namingNotes(fixture())
    const words: Data = {
      ...data,
      drawn: data.drawn.map((one) => (one.by === WREN && one.region === CANVAS ? { ...one, view: { kind: "page", tendy: WREN, page: pond } } : one)),
      pages: [...data.pages, { tendy: WREN, page: pond, format: "html", revision: 1 }],
    }
    const read = answersBodies([...fixtureBodies(), { tendy: WREN, page: pond, revision: 1, body: { kind: "html", html: "<h1>Pond notes</h1><p>The east end is shallow.</p>" } }])
    mountedIn(WREN, { stream: [words], script: { ...NO_TRANSCRIPT, "boards.page": read } })
    await clicked(await waitFor(() => body().getAllByRole("button", { name: "Show Pond notes" })[0]!))
    await waitFor(() => expect(shown()).toEqual(["canvas", true]))
  })

  test("an ask whose page is gone from its asker's board offers no Show press on its card", async () => {
    const data = namingNotes(fixture())
    mountedIn(WREN, { stream: [{ ...data, drawn: data.drawn.filter((one) => one.by !== WREN) }] })
    await waitFor(() => expect(body().getAllByText("Cap per endpoint, or per plan?").length).toBeGreaterThan(0))
    expect(body().queryByRole("button", { name: /^Show / })).toBeNull()
  })
})

describe("a row that cannot draw, in the bubble", () => {
  const frameOf = () => document.querySelector("[data-shell]") as HTMLElement
  const BROKEN = { kind: "mail", from: null, words: "the crate went missing", about: { kind: "nothing" } } as unknown as TranscriptRow
  const ROWS: readonly Row[] = [
    { n: 0, at: "2026-11-11T11:30:00.000Z", row: { kind: "person", words: "put jam on the shelf", id: null, files: [], how: { kind: "typed" } } },
    { n: 1, at: "2026-11-11T11:31:00.000Z", row: BROKEN },
    { n: 2, at: "2026-11-11T11:32:00.000Z", row: { kind: "agent", words: "Jam is on the shelf.", ended: { kind: "whole" } } },
  ]

  test("costs only its own line: the garden's board and the other rows draw, the box sends, and the bubble still folds", async () => {
    const { client } = mounted({ live: [{ kind: "stand", epoch: "e-1", n: 3, page: { rows: ROWS, older: null, newer: null }, open: [], queued: [] }], script: { ...NO_TRANSCRIPT, "tendies.say": () => answered({ kind: "done", done: { said: true } }) } })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    fireEvent.click(await within(frameOf()).findByRole("button", { name: "Say something to Moss (S)" }))
    const bubble = body().getByRole("dialog", { name: "Talking to Moss" })
    const box = (await within(bubble).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
    await waitFor(() => within(bubble).getByText("Jam is on the shelf."))
    const shown = [within(bubble).getByText("put jam on the shelf") !== null, within(bubble).getAllByRole("alert").map((alert) => alert.textContent?.startsWith("This row could not draw: ") ?? false), canvas() !== null]
    fireEvent.change(box, { target: { value: "where is the crate" } })
    await act(async () => void fireEvent.keyDown(box, { key: "Enter" }))
    await waitFor(() => expect(callsTo(client, "tendies.say")).toHaveLength(1))
    fireEvent.click(frameOf().querySelector<HTMLElement>("[data-tendy-press]")!)

    expect([shown, body().queryByRole("dialog", { name: "Talking to Moss" })]).toEqual([[true, [true], true], null])
  })

  test("a row that throws on every draw never mounts the conversation again: over ten seconds of waits its transcript stays the same element and the Tendy's hosting is read once", async () => {
    const { client, clock } = mounted({ live: [{ kind: "stand", epoch: "e-1", n: 3, page: { rows: ROWS, older: null, newer: null }, open: [], queued: [] }], script: NO_TRANSCRIPT })
    fireEvent.click(within(await waitFor(() => within(within(frameOf()).getByRole("navigation", { name: "Gardens" })).getByRole("tree", { name: "Gardens" }))).getByRole("treeitem", { name: "Moss" }))
    fireEvent.click(await within(frameOf()).findByRole("button", { name: "Say something to Moss (S)" }))
    const bubble = body().getByRole("dialog", { name: "Talking to Moss" })
    await waitFor(() => within(bubble).getByText("Jam is on the shelf."))
    const transcript = bubble.querySelector("[data-transcript]")
    const read = callsTo(client, "tendies.hosting").length
    for (const _ of Array.from({ length: 10 })) await act(async () => clock.advance(1_000))

    expect([read, callsTo(client, "tendies.hosting").length, bubble.querySelector("[data-transcript]") === transcript, transcript?.isConnected]).toEqual([1, 1, true, true])
  })
})

describe("the top strip of every page the desktop window shows", () => {
  const strip = (): HTMLElement => document.querySelector<HTMLElement>("[data-window-strip]")!
  const above = (page: Element) => {
    const top = strip()
    expect([top.dataset.tauriDragRegion, top.className.includes("var(--lights-down"), top.contains(page), (top.compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0]).toEqual(["deep", true, false, true])
  }
  const NO_HOME: Data = { ...fixture(), tendies: [] }
  const ALONE: Data = { ...NO_HOME, machines: [{ kind: "here", machine: "local", newHome: { kind: "offered" }, unreached: null }] }
  const idle: UpdateSnapshot = { revision: 1, phase: "idle", currentVersion: "0.1.1", version: null, token: null, downloaded: null, total: null, message: null, notes: null, staged: null, waiting: null, kept: null }
  const differing: UpdatesPort = { state: async () => idle, install: async () => idle, switchNow: async () => idle, retry: async () => idle, subscribe: async () => () => {}, builds: async () => ({ kind: "differ", window: "0.1.1+aaaaaaaaaaaa", daemon: "0.1.2+bbbbbbbbbbbb" }), restart: async () => {} }

  test("the daemon down: the window drags by a strip above the page that keeps the stoplights' room, and the update line sits under it", async () => {
    mounted({ reachable: false })
    above(await body().findByRole("heading", { name: "The daemon is not reachable" }))
  })

  test("connecting: the strip stands above the words", () => {
    mounted({ stream: [] })
    above(body().getByRole("status"))
  })

  test("Home not heard: the strip stands above the words", async () => {
    mounted({ stream: [{ ...fromDevboxFixture(), tendies: [] }] })
    above(await waitFor(() => document.querySelector("[data-home-out]") ?? Promise.reject(new Error("no out screen"))))
  })

  test("the first run: the strip stands above its question", async () => {
    mounted({ stream: [ALONE] })
    above(await body().findByRole("heading", { name: "Where should Home run?" }))
  })

  test("Home elsewhere: the strip stands above its words", async () => {
    mountedWith({ stream: [NO_HOME] }, HOME_OPENING, { runs: [] }, null, "other", { ...WINDOW_REACH, homeElsewhere: { title: "Home runs on another machine", words: "Open Tend there to start it." } }, NOWHERE_OUTSIDE)
    above(await body().findByRole("heading", { name: "Home runs on another machine" }))
  })

  test("two builds: the strip stands above the line that says so", async () => {
    const { clock } = mountedWith({ stream: [fixture()] }, HOME_OPENING, { runs: [] }, differing, "other", WINDOW_REACH, NOWHERE_OUTSIDE)
    for (const _ of [0, 1, 2, 3, 4, 5]) await waited(clock, BUILDS_EVERY_MS)
    above(await body().findByText("The garden opens once this app and the daemon run the same build."))
  })

  test("the frame takes the strip's place: nothing stands above it, and a machine out of reach stands in the strip, after the stoplights' room", async () => {
    mounted({})
    await waitFor(() => gardenLine(MOSS))
    expect([strip().childElementCount, strip().contains(document.querySelector("[data-shell]"))]).toEqual([0, false])
    cleanup()
    const down = linkDownFixture()
    mounted({ stream: [{ ...down, machines: down.machines.map((one) => (one.kind === "notConnected" && one.reach.kind === "down" ? { ...one, reach: { ...one.reach, alerting: true } } : one)) }] })
    await waitFor(() => expect(document.querySelector("[data-out-of-reach]")).not.toBeNull())
    expect([strip().contains(document.querySelector("[data-out-of-reach]")), strip().className.includes("var(--lights-across")]).toEqual([true, true])
    expect([...strip().classList].filter((name) => name.startsWith("bg-"))).toEqual(["bg-chrome"])
  })
})

/**
 * Settings › Machines and Settings › Stations (TDA-17 / TDA-18): the
 * Machines tab lists machines, each with its state and the stations on it,
 * and Release stands beside the station it moves with the sentence saying
 * so; the Stations tab lists every discovered station with its standing and
 * the verbs that exist — and carries the one 'New station…' affordance
 * (CB-01): the offer to install the shipped Station builder as a copy
 * through the daemon's `stations.load`, and the builder's page once it
 * stands. Rendered through the page against the fake client, read as a
 * hand would read it.
 */

import "../../test-support/test-dom"
import { setScreenWidth } from "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"
import { useCallback, useEffect, useState } from "react"

import { createFakeTendClient, type TendBoardStation, type TendBoardMachinePin, type TendBoardSession, type TendStationLoadReceipt, type TendStationLoadRequest, type TendSettings, type TendInitialSources, type TendStation } from "../../../protocol/src/client"
import { stationHeldElsewhere } from "../../../protocol/src/station-refusals"
import { BUILDER_STATION_ID, DOCS_HREF } from "./palette-index"
import { installUpdatesPort, type UpdatesPort } from "../platform/updates"
import { NEW_STATION_CAPACITY, NEW_STATION_STORE_KEY, readNewStationRecord, unresolvedNewStationAttempts } from "./new-station-request"
import { BUILDER_INSTALLED, boardStanding, KEYS, machineRows, NEW_STATION_ABSOLUTE, NEW_STATION_AT_CAPACITY, NEW_STATION_PENDING, NEW_STATION_TEMPLATE, NEW_STATION_UNRECORDED, newStationOffer, releaseSentence, SettingsPage, stationStanding, stationTitle } from "./SettingsPage"

afterEach(() => {
  cleanup()
  installUpdatesPort()
  /* No copy stays on record from one test to the next. */
  window.localStorage.removeItem(NEW_STATION_STORE_KEY)
})
afterEach(() => setScreenWidth(1440))

test("Updates is offered only when the desktop update port is installed", async () => {
  const absent = mount("machines")
  expect(absent.view.queryByRole("button", { name: "Updates" })).toBeNull()
  absent.view.unmount()
  const snapshot = { revision: 1, phase: "idle", currentVersion: "1.2.3" } as const
  const port: UpdatesPort = { read: async () => snapshot, check: async () => snapshot, download: async () => snapshot, install: async () => snapshot, cancel: async () => snapshot, subscribe: async () => () => {} }
  installUpdatesPort(port)
  const desktop = mount("machines")
  fireEvent.click(desktop.view.getByRole("button", { name: "Updates" }))
  await desktop.view.findByText("1.2.3")
  expect(desktop.view.getByRole("button", { name: "Check for updates" })).toBeTruthy()
  desktop.view.unmount()
  installUpdatesPort()
  const mobile = mount("machines", { phone: true })
  expect(mobile.view.queryByRole("button", { name: "Updates" })).toBeNull()
})

const session = (id: string, alive = true): TendBoardSession => ({
  id,
  displayName: id,
  alive,
  machine: "dev-brian",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
})

const boardStation = (id: string, title: string, extra: Partial<TendBoardStation> = {}): TendBoardStation => ({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions: [],
  frame: null,
  ...extra,
})

const boardStations: readonly TendBoardStation[] = [
  boardStation("workers", "Workers", { sessions: [session("w1"), session("w2", false)] }),
  boardStation("prs", "Pull requests", { pendingVersion: { fingerprint: "prs-next" } }),
  boardStation("planner", "Planner", { frame: { kind: "reload-failing", detail: "tend.station.ts(12,3): missing machine" } }),
  boardStation("remote", "Remote box", { frame: { kind: "reconnecting", detail: "ssh: connection reset" } }),
]

const pins: readonly TendBoardMachinePin[] = [
  { stationId: "workers", pinned: "dev-brian", declared: "dev-brian" },
  /* Adrift: pinned here, declared elsewhere — and its sessions are alive. */
  { stationId: "prs", pinned: "dev-brian", declared: "local" },
  { stationId: "planner", pinned: "local", declared: "local" },
  { stationId: "remote", pinned: "brian@devbox", declared: "brian@devbox" },
]

type Calls = {
  readonly reloaded: string[]
  readonly released: string[]
  readonly opened: string[]
  readonly loaded: TendStationLoadRequest[]
  readonly customized: string[]
  readonly configured: Array<{ readonly name: string; readonly values: Readonly<Record<string, unknown>> }>
  readonly repaired: string[]
  /** The stations whose own settings were opened from their Configure sheet. */
  readonly ownSettings: string[]
  listed: number
}

const mount = (
  section: "machines" | "stations" | "keyboard",
  facts: {
    readonly boardStations?: readonly TendBoardStation[]
    readonly pins?: readonly TendBoardMachinePin[]
    readonly reloading?: ReadonlySet<string>
    readonly releasing?: ReadonlySet<string>
    readonly phone?: boolean
    readonly initialSources?: TendInitialSources
    /** The daemon's answer to `stations.load`; every request is recorded in `calls.loaded` first. */
    readonly loadStation?: (request: TendStationLoadRequest) => Promise<TendStationLoadReceipt>
    /** The daemon's answer to `stations.list`; every read is counted in `calls.listed`. */
    readonly stations?: readonly TendStation[] | (() => Promise<readonly TendStation[]>)
    /** The daemon's answer to `stations.customize`; every call is recorded in `calls.customized`. */
    readonly customizeStation?: (name: string) => Promise<void>
    /** The daemon's answer to `stations.configure`; every call is recorded in `calls.configured`. */
    readonly configureStation?: (name: string, values: Readonly<Record<string, unknown>>) => Promise<void>
    /** The daemon's answer to `stations.repair`; every call is recorded in `calls.repaired`. */
    readonly repairStation?: (name: string) => Promise<{ readonly sessionId: string }>
    /** Where the shell opens the repair conversation. */
    readonly onOpenSession?: (sessionId: string, stationId: string | undefined) => void
    /** Where the page keeps the New station… record; absent, the window's local storage. */
    readonly storage?: Storage
    /** The stations that declare settings of their own in their view (`presentation.configure`). */
    readonly ownSettings?: readonly string[]
  } = {},
) => {
  const calls: Calls = { reloaded: [], released: [], opened: [], loaded: [], customized: [], configured: [], repaired: [], ownSettings: [], listed: 0 }
  const owning = new Set(facts.ownSettings ?? [])
  const client = createFakeTendClient(
    { status: "ready", settings: { appearance: "light", stationsDirectory: "/Users/sample/.config/tend/stations" }, snapshot: { revision: 1, stations: [] } },
    {
      ...(facts.loadStation === undefined
        ? {}
        : {
            loadStation: (request: TendStationLoadRequest) => {
              calls.loaded.push(request)
              return facts.loadStation!(request)
            },
          }),
      ...(facts.stations === undefined
        ? {}
        : {
            listStations: async () => {
              calls.listed += 1
              const answer = facts.stations!
              return { directory: "/Users/sample/.config/tend/stations", stations: typeof answer === "function" ? await answer() : answer }
            },
          }),
      ...(facts.customizeStation === undefined
        ? {}
        : {
            customizeStation: (name: string) => {
              calls.customized.push(name)
              return facts.customizeStation!(name)
            },
          }),
      ...(facts.configureStation === undefined
        ? {}
        : {
            configureStation: (name: string, values: Readonly<Record<string, unknown>>) => {
              calls.configured.push({ name, values })
              return facts.configureStation!(name, values)
            },
          }),
      ...(facts.repairStation === undefined
        ? {}
        : {
            repairStation: (name: string) => {
              calls.repaired.push(name)
              return facts.repairStation!(name)
            },
          }),
    },
  )
  /* The shell's half of the deal: one stations read for the page and every
     stage, refreshed on demand. The page itself never fetches. */
  const Host = () => {
    const [stations, setStations] = useState<readonly TendStation[]>([])
    const [stationsDirectory, setStationsDirectory] = useState<string | undefined>("/Users/sample/.config/tend/stations")
    const [revision, setRevision] = useState(0)
    const refresh = useCallback(() => setRevision((value) => value + 1), [])
    useEffect(() => {
      let reading = true
      client.listStations().then(
        (listed) => {
          if (!reading) return
          setStations(listed.stations)
          setStationsDirectory(listed.directory)
        },
        () => {},
      )
      return () => {
        reading = false
      }
    }, [revision])
    return (
      <SettingsPage
        client={client}
        ownSettingsOf={(id) => (owning.has(id) ? () => { calls.ownSettings.push(id) } : null)}
        {...(facts.storage === undefined ? {} : { storage: facts.storage })}
        settings={client.getState().settings}
        {...(facts.initialSources === undefined ? {} : { initialSources: facts.initialSources })}
        boardStations={facts.boardStations ?? boardStations}
        stations={stations}
        stationsDirectory={stationsDirectory}
        pins={facts.pins ?? pins}
        reloading={facts.reloading ?? new Set()}
        releasing={facts.releasing ?? new Set()}
        onReload={(id) => calls.reloaded.push(id)}
        onRelease={(id) => calls.released.push(id)}
        onOpenStation={(id) => calls.opened.push(id)}
        {...(facts.onOpenSession === undefined ? {} : { onOpenSession: facts.onOpenSession })}
        onRefreshStations={refresh}
        {...(facts.phone === true ? { phone: true, section, onSection: () => {} } : { initialSection: section })}
      />
    )
  }
  const view = render(<Host />)
  return { view, calls }
}

/* Ledger 240 #4: the page saved the WHOLE settings object off its props,
   so a second edit made before the first one's answer came back carried the
   props' stale value and undid it. */
describe("saving (ledger 240 #4)", () => {
  test("two edits in flight both land: the second save carries the first edit, not the props' stale field", () => {
    const saved: TendSettings[] = []
    const settings: TendSettings = { appearance: "light", stationsDirectory: "/Users/sample/.config/tend/stations" }
    /* Neither save ever answers: both are still in flight, and the props
       still carry the settings the daemon last served. */
    const client = createFakeTendClient(
      { status: "ready", settings, snapshot: { revision: 1, stations: [] } },
      { updateSettings: (next) => {
          saved.push(next)
          return new Promise<void>(() => {})
        } },
    )
    const view = render(
      <SettingsPage
        client={client}
        ownSettingsOf={() => null}
        settings={settings}
        boardStations={[]}
        stations={[]}
        stationsDirectory="/Users/sample/.config/tend/stations"
        pins={[]}
        reloading={new Set()}
        releasing={new Set()}
        onReload={() => {}}
        onRelease={() => {}}
        onOpenStation={() => {}}
        onRefreshStations={() => {}}
        initialSection="appearance"
      />,
    )
    fireEvent.click(view.getByRole("radio", { name: /dark/i }))
    fireEvent.click(view.getByRole("button", { name: "Stations" }))
    const field = view.getByLabelText("Stations directory")
    fireEvent.input(field, { target: { value: "/Users/sample/work/stations" } })
    fireEvent.blur(field)

    expect(saved.map((next) => [next.appearance, next.stationsDirectory])).toEqual([
      ["dark", "/Users/sample/.config/tend/stations"],
      ["dark", "/Users/sample/work/stations"],
    ])
  })

  test("the page prints the edit while it is in flight, and the snapshot takes it back over", () => {
    const settings: TendSettings = { appearance: "light", stationsDirectory: "/Users/sample/.config/tend/stations" }
    const client = createFakeTendClient(
      { status: "ready", settings, snapshot: { revision: 1, stations: [] } },
      { updateSettings: () => new Promise<void>(() => {}) },
    )
    const page = (settings: TendSettings) => (
      <SettingsPage
        client={client}
        ownSettingsOf={() => null}
        settings={settings}
        boardStations={[]}
        stations={[]}
        stationsDirectory="/Users/sample/.config/tend/stations"
        pins={[]}
        reloading={new Set()}
        releasing={new Set()}
        onReload={() => {}}
        onRelease={() => {}}
        onOpenStation={() => {}}
        onRefreshStations={() => {}}
        initialSection="appearance"
      />
    )
    const view = render(page(settings))
    fireEvent.click(view.getByRole("radio", { name: /dark/i }))
    expect(view.getByRole("radio", { name: /dark/i }).getAttribute("aria-checked")).toBe("true")
    /* The daemon serves it back: the overlay lets go, nothing flickers. */
    view.rerender(page({ ...settings, appearance: "dark" }))
    expect(view.getByRole("radio", { name: /dark/i }).getAttribute("aria-checked")).toBe("true")
    /* And a choice made elsewhere still reaches this page. */
    view.rerender(page({ ...settings, appearance: "system" }))
    expect(view.getByRole("radio", { name: /system/i }).getAttribute("aria-checked")).toBe("true")
  })
})

describe("the stations directory", () => {
  test("names the directory the daemon reads stations from, not the client's own settings", () => {
    const settings: TendSettings = { appearance: "light", stationsDirectory: "~/.config/tend/stations" }
    const client = createFakeTendClient({ status: "ready", settings, snapshot: { revision: 1, stations: [] } })
    const view = render(
      <SettingsPage
        client={client}
        ownSettingsOf={() => null}
        settings={settings}
        boardStations={[]}
        stations={[]}
        stationsDirectory="/Users/sample/dev/stations"
        pins={[]}
        reloading={new Set()}
        releasing={new Set()}
        onReload={() => {}}
        onRelease={() => {}}
        onOpenStation={() => {}}
        onRefreshStations={() => {}}
        phone
      />,
    )
    expect(view.getByRole("button", { name: /^Stations/ }).textContent).toContain("~/dev/stations")
    fireEvent.click(view.getByRole("button", { name: /^Stations/ }))
    expect((view.getByLabelText("Stations directory") as HTMLInputElement).value).toBe("/Users/sample/dev/stations")
  })

  test("names no directory until the daemon has said where it reads them", () => {
    const settings: TendSettings = { appearance: "light", stationsDirectory: "~/.config/tend/stations" }
    const client = createFakeTendClient({ status: "ready", settings, snapshot: { revision: 1, stations: [] } })
    const view = render(
      <SettingsPage
        client={client}
        ownSettingsOf={() => null}
        settings={settings}
        boardStations={[]}
        stations={[]}
        stationsDirectory={undefined}
        pins={[]}
        reloading={new Set()}
        releasing={new Set()}
        onReload={() => {}}
        onRelease={() => {}}
        onOpenStation={() => {}}
        onRefreshStations={() => {}}
        initialSection="stations"
      />,
    )
    expect(view.queryByLabelText("Stations directory")).toBeNull()
    expect(view.container.textContent).not.toContain(".config/tend/stations")
  })
})

describe("Machines (TDA-17)", () => {
  test("groups the pins into one row per machine, in pin order, and claims nothing about the machine itself", () => {
    const rows = machineRows(pins, boardStations)
    expect(rows.map((row) => [row.machine, row.boardStations.map(({ pin }) => pin.stationId)])).toEqual([
      ["dev-brian", ["workers", "prs"]],
      ["local", ["planner"]],
      ["brian@devbox", ["remote"]],
    ])
    expect(Object.keys(rows[0]!).sort()).toEqual(["boardStations", "machine"])
  })

  test("lists machines, not stations: a row per machine with the stations on it, each printing its own observed standing", () => {
    const { view } = mount("machines")
    const machines = [...view.container.querySelectorAll<HTMLElement>("[data-machine-row]")]
    expect(machines.map((row) => row.dataset.machineRow)).toEqual(["dev-brian", "local", "brian@devbox"])
    /* The rows' titles are machines; the stations sit under them. */
    expect(machines.map((row) => row.firstElementChild?.querySelector("span.font-medium")?.textContent)).toEqual(["dev-brian", "local", "brian@devbox"])
    /* No health word on a machine row — the wire has none to print. */
    for (const machine of machines) expect(machine.firstElementChild?.textContent).not.toMatch(/connected|unreachable|reconnecting|provisioning|unknown/)
    const devBrian = within(machines[0]!)
    expect(devBrian.getByText("2 stations")).toBeDefined()
    expect(devBrian.getByText("Workers")).toBeDefined()
    expect(devBrian.getByText("Pull requests")).toBeDefined()
    const standings = [...view.container.querySelectorAll<HTMLElement>("[data-machine-station]")].map((row) => [row.dataset.machineStation, row.dataset.boardStanding])
    expect(standings).toEqual([["workers", "active"], ["prs", "outdated"], ["planner", "build failed"], ["remote", "reconnecting"]])
    /* A build failure prints its detail under its station, the machine says nothing. */
    expect(within(view.container.querySelector("[data-machine-station='planner']") as HTMLElement).getByText("tend.station.ts(12,3): missing machine")).toBeDefined()
  })

  test("a removed local station is that station's fact, not its machine's: the row says unreachable with the daemon's sentence, and the machine row makes no claim", () => {
    const removed = boardStation("gone-ctx", "Gone station", {
      frame: { kind: "station-unavailable", detail: "No directory declares gone-ctx; its sessions are kept." },
      sessions: [session("g1", false)],
    })
    const { view } = mount("machines", {
      boardStations: [boardStations[0]!, removed],
      pins: [pins[0]!, { stationId: "gone-ctx", pinned: "local", declared: "local" }, { stationId: "vanished", pinned: "local", declared: "local" }],
    })
    const local = view.container.querySelector("[data-machine-row='local']") as HTMLElement
    expect(local.firstElementChild?.textContent).toBe("local2 stations")
    const gone = within(local.querySelector("[data-machine-station='gone-ctx']") as HTMLElement)
    expect(gone.getByText("unreachable")).toBeDefined()
    expect(gone.getByText("No directory declares gone-ctx; its sessions are kept.")).toBeDefined()
    /* A pin whose station the snapshot no longer carries: the pin is the only evidence. */
    const vanished = local.querySelector("[data-machine-station='vanished']") as HTMLElement
    expect(vanished.dataset.boardStanding).toBe("not on the board")
    expect(within(vanished).getByText("vanished")).toBeDefined()
    /* And the healthy machine beside it is not painted by its neighbour. */
    expect((view.container.querySelector("[data-machine-row='dev-brian']") as HTMLElement).textContent).not.toMatch(/unreachable/)
  })

  test("Release stands beside the adrift station with the sentence saying what it releases; live sessions hold it", () => {
    const { view, calls } = mount("machines")
    /* Workers is home (declared = pinned): no Release. */
    expect(view.queryByRole("button", { name: "Release Workers" })).toBeNull()
    /* Pull requests is adrift but its station has no live session here… */
    const release = view.getByRole("button", { name: "Release Pull requests" }) as HTMLButtonElement
    expect(release.disabled).toBe(false)
    expect(view.getByText("Releases Pull requests from dev-brian; its next load moves it to local.")).toBeDefined()
    fireEvent.click(release)
    expect(calls.released).toEqual(["prs"])
  })

  test("an adrift station with live sessions prints why Release waits, and the press is held", () => {
    const live = [boardStations[0]!, { ...boardStations[1]!, sessions: [session("p1"), session("p2")] }]
    const { view, calls } = mount("machines", { boardStations: live, pins: pins.slice(0, 2) })
    const release = view.getByRole("button", { name: "Release Pull requests" }) as HTMLButtonElement
    expect(release.disabled).toBe(true)
    expect(view.getByText("2 live on dev-brian — archive them first.")).toBeDefined()
    fireEvent.click(release)
    expect(calls.released).toEqual([])
    expect(releaseSentence({ title: "X", machine: "brian@devbox", declared: "local", liveSessions: 0 })).toBe("Releases X from devbox; its next load moves it to local.")
  })

  test("a release in flight holds its press; no pins is 'No machines yet'", () => {
    const { view } = mount("machines", { releasing: new Set(["prs"]) })
    expect((view.getByRole("button", { name: "Release Pull requests" }) as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    const empty = mount("machines", { pins: [] })
    expect(empty.view.getByText("No machines yet")).toBeDefined()
  })
})

describe("Keyboard", () => {
  test("the Shell plate lists every close and archive key the shell answers to — ⌘W, ⌘E and the bare ⌫ / ⌦ on a focused row (keys.ts)", () => {
    const { view } = mount("keyboard")
    const row = (what: string) => view.getByText(what).parentElement as HTMLElement
    expect(within(row("Close tab")).getByText("⌘W")).toBeDefined()
    expect(within(row("Archive")).getByText("⌘E")).toBeDefined()
    /* Two chips, one row: the keys split on ' · ' like ⌘Z · ⌘⇧Z. */
    const focused = row("Archive the focused row")
    expect(within(focused).getByText("⌫")).toBeDefined()
    expect(within(focused).getByText("⌦")).toBeDefined()
  })

  test("a long label grows its row instead of printing over the next one — min-height, never a fixed height (F4)", () => {
    const { view } = mount("keyboard")
    const rows = [...view.container.querySelectorAll<HTMLElement>("[data-key-row]")]
    expect(rows).toHaveLength(KEYS.reduce((n, [, pairs]) => n + pairs.length, 0))
    for (const row of rows) {
      expect(row.classList.contains("min-h-7")).toBe(true)
      expect(row.classList.contains("h-7")).toBe(false)
    }
    /* The label itself is free to wrap: no truncate, no nowrap, no clamp. */
    const label = view.getByText("Archive the focused row")
    expect([...label.classList].some((name) => /truncate|nowrap|line-clamp/.test(name))).toBe(false)
  })
})

describe("Stations (TDA-18)", () => {
  test("a station's standing: the frame's word, else reloading · outdated · active; failing frames carry their detail", () => {
    expect(boardStanding(boardStations[0]!, false)).toEqual({ dot: "settled", word: "active" })
    expect(boardStanding(boardStations[1]!, false)).toEqual({ dot: "needs", word: "outdated" })
    expect(boardStanding(boardStations[1]!, true)).toEqual({ dot: "working", word: "reloading" })
    expect(boardStanding(boardStations[2]!, false)).toEqual({ dot: "broken", word: "build failed", failure: "tend.station.ts(12,3): missing machine" })
    expect(boardStanding(boardStations[3]!, false)).toEqual({ dot: "needs", word: "reconnecting" })
  })

  test("every discovered station is a row under the directory field: name · machine · standing · Open, and Reload only while a version waits", () => {
    const { view, calls } = mount("stations")
    expect(view.getByLabelText("Stations directory")).toBeDefined()
    const rows = [...view.container.querySelectorAll<HTMLElement>("[data-board-row]")]
    expect(rows.map((row) => row.dataset.boardRow)).toEqual(["workers", "prs", "planner", "remote"])
    expect(rows.map((row) => row.dataset.boardStanding)).toEqual(["active", "outdated", "build failed", "reconnecting"])
    expect(within(rows[3]!).getByText("devbox")).toBeDefined()
    /* The build failure prints under its row, the loud way. */
    expect(within(rows[2]!).getByRole("alert").textContent).toContain("tend.station.ts(12,3): missing machine")
    expect(within(rows[3]!).queryByRole("alert")).toBeNull()

    expect(view.getAllByRole("button", { name: /^Reload / }).map((press) => press.getAttribute("aria-label"))).toEqual(["Reload Pull requests"])
    fireEvent.click(view.getByRole("button", { name: "Reload Pull requests" }))
    fireEvent.click(view.getByRole("button", { name: "Open Planner" }))
    expect(calls.reloaded).toEqual(["prs"])
    expect(calls.opened).toEqual(["planner"])
    /* Verbs with nothing behind them are not drawn. */
    expect(view.queryByRole("button", { name: /Reveal|Remove|Rebuild/ })).toBeNull()
  })

  test("a reload in flight takes its Reload away and says reloading", () => {
    const { view } = mount("stations", { reloading: new Set(["prs"]) })
    expect(view.queryByRole("button", { name: "Reload Pull requests" })).toBeNull()
    expect(view.container.querySelector("[data-board-row='prs']")?.getAttribute("data-board-standing")).toBe("reloading")
  })

  /* The words a reader meets, matched whole. */
  const said = (sentence: string) => new RegExp(sentence.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  const TEMPLATE = "/Users/sample/src/tend/examples/stations/station-builder"
  const receipt = (stationId = BUILDER_STATION_ID): TendStationLoadReceipt => ({
    requestId: "answered",
    stationId,
    destinationName: stationId,
    activation: { machine: "local", fingerprint: "fp-1", revision: 1 },
    viewStatus: "absent",
  })
  const newStation = (view: ReturnType<typeof mount>["view"]) => {
    const section = view.container.querySelector("[data-new-station]") as HTMLElement
    return {
      section,
      press: within(section).getByRole("button", { name: "New station…" }) as HTMLButtonElement,
      name: (directory: string) => fireEvent.input(within(section).getByRole("combobox", { name: "Shipped template" }), { target: { value: directory } }),
    }
  }

  test("incomplete initial setup stays visible and choosing packaged source only fills the explicit copy field", async () => {
    const directory = "/Applications/Tend.app/Contents/Resources/tend-station-sources/station-builder"
    const { view, calls } = mount("stations", {
      boardStations: [],
      initialSources: {
        available: [{ name: "Station builder", directory }],
        outcome: { status: "incomplete", detail: "Source delivery was interrupted." },
      },
      loadStation: async () => receipt(),
    })
    expect(view.getByText("Source delivery was interrupted.")).not.toBeNull()
    expect(calls.loaded).toEqual([])
    const { section, press } = newStation(view)
    expect(press.disabled).toBe(true)
    fireEvent.click(view.getByRole("button", { name: "Use Station builder source" }))
    expect((within(section).getByRole("combobox", { name: "Shipped template" }) as HTMLInputElement).value).toBe(directory)
    expect(calls.loaded).toEqual([])
    fireEvent.click(press)
    await waitFor(() => expect(calls.opened).toEqual([BUILDER_STATION_ID]))
    expect(calls.loaded).toHaveLength(1)
    expect(calls.loaded[0]?.source).toEqual({ machine: "local", directory })
  })

  test("packaged source availability does not replace a pending copy or resurrect a removed station", async () => {
    const pendingDirectory = "/Users/sample/my-station-source"
    const first = mount("stations", { boardStations: [], loadStation: async () => { throw new Error("unconfirmed") } })
    const firstCopy = newStation(first.view)
    firstCopy.name(pendingDirectory)
    fireEvent.click(firstCopy.press)
    await waitFor(() => expect(first.view.getByText("unconfirmed")).not.toBeNull())
    first.view.unmount()
    const { view, calls } = mount("stations", {
      boardStations: [],
      initialSources: { available: [{ name: "Station builder", directory: "/package/station-builder" }], outcome: { status: "complete" } },
      loadStation: async () => receipt(),
    })
    expect((within(newStation(view).section).getByRole("combobox", { name: "Shipped template" }) as HTMLInputElement).value).toBe(pendingDirectory)
    expect(calls.loaded).toEqual([])
  })

  test("preparation instructions are read-only, quote package paths, and retain a pending load", async () => {
    const first = mount("stations", { boardStations: [], loadStation: async () => { throw new Error("unconfirmed") } })
    const prior = newStation(first.view)
    prior.name("/Users/sample/prepared/station-builder")
    fireEvent.click(prior.press)
    await waitFor(() => expect(first.view.getByText("unconfirmed")).not.toBeNull())
    first.view.unmount()
    const { view, calls } = mount("stations", {
      boardStations: [],
      initialSources: {
        available: [],
        preparation: { script: "/Applications/Tend's app/prepare-source.ts", sourceDirectory: "/Applications/Tend's app/source" },
        outcome: { status: "incomplete" },
      },
    })
    const instructions = view.getByRole("region", { name: "Prepare editable source" })
    expect(instructions.textContent).toContain("bun run '/Applications/Tend'\"'\"'s app/prepare-source.ts'")
    expect(instructions.querySelector("button")).toBeNull()
    expect(view.queryByRole("button", { name: /Use .* source/ })).toBeNull()
    expect((within(newStation(view).section).getByRole("combobox", { name: "Shipped template" }) as HTMLInputElement).value).toBe("/Users/sample/prepared/station-builder")
    expect(calls.loaded).toEqual([])
  })

  test("a phone without native source metadata keeps the explicit host source field", () => {
    const { view, calls } = mount("stations", { boardStations: [], phone: true })
    expect(view.queryByRole("button", { name: /Use .* source/ })).toBeNull()
    expect(newStation(view).press.disabled).toBe(true)
    expect(calls.loaded).toEqual([])
  })

  test("New station… offers the shipped builder as a copy into the stations directory: the offer names the destination, the field asks where the template is — Tend does not know — and the press waits for it (CB-01)", () => {
    const { view, calls } = mount("stations")
    const { section, press, name } = newStation(view)
    expect(section.dataset.newStation).toBe("absent")
    expect(press.disabled).toBe(true)
    /* The offer names the destination under the configured directory. */
    const offer = newStationOffer("/Users/sample/.config/tend/stations")
    expect(offer).toContain("/Users/sample/.config/tend/stations/station-builder")
    expect(offer).toMatch(/a copy, never a link/)
    expect(offer).toMatch(/refuses over an existing directory/)
    expect(section.textContent).toContain(offer)
    expect(section.textContent).toContain(NEW_STATION_TEMPLATE)
    expect(within(section).getByRole("link", { name: "docs" }).getAttribute("href")).toBe(DOCS_HREF)
    /* No 'Add a station…' twin, no heading: the words are printed text. */
    expect(view.queryByRole("button", { name: "Add a station…" })).toBeNull()
    expect(section.querySelector("h1, h2, h3")).toBeNull()
    /* Naming the template arms the press; nothing is copied until it is pressed. */
    name(TEMPLATE)
    expect(press.disabled).toBe(false)
    expect(calls.loaded).toEqual([])
    expect(calls.opened).toEqual([])
  })

  test("the offer's directory reads whole whatever slash the setting ends on, and says 'the stations directory' before settings arrive", () => {
    expect(newStationOffer("/tmp/stations/")).toContain(" /tmp/stations/station-builder ")
    expect(newStationOffer(undefined)).toContain(" the stations directory ")
  })

  test("the press copies through stations.load — local source, the builder's name, create, a trailing slash trimmed — and opens the page the receipt names", async () => {
    const { view, calls } = mount("stations", { loadStation: () => Promise.resolve(receipt()) })
    const { press, name } = newStation(view)
    name(`${TEMPLATE}/`)
    fireEvent.click(press)
    await waitFor(() => expect(calls.opened).toEqual([BUILDER_STATION_ID]))
    expect(calls.loaded).toEqual([
      {
        requestId: expect.stringMatching(/^[A-Za-z0-9_-]{1,128}$/),
        source: { machine: "local", directory: TEMPLATE },
        destinationName: BUILDER_STATION_ID,
        operation: { kind: "create" },
      },
    ])
  })

  test("a refusal is a banner row with the daemon's sentence and Retry (h8): the same request id again for the same directory, a fresh one once the directory changes", async () => {
    let attempt = 0
    const { view, calls } = mount("stations", {
      loadStation: () => {
        attempt += 1
        return attempt < 3
          ? Promise.reject(new Error("Station load was refused: the destination station-builder already exists."))
          : Promise.resolve(receipt())
      },
    })
    const { section, press, name } = newStation(view)
    name(TEMPLATE)
    fireEvent.click(press)
    const banner = await within(section).findByRole("alert")
    expect(banner.textContent).toContain("Station load was refused: the destination station-builder already exists.")
    expect(section.querySelector("h1, h2, h3")).toBeNull()
    expect(calls.opened).toEqual([])
    /* Retry: the same operation, so the daemon recovers it. */
    fireEvent.click(within(banner).getByRole("button", { name: "Retry" }))
    await waitFor(() => expect(calls.loaded).toHaveLength(2))
    expect(calls.loaded[1]!.requestId).toBe(calls.loaded[0]!.requestId)
    /* An edited path changes nothing by itself: the press still sends the
       admitted request, with the directory it was admitted for. */
    name("/Users/sample/other/station-builder")
    fireEvent.click(press)
    await waitFor(() => expect(calls.opened).toEqual([BUILDER_STATION_ID]))
    expect(calls.loaded).toHaveLength(3)
    expect(calls.loaded[2]!.requestId).toBe(calls.loaded[0]!.requestId)
    expect(calls.loaded[2]!.source.directory).toBe(TEMPLATE)
    expect(within(section).queryByRole("alert")).toBeNull()
    /* The destination stands: nothing is left on record. */
    expect(readNewStationRecord(window.localStorage)).toEqual({ pending: null, earlier: [] })
  })

  /* Review (#78): the request is the page's recovery identity, and the page
     is not where it can live — a closed pane, a restart or an edited path
     used to mint a fresh create against the destination the first request
     already reserved. It now lives in local storage. */
  test("reopening Settings recovers an unconfirmed load under its original request; only Start another… mints a new one and keeps the first on record", async () => {
    window.localStorage.removeItem(NEW_STATION_STORE_KEY)
    const requestIds: string[] = []
    const attempt = () =>
      mount("stations", {
        loadStation: async (request) => {
          requestIds.push(request.requestId)
          throw new Error("The daemon could not confirm publication; retry the same request.")
        },
      })
    const first = attempt()
    const one = newStation(first.view)
    one.name(TEMPLATE)
    fireEvent.click(one.press)
    await within(one.section).findByRole("alert")
    expect(readNewStationRecord(window.localStorage).pending).toMatchObject({ requestId: requestIds[0], directory: TEMPLATE })
    first.view.unmount()

    /* The next mount: the field already names the directory, the words say
       a copy is unconfirmed, and the press sends the same request. */
    const second = attempt()
    const two = newStation(second.view)
    expect((within(two.section).getByRole("combobox", { name: "Shipped template" }) as HTMLInputElement).value).toBe(TEMPLATE)
    expect(two.section.textContent).toContain(NEW_STATION_PENDING(TEMPLATE))
    expect(two.press.disabled).toBe(false)
    fireEvent.click(two.press)
    await waitFor(() => expect(requestIds).toHaveLength(2))
    expect(requestIds[1]).toBe(requestIds[0])

    /* Start another…: a fresh id for the field's directory; the first stays on record. */
    two.name("/Users/sample/other/station-builder")
    fireEvent.click(within(two.section).getByRole("button", { name: "Start another…" }))
    await waitFor(() => expect(requestIds).toHaveLength(3))
    expect(requestIds[2]).not.toBe(requestIds[0])
    const record = readNewStationRecord(window.localStorage)
    expect(record.pending).toMatchObject({ requestId: requestIds[2], directory: "/Users/sample/other/station-builder" })
    expect(record.earlier.map((entry) => entry.requestId)).toEqual([requestIds[0]])
    second.view.unmount()
    window.localStorage.removeItem(NEW_STATION_STORE_KEY)
  })

  /* Review (#78): a write the storage refused was swallowed and the request
     went out with an id only the page held — the recovery a restart loses.
     Not on record means not sent. */
  test("a request the storage cannot keep is not sent: the words say so, nothing is loaded, and the next press tries again once the storage takes it", async () => {
    /* A storage over a map that can refuse every write the way a full quota does. */
    const held = new Map<string, string>()
    let refuse = true
    const storage: Storage = {
      get length() { return held.size },
      clear: () => held.clear(),
      getItem: (key) => held.get(key) ?? null,
      key: (index) => [...held.keys()][index] ?? null,
      removeItem: (key) => { held.delete(key) },
      setItem: (key, value) => {
        if (refuse) throw new DOMException("The quota has been exceeded.", "QuotaExceededError")
        held.set(key, value)
      },
    }
    const { view, calls } = mount("stations", { loadStation: async () => receipt(), storage })
    const { section, press, name } = newStation(view)
    name(TEMPLATE)
    fireEvent.click(press)
    const banner = await within(section).findByRole("alert")
    expect(banner.textContent).toContain(NEW_STATION_UNRECORDED)
    expect(calls.loaded).toEqual([])
    expect(calls.opened).toEqual([])
    expect(readNewStationRecord(storage)).toEqual({ pending: null, earlier: [] })
    /* Retryable: the banner's Retry, still refused, still nothing sent. */
    fireEvent.click(within(banner).getByRole("button", { name: "Retry" }))
    await waitFor(() => expect(within(section).getByRole("alert").textContent).toContain(NEW_STATION_UNRECORDED))
    expect(calls.loaded).toEqual([])
    /* The storage takes it: one request, on record before it went out. */
    refuse = false
    fireEvent.click(press)
    await waitFor(() => expect(calls.opened).toEqual([BUILDER_STATION_ID]))
    expect(calls.loaded).toHaveLength(1)
    expect(calls.loaded[0]!.source.directory).toBe(TEMPLATE)
    expect(within(section).queryByRole("alert")).toBeNull()
  })

  /* Review (#78): a copy set aside by Start another… was on record but not
     reachable — every unresolved attempt is listed with its own Retry, across
     a remount, and none is evicted to admit another. */
  test("earlier copies stay retryable under their original request — after Start another…, after reopening Settings — and at capacity a new copy is refused rather than an old one dropped", async () => {
    window.localStorage.removeItem(NEW_STATION_STORE_KEY)
    const requests: Array<{ requestId: string; directory: string }> = []
    const attempt = () =>
      mount("stations", {
        loadStation: async (request) => {
          requests.push({ requestId: request.requestId, directory: request.source.directory })
          throw new Error("The daemon could not confirm publication; retry the same request.")
        },
      })
    const first = attempt()
    const one = newStation(first.view)
    one.name(TEMPLATE)
    fireEvent.click(one.press)
    await within(one.section).findByRole("alert")
    const original = requests[0]!
    /* Start another…: the first copy is listed as an earlier one, with Retry. */
    one.name("/Users/sample/other/station-builder")
    fireEvent.click(within(one.section).getByRole("button", { name: "Start another…" }))
    await waitFor(() => expect(requests).toHaveLength(2))
    const earlier = within(one.section).getByRole("list", { name: "Earlier copies" })
    expect(within(earlier).getByText(TEMPLATE)).toBeDefined()
    fireEvent.click(within(earlier).getByRole("button", { name: `Retry ${TEMPLATE}` }))
    await waitFor(() => expect(requests).toHaveLength(3))
    expect(requests[2]).toEqual(original)
    first.view.unmount()

    /* Reopened: the earlier copy is still listed and still retries under its own request. */
    const second = attempt()
    const two = newStation(second.view)
    const listed = within(two.section).getByRole("list", { name: "Earlier copies" })
    fireEvent.click(within(listed).getByRole("button", { name: `Retry ${TEMPLATE}` }))
    await waitFor(() => expect(requests).toHaveLength(4))
    expect(requests[3]).toEqual(original)

    /* Capacity: every unresolved copy stays; the one past the limit is refused and nothing is sent. */
    let unresolved = unresolvedNewStationAttempts(readNewStationRecord(window.localStorage)).length
    while (unresolved < NEW_STATION_CAPACITY) {
      const sent = requests.length
      two.name(`/Users/sample/copies/${unresolved}`)
      fireEvent.click(within(two.section).getByRole("button", { name: "Start another…" }))
      await waitFor(() => expect(requests).toHaveLength(sent + 1))
      unresolved += 1
    }
    const before = requests.length
    two.name("/Users/sample/copies/one-too-many")
    fireEvent.click(within(two.section).getByRole("button", { name: "Start another…" }))
    await waitFor(() => expect(within(two.section).getByRole("alert").textContent).toContain(NEW_STATION_AT_CAPACITY(NEW_STATION_CAPACITY)))
    expect(requests).toHaveLength(before)
    const record = readNewStationRecord(window.localStorage)
    const ids = unresolvedNewStationAttempts(record).map((entry) => entry.requestId)
    expect(ids).toHaveLength(NEW_STATION_CAPACITY)
    expect(ids[0]).toBe(original.requestId)
    expect(record.earlier.map((entry) => entry.directory)).toContain(TEMPLATE)
    second.view.unmount()
    window.localStorage.removeItem(NEW_STATION_STORE_KEY)
  })

  test("a relative path is refused in words before the daemon sees it", () => {
    const { view, calls } = mount("stations", { loadStation: () => Promise.resolve(receipt()) })
    const { section, press, name } = newStation(view)
    name("examples/stations/station-builder")
    fireEvent.click(press)
    expect(within(section).getByRole("alert").textContent).toContain(NEW_STATION_ABSOLUTE)
    expect(calls.loaded).toEqual([])
  })

  test("a load held elsewhere opens Machines", async () => {
    const { view } = mount("stations", {
      boardStations: [],
      loadStation: () => Promise.reject(stationHeldElsewhere("alpha", "dev-box")),
    })
    const { section, press, name } = newStation(view)
    name("/Users/sample/alpha")
    fireEvent.click(press)
    const banner = await within(section).findByRole("alert")
    expect(banner.textContent).toContain('"alpha" is loaded on dev-box. Unload it there (Settings › Machines › Release) before loading it here.')
    fireEvent.click(within(banner).getByRole("button", { name: "Open Machines" }))
    expect(view.container.querySelector("[data-machines]")).not.toBeNull()
  })

  test("once the shipped builder is discovered, New station… opens its page — the same press, live — and the section says so", () => {
    const builder = boardStation(BUILDER_STATION_ID, "Station builder", {
      actions: [{ name: "start", title: "Start builder…", primary: true, takesInput: true }],
    })
    const { view, calls } = mount("stations", { boardStations: [...boardStations, builder] })
    const { section, press } = newStation(view)
    expect(section.dataset.newStation).toBe("installed")
    expect(press.disabled).toBe(false)
    fireEvent.click(press)
    expect(calls.opened).toEqual([BUILDER_STATION_ID])
    expect(within(section).getByText(said(BUILDER_INSTALLED))).toBeDefined()
    expect(within(section).queryByRole("combobox")).toBeNull()
    /* The builder is an ordinary discovered row too, with its Open. */
    expect(view.getByRole("button", { name: "Open Station builder" })).toBeDefined()
  })

  test("no stations: the list says so, and the offer stays where it was", () => {
    const { view } = mount("stations", { boardStations: [], pins: [] })
    expect(within(view.container.querySelector("[data-discovered-stations]") as HTMLElement).getByText("No stations yet")).toBeDefined()
    const { section, press } = newStation(view)
    expect(section.dataset.newStation).toBe("absent")
    expect(press.disabled).toBe(true)
  })

  test("the phone reads the same rows at touch height", () => {
    setScreenWidth(390)
    const { view, calls } = mount("stations", { phone: true })
    const row = view.container.querySelector("[data-board-row='workers'] > div") as HTMLElement
    expect(row.className).toContain("min-h-11")
    fireEvent.click(within(row).getByRole("button", { name: "Open Workers" }))
    expect(calls.opened).toEqual(["workers"])
    const { press } = newStation(view)
    expect(press.disabled).toBe(true)
    expect(press.className).toContain("h-9")
  })
})

describe("Shipped stations (TDA-18)", () => {
  const stations: readonly TendStation[] = [
    { name: "workers", origin: "native", stationId: "workers", title: "Workers" },
    { name: "pr-babysitters", origin: "native", stationId: "pr-babysitters", title: "PR babysitters" },
    { name: "planner-copy", origin: "written", stationId: "planner", title: "Planner copy" },
    { name: "notes", origin: "written" },
  ]

  const loaded = (view: ReturnType<typeof mount>["view"]) =>
    waitFor(() => expect(view.container.querySelector("[data-station-row]")).not.toBeNull())

  test("a native station's standing reports the station it names, and the title falls back to the name", () => {
    const byId = new Map(boardStations.map((entry) => [entry.id, entry]))
    expect(stationStanding(stations[0]!, byId, new Set())).toEqual({ dot: "settled", word: "active" })
    expect(stationStanding({ name: "ghost", origin: "native", stationId: "nowhere" }, byId, new Set())).toEqual({ dot: "gone", word: "not on the board" })
    expect(stationTitle(stations[0]!)).toBe("Workers")
    expect(stationTitle({ name: "notes", origin: "written" })).toBe("notes")
  })

  test("the Shipped plate lists the natives with their origin chip and Open, above the Yours plate", async () => {
    const { view, calls } = mount("stations", { stations })
    await loaded(view)
    const rows = [...view.container.querySelectorAll<HTMLElement>("[data-station-row]")]
    expect(rows.map((row) => row.dataset.stationRow)).toEqual(["workers", "pr-babysitters"])
    expect(calls.listed).toBe(1)
    expect(within(rows[0]!).getByText("shipped")).toBeDefined()
    expect(view.queryByRole("switch")).toBeNull()
    fireEvent.click(within(rows[0]!).getByRole("button", { name: "Open Workers" }))
    expect(calls.opened).toEqual(["workers"])
    const shipped = view.container.querySelector("[data-shipped-stations]") as HTMLElement
    expect(shipped.textContent).toContain("Tend ships Workers today")
    expect(shipped.textContent).toContain("Pull requests and Tunnels are planned")
    expect(shipped.textContent).toContain("Tend renders the workflow you write; it does not prescribe one.")
    expect(shipped.textContent).toContain("Returning to managed source is proposed")
    expect(shipped.textContent).toContain("A station is your view and actions over sessions.")
    expect(shipped.textContent).toContain("there is no switch yet")
    expect(shipped.textContent).toContain("Customize copies Workers under its name")
    const plates = [...view.container.querySelectorAll("[data-shipped-stations], [data-discovered-stations]")]
    expect(plates.map((plate) => plate.getAttribute("aria-label"))).toEqual(["Shipped stations", "Discovered stations"])
  })

  test("at phone width a Shipped row folds its chip, standing word and presses onto a second line under the title; a pane keeps the one line", async () => {
    setScreenWidth(390)
    const handheld = mount("stations", { stations, phone: true })
    await loaded(handheld.view)
    const row = handheld.view.container.querySelector("[data-station-row='workers'] > div") as HTMLElement
    const folded = row.querySelector("[data-station-facts]") as HTMLElement
    expect(folded).not.toBeNull()
    expect(folded.parentElement).toBe(row)
    expect(within(folded).getByText("shipped")).toBeDefined()
    expect(within(folded).getByText("active")).toBeDefined()
    expect(within(folded).getByRole("button", { name: "Open Workers" })).toBeDefined()
    handheld.view.unmount()

    const pane = mount("stations", { stations })
    await loaded(pane.view)
    expect(pane.view.container.querySelector("[data-station-facts]")).toBeNull()
  })

  test("Yours keeps the rows it had: a written copy draws no chip of its own", async () => {
    const { view } = mount("stations", { stations })
    await loaded(view)
    expect(view.queryByText("Planner copy")).toBeNull()
    const yours = view.container.querySelector("[data-discovered-stations]") as HTMLElement
    expect(within(yours).getByText("Yours")).toBeDefined()
    expect(within(yours).queryByText("shipped")).toBeNull()
  })

  test("Customize copies a shipped station and the row moves to Yours", async () => {
    let origin: TendStation["origin"] = "native"
    const { view, calls } = mount("stations", {
      boardStations: [boardStation("alpha", "Alpha")],
      stations: () => Promise.resolve([{ name: "alpha", origin, stationId: "alpha", title: "Alpha" }]),
      customizeStation: () => {
        origin = "written"
        return Promise.resolve()
      },
    })
    await loaded(view)
    const shipped = view.container.querySelector("[data-shipped-stations]") as HTMLElement
    const yours = view.container.querySelector("[data-discovered-stations]") as HTMLElement
    expect(within(shipped).getByRole("button", { name: "Customize Alpha" })).toBeDefined()
    fireEvent.click(within(shipped).getByRole("button", { name: "Customize Alpha" }))
    await waitFor(() => expect(view.container.querySelector("[data-station-row='alpha']")).toBeNull())
    expect(calls.customized).toEqual(["alpha"])
    expect(within(yours).getByRole("button", { name: "Open Alpha" })).toBeDefined()
  })

  test("a shipped station's refusal is the daemon's sentence", async () => {
    const { view } = mount("stations", {
      stations: [{ name: "alpha", origin: "native", stationId: "alpha", title: "Alpha" }],
      customizeStation: () => Promise.reject(new Error('The station "alpha" already has a copy in the stations directory.')),
    })
    await loaded(view)
    const shipped = view.container.querySelector("[data-shipped-stations]") as HTMLElement
    fireEvent.click(within(shipped).getByRole("button", { name: "Customize Alpha" }))
    const banner = await within(shipped).findByRole("alert")
    expect(banner.textContent).toContain('The station "alpha" already has a copy in the stations directory.')
    expect(within(banner).queryByRole("button", { name: "Open Machines" })).toBeNull()
  })
})

describe("Configure (S3)", () => {
  const HANDSET: TendStation = {
    name: "alpha",
    origin: "native",
    stationId: "alpha",
    title: "Alpha",
    settings: {
      schema: {
        machine: { kind: "machine", title: "Where workers run" },
        login: { kind: "text", title: "GitHub login" },
        repositories: { kind: "list", title: "Repositories" },
      },
      values: { machine: "dev-brian", login: "example", repositories: ["example-org/monorepo"] },
      file: "/Users/sample/.config/tend/stations/alpha/settings.json",
    },
  }

  const stationLoaded = (view: ReturnType<typeof mount>["view"]) =>
    waitFor(() => expect(view.container.querySelector("[data-station-row='alpha']")).not.toBeNull())

  const openSheet = async (view: ReturnType<typeof mount>["view"]) => {
    const shipped = view.container.querySelector("[data-shipped-stations]") as HTMLElement
    fireEvent.click(within(shipped).getByRole("button", { name: "Configure Alpha" }))
    return within(shipped).getByRole("dialog", { name: "Configure Alpha" }) as HTMLElement
  }

  test("a station that declares settings draws Configure; the sheet stands under its row with one field per key, the file named, and the current values", async () => {
    const { view } = mount("stations", { stations: [HANDSET] })
    await stationLoaded(view)
    const sheet = await openSheet(view)
    /* The file is named for the hand-editor and the agent. */
    expect(within(sheet).getByText("/Users/sample/.config/tend/stations/alpha/settings.json")).toBeDefined()
    expect((within(sheet).getByLabelText("GitHub login") as HTMLInputElement).value).toBe("example")
    /* A list stands as its lines. */
    expect((within(sheet).getByLabelText("Repositories") as HTMLTextAreaElement).value).toBe("example-org/monorepo")
    /* The machine choice stands on the value; its menu is local + the pins' machines. */
    const choice = within(sheet).getByRole("button", { name: "dev-brian" })
    expect(choice).toBeDefined()
    fireEvent.click(choice)
    expect(within(sheet).getByRole("menuitem", { name: "local" })).toBeDefined()
    expect(within(sheet).getByRole("menuitem", { name: "brian@devbox" })).toBeDefined()
  })

  test("DAY-09: a station with settings of its own in its view offers them under its Configure sheet, opened on its page; one without offers nothing", async () => {
    const { view, calls } = mount("stations", { stations: [HANDSET], ownSettings: ["alpha"] })
    await stationLoaded(view)
    const sheet = await openSheet(view)
    const more = within(sheet.parentElement as HTMLElement).getByRole("button", { name: "More settings in Alpha" })
    expect([more.textContent, more.querySelector("svg") !== null]).toEqual(["More in Alpha", true])
    fireEvent.click(more)
    expect(calls.ownSettings).toEqual(["alpha"])
    cleanup()
    const bare = mount("stations", { stations: [HANDSET] })
    await stationLoaded(bare.view)
    await openSheet(bare.view)
    expect(bare.view.queryByRole("button", { name: "More settings in Alpha" })).toBeNull()
  })

  test("Save sends configureStation the text as typed, the trimmed list lines and the chosen machine, then closes the sheet", async () => {
    const { view, calls } = mount("stations", { stations: [HANDSET], configureStation: async () => {} })
    await stationLoaded(view)
    const sheet = await openSheet(view)
    fireEvent.input(within(sheet).getByLabelText("GitHub login"), { target: { value: "me" } })
    fireEvent.input(within(sheet).getByLabelText("Repositories"), { target: { value: "a\n\nb\n" } })
    fireEvent.click(within(sheet).getByRole("button", { name: "dev-brian" }))
    fireEvent.click(within(sheet).getByRole("menuitem", { name: "local" }))
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }))
    await waitFor(() =>
      expect(calls.configured).toEqual([{ name: "alpha", values: { machine: "local", login: "me", repositories: ["a", "b"] } }]),
    )
    await waitFor(() => expect(view.container.querySelector("[role='dialog'][aria-label='Configure Alpha']")).toBeNull())
    expect(view.getByText("Saved. Reload Alpha to apply.")).toBeDefined()
  })

  test("the daemon's refusal prints under the fields, verbatim, and the sheet stays open", async () => {
    const refusal = 'The setting "login" of "alpha" must be a string.'
    const { view } = mount("stations", { stations: [HANDSET], configureStation: () => Promise.reject(new Error(refusal)) })
    await stationLoaded(view)
    const sheet = await openSheet(view)
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }))
    expect(await within(sheet).findByText(refusal)).toBeDefined()
    expect(view.container.querySelector("[role='dialog'][aria-label='Configure Alpha']")).not.toBeNull()
  })

  test("a station the daemon refused by its settings stands needs setup with the daemon's sentence under the row", async () => {
    const sentence =
      'The setting "login" of "alpha" is not set — enter it in Settings › Stations or in alpha/settings.json.'
    /* The daemon's own shape for a directory that never once evaluated:
       the row is titled after the directory and its id is `dir:<name>`,
       never an identity a session can attach to — and a station refused by
       its settings is exactly that row. */
    const { view } = mount("stations", {
      boardStations: [boardStation("dir:alpha", "alpha", { frame: { kind: "reload-failing", detail: sentence } })],
      stations: [{ name: "alpha", origin: "written", title: "Alpha", needsSetup: sentence }],
    })
    await waitFor(() =>
      expect((view.container.querySelector("[data-board-row='dir:alpha']") as HTMLElement).dataset.boardStanding).toBe("needs setup"),
    )
    const row = view.container.querySelector("[data-board-row='dir:alpha']") as HTMLElement
    expect(within(row).getByRole("alert").textContent).toContain(sentence)
  })

  test("a needs-setup row's Fix press spawns the daemon's repair conversation and opens it", async () => {
    const sentence =
      'The setting "login" of "alpha" is not set — enter it in Settings › Stations or in alpha/settings.json.'
    const opened: string[] = []
    const { view, calls } = mount("stations", {
      boardStations: [boardStation("dir:alpha", "alpha", { frame: { kind: "reload-failing", detail: sentence } })],
      stations: [{ name: "alpha", origin: "written", title: "Alpha", needsSetup: sentence }],
      repairStation: async () => ({ sessionId: "w-fix-alpha" }),
      onOpenSession: (sessionId, stationId) => opened.push(`${stationId}/${sessionId}`),
    })
    const fix = await view.findByRole("button", { name: "Fix with an agent" })
    fireEvent.click(fix)
    await waitFor(() => expect(calls.repaired).toEqual(["alpha"]))
    /* The row's station rides with the session: a repair just spawned is
       not on the board yet, and the shell names its tab from it. */
    await waitFor(() => expect(opened).toEqual(["dir:alpha/w-fix-alpha"]))
  })

  test("a directory that never evaluated offers Fix for its syntax failure, even without settings", async () => {
    const sentence = 'The station could not be built: Expected "}" but found ")"'
    const opened: string[] = []
    const { view, calls } = mount("stations", {
      boardStations: [boardStation("dir:beta", "beta", { frame: { kind: "reload-failing", detail: sentence } })],
      stations: [{ name: "beta", origin: "written", stationId: "dir:beta", title: "beta" }],
      repairStation: async () => ({ sessionId: "w-fix-beta" }),
      onOpenSession: (sessionId, stationId) => opened.push(`${stationId}/${sessionId}`),
    })
    await waitFor(() => expect(view.container.querySelector("[data-board-row='dir:beta'] [role=alert]")).not.toBeNull())
    const row = view.container.querySelector("[data-board-row='dir:beta']") as HTMLElement
    expect(within(row).getByRole("alert").textContent).toContain(sentence)
    fireEvent.click(within(row).getByRole("button", { name: "Fix with an agent" }))
    await waitFor(() => expect(calls.repaired).toEqual(["beta"]))
    await waitFor(() => expect(opened).toEqual(["dir:beta/w-fix-beta"]))
  })

  test("a shipped station that never evaluated shows its syntax refusal and opens the new repair under its dir record", async () => {
    const sentence = 'The station could not be built: Expected "}" but found ")"'
    const opened: string[] = []
    const { view, calls } = mount("stations", {
      boardStations: [boardStation("dir:beta", "beta", { frame: { kind: "reload-failing", detail: sentence } })],
      stations: [{ name: "beta", origin: "native", title: "Beta" }],
      repairStation: async () => ({ sessionId: "w-fix-beta" }),
      onOpenSession: (sessionId, stationId) => opened.push(`${stationId}/${sessionId}`),
    })
    const row = await waitFor(() => {
      const found = view.container.querySelector("[data-station-row='beta']")
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(within(row).getByRole("alert").textContent).toContain(sentence)
    fireEvent.click(within(row).getByRole("button", { name: "Fix with an agent" }))
    await waitFor(() => expect(calls.repaired).toEqual(["beta"]))
    await waitFor(() => expect(opened).toEqual(["dir:beta/w-fix-beta"]))
  })
})

test("Settings › Credentials lists every host's declared credentials, on the pane and a section deep on the phone", async () => {
  const client = createFakeTendClient(
    { status: "ready", settings: { appearance: "light", stationsDirectory: "/Users/sample/.config/tend/stations" }, snapshot: { revision: 1, stations: [] } },
    {
      listCredentials: async () => ({
        hosts: [{ machine: "local", local: true, credentials: [{ name: "JEV_KEY", entered: false, stations: [{ id: "jev", writable: false }] }] }],
        unreachable: [],
      }),
    },
  )
  const page = (phone: boolean) => (
    <SettingsPage
      client={client}
      ownSettingsOf={() => null}
      settings={client.getState().settings}
      boardStations={[]}
      stations={[]}
      stationsDirectory="/Users/sample/.config/tend/stations"
      pins={[]}
      reloading={new Set()}
      releasing={new Set()}
      onReload={() => {}}
      onRelease={() => {}}
      onOpenStation={() => {}}
      onRefreshStations={() => {}}
      {...(phone ? { phone: true } : {})}
    />
  )
  const pane = render(page(false))
  fireEvent.click(pane.getByRole("button", { name: "Credentials" }))
  expect(await pane.findByText("JEV_KEY")).toBeDefined()
  pane.unmount()

  const handset = render(page(true))
  fireEvent.click(handset.getByRole("button", { name: /^Credentials/ }))
  expect(await handset.findByText("JEV_KEY")).toBeDefined()
  expect(handset.getByRole("button", { name: "Enter JEV_KEY" })).toBeDefined()
})

test("Settings › Agents renders the daemon's agent policy view, on the pane and a section deep on the phone", async () => {
  const client = createFakeTendClient(
    { status: "ready", settings: { appearance: "light", stationsDirectory: "/Users/sample/.config/tend/stations" }, snapshot: { revision: 1, stations: [] } },
    {
      agents: {
        policy: async () => ({
          hosts: [{ machine: "local", local: true, fallback: null, handoff: "compact-on-target", accounts: [], stations: [{
            stationId: "workers", title: "Workers", declared: "pi", effective: { program: "pi" },
            programs: [{ id: "pi", label: "Pi", state: "installed", available: true, catalog: null }],
          }] }],
          unreachable: [],
        }),
        configure: async () => ({ hosts: [], unreachable: [] }),
        listAccounts: async () => ({ hosts: [], unreachable: [] }),
        addAccount: async () => ({ program: "codex", name: "spare", state: "signed-out" }),
        removeAccount: async () => {},
        beginSignIn: async () => ({ key: "k", url: "https://example.com" }),
        completeSignIn: async () => ({ state: "signed-in" }),
        signInStatus: async () => ({ state: "pending" }),
      },
    },
  )
  const page = (phone: boolean) => (
    <SettingsPage
      client={client}
      ownSettingsOf={() => null}
      settings={client.getState().settings}
      boardStations={[]}
      stations={[]}
      stationsDirectory="/Users/sample/.config/tend/stations"
      pins={[]}
      reloading={new Set()}
      releasing={new Set()}
      onReload={() => {}}
      onRelease={() => {}}
      onOpenStation={() => {}}
      onRefreshStations={() => {}}
      {...(phone ? { phone: true } : {})}
    />
  )
  const pane = render(page(false))
  fireEvent.click(pane.getByRole("button", { name: "Agents" }))
  expect(await pane.findByText("Workers")).toBeDefined()
  expect(pane.getByText("compact-on-target")).toBeDefined()
  pane.unmount()

  const handset = render(page(true))
  fireEvent.click(handset.getByRole("button", { name: /^Agents/ }))
  expect(await handset.findByText("Workers")).toBeDefined()
})

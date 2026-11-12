import { DAY, MINUTE } from "../../../protocol/src/test-clock"
import { NO_PALETTE_HISTORY, paletteHistoryOf, type PaletteRunRecord } from "../../../protocol/src/palette-history"
import { sidebarClock, SIDEBAR_NOW } from "./sidebar-model.test-support"
import { presentFixtureStation } from "../../../../tooling/visual/src/presentation-fixtures"
import { describe, expect, test } from "bun:test"

import type { TendBoardStation, TendBoardSession } from "../../../protocol/src/client"
import { addVerbOf, authoredSub, BUILDER_STATION_ID, builderStationIdOn, DOCS_HREF, homeLayoutSub, paletteSections, type PaletteWorld } from "./palette-index"

const session = (id: string, displayName: string): TendBoardSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
})

const station = (
  id: string,
  title: string,
  sessions: readonly TendBoardSession[] = [],
  extra: Partial<TendBoardStation> = {},
): TendBoardStation => presentFixtureStation({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  view: null,
  sessions,
  frame: null,
  ...extra,
})

const world = (extra: Partial<PaletteWorld> = {}): PaletteWorld => ({
  stations: [
    station("workers", "Workers", [session("w1", "Extract Sprint Grooming Action Items"), session("w2", "Assess Deadline")]),
    station("fixers", "Pull requests", [], {
      draw: { yourCall: [{ pr: 3075, title: "workspace document registry" }], reviewing: [], fixing: [], yours: [] },
    }),
    station("planner", "Planner", [], {
      draw: { tickets: [{ identifier: "THE-4816", title: "Notification architecture", url: "", project: null }] },
    }),
    station("shells", "Shells"),
  ],
  panes: [
    { path: [0], label: "Workers" },
    { path: [1], label: "Extract Sprint Grooming…" },
  ],
  focused: 0,
  reloadFailing: 0,
  session: null,
  tab: null,
  tabClose: null,
  homeSaved: false,
  now: SIDEBAR_NOW,
  history: NO_PALETTE_HISTORY,
  archived: [],
  ...extra,
})

describe("a session row (M6, ledger 248 / 254)", () => {
  test("uses the verified session subtitle as fallback metadata", () => {
    const named = { ...session("w9", "Literal name"), subtitle: "Ticket title" }
    const row = paletteSections("literal", { ...world(), stations: [station("workers", "Workers", [named])] })[0]?.rows[0]
    expect(row?.sub).toBe("Ticket title · settled")
  })

  test("keeps an authored search subtitle ahead of its verified session target", () => {
    const named = { ...session("w9", "Literal name"), subtitle: "Wire subtitle" }
    const workers = station("custom", "Workers", [named], { presentation: { search: [{ label: "Workers", rows: [{ id: "w9", title: "Literal name", subtitle: "Authored subtitle", target: { session: "w9" } }] }] } })
    const row = paletteSections("literal", { ...world(), stations: [workers] }).find((section) => section.label === "Workers")?.rows[0]
    expect(row?.sub).toBe("Authored subtitle")
  })
  test("prints a legacy-pattern name literally; its sub is station · word · age", () => {
    const clock = sidebarClock()
    const named = { ...session("w9", "worker:87bf1234 · Run the shell command"), createdAt: new Date(clock.at(-41 * MINUTE)).toISOString() }
    const sections = paletteSections("shell command", { ...world(), stations: [station("workers", "Workers", [named])], now: clock.now() })
    const row = sections.find((section) => section.label === "Sessions")?.rows[0]
    expect(row?.label).toBe("worker:87bf1234 · Run the shell command")
    expect(row?.sub).toBe("Workers · settled · 41m")
  })

  test("a session without its clock prints station · word", () => {
    const row = paletteSections("Assess", world()).find((section) => section.label === "Sessions")?.rows[0]
    expect(row?.sub).toBe("Workers · settled")
  })
})

const labels = (sections: ReturnType<typeof paletteSections>) =>
  Object.fromEntries(sections.map((section) => [section.label, section.rows.map((row) => row.label)]))

describe("⌘K's index", () => {
  test("a typed verb shows Actions alone; a pane is named by its active tab", () => {
    const sections = paletteSections("split", world())
    expect(sections.map((section) => section.label)).toEqual(["Actions"])
    expect(sections[0]?.rows.map((row) => row.label)).toEqual(["Split right", "Split down", "Move to pane 2 →"])
    const move = paletteSections("move", world())[0]?.rows[0]
    expect(move?.label).toBe("Move to pane 2 →")
    expect(move?.sub).toBe("Extract Sprint Grooming…")
    expect(move?.run).toEqual({ kind: "move-to-pane", path: [1] })
  })

  test("a session answers to its callsign and its id, whether the station draws its rows or not", () => {
    expect(labels(paletteSections("called-w2", world()))).toEqual({ Sessions: ["Assess Deadline"] })
    expect(labels(paletteSections("w2", world()))).toEqual({ Sessions: ["Assess Deadline"] })
    const drawn = { ...station("workers", "Workers", [session("b2", "Building")]), presentation: { navigation: { label: "Workers", rows: [{ id: "row-b2", title: "Building", target: { session: "b2" } }] } } }
    expect(labels(paletteSections("called-b2", { ...world(), stations: [drawn] }))).toEqual({ Workers: ["Building"] })
  })

  test("sessions, PRs, plans and stations each answer in their own section", () => {
    expect(labels(paletteSections("assess", world()))).toEqual({ Sessions: ["Assess Deadline"] })
    expect(labels(paletteSections("3075", world()))).toEqual({ "Needs you": ["#3075 workspace document registry"] })
    expect(labels(paletteSections("notification", world()))).toEqual({ Plans: ["THE-4816 Notification architecture"] })
    expect(paletteSections("workers", world()).map((section) => section.label)).toEqual(["Stations", "Actions", "Sessions"])
    expect(paletteSections("3075", world())[0]?.rows[0]?.run).toEqual({ kind: "open", tab: "d:fixers/3075" })
    expect(paletteSections("assess", world())[0]?.rows[0]?.run).toEqual({ kind: "open", tab: "d:workers/session:w2" })
  })

  test("a typed word ranks the sections by their best row (CK-01): the station whose title is the word comes first, then the verb that names it, ties in the authored order", () => {
    const prs = station("fixers", "Pull requests", [], {
      draw: { yourCall: [{ pr: 3075, title: "workspace document registry" }], reviewing: [], fixing: [], yours: [] },
      actions: [{ name: "refresh", title: "Refresh pull requests", takesInput: false }],
    })
    const here = world({ stations: [world().stations[0]!, prs, ...world().stations.slice(2)] })
    expect(paletteSections("workers", here).map((section) => section.label)).toEqual(["Stations", "Actions", "Sessions"])
    const pulls = paletteSections("pull requests", here)
    expect(pulls.map((section) => section.label)).toEqual(["Needs you", "Stations", "Actions"])
    expect(pulls[1]?.rows[0]?.label).toBe("Pull requests")
    expect(pulls[2]?.rows[0]?.label).toBe("Refresh pull requests")
    expect(paletteSections("pull req", here).map((section) => section.label)).toEqual(["Needs you", "Stations", "Actions"])
    expect(paletteSections("", here).map((section) => section.label).slice(0, 2)).toEqual(["Needs you", "Actions"])
    expect(paletteSections("assess", here).map((section) => section.label)).toEqual(["Sessions"])
  })

  test("nothing matching is no section at all", () => {
    expect(paletteSections("zzz", world())).toEqual([])
  })

  test("the verbs h2 lists are there: New worker…, Add a station…, Reload stations, Restore from archive, Settings", () => {
    const actions = paletteSections("", world({ reloadFailing: 2 })).find((section) => section.label === "Actions")?.rows.map((row) => row.label)
    expect(actions).toEqual(
      expect.arrayContaining(["New worker…", "Open shell…", "New plan…", "Add a station…", "Reload stations", "Restore from archive", "Settings"]),
    )
    expect(actions).toHaveLength(12)
    expect(paletteSections("documentation", world({ reloadFailing: 2 }))[0]?.rows.map((row) => row.label)).toEqual(["Documentation"])
    const [reload] = paletteSections("reload", world({ reloadFailing: 0 }))[0]!.rows
    expect(reload).toMatchObject({ label: "Reload stations", kbd: "⌘⇧R", disabled: true, sub: "Every station runs its latest build" })
    expect(addVerbOf({ id: "toolwrights", title: "Toolwrights" })).toBe("New session…")
  })

  test("rows that reach outside the panes say where they go (TDA-04): Add a station… names Settings › Stations, Documentation opens the docs", () => {
    const [add] = paletteSections("add a station", world())[0]!.rows
    expect(add).toMatchObject({ label: "Add a station…", sub: "Settings › Stations", run: { kind: "add-station" } })
    expect(paletteSections("create", world())[0]?.rows.map((row) => row.label)).toContain("Add a station…")
    expect(paletteSections("builder", world())[0]?.rows.map((row) => row.label)).toContain("Add a station…")
    const [docs] = paletteSections("docs", world())[0]!.rows
    expect(docs).toMatchObject({ label: "Documentation", run: { kind: "docs" } })
    expect(DOCS_HREF.startsWith("https://")).toBe(true)
  })

  test("once the shipped Station builder is discovered, Add a station… says it opens the builder (CB-01) — the same row, the same run", () => {
    const builder = station(BUILDER_STATION_ID, "Station builder", [], {
      actions: [{ name: "start", title: "Start builder…", primary: true, takesInput: true }],
    })
    const [add] = paletteSections("add a station", world({ stations: [...world().stations, builder] }))[0]!.rows
    expect(add).toMatchObject({ label: "Add a station…", sub: "the Station builder", run: { kind: "add-station" } })
    expect(BUILDER_STATION_ID).toBe("station-builder")
  })

  test("a builder copied before the station rename still stands under its old id, and is the one the row opens", () => {
    const copied = station("context-builder", "Context builder")
    expect(builderStationIdOn([copied])).toBe("context-builder")
    expect(builderStationIdOn([copied, station(BUILDER_STATION_ID, "Station builder")])).toBe(BUILDER_STATION_ID)
    expect(builderStationIdOn([])).toBeUndefined()
    const [add] = paletteSections("add a station", world({ stations: [...world().stations, copied] }))[0]!.rows
    expect(add).toMatchObject({ sub: "the Station builder" })
  })

  test("Home layout says what it restores (ledger 25 c / 51 b): the saved panes, or one empty pane when none is saved", () => {
    const row = (homeSaved: boolean) => paletteSections("home layout", world({ homeSaved }))[0]!.rows[0]
    expect(row(true)).toMatchObject({ label: "Home layout", sub: "the saved panes", run: { kind: "home-layout" } })
    expect(row(false)?.sub).toBe("nothing saved yet · one empty pane")
    expect(row(false)?.disabled).toBeUndefined()
    expect(paletteSections("home layout", world())[0]!.rows[0]?.sub).toBe(homeLayoutSub(false))
  })

  test("a station row counts its sessions in the right number", () => {
    const rows = paletteSections("", world({ stations: [station("workers", "Workers", [session("w1", "One")]), station("shells", "Shells")] })).find((section) => section.label === "Stations")!.rows
    expect(rows.map((row) => row.sub)).toEqual(["1 session", "0 sessions"])
  })

  test("a station row says the station's own needs-you number beside its sessions, the one its sidebar badge says", () => {
    const stations = [
      station("day", "Day", [session("d1", "Assistant")], { presentation: { count: 3 } }),
      station("backlog", "Backlog", [], { presentation: { count: 1 } }),
      station("fixers", "PRs", [], { presentation: { count: 0 } }),
    ]
    const rows = paletteSections("", world({ stations })).find((section) => section.label === "Stations")!.rows
    expect(rows.map((row) => row.sub)).toEqual(["1 session · 3 need you", "0 sessions · 1 needs you", "0 sessions"])
  })

  test("a station a session owns is listed as `<owner> › <title>`, never as a station of its own; its owner gone from the snapshot, it is not listed (session-owned stations)", () => {
    const owned = (id: string, title: string, owner: string): TendBoardStation =>
      ({ ...station(id, title, [session("c-1", "reviewer")]), ownerSessionId: owner })
    const stations = [station("workers", "Workers", [session("w-extract", "Extract")]), owned("review", "Review", "w-extract"), owned("stray", "Stray", "w-gone")]
    const rows = paletteSections("", world({ stations })).find((section) => section.label === "Stations")!.rows
    expect(rows.map((row) => [row.label, row.sub, row.run])).toEqual([
      ["Workers", "1 session", { kind: "open", tab: "workers" }],
      ["Extract › Review", "1 session", { kind: "open", tab: "review" }],
    ])
    const typed = paletteSections("Extract", world({ stations })).find((section) => section.label === "Stations")!.rows
    expect(typed.map((row) => row.label)).toEqual(["Extract › Review"])
    const sessions = paletteSections("", world({ stations })).find((section) => section.label === "Sessions")!.rows
    expect(sessions.map((row) => row.sub)).toEqual(["Workers · settled", "Extract › Review · settled", "Stray · settled"])
  })

  test("Pull requests has no new-session verb", () => {
    const news = paletteSections("", world()).find((section) => section.label === "Actions")?.rows.filter((row) => row.run.kind === "new-session")
    expect(news?.map((row) => row.sub)).toEqual(["Workers", "Planner", "Shells"])
  })
})

describe("station actions off the declaration (ledger 177)", () => {
  test("the primary is the +; a bare verb runs; one that needs a form opens the page", () => {
    const sections = paletteSections("", world({
      stations: [
        station("workers", "Workers", [], {
          icon: "users",
          actions: [
            { name: "delegate", title: "New worker…", primary: true, takesInput: true },
            { name: "stop-inside", title: "Stop everything inside", takesInput: true },
          ],
        }),
        station("fixers", "Pull requests", [], {
          draw: { yourCall: [], reviewing: [], fixing: [], yours: [] },
          actions: [{ name: "refresh", title: "Refresh pull requests", takesInput: false }],
        }),
      ],
    }))
    const actions = sections.find((section) => section.label === "Actions")!.rows
    const byLabel = Object.fromEntries(actions.map((row) => [row.label, row]))
    expect(byLabel["New worker…"]?.run).toEqual({ kind: "new-session", stationId: "workers" })
    expect(byLabel["New worker…"]?.icon).toBe("users")
    expect(byLabel["Stop everything inside"]?.run).toEqual({ kind: "action", stationId: "workers", action: "stop-inside", bare: false })
    expect(byLabel["Refresh pull requests"]?.run).toEqual({ kind: "action", stationId: "fixers", action: "refresh", bare: true })
    expect(addVerbOf({ id: "workers", title: "Workers", actions: [{ name: "delegate", title: "New worker…", primary: true, takesInput: true }] })).toBe("New worker…")
  })
})

describe("an authored row's sub (CK-03)", () => {
  const catalog = (rows: readonly Record<string, unknown>[]) => station("reviews", "Reviews", [], {
    presentation: { search: [{ label: "Pull requests", rows: rows as never }] },
  })
  test("subtitle · word · age, the word its own or its state's, and nothing missing prints as a stray dot", () => {
    const rows = paletteSections("#34", world({ stations: [catalog([
      { id: "pr:3467", title: "#3467 test(dashboard,gru)", subtitle: "@brianjmeier", word: "needs volunteers", state: "resting", age: "3h", target: { desk: "3467" } },
      { id: "pr:3468", title: "#3468 the second", subtitle: "@alan", state: "needs", target: { desk: "3468" } },
      { id: "pr:3469", title: "#3469 the third", target: { desk: "3469" } },
      { id: "pr:3470", title: "#3470 the fourth", word: "working", age: "", target: { desk: "3470" } },
    ])] })).flatMap((section) => section.rows)
    expect(rows.map((row) => row.sub)).toEqual([
      "@alan · needs you",
      "@brianjmeier · needs volunteers · 3h",
      "Reviews",
      "Reviews · working",
    ])
    expect(rows.map((row) => row.state)).toEqual(["needs", "resting", undefined, undefined])
    expect(authoredSub({ subtitle: "Workers", word: "done", age: "2d", state: "returned" }, "ctx")).toBe("Workers · done · 2d")
  })
})

describe("Verbs (CK-04)", () => {
  const focused = { id: "w2", menu: { resting: false, conversation: false, hasSheet: false, detached: false, downloads: 0 } }
  test("'arch' with a focused worker: Archive first, naming the worker, running the session verb the menu runs", () => {
    const sections = paletteSections("arch", world({ session: focused }))
    expect(sections[0]?.label).toBe("Verbs")
    const [archive] = sections[0]!.rows
    expect(archive).toMatchObject({ label: "Archive", sub: "Assess Deadline", kbd: "⌘E", state: "settled", run: { kind: "session-verb", sessionId: "w2", verb: "archive" } })
    expect(sections[1]?.label).toBe("Actions")
    expect(sections[1]?.rows.map((row) => row.label)).toEqual(["Restore from archive"])
  })

  test("the session's menu is there but Move to… (a submenu) and the rules between its groups (R9); a resting session offers Revive", () => {
    const verbs = (menu: typeof focused.menu) => paletteSections(">", world({ session: { id: "w2", menu } }))
      .find((section) => section.label === "Verbs")!.rows.filter((row) => row.run.kind === "session-verb").map((row) => row.label)
    expect(verbs(focused.menu)).toEqual(["Rename", "Copy session id", "Open beside", "Open below", "Open board", "Archive"])
    expect(verbs({ ...focused.menu, resting: true })).toEqual(["Rename", "Copy session id", "Open beside", "Open below", "Open board", "Archive", "Revive"])
    expect(verbs({ ...focused.menu, conversation: true })).toEqual(["Rename", "Copy session id", "Open beside", "Open below", "Open board", "Start over", "Archive"])
    expect(paletteSections("move to", world({ session: focused }))[0]?.rows.map((row) => row.label)).toEqual(["Move to pane 2 →"])
  })

  test("a session's name matches the session, never its verbs", () => {
    expect(paletteSections("assess", world({ session: focused })).map((section) => section.label)).toEqual(["Sessions"])
  })

  test("'close': the focused tab's close block as its menu lists it — Close tab (⌘W) · Close others · Close to the right · Close all — each row running the item of its name", () => {
    const one = paletteSections("close", world({ tabClose: { held: false, alone: true, last: true } }))[0]!
    expect(one.label).toBe("Verbs")
    expect(one.rows.map((row) => [row.label, row.sub, row.disabled ?? false])).toEqual([
      ["Close tab", "Workers", false],
      ["Close others", "Workers", true],
      ["Close to the right", "Workers", true],
      ["Close all", "Every tab in this pane", true],
    ])
    expect(one.rows[0]).toMatchObject({ kbd: "⌘W", run: { kind: "tab-verb", verb: "close-tab" } })
    expect(one.rows[3]?.run).toEqual({ kind: "tab-verb", verb: "close-all" })
    expect(paletteSections("close", world())).toEqual([])
  })

  test("the authored row the focused pane holds offers its own presses: 'Stop fixing' over the PR, dispatching the row's input", () => {
    const prs = station("reviews", "Reviews", [], {
      presentation: { search: [{ label: "Pull requests", rows: [
        { id: "pr:3467", title: "#3467 test(dashboard,gru)", subtitle: "@brianjmeier", word: "✓ green", state: "resting", target: { desk: "3467" },
          verbs: [{ id: "stop-fixing", label: "Stop fixing", action: "stop-fixing", input: { pr: 3467 } }, { id: "merge", label: "Auto merge", action: "merge", input: { pr: 3467 } }] },
        { id: "pr:3468", title: "#3468 other", target: { desk: "3468" }, verbs: [{ id: "review", label: "Review", action: "review", input: { pr: 3468 } }] },
      ] }] },
    })
    const here = world({ stations: [world().stations[0]!, prs], tab: "d:reviews/3467" })
    const [stop] = paletteSections("stop", here)[0]!.rows
    expect(stop).toMatchObject({ label: "Stop fixing", sub: "#3467 test(dashboard,gru)", state: "resting", run: { kind: "action", stationId: "reviews", action: "stop-fixing", bare: true, input: { pr: 3467 } } })
    expect(paletteSections("review", here).find((section) => section.label === "Verbs")).toBeUndefined()
    expect(paletteSections("stop", world({ stations: [world().stations[0]!, prs], tab: "reviews" }))).toEqual([])
  })

  test("at rest, nothing typed, the board's index stands: no Verbs section", () => {
    expect(paletteSections("", world({ session: focused })).map((section) => section.label)).not.toContain("Verbs")
  })
})

describe("Needs you (L1)", () => {
  const needs = (id: string, displayName: string): TendBoardSession => ({
    ...session(id, displayName),
    conversation: { program: "pi", status: "waiting", revision: 1, epoch: 1, pendingRequests: 1, asks: { waiting: 0, open: 0 } },
  })
  const backlog = station("backlog", "Backlog", [], { presentation: { navigation: { label: "Backlog", rows: [
    { id: "TEN-12", title: "TEN-12 · Deadline notifications", state: "needs", target: { desk: "TEN-12" } },
    { id: "TEN-13", title: "TEN-13 · Quiet one", state: "working", target: { desk: "TEN-13" } },
  ] } } })
  const workers: TendBoardStation = { ...station("workers", "Workers", [needs("b1", "Asked builder"), session("b2", "Building")]), presentation: { navigation: { label: "Workers", rows: [
    { id: "b1", title: "Asked builder", subtitle: "Asked by spec", state: "working", target: { session: "b1" } },
    { id: "b2", title: "Building", state: "working", target: { session: "b2" } },
  ] } } }
  const plain = station("plain", "Plain", [needs("p1", "Plain ask"), session("p2", "Plain work")])

  test("stands first at rest and when typing, gathering the author's needs rows and the core's for stations without rows, each drawn once", () => {
    const rest = paletteSections("", world({ stations: [backlog, workers, plain] }))
    expect(rest[0]?.label).toBe("Needs you")
    expect(rest[0]?.rows.map((row) => row.label)).toEqual(["Plain ask", "TEN-12 · Deadline notifications"])
    expect(labels(rest)["Workers"]).toEqual(["Asked builder", "Building"])
    expect(labels(rest)["Backlog"]).toEqual(["TEN-13 · Quiet one"])
    expect(labels(rest)["Sessions"]).toEqual(["Plain work"])
    expect(rest[0]?.rows.map((row) => row.run)).toEqual([
      { kind: "open", tab: "d:plain/session:p1" },
      { kind: "open", tab: "d:backlog/TEN-12" },
    ])
    const typed = paletteSections("deadline", world({ stations: [backlog, workers, plain] }))
    expect(typed.map((section) => section.label)).toEqual(["Needs you"])
    expect(typed[0]?.rows.map((row) => row.label)).toEqual(["TEN-12 · Deadline notifications"])
  })

  test("is no section at all while nothing needs Brian", () => {
    const quiet = { ...station("workers", "Workers", [session("b2", "Building")]), presentation: { navigation: { label: "Workers", rows: [{ id: "b2", title: "Building", state: "working" as const, target: { session: "b2" } }] } } }
    const sections = paletteSections("", world({ stations: [quiet, station("shells", "Shells")] }))
    expect(sections.map((section) => section.label)).toEqual(["Actions", "Workers", "Stations"])
  })
})

describe("typing a session's exact name (R-548)", () => {
  const worker = (id: string, callsign: string, displayName: string): TendBoardSession => ({ ...session(id, displayName), callsign })
  const workersWorld = (): PaletteWorld => world({
    stations: [station("crew", "Workers", [worker("sess-silver-1", "silver-mole", "Fix the palette"), worker("sess-quiet-2", "quiet-fox", "Ship the PR")], {
      presentation: { search: [{ label: "Workers", rows: [
        { id: "silver", title: "Fix the palette", subtitle: "building the fix", target: { session: "sess-silver-1" } },
        { id: "quiet", title: "Ship the PR", subtitle: "waiting on silver-mole's PR", target: { session: "sess-quiet-2" } },
      ] }] },
    })],
  })
  const workerRows = (query: string): readonly string[] =>
    paletteSections(query, workersWorld()).find((section) => section.label === "Workers")?.rows.map((row) => row.id) ?? []

  test("lists only that session, whatever the case", () => {
    expect(workerRows("silver-mole")).toEqual(["item-crew-silver"])
    expect(workerRows("  Silver-Mole ")).toEqual(["item-crew-silver"])
  })

  test("its session id lists only that session", () => {
    expect(workerRows("sess-quiet-2")).toEqual(["item-crew-quiet"])
  })

  test("a partial name still searches status lines", () => {
    expect(workerRows("silver")).toEqual(["item-crew-silver", "item-crew-quiet"])
  })

  test("a plain session row's callsign narrows the Sessions section too", () => {
    const sessions = paletteSections("silver-mole", world({
      stations: [station("desk", "Desk", [
        { ...worker("s1", "silver-mole", "One"), subtitle: "plain" },
        { ...worker("s2", "quiet-fox", "Two"), subtitle: "after silver-mole" },
      ])],
    })).find((section) => section.label === "Sessions")?.rows.map((row) => row.id)
    expect(sessions).toEqual(["session-s1"])
  })
})

describe("ranking and trimming (R-559)", () => {
  const actionStation = station("ops", "Ops", [session("o1", "Release the train")], {
    actions: [
      { name: "a1", title: "Release notes", takesInput: false },
      { name: "a2", title: "Release check", takesInput: false },
      { name: "a3", title: "Release tag", takesInput: false },
      { name: "a4", title: "Release ship", takesInput: false },
    ],
  })

  test("a query matching a session trims Actions to 3", () => {
    const sections = labels(paletteSections("release", world({ stations: [actionStation] })))
    expect(sections.Sessions).toEqual(["Release the train"])
    expect(sections.Actions).toHaveLength(3)
  })

  test("Actions keep their rows while no session or authored row matches", () => {
    expect(labels(paletteSections("release", world({ stations: [{ ...actionStation, sessions: [] }] }))).Actions).toHaveLength(4)
  })

  test("'>' searches only actions and verbs with the rest of the query", () => {
    const sections = paletteSections(">rel", world({ reloadFailing: 1, stations: [actionStation] }))
    expect(sections.map((section) => section.label)).toEqual(["Actions"])
    expect(sections[0]?.rows.map((row) => row.label)).toContain("Reload stations")
    expect(labels(paletteSections("> assess", world()))).toEqual({})
  })

  test("the label carries its matched letters as parts", () => {
    const row = paletteSections("assess dead", world()).find((section) => section.label === "Sessions")?.rows[0]
    expect(row?.labelParts).toEqual([
      { text: "Assess", matched: true },
      { text: " ", matched: false },
      { text: "Dead", matched: true },
      { text: "line", matched: false },
    ])
  })

  test("a row matched only by its subtitle says so on its sub line", () => {
    const named = { ...session("w9", "Literal name"), subtitle: "Ticket title" }
    const row = paletteSections("ticket", { ...world(), stations: [station("workers", "Workers", [named])] })[0]?.rows[0]
    expect(row?.sub).toBe("Ticket title · settled · matched in subtitle")
  })
})

describe("⌘K remembers what was run (R-560)", () => {
  const runs = (...records: readonly (readonly [row: string, query: string, daysAgo: number])[]): PaletteRunRecord[] =>
    records.map(([row, query, daysAgo], at) => ({ row, query, at: SIDEBAR_NOW - daysAgo * DAY - at }))
  const deploys = (...names: readonly [id: string, name: string][]) =>
    world({ stations: [station("workers", "Workers", names.map(([id, name]) => session(id, name)))] })
  const sessionsOf = (query: string, at: PaletteWorld) =>
    paletteSections(query, at).find((section) => section.label === "Sessions")?.rows.map((row) => row.label)

  test("with nothing typed, Recent follows Needs you, newest first, and skips rows and actions that are gone or one-off", () => {
    const history = paletteHistoryOf(runs(["session-w2", "", 0], ["reload", "", 0], ["session-gone", "", 0], ["session-w1", "", 1], ["session-w2", "", 2]))
    const sections = paletteSections("", world({ history }))
    expect(sections.map((section) => section.label).slice(0, 3)).toEqual(["Needs you", "Recent", "Actions"])
    expect(labels(sections).Recent).toEqual(["Assess Deadline", "Extract Sprint Grooming Action Items"])
    expect(labels(sections).Sessions ?? []).not.toContain("Assess Deadline")
  })

  test("with nothing typed, rows outside Recent keep the order they are listed in, however often one was run", () => {
    const history = paletteHistoryOf(runs(["settings", "", 0], ["settings", "", 0], ["settings", "", 1], ["docs", "", 0]))
    expect(labels(paletteSections("", world({ history }))).Actions).toEqual(labels(paletteSections("", world())).Actions)
  })

  test("with no history there is no Recent section", () => {
    expect(paletteSections("", world()).map((section) => section.label)).not.toContain("Recent")
  })

  test("typing ranks the row run often first within its match class, and a better class still wins", () => {
    const at = deploys(["c", "Deploy beta"], ["a", "Deploy alpha"], ["d", "Deployments"])
    expect(sessionsOf("deploy", at)).toEqual(["Deploy beta", "Deploy alpha", "Deployments"])
    const history = paletteHistoryOf(runs(["session-a", "", 0], ["session-a", "", 1], ["session-d", "", 0], ["session-d", "", 0], ["session-d", "", 1]))
    expect(sessionsOf("deploy", { ...at, history })).toEqual(["Deploy alpha", "Deploy beta", "Deployments"])
  })

  test("the query that picked a row in the last 21 days puts it first in its class, ahead of a frequent row", () => {
    const at = deploys(["a", "Deploy alpha"], ["c", "Deploy beta"], ["d", "Deployments"])
    const frequent = runs(["session-a", "", 0], ["session-a", "", 0], ["session-a", "", 0], ["session-d", "Deploy", 2])
    expect(sessionsOf("deploy", { ...at, history: paletteHistoryOf([...frequent, ...runs(["session-c", "deploy ", 1])]) })).toEqual(["Deploy beta", "Deploy alpha", "Deployments"])
    expect(sessionsOf("deploy", { ...at, history: paletteHistoryOf([...frequent, ...runs(["session-c", "deploy", 22])]) })).toEqual(["Deploy alpha", "Deploy beta", "Deployments"])
  })

  test("the boost fades: the same history 30 days older no longer lifts a weaker match past a stronger one", () => {
    const at = deploys(["c", "Deploy beta"], ["a", "Fast deploy"])
    const used = (daysAgo: number) => paletteHistoryOf(runs(...Array.from({ length: 5 }, () => ["session-a", "", daysAgo] as const)))
    expect(sessionsOf("deploy", { ...at, history: used(0) })).toEqual(["Fast deploy", "Deploy beta"])
    expect(sessionsOf("deploy", { ...at, history: used(30) })).toEqual(["Deploy beta", "Fast deploy"])
  })
})

describe("⌘K's archived sessions", () => {
  const archived = [
    { stationId: "workers", id: "sess-aa42b512-ae8b", callsign: "tawny-puma", displayName: "Spec the RBAC project", subtitle: "Waiting on the roles matrix" },
    { stationId: "workers", id: "sess-bb11c222-0001", callsign: "tawny-moth", displayName: "Loop backoff" },
    { stationId: "workers", id: "sess-cc33d444-0002", callsign: "silver-mole", displayName: "Release notes" },
  ]
  const live = station("workers", "Workers", [session("w1", "Tawny review")])

  test("a typed query lists matching archived sessions in a last Archived section", () => {
    const sections = paletteSections("tawny", world({ stations: [live], archived }))
    expect(sections.map((section) => section.label).at(-1)).toBe("Archived")
    expect(sections.map((section) => section.label)).toContain("Sessions")
    const shelf = sections.at(-1)!
    expect(shelf.rows.map((row) => row.label)).toEqual(["Spec the RBAC project", "Loop backoff"])
    expect(shelf.rows[0]?.sub?.startsWith("Archived · restore and open")).toBe(true)
    expect(shelf.rows[0]?.run).toEqual({ kind: "restore-session", sessionId: "sess-aa42b512-ae8b" })
  })

  test("an exact callsign shows only that archived session", () => {
    expect(labels(paletteSections("tawny-puma", world({ stations: [live], archived })))).toEqual({ Archived: ["Spec the RBAC project"] })
  })

  test("its id and subtitle find it too", () => {
    expect(labels(paletteSections("sess-bb11c222-0001", world({ archived }))).Archived).toEqual(["Loop backoff"])
    expect(labels(paletteSections("matrix", world({ archived }))).Archived).toEqual(["Spec the RBAC project"])
  })

  test("an empty query shows no Archived section", () => {
    expect(paletteSections("", world({ archived })).map((section) => section.label)).not.toContain("Archived")
  })

  test("an archived session with no name is listed by its id", () => {
    const nameless = [{ stationId: "workers", id: "sess-dd55e666-0003", callsign: "amber-wren", displayName: "" }]
    expect(labels(paletteSections("amber", world({ archived: nameless }))).Archived).toEqual(["sess-dd55e666-0003"])
  })

  test("lists at most five", () => {
    const many = Array.from({ length: 8 }, (_, at) => ({ stationId: "workers", id: `sess-${at}`, callsign: `shelf-${at}`, displayName: `Shelved ${at}` }))
    expect(labels(paletteSections("shelved", world({ archived: many }))).Archived).toHaveLength(5)
  })
})

describe("a PR number typed in ⌘K (R-714)", () => {
  const prSections = (prs: readonly { readonly number: number; readonly title: string; readonly author: string }[]) => [
    { label: "Pull requests", rows: prs.map((pr) => ({ id: `pr:${pr.number}`, title: `#${pr.number} ${pr.title}`, subtitle: `@${pr.author}`, keywords: [pr.author, "get-theo-ai/monorepo"], target: { desk: String(pr.number) } })) },
    { label: "PR filters", rows: [...new Set(prs.map((pr) => pr.author))].map((author) => ({ id: `author:${author}`, title: `PRs by @${author}`, subtitle: "Filter by author · 1 PR", keywords: [author, "author"], target: { desk: `filters?author=${author}` } })) },
  ]
  const prs = [
    { number: 4459, title: "docs(arch): blueprint covers recurring holds", author: "alanpog" },
    { number: 4455, title: "feat(db): the workspace overview is served from one stored table", author: "kcharvi" },
  ]
  const numbered = (): PaletteWorld => world({
    stations: [
      station("fixers-x", "Fixers", [], { presentation: { search: prSections(prs) } }),
      station("reviewers-x", "Reviewers", [], { presentation: { search: prSections(prs) } }),
      station("workers", "Workers", [session("w1", "THE-7411 overview table · PR #4455"), session("w2", "#3455 settle holds")]),
    ],
  })
  const labelsOf = (query: string) => paletteSections(query, numbered()).flatMap((section) => section.rows.map((row) => `${section.label}: ${row.label}`))

  test("lists that PR first, then the rows that name it, and never a number one digit off", () => {
    expect(labelsOf("4455")).toEqual([
      "Pull requests: #4455 feat(db): the workspace overview is served from one stored table",
      "Sessions: THE-7411 overview table · PR #4455",
    ])
  })

  test("offers a filter row only when its own words match", () => {
    expect(labelsOf("4455").some((label) => label.includes("PRs by"))).toBe(false)
    expect(labelsOf("kchar")).toContain("PR filters: PRs by @kcharvi")
  })

  test("lists each PR once, in one Pull requests section", () => {
    const sections = paletteSections("blueprint", numbered())
    expect(sections.filter((section) => section.label === "Pull requests").map((section) => section.rows.map((row) => row.label))).toEqual([
      ["#4459 docs(arch): blueprint covers recurring holds"],
    ])
    expect(paletteSections("kchar", numbered()).filter((section) => section.label === "PR filters").flatMap((section) => section.rows)).toHaveLength(1)
  })
})

test("two rows of one station that share a name both stay (R-714)", () => {
  const twins = station("custom", "Workers", [session("a", "Assess"), session("b", "Assess")], { presentation: { search: [{ label: "Workers", rows: [{ id: "a", title: "Assess deadline", target: { session: "a" } }, { id: "b", title: "Assess deadline", target: { session: "b" } }] }] } })
  expect(paletteSections("assess", world({ stations: [twins] })).find((section) => section.label === "Workers")?.rows).toHaveLength(2)
})

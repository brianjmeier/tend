import { presentFixtureContext } from "../../../../tooling/visual/src/presentation-fixtures"
import { describe, expect, test } from "bun:test"

import type { TendBoardContext, TendBoardSession } from "../../../protocol/src/client"
import { addVerbOf, BUILDER_CONTEXT_ID, DOCS_HREF, homeLayoutSub, paletteSections, type PaletteWorld } from "./palette-index"

const session = (id: string, displayName: string): TendBoardSession => ({
  id,
  displayName,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
})

const context = (
  id: string,
  title: string,
  sessions: readonly TendBoardSession[] = [],
  extra: Partial<TendBoardContext> = {},
): TendBoardContext => presentFixtureContext({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
  ...extra,
})

const world = (extra: Partial<PaletteWorld> = {}): PaletteWorld => ({
  contexts: [
    context("workers", "Workers", [session("w1", "Extract Sprint Grooming Action Items"), session("w2", "Assess Deadline")]),
    context("prs", "Pull requests", [], {
      draw: { yourCall: [{ pr: 3075, title: "workspace document registry" }], reviewing: [], fixing: [], yours: [] },
    }),
    context("planner", "Planner", [], {
      draw: { tickets: [{ identifier: "THE-4816", title: "Notification architecture", url: "", project: null }] },
    }),
    context("shells", "Shells"),
  ],
  panes: [
    { path: [0], label: "Workers" },
    { path: [1], label: "Extract Sprint Grooming…" },
  ],
  focused: 0,
  pending: 0,
  ...extra,
})

const NOW = Date.parse("2026-09-03T12:00:00Z")

describe("a session row (M6, ledger 248 / 254)", () => {
  test("prints the goal, never the join key; its sub is context · word · age", () => {
    const named = { ...session("w9", "worker:87bf1234 · Run the shell command"), createdAt: new Date(NOW - 41 * 60_000).toISOString() }
    const sections = paletteSections("shell command", { ...world(), contexts: [context("workers", "Workers", [named])], now: NOW })
    const row = sections.find((section) => section.label === "Sessions")?.rows[0]
    expect(row?.label).toBe("Run the shell command")
    expect(row?.sub).toBe("Workers · settled · 41m")
  })

  test("a session without its clock prints context · word", () => {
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

  test("sessions, PRs, plans and contexts each answer in their own section", () => {
    expect(labels(paletteSections("assess", world()))).toEqual({ Sessions: ["Assess Deadline"] })
    expect(labels(paletteSections("3075", world()))).toEqual({ "Pull requests": ["#3075 workspace document registry"] })
    expect(labels(paletteSections("notification", world()))).toEqual({ Plans: ["THE-4816 Notification architecture"] })
    expect(paletteSections("workers", world()).map((section) => section.label)).toEqual(["Contexts", "Actions", "Sessions"])
    expect(paletteSections("3075", world())[0]?.rows[0]?.run).toEqual({ kind: "open", tab: "d:prs/3075" })
    expect(paletteSections("assess", world())[0]?.rows[0]?.run).toEqual({ kind: "open", tab: "d:workers/session:w2" })
  })

  test("a typed word ranks the sections by their best row (CK-01): the context whose title is the word comes first, then the verb that names it, ties in the authored order", () => {
    const prs = context("prs", "Pull requests", [], {
      draw: { yourCall: [{ pr: 3075, title: "workspace document registry" }], reviewing: [], fixing: [], yours: [] },
      actions: [{ name: "refresh", title: "Refresh pull requests", takesInput: false }],
    })
    const here = world({ contexts: [world().contexts[0]!, prs, ...world().contexts.slice(2)] })
    /* 'workers': the Workers context, not last behind its verb and its sessions. */
    expect(paletteSections("workers", here).map((section) => section.label)).toEqual(["Contexts", "Actions", "Sessions"])
    /* 'pull requests': the context (its title IS the query), then Actions
       (Refresh pull requests names it), then the PR list that only answers
       by its context's name. */
    const pulls = paletteSections("pull requests", here)
    expect(pulls.map((section) => section.label)).toEqual(["Contexts", "Actions", "Pull requests"])
    expect(pulls[0]?.rows[0]?.label).toBe("Pull requests")
    expect(pulls[1]?.rows[0]?.label).toBe("Refresh pull requests")
    /* A prefix of the title ranks the same way. */
    expect(paletteSections("pull req", here)[0]?.label).toBe("Contexts")
    /* Nothing typed keeps the fixed order, Actions first (the Home tab at rest). */
    expect(paletteSections("", here)[0]?.label).toBe("Actions")
    /* A word only sessions answer to is still Sessions, alone. */
    expect(paletteSections("assess", here).map((section) => section.label)).toEqual(["Sessions"])
  })

  test("nothing matching is no section at all", () => {
    expect(paletteSections("zzz", world())).toEqual([])
  })

  test("the verbs h2 lists are there: New worker…, Add a context…, Reload contexts, Restore from archive, Settings", () => {
    const actions = paletteSections("", world({ pending: 2 }))[0]?.rows.map((row) => row.label)
    expect(actions).toEqual(
      expect.arrayContaining(["New worker…", "Open shell…", "New plan…", "Add a context…", "Reload contexts", "Restore from archive", "Settings"]),
    )
    /* Twelve rows a section (page 1): in this four-context world the
       untyped list is full and Documentation, last, waits for its word. */
    expect(actions).toHaveLength(12)
    expect(paletteSections("documentation", world({ pending: 2 }))[0]?.rows.map((row) => row.label)).toEqual(["Documentation"])
    /* Printed on its row with ⌘⇧R at all times (ledger 213, 249): dimmed
       with the reason while nothing is pending. */
    const [reload] = paletteSections("reload", world({ pending: 0 }))[0]!.rows
    expect(reload).toMatchObject({ label: "Reload contexts", kbd: "⌘⇧R", disabled: true, sub: "Every context is current" })
    expect(addVerbOf({ id: "toolwrights", title: "Toolwrights" })).toBe("New session…")
  })

  test("rows that reach outside the panes say where they go (TDA-04): Add a context… names Settings › Contexts, Documentation opens the docs", () => {
    const [add] = paletteSections("add a context", world())[0]!.rows
    expect(add).toMatchObject({ label: "Add a context…", sub: "Settings › Contexts", run: { kind: "add-context" } })
    /* 'create', 'new context' and 'builder' find it too. */
    expect(paletteSections("create", world())[0]?.rows.map((row) => row.label)).toContain("Add a context…")
    expect(paletteSections("builder", world())[0]?.rows.map((row) => row.label)).toContain("Add a context…")
    const [docs] = paletteSections("docs", world())[0]!.rows
    expect(docs).toMatchObject({ label: "Documentation", run: { kind: "docs" } })
    expect(DOCS_HREF.startsWith("https://")).toBe(true)
  })

  test("once the shipped Context builder is discovered, Add a context… says it opens the builder (CB-01) — the same row, the same run", () => {
    const builder = context(BUILDER_CONTEXT_ID, "Context builder", [], {
      actions: [{ name: "start", title: "Start builder…", primary: true, takesInput: true }],
    })
    const [add] = paletteSections("add a context", world({ contexts: [...world().contexts, builder] }))[0]!.rows
    expect(add).toMatchObject({ label: "Add a context…", sub: "the Context builder", run: { kind: "add-context" } })
    expect(BUILDER_CONTEXT_ID).toBe("context-builder")
  })

  test("Home layout says what it restores (ledger 25 c / 51 b): the saved panes, or one empty pane when none is saved", () => {
    const row = (homeSaved: boolean) => paletteSections("home layout", world({ homeSaved }))[0]!.rows[0]
    expect(row(true)).toMatchObject({ label: "Home layout", sub: "the saved panes", run: { kind: "home-layout" } })
    expect(row(false)?.sub).toBe("nothing saved yet · one empty pane")
    /* Either way the row runs: the ruling keeps the empty pane as Home's fallback. */
    expect(row(false)?.disabled).toBeUndefined()
    /* A world that does not say reads as none saved. */
    expect(paletteSections("home layout", world())[0]!.rows[0]?.sub).toBe(homeLayoutSub(false))
  })

  test("a context row counts its sessions in the right number", () => {
    const rows = paletteSections("", world({ contexts: [context("workers", "Workers", [session("w1", "One")]), context("shells", "Shells")] })).find((section) => section.label === "Contexts")!.rows
    expect(rows.map((row) => row.sub)).toEqual(["1 session", "0 sessions"])
  })

  test("Pull requests has no new-session verb", () => {
    const news = paletteSections("", world())[0]?.rows.filter((row) => row.run.kind === "new-session")
    expect(news?.map((row) => row.sub)).toEqual(["Workers", "Planner", "Shells"])
  })
})

describe("context actions off the declaration (ledger 177)", () => {
  test("the primary is the +; a bare verb runs; one that needs a form opens the page", () => {
    const sections = paletteSections("", world({
      contexts: [
        context("workers", "Workers", [], {
          icon: "users",
          actions: [
            { name: "delegate", title: "New worker…", primary: true, takesInput: true },
            { name: "stop-inside", title: "Stop everything inside", takesInput: true },
          ],
        }),
        context("prs", "Pull requests", [], {
          draw: { yourCall: [], reviewing: [], fixing: [], yours: [] },
          actions: [{ name: "refresh", title: "Refresh pull requests", takesInput: false }],
        }),
      ],
    }))
    const actions = sections.find((section) => section.label === "Actions")!.rows
    const byLabel = Object.fromEntries(actions.map((row) => [row.label, row]))
    expect(byLabel["New worker…"]?.run).toEqual({ kind: "new-session", contextId: "workers" })
    expect(byLabel["New worker…"]?.icon).toBe("users")
    expect(byLabel["Stop everything inside"]?.run).toEqual({ kind: "action", contextId: "workers", action: "stop-inside", bare: false })
    expect(byLabel["Refresh pull requests"]?.run).toEqual({ kind: "action", contextId: "prs", action: "refresh", bare: true })
    expect(addVerbOf({ id: "workers", title: "Workers", actions: [{ name: "delegate", title: "New worker…", primary: true, takesInput: true }] })).toBe("New worker…")
  })
})

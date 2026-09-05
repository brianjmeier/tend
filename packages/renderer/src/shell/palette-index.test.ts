import { presentFixtureContext } from "../../../../tooling/visual/src/presentation-fixtures"
import { describe, expect, test } from "bun:test"

import type { TendBoardContext, TendBoardSession } from "../../../protocol/src/client"
import { addVerbOf, paletteSections, type PaletteWorld } from "./palette-index"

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
    expect(paletteSections("workers", world()).map((section) => section.label)).toEqual(["Actions", "Sessions", "Contexts"])
    expect(paletteSections("3075", world())[0]?.rows[0]?.run).toEqual({ kind: "open", tab: "d:prs/3075" })
    expect(paletteSections("assess", world())[0]?.rows[0]?.run).toEqual({ kind: "open", tab: "s:w2" })
  })

  test("nothing matching is no section at all", () => {
    expect(paletteSections("zzz", world())).toEqual([])
  })

  test("the verbs h2 lists are there: New worker…, Add a context, Reload contexts, Restore from archive, Settings", () => {
    const actions = paletteSections("", world({ pending: 2 }))[0]?.rows.map((row) => row.label)
    expect(actions).toEqual(
      expect.arrayContaining(["New worker…", "Open shell…", "New plan…", "Add a context", "Reload contexts", "Restore from archive", "Settings"]),
    )
    /* Printed on its row with ⌘⇧R at all times (ledger 213, 249): dimmed
       with the reason while nothing is pending. */
    const [reload] = paletteSections("reload", world({ pending: 0 }))[0]!.rows
    expect(reload).toMatchObject({ label: "Reload contexts", kbd: "⌘⇧R", disabled: true, sub: "Every context is current" })
    expect(addVerbOf({ id: "toolwrights", title: "Toolwrights" })).toBe("New session…")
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

import { describe, expect, test } from "bun:test"

import { defineRole, defineToolkit, done, refused, type Tend, type TendyId, type View } from "tend"
import { garden } from "tend/testing"

import { pressesOf } from "../../../../packages/protocol/src/index"
import fixer from "../../roles/pull-fixer"
import reviewer from "../../roles/pull-reviewer"
import pulls, { MADE_UP } from "./index"

const MINUTE = 60_000

const AREA = { column: 1, row: 9, columns: 12, rows: 1 }

const tendyOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("the garden wore no Tendy")
  return tend.caller.who.tendy
}

const listed = (items: readonly (readonly [string, string])[]) => ({ kind: "read" as const, value: { from: MADE_UP, items: items.map(([id, title]) => ({ id, title, end: "", word: null, tone: "plain" })) } })

const WAITING_ON_A_REVIEW = listed([
  ["#12", "Rename the settings page"],
  ["#14", "Keep a draft when the window closes"],
])

const OWING_A_FIX = listed([["#9", "Show the time in the corner"]])

const planted = () => {
  const g = garden({ toolkits: [pulls], roles: [reviewer, fixer] })
  return { g, reviewing: g.wear("pull-reviewer"), fixing: g.wear("pull-fixer") }
}

const listShown = (g: ReturnType<typeof garden>, tend: Tend) =>
  g
    .board(tendyOf(tend))
    .template.regions.filter((region) => region.component === "pulls.list")
    .map((region) => [region.id, "params" in region ? region.params : null])

const drawnOn = (g: ReturnType<typeof garden>, tend: Tend) =>
  g
    .record()
    .draws.filter((drawn) => drawn.on === tendyOf(tend))
    .flatMap((drawn) => pressesOf(drawn.view as View).map((press) => [press.label, press.tool, press.input]))

describe("pulls, one list of pull requests that two roles show", () => {
  test("both boards show the one list, each given which pull requests it lists, and each garden reads its own rows", async () => {
    const { g, reviewing, fixing } = planted()
    await g.advance(MINUTE)
    expect([listShown(g, reviewing), listShown(g, fixing)]).toEqual([[["waiting", { which: "review" }]], [["waiting", { which: "fix" }]]])
    expect([
      g.reading(tendyOf(reviewing), "pulls.waiting", { which: "review" }),
      g.reading(tendyOf(fixing), "pulls.waiting", { which: "fix" }),
      g.reading(tendyOf(reviewing), "pulls.waiting", { which: "fix" }),
    ]).toEqual([WAITING_ON_A_REVIEW, OWING_A_FIX, null])
  })

  test("drawn by pulls.show, each row carries a press, and a row's press opens its pull request as the person, with a tool the agent's role does not pick", async () => {
    const { g, reviewing, fixing } = planted()
    const shown = [await reviewing.call("pulls.show", { region: "canvas", which: "review" }), await fixing.call("pulls.show", { region: "canvas", which: "fix" })]
    expect([shown, drawnOn(g, reviewing), drawnOn(g, fixing)]).toEqual([
      [done("drawn", "canvas"), done("drawn", "canvas")],
      [
        ["Open #12", "pulls.open", { pr: 12 }],
        ["Open #14", "pulls.open", { pr: 14 }],
      ],
      [["Open #9", "pulls.open", { pr: 9 }]],
    ])
    const pressed = await g.pressOn(tendyOf(reviewing), { region: "canvas" as never, at: 1, label: "Open #14", tool: "pulls.open", input: { pr: 14 } })
    expect([pressed, await reviewing.call("pulls.open", { pr: 14 })]).toEqual([done("opened", 14), refused("denied", "pull-reviewer does not pick pulls.open")])
  })

  test("a region that gives the list a parameter it does not take, or leaves out the one it needs, is refused where it is written", async () => {
    const { reviewing } = planted()
    const proposing = (params: Record<string, string>) => reviewing.propose({ kind: "add", region: { id: "more", title: null, area: AREA, component: "pulls.list" as never, params } })
    expect([await proposing({ which: "review", sort: "oldest" }), await proposing({})]).toEqual([
      refused("invalid", 'The proposal does not apply: Region "more": pulls.list needs which. Not taken: sort.'),
      refused("invalid", 'The proposal does not apply: Region "more": pulls.list needs which. Missing: which.'),
    ])
  })

  test("a board that asks for a list the toolkit does not keep shows that region's trouble in its words", async () => {
    const shelf = defineToolkit({
      id: "shelf",
      name: "Shelf",
      settings: [],
      secrets: [],
      tools: {},
      listens: [],
      publishes: {},
      base: false,
      supervises: null,
      parts: {},
      components: { merged: [{ id: "merged", title: null, area: AREA, component: "pulls.list", params: { which: "merged" } }] },
      ended: async () => {},
    })
    const keeper = defineRole({ id: "keeper", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "shelf.merged", helpers: [], carries: [], worksIn: { kind: "folder" } })
    const g = garden({ toolkits: [pulls, shelf], roles: [keeper] })
    const kept = tendyOf(g.wear("keeper"))
    await g.advance(MINUTE)
    expect(g.reading(kept, "pulls.waiting", { which: "merged" })).toEqual({ kind: "failed", why: 'pulls.waiting could not be read: which is "review" or "fix", not "merged"' })
  })
})

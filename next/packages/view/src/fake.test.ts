import { describe, expect, test } from "bun:test"

import { CORE_SOURCES, HOME, STARTER_BOARDS, type GardenId, type WorkState } from "../../protocol/src/index"
import { dataContract } from "./contract"
import { FIXTURE_NOW, fixture } from "./fake"

dataContract("the fixture", fixture)

const STATES: readonly WorkState["kind"][] = ["working", "stalled", "waitingOnYou", "done", "waits", "idle", "stoppedByDaemon"]

describe("the fixture", () => {
  const data = fixture()
  const inside = (garden: GardenId) => data.gardens.filter((each) => each.garden.within === garden)

  test("answers a fresh copy each time", () => {
    const first = fixture()
    expect(first).toEqual(fixture())
    expect(first).not.toBe(fixture())
  })

  test("holds two gardens inside Home and a garden inside one of them", () => {
    const gardens = inside(HOME)
    expect(gardens.length).toBe(2)
    expect(gardens.some((each) => inside(each.garden.id).length > 0)).toBe(true)
  })

  test("gives Home and every garden a Tendy of its own", () => {
    expect(data.gardens.every((each) => each.tendy !== null)).toBe(true)
  })

  test("holds a Tendy in every state, one started by another, and one that runs ungated", () => {
    expect([...new Set(data.tendies.map((tendy) => tendy.state.kind))].sort()).toEqual([...STATES].sort())
    expect(data.tendies.some((tendy) => tendy.startedBy !== null)).toBe(true)
    expect(data.tendies.some((tendy) => !tendy.gated)).toBe(true)
  })

  test("holds a code Tendy that waits on the person", () => {
    expect(data.codeTendies.some((tendy) => tendy.state.kind === "waitingOnYou")).toBe(true)
  })

  test("holds asks from a Tendy and from a code Tendy, one leaning, one past its answer-by time", () => {
    expect(data.asks.map((each) => each.from.kind).sort()).toEqual(["session", "tendy"])
    expect(data.asks.some((each) => each.questions.some((question) => question.options.some((option) => option.lean)))).toBe(true)
    expect(data.asks.some((each) => Date.parse(each.answerBy) < FIXTURE_NOW)).toBe(true)
    expect(data.asks.some((each) => Date.parse(each.answerBy) > FIXTURE_NOW)).toBe(true)
  })

  test("holds a drawn region, a drawn page and a comment thread on it", () => {
    expect(data.drawn.length).toBeGreaterThan(0)
    expect(data.pages.length).toBeGreaterThan(0)
    expect(data.threads.length).toBeGreaterThan(0)
  })

  test("opens Home on the home starter board and each garden on the garden starter board", () => {
    expect(data.gardens[0]!.board.template).toEqual(STARTER_BOARDS.home)
    data.gardens.slice(1).forEach((each) => expect(each.board.template.id).toBe(STARTER_BOARDS.garden.id))
  })

  test("gives every region of the starter boards something to show", () => {
    const sources = new Set([...STARTER_BOARDS.home.regions, ...STARTER_BOARDS.garden.regions].map((region) => region.source.name))
    const fed = {
      "garden.tendies": data.tendies.length > 0,
      "garden.asks": data.asks.length > 0,
      "garden.canvas": data.gardens.every((each) => each.tendy !== null),
      "garden.conversation": data.gardens.every((each) => each.tendy !== null),
    } as Record<string, boolean>
    sources.forEach((source) => expect([source, fed[source]]).toEqual([source, true]))
  })

  test("holds a board with a proposal waiting and a Tendy's board with a drawn region bound to a drawing", () => {
    expect(data.gardens.some((each) => each.board.proposals.length > 0)).toBe(true)
    const drawn = data.drawn[0]!
    const owner = data.tendies.find((tendy) => drawn.by.kind === "session" && tendy.session === drawn.by.session)!
    const region = owner.board.template.regions.find((each) => each.id === drawn.region)!
    expect(CORE_SOURCES[region.source.name]?.shape).toBe("drawing")
  })

  test("holds a code Tendy out of service, as the always-running region shows trouble", () => {
    expect(data.codeTendies.some((tendy) => tendy.state.kind === "outage")).toBe(true)
  })
})

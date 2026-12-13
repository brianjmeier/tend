import { afterEach, describe, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { AskId, TendyId, type Revival } from "../../../../packages/protocol/src/index"
import { asksCalling } from "../../../../packages/view/src/calls"
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake"
import { fillBoard, gardenFactsOf, homePoseOf, tendyRowOf } from "../../../../packages/view/src/fill"
import { boardOf, type Data, type ShapeViews } from "../../../../packages/view/src/index"
import { drawnLive, drawnLiveAt } from "../../test-support/descriptions/seen-live"
import { nearestWaiting } from "../frame/next"
import { GARDEN_IN_VIEW } from "./live"
import { grownOf } from "./parts/plot/plot"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

const FERN = at("t-fern")
const EMBER = at("t-ember")
const REED = at("t-reed")
const DUSK_OTTER = at("t-dusk-otter")

const GONE_ROLE = "Poppy wears the role fixer, which is no longer in the code folder"

const quiet = (): Data => ({ ...fixture(), asks: [], waiting: [], tendies: fixture().tendies.map((one) => (one.state.kind === "waitingOnYou" ? { ...one, state: { kind: "idle" } } : one)) })

type Switch = "on" | "off"

const emberStopped = (revival: Revival, standsIn: Switch, own: Switch): Data => {
  const data = quiet()
  const set: Readonly<Record<string, Switch>> = { [FERN]: standsIn, [EMBER]: own }
  return {
    ...data,
    tendies: data.tendies.map((one) => (one.id === EMBER ? { ...one, state: { kind: "stoppedByDaemon", revival } } : one)),
    automations: data.automations.map((one) => ({ ...one, automations: set[one.garden] ?? one.automations })),
  }
}

const seen = (data: Data, id: TendyId) => {
  const { view } = drawnLive('root = Stack("stack", [Gardens("Gardens")])', data)
  const row = view.container.querySelector<HTMLElement>(`[data-garden="${id}"]`)!
  const shown = { look: row.querySelector<HTMLElement>("[data-leaf]")!.dataset.look, told: row.getAttribute("aria-description"), why: row.querySelector("[data-row-unrevived]")?.textContent ?? null }
  cleanup()
  const stop = nearestWaiting({ data, now: FIXTURE_NOW, here: FERN, inView: GARDEN_IN_VIEW, act: () => {} })
  return { state: tendyRowOf(data, FIXTURE_NOW, id)!.state, ...shown, stop: stop === null ? null : stop.asker.id }
}

const needsYouOn = (data: Data, garden: TendyId): ShapeViews["asks"] => {
  const subject = { kind: "tendy", tendy: garden } as const
  const region = fillBoard(subject, boardOf(data, subject)!, data, FIXTURE_NOW).regions.find((one) => one.view?.shape === "asks")!
  return region.view!.view as ShapeViews["asks"]
}

describe("one meaning of calls on you: the row's state, its leaf and the T key agree", () => {
  test("a call refused on the machine it was held for calls on you: the row needs you, its leaf waits, and T stops there", () => {
    const data: Data = { ...quiet(), waiting: fixture().waiting.filter((call) => call.refused !== null) }
    expect(seen(data, REED)).toEqual({ state: "needs", look: "waits", told: "waits on you", why: null, stop: REED })
  })

  test("a call still held for its link does not call on you", () => {
    const data: Data = { ...quiet(), waiting: fixture().waiting.filter((call) => call.refused === null) }
    expect(seen(data, REED)).toEqual({ state: "idle", look: "resting", told: null, why: null, stop: null })
  })

  test("an ask the Tendy went ahead on calls on you, from a Tendy that is not waiting: the row needs you, its leaf waits, T stops there, and it is noticed", () => {
    const went = fixture().asks.find((ask) => ask.wait.kind === "assumption")!
    const data: Data = { ...quiet(), asks: [{ ...went, from: DUSK_OTTER }] }
    expect([seen(data, DUSK_OTTER), asksCalling(data).map((ask) => ask.id)]).toEqual([{ state: "needs", look: "waits", told: "waits on you", why: null, stop: DUSK_OTTER }, [went.id]])
  })

  test("a Tendy whose revival after a restart was refused calls on you, and its row says why", () => {
    expect(seen(emberStopped({ kind: "refused", why: GONE_ROLE }, "on", "on"), EMBER)).toEqual({ state: "needs", look: "waits", told: "waits on you", why: `Not revived after the restart: ${GONE_ROLE}`, stop: EMBER })
  })

  test("a refused revival reaches Needs you on the garden that holds it, and Home's bubble", () => {
    const data = emberStopped({ kind: "refused", why: GONE_ROLE }, "on", "on")
    expect([needsYouOn(data, FERN).troubles, homePoseOf(data), homePoseOf(quiet())]).toEqual([[{ who: "Poppy", words: `Not revived after the restart: ${GONE_ROLE}` }], "presenting", "quiet"])
  })

  test("a Tendy cut by a restart whose garden has Automations off does not call on you, even when a revival was refused, and its row gives no reason in the colour that waits", () => {
    const seenOff = seen(emberStopped({ kind: "refused", why: GONE_ROLE }, "off", "off"), EMBER)
    expect([seenOff.state, seenOff.look, seenOff.why, seenOff.stop, needsYouOn(emberStopped({ kind: "refused", why: GONE_ROLE }, "off", "off"), FERN).troubles]).toEqual(["idle", "stuck", null, null, []])
  })

  test("a refused revival is read by the Automations of the garden the Tendy stands in, not its own setting", () => {
    const standsInOn = seen(emberStopped({ kind: "refused", why: GONE_ROLE }, "on", "off"), EMBER)
    const standsInOff = seen(emberStopped({ kind: "refused", why: GONE_ROLE }, "off", "on"), EMBER)
    expect([[standsInOn.state, standsInOn.stop], [standsInOff.state, standsInOff.stop]]).toEqual([["needs", EMBER], ["idle", null]])
  })

  test("a Tendy that calls on you says so everywhere its face shows: its header, its plot card and its sprite", () => {
    const data = emberStopped({ kind: "refused", why: GONE_ROLE }, "on", "on")
    const live = { data, now: FIXTURE_NOW, here: FERN, inView: GARDEN_IN_VIEW, act: () => {} }
    const grown = grownOf(live, EMBER)!
    expect([gardenFactsOf({ kind: "tendy", tendy: EMBER }, data, FIXTURE_NOW).header.facts[0], grown.word, grown.pose]).toEqual(["needs you", "Needs you", "attentive"])
  })

  test("a Tendy waiting on an ask that is gone does not call on you anywhere its face shows", () => {
    const data: Data = { ...quiet(), tendies: quiet().tendies.map((one) => (one.id === EMBER ? { ...one, state: { kind: "waitingOnYou", ask: fixture().asks[0]!.id, since: "2026-11-11T11:00:00Z" } } : one)) }
    const live = { data, now: FIXTURE_NOW, here: FERN, inView: GARDEN_IN_VIEW, act: () => {} }
    const grown = grownOf(live, EMBER)!
    expect([seen(data, EMBER).state, gardenFactsOf({ kind: "tendy", tendy: EMBER }, data, FIXTURE_NOW).header.facts[0], grown.word, grown.pose]).toEqual(["idle", "idle", "Idle", "quiet"])
  })

  test("an ask the Tendy went ahead on is counted by its garden's Needs you heading", () => {
    const went = fixture().asks.find((ask) => ask.wait.kind === "assumption")!
    const data: Data = { ...quiet(), asks: [{ ...went, from: DUSK_OTTER }] }
    const { view } = drawnLiveAt('root = Stack("stack", [Region("asks")])', data, DUSK_OTTER)
    expect(view.getByRole("heading").getAttribute("aria-label")).toBe("Needs you: 1 waiting on you, 1 went ahead")
  })

  test("an ask from a Tendy the page does not know yet is still noticed, so no question goes unheard while its Tendy is on its way", () => {
    const data = fixture()
    const stray = { ...data.asks[0]!, id: AskId.spelled("ask-stray"), from: at("t-not-here-yet") }
    expect(asksCalling({ ...data, asks: [...data.asks, stray] }).map((ask) => ask.id)).toContain(stray.id)
  })

  test("a Tendy cut by a restart that has not been revived yet does not call on you", () => {
    const seenUntried = seen(emberStopped({ kind: "untried" }, "on", "on"), EMBER)
    expect([seenUntried.state, seenUntried.look, seenUntried.why, seenUntried.stop]).toEqual(["idle", "stuck", null, null])
  })
})

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { TendyId, type Revival } from "../../../../packages/protocol/src/index"
import { asksCalling } from "../../../../packages/view/src/calls"
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake"
import { fillBoard, homePoseOf, tendyRowOf } from "../../../../packages/view/src/fill"
import { boardOf, type Data, type ShapeViews } from "../../../../packages/view/src/index"
import { drawnLive } from "../../test-support/descriptions/seen-live"
import { nearestWaiting } from "../frame/next"
import { GARDEN_IN_VIEW } from "./live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

const FERN = at("t-fern")
const EMBER = at("t-ember")
const REED = at("t-reed")
const DUSK_OTTER = at("t-dusk-otter")

const GONE_ROLE = "Poppy wears the role fixer, which is no longer in the code folder"

const quiet = (): Data => ({ ...fixture(), asks: [], waiting: [], tendies: fixture().tendies.map((one) => (one.state.kind === "waitingOnYou" ? { ...one, state: { kind: "idle" } } : one)) })

const emberStopped = (revival: Revival, automations: "on" | "off"): Data => {
  const data = quiet()
  return {
    ...data,
    tendies: data.tendies.map((one) => (one.id === EMBER ? { ...one, state: { kind: "stoppedByDaemon", revival } } : one)),
    automations: data.automations.map((one) => (one.garden === EMBER || one.garden === FERN ? { ...one, automations } : one)),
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
    expect(seen(emberStopped({ kind: "refused", why: GONE_ROLE }, "on"), EMBER)).toEqual({ state: "needs", look: "waits", told: "waits on you", why: `Not revived after the restart: ${GONE_ROLE}`, stop: EMBER })
  })

  test("a refused revival reaches Needs you on the garden that holds it, and Home's bubble", () => {
    const data = emberStopped({ kind: "refused", why: GONE_ROLE }, "on")
    expect([needsYouOn(data, FERN).troubles, homePoseOf(data), homePoseOf(quiet())]).toEqual([[{ who: "Poppy", words: `Not revived after the restart: ${GONE_ROLE}` }], "presenting", "quiet"])
  })

  test("a Tendy cut by a restart whose garden has Automations off does not call on you, even when a revival was refused", () => {
    const seenOff = seen(emberStopped({ kind: "refused", why: GONE_ROLE }, "off"), EMBER)
    expect([seenOff.state, seenOff.look, seenOff.stop, needsYouOn(emberStopped({ kind: "refused", why: GONE_ROLE }, "off"), FERN).troubles]).toEqual(["idle", "stuck", null, []])
  })

  test("a Tendy cut by a restart that has not been revived yet does not call on you", () => {
    const seenUntried = seen(emberStopped({ kind: "untried" }, "on"), EMBER)
    expect([seenUntried.state, seenUntried.look, seenUntried.why, seenUntried.stop]).toEqual(["idle", "stuck", null, null])
  })
})

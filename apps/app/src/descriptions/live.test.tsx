import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { TendyId } from "../../../../packages/protocol/src/index"
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake"
import type { Act } from "./acts"
import { askIn, asksUnder, GARDEN_IN_VIEW, type Live, LiveData, openGarden, Reading, tendyIn } from "./live"
import { WINDOW_REACH } from "../kit/offered"
import { drawnLiveAt, MOSS_GARDEN, wrenHelpsMoss } from "../../test-support/descriptions/seen-live"

afterEach(cleanup)

const liveOf = (acts: Act[]): Live => ({ data: fixture(), now: FIXTURE_NOW, here: TendyId.spelled("t-juniper"), inView: GARDEN_IN_VIEW, act: (act) => void acts.push(act), offered: WINDOW_REACH.offered })

const named = (id: string) => (
  <Reading find={({ data }) => tendyIn(data, id)} missing={{ words: "That Tendy is not here.", id }}>
    {(tendy) => <b>{tendy.name}</b>}
  </Reading>
)

test("a reading part draws what the live data holds under the name it was given", () => {
  const view = render(<LiveData live={liveOf([])}>{named("t-moss")}</LiveData>)
  expect(view.getByText("Moss").tagName).toBe("B")
})

test("a name the live data does not hold draws one plain line saying so, with the name it was given beside it", () => {
  const view = render(<LiveData live={liveOf([])}>{named("nobody")}</LiveData>)
  expect(view.container.textContent).toBe("That Tendy is not here. nobody")
})

test("an ask is read with its asker, and the asks under a garden are its own and every garden inside it", () => {
  const live = liveOf([])
  expect(askIn(live, "ask-cap")?.who.name).toBe("Linden")
  expect(askIn(live, "nobody")).toBeNull()
  expect(asksUnder(live, TendyId.spelled("t-moss")).map((ask) => String(ask.ask))).toEqual(["ask-cap", "ask-gate"])
  expect(asksUnder(live, TendyId.spelled("t-fern"))).toEqual([])
})

test("a part sends what a press does as the app's own act", () => {
  const acts: Act[] = []
  void openGarden(liveOf(acts), TendyId.spelled("t-fern"))
  expect(acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-fern") } }])
})

test("what waits on the person in a Need, a Plot and a Decision is drawn in the waits colour, and none of it in amber", () => {
  const text = 'root = Stack("stack", [Need("ask-cap"), Plot("t-moss", []), Decision("ask-cap")])'
  const { view } = drawnLiveAt(text, wrenHelpsMoss(fixture()), MOSS_GARDEN)
  const classes = [...view.container.querySelectorAll("[class]")].map((element) => element.getAttribute("class") ?? "")
  expect([classes.some((name) => name.includes("text-waits-text")), classes.some((name) => name.includes("bg-waits-wash")), classes.filter((name) => name.includes("amber"))]).toEqual([true, true, []])
})

test("a reading part drawn where no live data reaches it is a fault in the code that draws it, and says so", () => {
  expect(() => render(named("t-moss"))).toThrow("Nothing live reaches this part here.")
})

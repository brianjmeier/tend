import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { TendyId } from "../../../../packages/protocol/src/index"
import type { HoldsView } from "../../../../packages/view/src/index"
import { renderOnTheMac } from "../../test-support/reach"
import { RENDERS } from "./regions"

afterEach(cleanup)

const FERN = TendyId.spelled("t-fern")
const EMBER = TendyId.spelled("t-ember")

const VIEW: HoldsView = {
  says: null,
  tendies: [
    { tendy: FERN, name: "fern", role: "Builder", palette: "role-1", held: { kind: "only", words: "Holds only what every Builder holds: Garden, Crew." }, stopped: null, listeners: [] },
    {
      tendy: EMBER,
      name: "ember",
      role: "Fixer",
      palette: "role-2",
      held: { kind: "each", toolkits: [{ key: "pr", name: "Pull requests", why: "every Fixer holds it" }, { key: "follow-ups", name: "Follow-ups", why: "fern adds it to every Fixer" }] },
      stopped: "Automations are off in fern, so ember's listeners do not look.",
      listeners: [
        { key: "pr.watch", says: "pr.watch looks every 5s and last acted 1h ago.", failed: "30m ago it crashed: no pull request is held", trouble: false },
        { key: "follow-ups.due", says: "follow-ups.due looks every 15m and has not acted yet.", failed: "5m ago it crashed: follow-ups.due crashed: no pull request is held", trouble: true },
      ],
    },
  ],
}

const drawn = (view: HoldsView) => renderOnTheMac(<RENDERS.holds title="What runs here" view={view} />)

describe("the region of what a garden's Tendies hold", () => {
  test("each Tendy is a group named with its role, each toolkit a row with why, and each listener a sentence; it draws no press", () => {
    const { container, getByRole } = drawn(VIEW)
    const ember = within(getByRole("region", { name: "ember" }))
    expect(getByRole("heading", { name: "What runs here" })).toBeTruthy()
    expect(within(getByRole("region", { name: "fern" })).getByText("Holds only what every Builder holds: Garden, Crew.")).toBeTruthy()
    expect([ember.getByText("Fixer"), ember.getByText("Follow-ups"), ember.getByText("fern adds it to every Fixer"), ember.getByText("pr.watch looks every 5s and last acted 1h ago.")].every(Boolean)).toBe(true)
    expect(container.querySelectorAll("button, a, input").length).toBe(0)
  })

  test("a failure since the listener's last look is in the trouble voice with its words, an older one is not, and a Tendy whose listeners are stopped says so in its own group", () => {
    const { container, getByRole } = drawn(VIEW)
    expect([...container.querySelectorAll("[data-failed]")].map((one) => [one.textContent, one.getAttribute("data-failed")])).toEqual([
      ["30m ago it crashed: no pull request is held", "past"],
      ["5m ago it crashed: follow-ups.due crashed: no pull request is held", "trouble"],
    ])
    expect(within(getByRole("region", { name: "ember" })).getByText("Automations are off in fern, so ember's listeners do not look.")).toBeTruthy()
  })

  test("a garden where nothing listens says so in words", () => {
    const { getByText } = drawn({ says: "Nothing here runs on the clock.", tendies: [VIEW.tendies[0]!] })
    expect(getByText("Nothing here runs on the clock.")).toBeTruthy()
  })
})

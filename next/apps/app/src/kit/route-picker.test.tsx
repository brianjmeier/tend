import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "@testing-library/react"

import { Effort, LadderName, ModelId, ProgramName, type ModelOffer, type Pickable, type PickEntry } from "../../../../packages/protocol/src/index"
import { OPENS_ON_ROUTE, RoutePicker, type LaddersOffered, type PickerOpens, type Picks, type RouteChoice } from "./route-picker"

afterEach(cleanup)

const AT = "2026-11-18T09:00:00.000Z"

const offer = (id: string, name: string, efforts: readonly string[]): ModelOffer => ({ id: ModelId.spelled(id), name, efforts: efforts.map((one) => Effort.spelled(one)), defaultEffort: null, preferred: false })

const OPUS = offer("opus-x", "Opus X", ["low", "high"])
const HAIKU = offer("haiku-x", "Haiku X", [])

const entry = (name: string, on: boolean, models: PickEntry["models"]): PickEntry => ({ name: ProgramName.spelled(name), kind: "pi", on, models })

const listed = (models: readonly ModelOffer[]): PickEntry["models"] => ({ listed: { models, at: AT }, failed: null })

const PICKS: Pickable = {
  entries: [entry("work-pi", true, listed([OPUS, HAIKU])), entry("spare", true, null), entry("old", false, listed([OPUS]))],
  ladders: [LadderName.spelled("agents"), LadderName.spelled("solo")],
}

const shownOn = (picks: Picks, chosen: RouteChoice | null, ladders: LaddersOffered, opens: PickerOpens) => {
  const chose: RouteChoice[] = []
  const settings: string[] = []
  const closed: string[] = []
  const view = render(<RoutePicker title="Runs on" picks={picks} chosen={chosen} ladders={ladders} opens={opens} onChoose={(choice) => chose.push(choice)} onSettings={() => settings.push("settings")} onClose={() => closed.push("close")} />)
  const dialog = view.getByRole("dialog", { name: "Runs on" })
  const group = (name: string) => within(dialog).getByRole("group", { name })
  const options = (name: string) => within(group(name)).getAllByRole("option").map((one) => one.textContent)
  return { view, dialog, group, options, chose, settings, closed }
}

const shown = (picks: Picks, chosen: RouteChoice | null, ladders: LaddersOffered) => shownOn(picks, chosen, ladders, OPENS_ON_ROUTE)

const READ = (pickable: Pickable): Picks => ({ kind: "read", pickable })

const picked = (program: string, model: string | null, effort: string | null): RouteChoice => ({
  kind: "picked",
  picked: { program: ProgramName.spelled(program), model: model === null ? null : ModelId.spelled(model), effort: effort === null ? null : Effort.spelled(effort) },
})

describe("the route picker", () => {
  test("lists the programs that are on by their names, the chosen program's models by the names it gave with the program's own choice first, and the chosen model's levels with the model's own first", () => {
    const { options, dialog } = shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "none")
    expect(options("Programs").map((one) => one?.split(" · ")[0])).toEqual(["work-pi", "spare"])
    expect(options("Models of work-pi")).toEqual(["the program's own choice", "Opus X", "Haiku X"])
    expect(options("Effort of Opus X")).toEqual(["the model's own", "low", "high"])
    expect(within(dialog).queryByRole("group", { name: "Ladders" })).toBeNull()
    expect(within(dialog).getAllByRole("option").filter((one) => one.getAttribute("data-chosen") !== null).map((one) => one.textContent?.split(" · ")[0])).toEqual(["work-pi", "Opus X", "high"])
  })

  test("pressing a model with levels shows its levels and chooses nothing; pressing a level chooses the program, the model and that level", () => {
    const { options, chose, dialog } = shown(READ(PICKS), null, "none")
    expect(within(dialog).queryByRole("group", { name: /^Effort/ })).toBeNull()
    fireEvent.click(within(dialog).getByRole("option", { name: "Opus X" }))
    expect([chose, options("Effort of Opus X")]).toEqual([[], ["the model's own", "low", "high"]])
    fireEvent.click(within(dialog).getByRole("option", { name: "low" }))
    expect(chose).toEqual([picked("work-pi", "opus-x", "low")])
  })

  test("a model with no levels shows no effort choice and is chosen at once; so is the program's own choice", () => {
    const { chose, dialog } = shown(READ(PICKS), null, "none")
    fireEvent.click(within(dialog).getByRole("option", { name: "Haiku X" }))
    expect(within(dialog).queryByRole("group", { name: /^Effort/ })).toBeNull()
    fireEvent.click(within(dialog).getByRole("option", { name: "the program's own choice" }))
    expect(chose).toEqual([picked("work-pi", "haiku-x", null), picked("work-pi", null, null)])
  })

  test("a program never asked says so and still offers its own choice", () => {
    const { group, dialog, chose } = shown(READ(PICKS), null, "none")
    fireEvent.click(within(dialog).getByRole("option", { name: /^spare/ }))
    expect(within(group("Models of spare")).getByText("spare has not been asked for its models yet.")).toBeDefined()
    expect(within(group("Models of spare")).getAllByRole("option").map((one) => one.textContent)).toEqual(["the program's own choice"])
    fireEvent.click(within(dialog).getByRole("option", { name: "the program's own choice" }))
    expect(chose).toEqual([picked("spare", null, null)])
  })

  test("a program whose last ask failed says why in its words, and offers its last list when there is one", () => {
    const failed = (listing: PickEntry["models"]): Pickable => ({ entries: [entry("work-pi", true, listing)], ladders: [] })
    const without = shown(READ(failed({ listed: null, failed: { why: "signed out of the provider", at: AT } })), null, "none")
    expect(within(without.group("Models of work-pi")).getByText("work-pi's last ask for its models failed: signed out of the provider")).toBeDefined()
    expect(without.options("Models of work-pi")).toEqual(["the program's own choice"])
    cleanup()
    const withList = shown(READ(failed({ listed: { models: [OPUS], at: AT }, failed: { why: "timed out", at: AT } })), null, "none")
    expect(within(withList.group("Models of work-pi")).getByText("work-pi's last ask for its models failed: timed out")).toBeDefined()
    expect(withList.options("Models of work-pi")).toEqual(["the program's own choice", "Opus X"])
  })

  test("with no program on it says so and offers one press to the garden's settings", () => {
    const { dialog, settings } = shown(READ({ entries: [entry("old", false, null)], ladders: [] }), null, "none")
    expect(within(dialog).getByText("No program is on for this machine.")).toBeDefined()
    const press = within(dialog).getByRole("button", { name: "Open the garden's settings" })
    expect(press.querySelector("svg")).not.toBeNull()
    fireEvent.click(press)
    expect(settings).toEqual(["settings"])
  })

  test("where each ladder is allowed it lists the ladders the role may take and following the garden's ladder; each is chosen at once", () => {
    const { options, dialog, chose } = shown(READ(PICKS), { kind: "ladder", ladder: LadderName.spelled("solo") }, "each")
    expect(options("Ladders")).toEqual(["Follow the garden's ladder", "agents", "solo"])
    expect(within(dialog).getByRole("option", { name: "solo" }).getAttribute("data-chosen")).toBe("")
    fireEvent.click(within(dialog).getByRole("option", { name: "agents" }))
    fireEvent.click(within(dialog).getByRole("option", { name: "Follow the garden's ladder" }))
    expect(chose).toEqual([{ kind: "ladder", ladder: LadderName.spelled("agents") }, { kind: "garden" }])
  })

  test("where only the garden's ladder is allowed it is offered when the role may take a ladder, and not when it may take none", () => {
    const { options } = shown(READ(PICKS), null, "garden")
    expect(options("Ladders")).toEqual(["The garden's ladder"])
    cleanup()
    const none = shown(READ({ ...PICKS, ladders: [] }), null, "garden")
    expect(within(none.dialog).queryByRole("group", { name: "Ladders" })).toBeNull()
  })

  test("while it is read it says so, and a refused read says why", () => {
    expect(shown({ kind: "reading" }, null, "each").dialog.textContent).toContain("Reading what may be picked…")
    cleanup()
    expect(within(shown({ kind: "refused", why: "the link to devbox is down" }, null, "each").dialog).getByRole("alert").textContent).toBe("the link to devbox is down")
  })

  test("a program or a model being looked at carries no check: only what is chosen now does", () => {
    const { dialog } = shown(READ(PICKS), { kind: "garden" }, "each")
    fireEvent.click(within(dialog).getByRole("option", { name: "Opus X" }))
    expect(within(dialog).getAllByRole("option").filter((one) => one.getAttribute("data-chosen") !== null).map((one) => one.textContent)).toEqual(["Follow the garden's ladder"])
  })

  test("the ladders come first, and a press outside the picker closes it", () => {
    const { dialog, closed } = shown(READ(PICKS), null, "each")
    expect(within(dialog).getAllByRole("group").map((one) => one.getAttribute("aria-label"))).toEqual(["Ladders", "Programs", "Models of work-pi"])
    fireEvent.click(dialog)
    expect(closed).toEqual([])
    fireEvent.click(dialog.parentElement!)
    expect(closed).toEqual(["close"])
  })

  test("from the keyboard: arrows move over the rows, Enter presses the row under the cursor, Escape closes", () => {
    const { dialog, chose, closed, options } = shown(READ(PICKS), null, "each")
    const list = within(dialog).getByRole("listbox")
    expect(document.activeElement).toBe(list)
    const cursor = () => document.getElementById(list.getAttribute("aria-activedescendant") ?? "")?.textContent?.split(" · ")[0]
    expect(cursor()).toBe("Follow the garden's ladder")
    fireEvent.keyDown(list, { key: "ArrowDown" })
    expect(cursor()).toBe("agents")
    fireEvent.keyDown(list, { key: "ArrowUp" })
    fireEvent.keyDown(list, { key: "ArrowUp" })
    expect(cursor()).toBe("Haiku X")
    fireEvent.keyDown(list, { key: "Home" })
    for (const _ of [1, 2, 3, 4, 5, 6]) fireEvent.keyDown(list, { key: "ArrowDown" })
    expect(cursor()).toBe("Opus X")
    fireEvent.keyDown(list, { key: "Enter" })
    expect(options("Effort of Opus X")).toEqual(["the model's own", "low", "high"])
    expect(cursor()).toBe("the model's own")
    fireEvent.keyDown(list, { key: "ArrowDown" })
    fireEvent.keyDown(list, { key: "Enter" })
    expect(chose).toEqual([picked("work-pi", "opus-x", "low")])
    fireEvent.keyDown(list, { key: "Escape" })
    expect(closed).toEqual(["close"])
  })
})

describe("the route picker opened by /effort (from SessionSurface.tsx's thinking popover)", () => {
  test("it opens on the levels of the model the Tendy runs on, whatever is pinned, with the level in use under the cursor, and a level pressed is chosen for that model", () => {
    const opens: PickerOpens = { kind: "effort", program: ProgramName.spelled("work-pi"), model: ModelId.spelled("opus-x"), effort: Effort.spelled("high") }
    const { options, dialog, chose } = shownOn(READ(PICKS), { kind: "ladder", ladder: LadderName.spelled("agents") }, "each", opens)
    expect(options("Effort of Opus X")).toEqual(["the model's own", "low", "high"])
    expect(within(dialog).getByRole("option", { selected: true }).textContent).toBe("high")
    fireEvent.keyDown(dialog, { key: "ArrowUp" })
    fireEvent.keyDown(dialog, { key: "Enter" })
    expect(chose).toEqual([picked("work-pi", "opus-x", "low")])
  })

  test("with no level in use the model's own is under the cursor", () => {
    const opens: PickerOpens = { kind: "effort", program: ProgramName.spelled("work-pi"), model: ModelId.spelled("opus-x"), effort: null }
    const { dialog } = shownOn(READ(PICKS), null, "none", opens)
    expect(within(dialog).getByRole("option", { selected: true }).textContent).toBe("the model's own")
  })
})

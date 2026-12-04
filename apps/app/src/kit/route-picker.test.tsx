import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react"

import { Effort, LadderName, ModelId, ProgramName, type ModelOffer, type Pickable, OWN_SIGN_IN, type PickAccount, type PickEntry, type RecentModel } from "../../../../packages/protocol/src/index"
import { heldRecents, pickerHost, UNSAID } from "../../test-support/picker"
import { FOUR_KINDS, markBeside, markOf, PLAIN } from "../../test-support/program-marks"
import { modelMatches, NOT_STARTED, OPENS_ON_ROUTE, pickedWords, RoutePicker, type LaddersOffered, type PickerOpens, type Picks, type RouteChoice, type RunsNow } from "./route-picker"

afterEach(cleanup)

const AT = "2026-11-18T09:00:00.000Z"

const offer = (id: string, name: string, efforts: readonly string[]): ModelOffer => ({ id: ModelId.spelled(id), name, efforts: efforts.map((one) => Effort.spelled(one)), defaultEffort: null, preferred: false, ...UNSAID })

const OPUS = offer("opus-x", "Opus X", ["low", "high"])
const HAIKU = offer("haiku-x", "Haiku X", [])

const entry = (name: string, on: boolean, models: PickEntry["models"]): PickEntry => ({ name: ProgramName.spelled(name), kind: "pi", shown: name, on, models, accounts: [] })

const listed = (models: readonly ModelOffer[]): PickEntry["models"] => ({ listed: { models, at: AT }, failed: null })

const PICKS: Pickable = {
  entries: [entry("work-pi", true, listed([OPUS, HAIKU])), entry("spare", true, null), entry("old", false, listed([OPUS]))],
  ladders: [LadderName.spelled("agents"), LadderName.spelled("solo")], maps: [],
}

type Around = { readonly recent: readonly RecentModel[]; readonly now: RunsNow }

const QUIET: Around = { recent: [], now: NOT_STARTED }

const shownOn = (picks: Picks, chosen: RouteChoice | null, ladders: LaddersOffered, opens: PickerOpens, around: Around) => {
  const chose: RouteChoice[] = []
  const settings: string[] = []
  const closed: string[] = []
  const noted: RecentModel[] = []
  const view = render(
    <RoutePicker
      title="Runs on"
      picks={picks}
      chosen={chosen}
      now={around.now}
      ladders={ladders}
      opens={opens}
      host={pickerHost(heldRecents(around.recent, noted))}
      onModel={null}
      onChoose={(choice) => chose.push(choice)}
      onSettings={() => settings.push("settings")}
      onClose={() => closed.push("close")}
    />,
  )
  const dialog = view.getByRole("dialog", { name: "Runs on" })
  const group = (name: string) => within(dialog).getByRole("group", { name })
  const options = (name: string) => within(group(name)).getAllByRole("option").map((one) => one.textContent)
  const direct = (name: string) => within(group(name)).getAllByRole("option").filter((one) => one.parentElement?.closest('[role="group"]') === group(name)).map((one) => one.textContent)
  const ticked = () => within(dialog).getAllByRole("option").filter((one) => one.getAttribute("data-chosen") !== null).map((one) => one.textContent)
  return { view, dialog, group, options, direct, ticked, chose, settings, closed, noted }
}

const shown = (picks: Picks, chosen: RouteChoice | null, ladders: LaddersOffered) => shownOn(picks, chosen, ladders, OPENS_ON_ROUTE, QUIET)

const READ = (pickable: Pickable): Picks => ({ kind: "read", pickable })

const picked = (program: string, model: string | null, effort: string | null): RouteChoice => ({
  kind: "picked",
  picked: { program: ProgramName.spelled(program), credential: OWN_SIGN_IN, model: model === null ? null : ModelId.spelled(model), effort: effort === null ? null : Effort.spelled(effort) },
})

const runs = (program: string, words: string, held: string | null): RunsNow => ({ kind: "runs", program: ProgramName.spelled(program), words, held })

describe("the route picker", () => {
  test("lists the programs that are on by their names, the picked program's models open under it with the program's own choice first, and the picked model's levels under it with the model's own first; the one tick is on the level picked", () => {
    const { direct, options, dialog, ticked } = shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "none")
    expect(direct("Programs").map((one) => one?.split(" · ")[0])).toEqual(["work-pi", "spare"])
    expect(options("Models of work-pi")).toEqual(["the program's own choice", "Opus X", "the model's own", "low", "high", "Haiku X"])
    expect(options("Effort of Opus X")).toEqual(["the model's own", "low", "high"])
    expect(within(dialog).queryByRole("group", { name: "Fallbacks" })).toBeNull()
    expect(ticked()).toEqual(["high"])
  })

  test("a model picked with no levels carries the tick itself; so does the program's own choice", () => {
    expect(shown(READ(PICKS), picked("work-pi", "haiku-x", null), "none").ticked()).toEqual(["Haiku X"])
    cleanup()
    expect(shown(READ(PICKS), picked("work-pi", null, null), "none").ticked()).toEqual(["the program's own choice"])
  })

  test("pressing a model with levels shows its levels and chooses nothing; pressing a level chooses the program, the model and that level", () => {
    const { options, chose, dialog } = shown(READ(PICKS), null, "none")
    expect(within(dialog).queryByRole("group", { name: /^Effort/ })).toBeNull()
    fireEvent.click(within(dialog).getByRole("option", { name: "Opus X" }))
    expect([chose, options("Effort of Opus X")]).toEqual([[], ["the model's own", "low", "high"]])
    fireEvent.click(within(dialog).getByRole("option", { name: "low" }))
    expect(chose).toEqual([picked("work-pi", "opus-x", "low")])
  })

  test("a model pressed draws its levels right under its own row with the cursor on the first, and the keys move over the rows in the order they are drawn", () => {
    const { dialog } = shown(READ(PICKS), null, "none")
    fireEvent.click(within(dialog).getByRole("option", { name: "Opus X" }))
    const drawn = within(dialog).getAllByRole("option").map((one) => one.textContent?.split(" · ")[0])
    expect(drawn).toEqual(["work-pi", "the program's own choice", "Opus X", "the model's own", "low", "high", "Haiku X", "spare"])
    expect(within(dialog).getByRole("option", { selected: true }).textContent).toBe("the model's own")
    const list = within(dialog).getByRole("listbox")
    const walked = drawn.map(() => {
      fireEvent.keyDown(list, { key: "ArrowDown" })
      return within(dialog).getByRole("option", { selected: true }).textContent?.split(" · ")[0]
    })
    expect(walked).toEqual(["low", "high", "Haiku X", "spare", "work-pi", "the program's own choice", "Opus X", "the model's own"])
  })

  test("the row under the cursor is brought into view each time the cursor moves", () => {
    const { dialog } = shown(READ(PICKS), null, "none")
    const scrolled: string[] = []
    within(dialog).getAllByRole("option").forEach((row) => {
      row.scrollIntoView = () => void scrolled.push(row.textContent?.split(" · ")[0] ?? "")
    })
    const list = within(dialog).getByRole("listbox")
    fireEvent.keyDown(list, { key: "ArrowDown" })
    fireEvent.keyDown(list, { key: "End" })
    expect(scrolled).toEqual(["the program's own choice", "spare"])
  })

  test("a level under the cursor brings all of its model's levels into view, not the one row", () => {
    const { dialog } = shown(READ(PICKS), null, "none")
    fireEvent.click(within(dialog).getByRole("option", { name: "Opus X" }))
    const scrolled: string[] = []
    const levels = within(dialog).getByRole("group", { name: "Effort of Opus X" })
    levels.scrollIntoView = () => void scrolled.push("Effort of Opus X")
    within(levels).getAllByRole("option").forEach((row) => {
      row.scrollIntoView = () => void scrolled.push(row.textContent ?? "")
    })
    fireEvent.keyDown(within(dialog).getByRole("listbox"), { key: "ArrowDown" })
    expect(scrolled).toEqual(["Effort of Opus X"])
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
    const failed = (listing: PickEntry["models"]): Pickable => ({ entries: [entry("work-pi", true, listing)], ladders: [], maps: [] })
    const without = shown(READ(failed({ listed: null, failed: { why: "signed out of the provider", at: AT } })), null, "none")
    expect(within(without.group("Models of work-pi")).getByText("work-pi's last ask for its models failed: signed out of the provider")).toBeDefined()
    expect(without.options("Models of work-pi")).toEqual(["the program's own choice"])
    cleanup()
    const withList = shown(READ(failed({ listed: { models: [OPUS], at: AT }, failed: { why: "timed out", at: AT } })), null, "none")
    expect(within(withList.group("Models of work-pi")).getByText("work-pi's last ask for its models failed: timed out")).toBeDefined()
    expect(withList.options("Models of work-pi")).toEqual(["the program's own choice", "Opus X"])
  })

  test("a list of models carries no caption: neither when it was listed nor when a change lands", () => {
    const { group } = shown(READ(PICKS), null, "none")
    expect([...group("Models of work-pi").querySelectorAll("p")].map((one) => one.textContent)).toEqual([])
  })

  test("with no program on it says so and offers one press to the garden's settings", () => {
    const { dialog, settings } = shown(READ({ entries: [entry("old", false, null)], ladders: [], maps: [] }), null, "none")
    expect(within(dialog).getByText("No program is on for this machine.")).toBeDefined()
    const press = within(dialog).getByRole("button", { name: "Open the garden's settings" })
    expect(press.querySelector("svg")).not.toBeNull()
    fireEvent.click(press)
    expect(settings).toEqual(["settings"])
  })

  test("where each map is allowed and the garden has more than one, following the garden's and following each map by its name are offered; each is chosen at once", () => {
    const { options, ticked, dialog, chose } = shown(READ(PICKS), { kind: "ladder", ladder: LadderName.spelled("solo") }, "each")
    expect(options("Fallbacks")).toEqual(["Follow the garden's fallbacks", "Follow agents", "Follow solo"])
    expect(ticked()).toEqual(["Follow solo"])
    fireEvent.click(within(dialog).getByRole("option", { name: "Follow agents" }))
    fireEvent.click(within(dialog).getByRole("option", { name: "Follow the garden's fallbacks" }))
    expect(chose).toEqual([{ kind: "ladder", ladder: LadderName.spelled("agents") }, { kind: "garden" }])
  })

  test("with one map, the only fallback row is the choice to follow it", () => {
    expect(shown(READ({ ...PICKS, ladders: [LadderName.spelled("agents")] }), null, "each").options("Fallbacks")).toEqual(["Follow the garden's fallbacks"])
  })

  test("where only the garden's fallbacks are allowed they are offered when the role may take a map, and not when it may take none", () => {
    const { options } = shown(READ(PICKS), null, "garden")
    expect(options("Fallbacks")).toEqual(["Follow the garden's fallbacks"])
    cleanup()
    const none = shown(READ({ ...PICKS, ladders: [] }), null, "garden")
    expect(within(none.dialog).queryByRole("group", { name: "Fallbacks" })).toBeNull()
  })

  test("while it is read it says so, and a refused read says why", () => {
    expect(shown({ kind: "reading" }, null, "each").dialog.textContent).toContain("Reading what may be picked…")
    cleanup()
    expect(within(shown({ kind: "refused", why: "the link to the shed is down" }, null, "each").dialog).getByRole("alert").textContent).toBe("the link to the shed is down")
  })

  test("every row's words, its program, model and facts, show whole and wrap: none ends in an ellipsis", () => {
    const { dialog } = shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "each")
    const spans = within(dialog).getAllByRole("option").flatMap((one) => [...one.querySelectorAll("span")])
    expect([spans.length > 0, spans.filter((one) => one.classList.contains("truncate")).length]).toEqual([true, 0])
  })

  test("a program or a model being looked at carries no check: only what is chosen now does", () => {
    const { dialog, ticked } = shown(READ(PICKS), { kind: "garden" }, "each")
    fireEvent.click(within(dialog).getByRole("option", { name: "Opus X" }))
    expect(ticked()).toEqual(["Follow the garden's fallbacks"])
  })

  test("following the fallbacks stays above the list whatever it scrolls to, so a held pick can always go back to it; the one line between them is drawn only when both are there", () => {
    const { dialog } = shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "each")
    const list = dialog.querySelector("[data-picker-list]")!
    expect([list.contains(within(dialog).getByRole("group", { name: "Fallbacks" })), list.contains(within(dialog).getByRole("group", { name: "Programs" }))]).toEqual([false, true])
    const lines = () => [...dialog.querySelectorAll('[role="listbox"] *')].filter((one) => /\bborder-[tb]\b/.test(one.className))
    expect(lines()).toEqual([within(dialog).getByRole("group", { name: "Fallbacks" }).parentElement!])
    cleanup()
    const none = shown(READ(PICKS), null, "none")
    expect([...none.dialog.querySelectorAll('[role="listbox"] *')].filter((one) => /\bborder-[tb]\b/.test(one.className))).toEqual([])
  })

  test("following the fallbacks comes first, then the programs under their heading, and a press outside the picker closes it", () => {
    const { dialog, closed } = shown(READ(PICKS), null, "each")
    expect(within(dialog).getAllByRole("group").map((one) => one.getAttribute("aria-label"))).toEqual(["Fallbacks", "Programs", "Models of work-pi"])
    expect(within(dialog).getByText("Programs").getAttribute("aria-hidden")).toBe("true")
    expect(within(dialog).queryByText("Fallbacks")).toBeNull()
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
    expect(cursor()).toBe("Follow the garden's fallbacks")
    fireEvent.keyDown(list, { key: "ArrowDown" })
    expect(cursor()).toBe("Follow agents")
    fireEvent.keyDown(list, { key: "ArrowUp" })
    fireEvent.keyDown(list, { key: "ArrowUp" })
    expect(cursor()).toBe("spare")
    fireEvent.keyDown(list, { key: "Home" })
    for (const _ of [1, 2, 3, 4, 5]) fireEvent.keyDown(list, { key: "ArrowDown" })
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

describe("where the Tendy runs now", () => {
  test("the picker opens on what it runs on, said once in the words of the composer's press, with the program it runs on open", () => {
    const { dialog, direct, ticked } = shownOn(READ(PICKS), { kind: "garden" }, "each", OPENS_ON_ROUTE, { ...QUIET, now: runs("spare", "spare · the program's own choice", null) })
    const said = dialog.querySelector("[data-runs-now]")
    expect(said?.textContent).toBe("spare · the program's own choice")
    expect(direct("Programs").filter((one) => one?.startsWith("spare"))).toEqual(["spare · not asked yet"])
    expect(within(dialog).getByRole("option", { name: /^spare/ }).getAttribute("data-opened")).toBe("")
    expect(ticked()).toEqual(["Follow the garden's fallbacks"])
  })

  test("held by a limit, the account's limit is said under where it runs", () => {
    const { dialog } = shownOn(READ(PICKS), null, "each", OPENS_ON_ROUTE, { ...QUIET, now: runs("work-pi", "work-pi · Opus X · high", "seat one hit its five-hour window; held until 3:00 PM.") })
    expect([...(dialog.querySelector("[data-runs-now]")?.querySelectorAll("p") ?? [])].map((one) => one.textContent)).toEqual(["work-pi · Opus X · high", "seat one hit its five-hour window; held until 3:00 PM."])
  })

  test("a Tendy not started yet says nothing of where it runs", () => {
    expect(shown(READ(PICKS), null, "each").dialog.querySelector("[data-runs-now]")).toBeNull()
  })
})

describe("searching the models (from combined-model-picker.tsx and model-menu.tsx)", () => {
  const SONNET = offer("lab/sonnet-x", "Sonnet X", [])
  const SEARCHED: Pickable = { entries: [entry("work-pi", true, listed([OPUS, HAIKU, SONNET])), entry("spare", true, listed([OPUS]))], ladders: [LadderName.spelled("agents")], maps: [] }
  const work = ProgramName.spelled("work-pi")

  test("every word typed must be in the model's name, its id, or the program and id together, in any case", () => {
    expect([modelMatches(OPUS, work, ""), modelMatches(OPUS, work, "opus"), modelMatches(OPUS, work, "X OPUS"), modelMatches(OPUS, work, "opus-x"), modelMatches(OPUS, work, "work-pi/opus"), modelMatches(OPUS, work, "opus haiku")]).toEqual([true, true, true, true, true, false])
    expect([modelMatches(SONNET, work, "lab/son"), modelMatches(SONNET, work, "pi/lab"), modelMatches(SONNET, work, "  sonnet   x ")]).toEqual([true, true, true])
  })

  test("typing finds the matching models across every program, each under its program; the program's own choice, the programs and following the fallbacks stay", () => {
    const { dialog, options, direct } = shown(READ(SEARCHED), null, "each")
    fireEvent.change(within(dialog).getByRole("searchbox", { name: "Search models" }), { target: { value: "x opus" } })
    expect([options("Models of work-pi"), options("Models of spare")]).toEqual([
      ["the program's own choice", "Opus X"],
      ["the program's own choice", "Opus X"],
    ])
    expect(direct("Programs").map((one) => one?.split(" · ")[0])).toEqual(["work-pi", "spare"])
    expect(options("Fallbacks")).toEqual(["Follow the garden's fallbacks"])
  })

  test("nothing found reads No matching models", () => {
    const { dialog, group, options } = shown(READ(SEARCHED), null, "none")
    fireEvent.change(within(dialog).getByRole("searchbox", { name: "Search models" }), { target: { value: "gemma" } })
    expect(within(group("Models of work-pi")).getByText("No matching models")).toBeDefined()
    expect(options("Models of work-pi")).toEqual(["the program's own choice"])
  })

  test("the words clear when another program is shown, and when the picker opens again", () => {
    const { dialog, view } = shown(READ(SEARCHED), null, "none")
    const field = () => within(dialog).getByRole("searchbox", { name: "Search models" }) as HTMLInputElement
    fireEvent.change(field(), { target: { value: "opus" } })
    fireEvent.click(within(dialog).getByRole("option", { name: /^spare/ }))
    expect(field().value).toBe("")
    fireEvent.change(field(), { target: { value: "opus" } })
    view.unmount()
    const again = shown(READ(SEARCHED), null, "none")
    expect((within(again.dialog).getByRole("searchbox", { name: "Search models" }) as HTMLInputElement).value).toBe("")
  })

  test("from the field the arrows, Home, End, Enter and Escape work; the cursor starts on the first match and a space is typed, not pressed", () => {
    const { dialog, chose, closed } = shown(READ(SEARCHED), null, "each")
    const list = within(dialog).getByRole("listbox")
    const field = within(dialog).getByRole("searchbox", { name: "Search models" })
    const cursor = () => document.getElementById(list.getAttribute("aria-activedescendant") ?? "")?.textContent?.split(" · ")[0]
    fireEvent.change(field, { target: { value: "x" } })
    expect(cursor()).toBe("Opus X")
    fireEvent.keyDown(field, { key: "ArrowDown" })
    expect(cursor()).toBe("Haiku X")
    fireEvent.keyDown(field, { key: "End" })
    expect(cursor()).toBe("Opus X")
    fireEvent.keyDown(field, { key: "Home" })
    expect(cursor()).toBe("Follow the garden's fallbacks")
    for (const _ of [1, 2, 3, 4, 5]) fireEvent.keyDown(field, { key: "ArrowDown" })
    expect(cursor()).toBe("Sonnet X")
    fireEvent.keyDown(field, { key: " " })
    expect(chose).toEqual([])
    fireEvent.keyDown(field, { key: "Enter" })
    expect(chose).toEqual([picked("work-pi", "lab/sonnet-x", null)])
    fireEvent.keyDown(field, { key: "Escape" })
    expect(closed).toEqual(["close"])
  })
})

describe("the models picked lately lead (from SessionSurface.tsx)", () => {
  const recent = (program: string, model: string): RecentModel => ({ program: ProgramName.spelled(program), model: ModelId.spelled(model) })
  const SONNET = offer("lab/sonnet-x", "Sonnet X", [])
  const THREE: Pickable = { entries: [entry("work-pi", true, listed([OPUS, HAIKU, SONNET])), entry("spare", true, listed([OPUS, HAIKU]))], ladders: [LadderName.spelled("agents")], maps: [] }

  test("a program's recent models lead its list newest first, after its own choice, then the rest in the list's order; another program's recents and models it no longer lists are passed over", async () => {
    const around: Around = { ...QUIET, recent: [recent("spare", "opus-x"), recent("work-pi", "lab/sonnet-x"), recent("work-pi", "gone-x"), recent("work-pi", "haiku-x")] }
    const { options, dialog } = shownOn(READ(THREE), null, "none", OPENS_ON_ROUTE, around)
    await act(async () => {})
    expect(options("Models of work-pi")).toEqual(["the program's own choice", "Sonnet X", "Haiku X", "Opus X"])
    fireEvent.click(within(dialog).getByRole("option", { name: /^spare/ }))
    expect(options("Models of spare")).toEqual(["the program's own choice", "Opus X", "Haiku X"])
  })

  test("a pick of a model is recorded with its program, whether chosen at once or through its level; the program's own choice and following the fallbacks record nothing", async () => {
    const { dialog, noted, chose } = shownOn(READ(THREE), null, "each", OPENS_ON_ROUTE, QUIET)
    fireEvent.click(within(dialog).getByRole("option", { name: "Haiku X" }))
    fireEvent.click(within(dialog).getByRole("option", { name: "the program's own choice" }))
    fireEvent.click(within(dialog).getByRole("option", { name: "Follow the garden's fallbacks" }))
    fireEvent.click(within(dialog).getByRole("option", { name: "Opus X" }))
    fireEvent.click(within(dialog).getByRole("option", { name: "high" }))
    expect(noted).toEqual([recent("work-pi", "haiku-x"), recent("work-pi", "opus-x")])
    expect(chose).toHaveLength(4)
  })
})

describe("what a row says of its model (from model-menu.tsx)", () => {
  const WIDE: ModelOffer = { ...offer("router/lab/wide", "Wide", []), route: "router/lab", price: { input: 3, output: 15 }, context: 200000, output: 64000, reasoning: true, images: true }
  const PRICED: ModelOffer = { ...offer("local/small", "Small", []), price: { input: 0.8, output: 4 }, reasoning: false, images: false }
  const DETAILED: Pickable = { entries: [entry("work-pi", true, listed([WIDE, PRICED, HAIKU]))], ladders: [], maps: [] }

  test("under the name, on one line, the route it goes through and its price per million tokens in and out, a part of a dollar in cents; on hover, its context, the most it writes, Reasoning and Images", () => {
    const { dialog } = shown(READ(DETAILED), null, "none")
    const wide = within(dialog).getByRole("option", { name: "Wide" })
    expect([...wide.querySelectorAll("[data-row-facts]")].map((one) => one.textContent)).toEqual(["router/lab · $3 in · $15 out / 1M"])
    expect(wide.getAttribute("title")).toBe("Context 200,000 tokens · Output up to 64,000 tokens · Reasoning · Images")
    expect(wide.getAttribute("aria-description")).toBe("router/lab · $3 in · $15 out / 1M · Context 200,000 tokens · Output up to 64,000 tokens · Reasoning · Images")
    const small = within(dialog).getByRole("option", { name: "Small" })
    expect([[...small.querySelectorAll("[data-row-facts]")].map((one) => one.textContent), small.getAttribute("title")]).toEqual([["$0.80 in · $4 out / 1M"], null])
  })

  test("a row with nothing known is drawn as before: its name alone, one line high", () => {
    const { dialog } = shown(READ(DETAILED), null, "none")
    const haiku = within(dialog).getByRole("option", { name: "Haiku X" })
    expect([haiku.textContent, haiku.getAttribute("title"), haiku.getAttribute("aria-description"), haiku.className.includes("h-8")]).toEqual(["Haiku X", null, null, true])
  })
})

describe("the route picker opened by /effort (from SessionSurface.tsx's thinking popover)", () => {
  test("it opens on the levels of the model the Tendy runs on, whatever is pinned, with the level in use under the cursor, and a level pressed is chosen for that model", () => {
    const opens: PickerOpens = { kind: "effort", program: ProgramName.spelled("work-pi"), model: ModelId.spelled("opus-x"), effort: Effort.spelled("high") }
    const { options, dialog, chose } = shownOn(READ(PICKS), { kind: "ladder", ladder: LadderName.spelled("agents") }, "each", opens, QUIET)
    expect(options("Effort of Opus X")).toEqual(["the model's own", "low", "high"])
    expect(within(dialog).getByRole("option", { selected: true }).textContent).toBe("high")
    fireEvent.keyDown(dialog, { key: "ArrowUp" })
    fireEvent.keyDown(dialog, { key: "Enter" })
    expect(chose).toEqual([picked("work-pi", "opus-x", "low")])
  })

  test("with no level in use the model's own is under the cursor", () => {
    const opens: PickerOpens = { kind: "effort", program: ProgramName.spelled("work-pi"), model: ModelId.spelled("opus-x"), effort: null }
    const { dialog } = shownOn(READ(PICKS), null, "none", opens, QUIET)
    expect(within(dialog).getByRole("option", { selected: true }).textContent).toBe("the model's own")
  })
})

describe("which account a pick runs on (from CredentialSettings.tsx and ladder-row.tsx)", () => {
  const ACCOUNTED: Pickable = {
    entries: [{ ...entry("work-pi", true, listed([OPUS, HAIKU])), accounts: [{ kind: "tag", name: "team" }, { kind: "home", name: "night" }] }, entry("spare", true, null)],
    ladders: [],
    maps: [],
  }
  const onAccount = (program: string, credential: PickAccount, model: string | null, effort: string | null): RouteChoice => {
    const plain = picked(program, model, effort)
    return plain.kind === "picked" ? { kind: "picked", picked: { ...plain.picked, credential } } : plain
  }

  test("a program with an account added on the machine is offered once on each, the machine's own sign-in first; pressing one opens its models, and a model pressed then carries that account", () => {
    const { direct, dialog, chose, group, ticked } = shown(READ(ACCOUNTED), null, "none")
    expect(direct("Programs")).toEqual(["work-pi · the machine's own sign-in", "work-pi · key tag team", "work-pi · night", "spare · not asked yet"])
    expect(ticked()).toEqual([])
    fireEvent.click(within(dialog).getByRole("option", { name: "work-pi · key tag team" }))
    expect(chose).toEqual([])
    fireEvent.click(within(group("Models of work-pi on key tag team")).getByRole("option", { name: "Haiku X" }))
    expect(chose).toEqual([onAccount("work-pi", { kind: "tag", name: "team" }, "haiku-x", null)])
  })

  test("a program with no account added is offered once, and a pick on it runs on the machine's own sign-in", () => {
    const { dialog, chose, ticked } = shown(READ(ACCOUNTED), onAccount("work-pi", { kind: "home", name: "night" }, null, null), "none")
    expect(ticked()).toEqual(["the program's own choice"])
    expect(within(dialog).getByRole("option", { name: "work-pi · night" }).getAttribute("data-opened")).toBe("")
    fireEvent.click(within(dialog).getByRole("option", { name: /^spare/ }))
    fireEvent.click(within(dialog).getByRole("option", { name: "the program's own choice" }))
    expect(chose).toEqual([picked("spare", null, null)])
  })

  test("following the fallbacks, the one tick is on following them: no account, program or model the Tendy is not running on is ticked", () => {
    const { ticked } = shown(READ({ ...ACCOUNTED, ladders: [LadderName.spelled("agents"), LadderName.spelled("solo")] }), { kind: "garden" }, "each")
    expect(ticked()).toEqual(["Follow the garden's fallbacks"])
  })

  test("following the fallbacks on a program with accounts, none of its accounts is opened as if it were the one in use", () => {
    const { dialog, ticked } = shownOn(READ(ACCOUNTED), { kind: "garden" }, "each", OPENS_ON_ROUTE, { ...QUIET, now: runs("work-pi", "work-pi · Opus X · high", null) })
    expect(dialog.querySelectorAll("[data-opened]").length).toBe(0)
    expect(ticked()).toEqual(["Follow the garden's fallbacks"])
  })

  test("a pick on an account ticks one row, the level picked, and nothing else", () => {
    const { ticked } = shown(READ(ACCOUNTED), onAccount("work-pi", { kind: "home", name: "night" }, "opus-x", "high"), "each")
    expect(ticked()).toEqual(["high"])
  })

  test("the cursor opens on the row ticked, so no other row is lit as if it were chosen", () => {
    const { dialog } = shown(READ({ ...ACCOUNTED, ladders: [LadderName.spelled("agents")] }), onAccount("work-pi", { kind: "home", name: "night" }, "opus-x", "high"), "each")
    expect(within(dialog).getByRole("option", { selected: true }).textContent).toBe("high")
  })

  test("a pick on an account names it after the program; on the machine's own sign-in it names none", () => {
    const words = [onAccount("work-pi", { kind: "tag", name: "team" }, "opus-x", "high"), picked("work-pi", "opus-x", "high")].map((one) => (one.kind === "picked" ? pickedWords(one.picked, ACCOUNTED.entries) : ""))
    expect(words).toEqual(["work-pi · key tag team · Opus X · high", "work-pi · Opus X · high"])
  })
})

describe("the route picker draws each program's mark", () => {
  const MARKED: Pickable = {
    entries: [
      { ...entry("claude-code-devbox", true, listed([OPUS])), kind: "claude-code" },
      { ...entry("codex", true, null), kind: "codex" },
      { ...entry("pi", true, null), kind: "pi" },
      { ...entry("opencode", true, null), kind: "opencode" },
      { ...entry("my-own", true, null), kind: "my-own-agent" },
    ],
    ladders: [],
    maps: [],
  }

  test("beside each program's name, the mark of its kind, and the plain glyph for a kind Tend has no mark for, while the row is still read by its name", () => {
    const { group, direct } = shown(READ(MARKED), picked("claude-code-devbox", null, null), "none")
    const rows = within(group("Programs")).getAllByRole("option").filter((one) => direct("Programs").includes(one.textContent))
    expect(rows.map(markBeside)).toEqual([...FOUR_KINDS.map(markOf), PLAIN])
    expect(new Set(FOUR_KINDS.map(markOf)).has(PLAIN)).toBe(false)
    expect(within(group("Programs")).getByRole("option", { name: /^claude-code-devbox/ })).toBeDefined()
  })

  test("the models open right under their program's row, with nothing over them that says the program's name again", () => {
    const { dialog, group } = shown(READ(MARKED), picked("claude-code-devbox", null, null), "none")
    expect(within(dialog).queryByText("Models of claude-code-devbox")).toBeNull()
    expect(within(dialog).getByRole("option", { name: /^claude-code-devbox/ }).nextElementSibling?.contains(group("Models of claude-code-devbox"))).toBe(true)
  })

  test("where it runs now carries its program's mark", () => {
    const { dialog } = shownOn(READ(MARKED), null, "none", OPENS_ON_ROUTE, { ...QUIET, now: runs("codex", "codex · the program's own choice", null) })
    expect(markBeside(dialog.querySelector("[data-runs-now]") as HTMLElement)).toBe(markOf("codex"))
  })
})

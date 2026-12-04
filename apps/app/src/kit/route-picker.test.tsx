import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react"

import { Effort, LadderName, ModelId, ProgramName, type ModelOffer, type Pickable, OWN_SIGN_IN, type PickAccount, type PickEntry, type RecentModel } from "../../../../packages/protocol/src/index"
import { heldRecents, pickerHost, UNSAID } from "../../test-support/picker"
import { FOUR_KINDS, markBeside, markOf, PLAIN } from "../../test-support/program-marks"
import { modelMatches, OPENS_ON_ROUTE, pickedWords, RoutePicker, type LaddersOffered, type PickerOpens, type Picks, type RouteChoice } from "./route-picker"

afterEach(cleanup)

const AT = "2026-11-18T09:00:00.000Z"

const offer = (id: string, name: string, efforts: readonly string[]): ModelOffer => ({ id: ModelId.spelled(id), name, efforts: efforts.map((one) => Effort.spelled(one)), defaultEffort: null, preferred: false, ...UNSAID })

const OPUS = offer("opus-x", "Opus X", ["low", "high"])
const HAIKU = offer("haiku-x", "Haiku X", [])

const entry = (name: string, on: boolean, models: PickEntry["models"]): PickEntry => ({ name: ProgramName.spelled(name), kind: "pi", shown: name, on, models, accounts: [] })

const listed = (models: readonly ModelOffer[]): PickEntry["models"] => ({ listed: { models, at: AT }, failed: null })

const PICKS: Pickable = {
  entries: [entry("work-pi", true, listed([OPUS, HAIKU])), entry("spare", true, null), entry("old", false, listed([OPUS]))],
  ladders: [LadderName.spelled("agents"), LadderName.spelled("solo")],
}

type Around = { readonly now: number; readonly recent: readonly RecentModel[]; readonly working: boolean }

const QUIET: Around = { now: Date.parse(AT), recent: [], working: false }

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
      ladders={ladders}
      opens={opens}
      host={pickerHost(around.now, heldRecents(around.recent, noted))}
      working={around.working}
      onModel={null}
      onChoose={(choice) => chose.push(choice)}
      onSettings={() => settings.push("settings")}
      onClose={() => closed.push("close")}
    />,
  )
  const dialog = view.getByRole("dialog", { name: "Runs on" })
  const group = (name: string) => within(dialog).getByRole("group", { name })
  const options = (name: string) => within(group(name)).getAllByRole("option").map((one) => one.textContent)
  return { view, dialog, group, options, chose, settings, closed, noted }
}

const shown = (picks: Picks, chosen: RouteChoice | null, ladders: LaddersOffered) => shownOn(picks, chosen, ladders, OPENS_ON_ROUTE, QUIET)

const READ = (pickable: Pickable): Picks => ({ kind: "read", pickable })

const picked = (program: string, model: string | null, effort: string | null): RouteChoice => ({
  kind: "picked",
  picked: { program: ProgramName.spelled(program), credential: OWN_SIGN_IN, model: model === null ? null : ModelId.spelled(model), effort: effort === null ? null : Effort.spelled(effort) },
})

describe("the route picker", () => {
  test("lists the programs that are on by their names, the chosen program's models by the names it gave with the program's own choice first, and the chosen model's levels with the model's own first", () => {
    const { options, dialog } = shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "none")
    expect(options("Programs").map((one) => one?.split(" · ")[0])).toEqual(["work-pi", "spare"])
    expect(options("Models of work-pi")).toEqual(["the program's own choice", "Opus X", "the model's own", "low", "high", "Haiku X"])
    expect(options("Effort of Opus X")).toEqual(["the model's own", "low", "high"])
    expect(within(dialog).queryByRole("group", { name: "Fallbacks" })).toBeNull()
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

  test("a model pressed draws its levels right under its own row with the cursor on the first, and the keys move over the rows in the order they are drawn", () => {
    const { dialog } = shown(READ(PICKS), null, "none")
    fireEvent.click(within(dialog).getByRole("option", { name: "Opus X" }))
    const drawn = within(dialog).getAllByRole("option").map((one) => one.textContent?.split(" · ")[0])
    expect(drawn).toEqual(["work-pi", "spare", "the program's own choice", "Opus X", "the model's own", "low", "high", "Haiku X"])
    expect(within(dialog).getByRole("option", { selected: true }).textContent).toBe("the model's own")
    const list = within(dialog).getByRole("listbox")
    const walked = drawn.map(() => {
      fireEvent.keyDown(list, { key: "ArrowDown" })
      return within(dialog).getByRole("option", { selected: true }).textContent?.split(" · ")[0]
    })
    expect(walked).toEqual(["low", "high", "Haiku X", "work-pi", "spare", "the program's own choice", "Opus X", "the model's own"])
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
    expect(scrolled).toEqual(["spare", "Haiku X"])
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
    expect(options("Fallbacks")).toEqual(["Follow the garden's fallbacks", "agents", "solo"])
    expect(within(dialog).getByRole("option", { name: "solo" }).getAttribute("data-chosen")).toBe("")
    fireEvent.click(within(dialog).getByRole("option", { name: "agents" }))
    fireEvent.click(within(dialog).getByRole("option", { name: "Follow the garden's fallbacks" }))
    expect(chose).toEqual([{ kind: "ladder", ladder: LadderName.spelled("agents") }, { kind: "garden" }])
  })

  test("where only the garden's ladder is allowed it is offered when the role may take a ladder, and not when it may take none", () => {
    const { options } = shown(READ(PICKS), null, "garden")
    expect(options("Fallbacks")).toEqual(["The garden's fallbacks"])
    cleanup()
    const none = shown(READ({ ...PICKS, ladders: [] }), null, "garden")
    expect(within(none.dialog).queryByRole("group", { name: "Fallbacks" })).toBeNull()
  })

  test("while it is read it says so, and a refused read says why", () => {
    expect(shown({ kind: "reading" }, null, "each").dialog.textContent).toContain("Reading what may be picked…")
    cleanup()
    expect(within(shown({ kind: "refused", why: "the link to devbox is down" }, null, "each").dialog).getByRole("alert").textContent).toBe("the link to devbox is down")
  })

  test("every row's words, its program, model and facts, show whole and wrap: none ends in an ellipsis", () => {
    const { dialog } = shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "each")
    const spans = within(dialog).getAllByRole("option").flatMap((one) => [...one.querySelectorAll("span")])
    expect([spans.length > 0, spans.filter((one) => one.classList.contains("truncate")).length]).toEqual([true, 0])
  })

  test("a program or a model being looked at carries no check: only what is chosen now does", () => {
    const { dialog } = shown(READ(PICKS), { kind: "garden" }, "each")
    fireEvent.click(within(dialog).getByRole("option", { name: "Opus X" }))
    expect(within(dialog).getAllByRole("option").filter((one) => one.getAttribute("data-chosen") !== null).map((one) => one.textContent)).toEqual(["Follow the garden's fallbacks"])
  })

  test("the ladders come first, and a press outside the picker closes it", () => {
    const { dialog, closed } = shown(READ(PICKS), null, "each")
    expect(within(dialog).getAllByRole("group").map((one) => one.getAttribute("aria-label"))).toEqual(["Fallbacks", "Programs", "Models of work-pi"])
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

describe("searching the models (from combined-model-picker.tsx and model-menu.tsx)", () => {
  const SONNET = offer("lab/sonnet-x", "Sonnet X", [])
  const SEARCHED: Pickable = { entries: [entry("work-pi", true, listed([OPUS, HAIKU, SONNET])), entry("spare", true, listed([OPUS]))], ladders: [LadderName.spelled("agents")] }
  const work = ProgramName.spelled("work-pi")

  test("every word typed must be in the model's name, its id, or the program and id together, in any case", () => {
    expect([modelMatches(OPUS, work, ""), modelMatches(OPUS, work, "opus"), modelMatches(OPUS, work, "X OPUS"), modelMatches(OPUS, work, "opus-x"), modelMatches(OPUS, work, "work-pi/opus"), modelMatches(OPUS, work, "opus haiku")]).toEqual([true, true, true, true, true, false])
    expect([modelMatches(SONNET, work, "lab/son"), modelMatches(SONNET, work, "pi/lab"), modelMatches(SONNET, work, "  sonnet   x ")]).toEqual([true, true, true])
  })

  test("typing keeps only the matching models; the program's own choice, the programs and the ladders stay", () => {
    const { dialog, options } = shown(READ(SEARCHED), null, "each")
    fireEvent.change(within(dialog).getByRole("searchbox", { name: "Search models" }), { target: { value: "x opus" } })
    expect(options("Models of work-pi")).toEqual(["the program's own choice", "Opus X"])
    expect(options("Programs").map((one) => one?.split(" · ")[0])).toEqual(["work-pi", "spare"])
    expect(options("Fallbacks")).toEqual(["Follow the garden's fallbacks", "agents"])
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
    expect(cursor()).toBe("Sonnet X")
    fireEvent.keyDown(field, { key: "Home" })
    expect(cursor()).toBe("Follow the garden's fallbacks")
    fireEvent.keyDown(field, { key: "End" })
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
  const THREE: Pickable = { entries: [entry("work-pi", true, listed([OPUS, HAIKU, SONNET])), entry("spare", true, listed([OPUS, HAIKU]))], ladders: [LadderName.spelled("agents")] }

  test("a program's recent models lead its list newest first, after its own choice, then the rest in the list's order; another program's recents and models it no longer lists are passed over", async () => {
    const around: Around = { ...QUIET, recent: [recent("spare", "opus-x"), recent("work-pi", "lab/sonnet-x"), recent("work-pi", "gone-x"), recent("work-pi", "haiku-x")] }
    const { options, dialog } = shownOn(READ(THREE), null, "none", OPENS_ON_ROUTE, around)
    await act(async () => {})
    expect(options("Models of work-pi")).toEqual(["the program's own choice", "Sonnet X", "Haiku X", "Opus X"])
    fireEvent.click(within(dialog).getByRole("option", { name: /^spare/ }))
    expect(options("Models of spare")).toEqual(["the program's own choice", "Opus X", "Haiku X"])
  })

  test("a pick of a model is recorded with its program, whether chosen at once or through its level; the program's own choice and a ladder record nothing", async () => {
    const { dialog, noted, chose } = shownOn(READ(THREE), null, "each", OPENS_ON_ROUTE, QUIET)
    fireEvent.click(within(dialog).getByRole("option", { name: "Haiku X" }))
    fireEvent.click(within(dialog).getByRole("option", { name: "the program's own choice" }))
    fireEvent.click(within(dialog).getByRole("option", { name: "agents" }))
    fireEvent.click(within(dialog).getByRole("option", { name: "Opus X" }))
    fireEvent.click(within(dialog).getByRole("option", { name: "high" }))
    expect(noted).toEqual([recent("work-pi", "haiku-x"), recent("work-pi", "opus-x")])
    expect(chose).toHaveLength(4)
  })
})

describe("how old a program's list is, and when a change lands (from SessionSurface.tsx and combined-model-picker.tsx)", () => {
  const MINUTE = 60_000
  const noteOf = (around: Around, models: PickEntry["models"]) => {
    const { group } = shownOn(READ({ entries: [entry("work-pi", true, models)], ladders: [] }), null, "none", OPENS_ON_ROUTE, around)
    const notes = [...group("Models of work-pi").querySelectorAll("p")].map((one) => one.textContent)
    cleanup()
    return notes
  }

  test("over a program's models, when they were listed: the time alone today, with the date on another day, in the person's zone", () => {
    expect(noteOf({ ...QUIET, now: Date.parse(AT) + 5 * MINUTE }, listed([OPUS]))).toEqual(["Models listed 9:00 AM"])
    expect(noteOf({ ...QUIET, now: Date.parse(AT) + 59 * MINUTE }, listed([OPUS]))).toEqual(["Models listed 9:00 AM"])
    expect(noteOf({ ...QUIET, now: Date.parse("2026-11-19T08:00:00.000Z") }, listed([OPUS]))).toEqual(["Models listed Nov 18 9:00 AM · may be stale"])
  })

  test("an hour old or more, or after a failed ask, it may be stale", () => {
    expect(noteOf({ ...QUIET, now: Date.parse(AT) + 60 * MINUTE }, listed([OPUS]))).toEqual(["Models listed 9:00 AM · may be stale"])
    expect(noteOf({ ...QUIET, now: Date.parse(AT) + MINUTE }, { listed: { models: [OPUS], at: AT }, failed: { why: "timed out", at: "2026-11-18T09:00:30.000Z" } })).toEqual(["Models listed 9:00 AM · may be stale", "work-pi's last ask for its models failed: timed out"])
  })

  test("while the Tendy works, Model changes apply to the next turn., joined to the list's age, or alone when there is no list", () => {
    expect(noteOf({ ...QUIET, working: true }, listed([OPUS]))).toEqual(["Models listed 9:00 AM · Model changes apply to the next turn."])
    expect(noteOf({ ...QUIET, working: true }, null)).toEqual(["Model changes apply to the next turn.", "work-pi has not been asked for its models yet."])
    expect(noteOf(QUIET, null)).toEqual(["work-pi has not been asked for its models yet."])
  })
})

describe("what a row says of its model (from model-menu.tsx)", () => {
  const WIDE: ModelOffer = { ...offer("router/lab/wide", "Wide", []), route: "router/lab", price: { input: 3, output: 15 }, context: 200000, output: 64000, reasoning: true, images: true }
  const PRICED: ModelOffer = { ...offer("local/small", "Small", []), price: { input: 0.8, output: 4 }, reasoning: false, images: false }
  const DETAILED: Pickable = { entries: [entry("work-pi", true, listed([WIDE, PRICED, HAIKU]))], ladders: [] }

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
  }
  const onAccount = (program: string, credential: PickAccount, model: string | null, effort: string | null): RouteChoice => {
    const plain = picked(program, model, effort)
    return plain.kind === "picked" ? { kind: "picked", picked: { ...plain.picked, credential } } : plain
  }

  test("a program with an account added on the machine asks which, the machine's own sign-in first and chosen; a model pressed then carries the account pressed", () => {
    const { options, dialog, chose } = shown(READ(ACCOUNTED), null, "none")
    expect(options("Accounts of work-pi")).toEqual(["The machine's own sign-in", "team · key tag", "night · account"])
    expect(within(dialog).getByRole("option", { name: "The machine's own sign-in" }).getAttribute("data-chosen")).toBe("")
    fireEvent.click(within(dialog).getByRole("option", { name: "team · key tag" }))
    expect(chose).toEqual([])
    fireEvent.click(within(dialog).getByRole("option", { name: "Haiku X" }))
    expect(chose).toEqual([onAccount("work-pi", { kind: "tag", name: "team" }, "haiku-x", null)])
  })

  test("a program with no account added asks nothing, and another program pressed goes back to the machine's own sign-in", () => {
    const { dialog, chose } = shown(READ(ACCOUNTED), onAccount("work-pi", { kind: "home", name: "night" }, null, null), "none")
    expect(within(dialog).getByRole("option", { name: "night · account" }).getAttribute("data-chosen")).toBe("")
    fireEvent.click(within(dialog).getByRole("option", { name: /^spare/ }))
    expect(within(dialog).queryByRole("group", { name: "Accounts of spare" })).toBeNull()
    fireEvent.click(within(dialog).getByRole("option", { name: "the program's own choice" }))
    expect(chose).toEqual([picked("spare", null, null)])
  })

  test("following the fallbacks, the one tick is on following them: no account, program or model the Tendy is not running on is ticked", () => {
    const { dialog } = shown(READ({ ...ACCOUNTED, ladders: [LadderName.spelled("agents"), LadderName.spelled("solo")] }), { kind: "garden" }, "each")
    expect(within(dialog).getAllByRole("option").filter((one) => one.getAttribute("data-chosen") !== null).map((one) => one.textContent)).toEqual(["Follow the garden's fallbacks"])
  })

  test("a pick on an account ticks one row, the level picked, and nothing else", () => {
    const { dialog } = shown(READ(ACCOUNTED), onAccount("work-pi", { kind: "home", name: "night" }, "opus-x", "high"), "each")
    expect(within(dialog).getAllByRole("option").filter((one) => one.getAttribute("data-chosen") !== null).map((one) => one.textContent)).toEqual(["high"])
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
  }

  test("beside each program's name, the mark of its kind, and the plain glyph for a kind Tend has no mark for, while the row is still read by its name", () => {
    const { group } = shown(READ(MARKED), picked("claude-code-devbox", null, null), "none")
    const rows = within(group("Programs")).getAllByRole("option")
    expect(rows.map(markBeside)).toEqual([...FOUR_KINDS.map(markOf), PLAIN])
    expect(new Set(FOUR_KINDS.map(markOf)).has(PLAIN)).toBe(false)
    expect(within(group("Programs")).getByRole("option", { name: /^claude-code-devbox/ })).toBeDefined()
  })

  test("the chosen program's models are headed by its name with its mark", () => {
    const { dialog } = shown(READ(MARKED), picked("claude-code-devbox", null, null), "none")
    const heading = within(dialog).getByText("Models of claude-code-devbox")
    expect(markBeside(heading.parentElement ?? heading)).toBe(markOf("claude-code"))
  })

  test("a long program name in a heading wraps whole rather than being cut, with the mark beside its first line", () => {
    const long = "claude-code-devbox-secondary-for-the-weekend-work"
    const { dialog } = shown(READ({ ...MARKED, entries: [{ ...entry(long, true, listed([OPUS])), kind: "claude-code" }] }), picked(long, null, null), "none")
    const heading = within(dialog).getByText(`Models of ${long}`)
    const cuts = ["truncate", "text-ellipsis", "whitespace-nowrap", "overflow-hidden", "line-clamp"]
    for (const part of [heading, heading.parentElement ?? heading]) expect(cuts.filter((cut) => part.className.includes(cut))).toEqual([])
    expect(heading.className).toContain("[overflow-wrap:anywhere]")
    expect(heading.textContent).toBe(`Models of ${long}`)
    expect(markBeside(heading.parentElement ?? heading)).toBe(markOf("claude-code"))
  })
})

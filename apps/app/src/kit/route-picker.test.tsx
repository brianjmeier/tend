import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react"

import { Effort, LadderName, ModelId, ProgramName, type ModelOffer, type Pickable, OWN_SIGN_IN, type PickAccount, type PickedCredential, type PickEntry, type RecentModel } from "../../../../packages/protocol/src/index"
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

const card = (program: string, credential: PickedCredential) => ({ program: ProgramName.spelled(program), credential })

const PICKS: Pickable = {
  entries: [entry("work-pi", true, listed([OPUS, HAIKU])), entry("spare", true, null), entry("old", false, listed([OPUS]))],
  ladders: [LadderName.spelled("agents"), LadderName.spelled("solo")],
  maps: [
    { name: LadderName.spelled("agents"), cards: [card("work-pi", { kind: "home", name: "seat one" }), card("spare", OWN_SIGN_IN)] },
    { name: LadderName.spelled("solo"), cards: [card("spare", OWN_SIGN_IN)] },
  ],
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
  const named = (one: Element): string => one.getAttribute("aria-label") ?? one.textContent ?? ""
  const column = (name: string | RegExp) => within(dialog).getByRole("listbox", { name })
  const options = (name: string | RegExp) => within(column(name)).getAllByRole("option").map(named)
  const rail = () => options("Programs")
  const marked = () => within(dialog).getAllByRole("option").filter((one) => one.getAttribute("data-chosen") !== null).map(named)
  const under = () => within(dialog).queryAllByRole("option", { selected: true }).map(named)
  const columns = () => within(dialog).getAllByRole("listbox").map(named)
  const press = (name: string | RegExp) => fireEvent.click(within(dialog).getByRole("option", { name }))
  const key = (name: string) => fireEvent.keyDown(dialog, { key: name })
  return { view, dialog, column, options, rail, marked, under, columns, press, key, chose, settings, closed, noted }
}

const shown = (picks: Picks, chosen: RouteChoice | null, ladders: LaddersOffered) => shownOn(picks, chosen, ladders, OPENS_ON_ROUTE, QUIET)

const READ = (pickable: Pickable): Picks => ({ kind: "read", pickable })

const picked = (program: string, model: string | null, effort: string | null): RouteChoice => ({
  kind: "picked",
  picked: { program: ProgramName.spelled(program), credential: OWN_SIGN_IN, model: model === null ? null : ModelId.spelled(model), effort: effort === null ? null : Effort.spelled(effort) },
})

const runs = (program: string, credential: PickedCredential | null, words: string, held: string | null): RunsNow => {
  const now = { kind: "runs", program: ProgramName.spelled(program), credential, words, held } as const
  return now
}

describe("the route picker's three columns", () => {
  test("a rail of the programs that are on, the models of the program looked at with its own choice first, and the levels of the model picked with the model's own first", () => {
    const { rail, options, columns } = shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "none")
    expect(rail()).toEqual(["work-pi", "spare"])
    expect(options("Models of work-pi")).toEqual(["the program's own choice", "Opus X", "Haiku X"])
    expect(options("Effort of Opus X")).toEqual(["the model's own", "low", "high"])
    expect(columns()).toEqual(["Programs", "Models of work-pi", "Effort of Opus X"])
  })

  test("what the Tendy runs on is marked three times on one path: its program on the rail, its model, its level; nothing else is marked", () => {
    expect(shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "each").marked()).toEqual(["work-pi", "Opus X", "high"])
    cleanup()
    expect(shown(READ(PICKS), picked("work-pi", "haiku-x", null), "none").marked()).toEqual(["work-pi", "Haiku X"])
    cleanup()
    expect(shown(READ(PICKS), picked("work-pi", null, null), "none").marked()).toEqual(["work-pi", "the program's own choice"])
  })

  test("looking at another program or model moves the columns and the cursor, never a mark", () => {
    const { press, marked, options, columns } = shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "none")
    press("spare")
    expect([marked(), columns()]).toEqual([["work-pi"], ["Programs", "Models of spare"]])
    expect(options("Models of spare")).toEqual(["the program's own choice"])
  })

  test("a press on the rail or on a model with levels picks nothing; a level picks the program, the account, the model and that level", () => {
    const { press, chose, columns } = shown(READ(PICKS), null, "none")
    press("work-pi")
    press("Opus X")
    expect([chose, columns()]).toEqual([[], ["Programs", "Models of work-pi", "Effort of Opus X"]])
    press("low")
    expect(chose).toEqual([picked("work-pi", "opus-x", "low")])
  })

  test("a model with no levels and the program's own choice are picked at once, and draw no levels column", () => {
    const { press, chose, columns } = shown(READ(PICKS), null, "none")
    press("Haiku X")
    expect(columns()).toEqual(["Programs", "Models of work-pi"])
    press("the program's own choice")
    expect(chose).toEqual([picked("work-pi", "haiku-x", null), picked("work-pi", null, null)])
  })

  test("a program never asked says so and still offers its own choice", () => {
    const { press, column, options, chose } = shown(READ(PICKS), null, "none")
    press("spare")
    expect(within(column("Models of spare").parentElement!).getByText("spare has not been asked for its models yet.")).toBeDefined()
    expect(options("Models of spare")).toEqual(["the program's own choice"])
    press("the program's own choice")
    expect(chose).toEqual([picked("spare", null, null)])
  })

  test("a program whose last ask failed says why in its words, and offers its last list when there is one", () => {
    const failed = (listing: PickEntry["models"]): Pickable => ({ entries: [entry("work-pi", true, listing)], ladders: [], maps: [] })
    const without = shown(READ(failed({ listed: null, failed: { why: "signed out of the provider", at: AT } })), null, "none")
    expect(within(without.dialog).getByText("work-pi's last ask for its models failed: signed out of the provider")).toBeDefined()
    expect(without.options("Models of work-pi")).toEqual(["the program's own choice"])
    cleanup()
    const withList = shown(READ(failed({ listed: { models: [OPUS], at: AT }, failed: { why: "timed out", at: AT } })), null, "none")
    expect(within(withList.dialog).getByText("work-pi's last ask for its models failed: timed out")).toBeDefined()
    expect(withList.options("Models of work-pi")).toEqual(["the program's own choice", "Opus X"])
  })

  test("with no program on it says so; the footer's press opens the garden's settings", () => {
    const { dialog, settings } = shown(READ({ entries: [entry("old", false, null)], ladders: [], maps: [] }), null, "none")
    expect(within(dialog).getByText("No program is on for this machine.")).toBeDefined()
    const press = within(dialog).getByRole("button", { name: "Open the garden's settings" })
    expect(press.querySelector("svg")).not.toBeNull()
    fireEvent.click(press)
    expect(settings).toEqual(["settings"])
  })

  test("while it is read it says so, and a refused read says why", () => {
    expect(shown({ kind: "reading" }, null, "each").dialog.textContent).toContain("Reading what may be picked…")
    cleanup()
    expect(within(shown({ kind: "refused", why: "the link to the shed is down" }, null, "each").dialog).getByRole("alert").textContent).toBe("the link to the shed is down")
  })

  test("no row's words end in an ellipsis", () => {
    const { dialog } = shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "each")
    const spans = within(dialog).getAllByRole("option").flatMap((one) => [...one.querySelectorAll("span")])
    expect([spans.length > 0, spans.filter((one) => one.classList.contains("truncate")).length]).toEqual([true, 0])
  })

  test("a press outside the picker closes it, and one inside does not", () => {
    const { dialog, closed } = shown(READ(PICKS), null, "each")
    fireEvent.click(dialog)
    expect(closed).toEqual([])
    fireEvent.click(dialog.parentElement!)
    expect(closed).toEqual(["close"])
  })
})

describe("following the fallbacks", () => {
  test("the fallbacks stand on top of the rail, the garden's first and each map by its name when the garden has more than one", () => {
    expect(shown(READ(PICKS), null, "each").rail()).toEqual(["The garden's fallbacks", "agents", "solo", "work-pi", "spare"])
    cleanup()
    expect(shown(READ({ ...PICKS, ladders: [LadderName.spelled("agents")] }), null, "each").rail()).toEqual(["The garden's fallbacks", "work-pi", "spare"])
    cleanup()
    expect(shown(READ(PICKS), null, "garden").rail()).toEqual(["The garden's fallbacks", "work-pi", "spare"])
    cleanup()
    expect(shown(READ({ ...PICKS, ladders: [], maps: [] }), null, "garden").rail()).toEqual(["work-pi", "spare"])
    cleanup()
    expect(shown(READ(PICKS), null, "none").rail()).toEqual(["work-pi", "spare"])
  })

  test("following, the mark is on the fallbacks alone, they are what the picker opens on, and their cards are said in the map's order with the one the Tendy stands on marked", () => {
    const now = runs("work-pi", { kind: "home", name: "seat one" }, "work-pi · seat one · Opus X · high", null)
    const { dialog, marked, columns } = shownOn(READ({ ...PICKS, ladders: [LadderName.spelled("agents")] }), { kind: "garden" }, "each", OPENS_ON_ROUTE, { ...QUIET, now })
    expect([marked(), columns()]).toEqual([["The garden's fallbacks"], ["Programs"]])
    const cards = within(within(dialog).getByRole("list", { name: "The garden's fallbacks" })).getAllByRole("listitem")
    expect(cards.map((one) => one.textContent)).toEqual(["work-pi · seat one · now", "spare · the machine's own sign-in"])
    expect(cards.map((one) => one.getAttribute("data-stands"))).toEqual(["", null])
    expect(within(dialog).queryByRole("button", { name: /^Follow/ })).toBeNull()
  })

  test("held by a limit, the card it stands on says the limit and when it frees", () => {
    const now = runs("work-pi", { kind: "home", name: "seat one" }, "work-pi · seat one · Opus X · high", "seat one reached its 5h limit and is free again at 15:00.")
    const { dialog } = shownOn(READ({ ...PICKS, ladders: [LadderName.spelled("agents")] }), { kind: "garden" }, "each", OPENS_ON_ROUTE, { ...QUIET, now })
    const stands = within(dialog).getByRole("list", { name: "The garden's fallbacks" }).querySelector("[data-stands]")!
    expect(stands.querySelector("p")?.textContent).toBe("seat one reached its 5h limit and is free again at 15:00.")
  })

  test("on a pick, the fallbacks offer one press to follow them, which picks them; a map looked at offers following it by its name", () => {
    const { press, dialog, chose, marked } = shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "each")
    press("The garden's fallbacks")
    expect(marked()).toEqual(["work-pi"])
    fireEvent.click(within(dialog).getByRole("button", { name: "Follow the garden's fallbacks" }))
    press("agents")
    expect(within(within(dialog).getByRole("list", { name: "agents" })).getAllByRole("listitem").map((one) => one.textContent)).toEqual(["work-pi · seat one", "spare · the machine's own sign-in"])
    fireEvent.click(within(dialog).getByRole("button", { name: "Follow agents" }))
    expect(chose).toEqual([{ kind: "garden" }, { kind: "ladder", ladder: LadderName.spelled("agents") }])
  })

  test("a garden with several maps says no cards for its own fallbacks, for the role picks among them", () => {
    const { dialog } = shown(READ(PICKS), { kind: "garden" }, "each")
    expect(within(dialog).queryByRole("list", { name: "The garden's fallbacks" })).toBeNull()
  })
})

describe("where the Tendy runs now, in the footer", () => {
  test("said once in the composer's words with its program's mark, and the limit under it when one holds it; no title row then", () => {
    const now = runs("spare", null, "spare · the program's own choice", "seat one reached its 5h limit and is free again at 15:00.")
    const { dialog } = shownOn(READ(PICKS), { kind: "garden" }, "each", OPENS_ON_ROUTE, { ...QUIET, now })
    const said = dialog.querySelector("[data-runs-now]") as HTMLElement
    expect([...said.querySelectorAll("p")].map((one) => one.textContent)).toEqual(["spare · the program's own choice", "seat one reached its 5h limit and is free again at 15:00."])
    expect(markBeside(said)).toBe(markOf("pi"))
    expect(within(dialog).queryByText("Runs on")).toBeNull()
  })

  test("a picker with no Tendy says nothing of where it runs and keeps its title", () => {
    const { dialog } = shown(READ(PICKS), null, "each")
    expect([dialog.querySelector("[data-runs-now]"), within(dialog).getByText("Runs on").textContent]).toEqual([null, "Runs on"])
  })
})

describe("searching the models (from combined-model-picker.tsx and model-menu.tsx)", () => {
  const SONNET = offer("lab/sonnet-x", "Sonnet X", [])
  const SEARCHED: Pickable = { entries: [entry("work-pi", true, listed([OPUS, HAIKU, SONNET])), entry("spare", true, listed([OPUS]))], ladders: [LadderName.spelled("agents")], maps: [] }
  const work = ProgramName.spelled("work-pi")
  const typed = (dialog: HTMLElement, words: string) => fireEvent.change(within(dialog).getByRole("searchbox", { name: "Search models" }), { target: { value: words } })

  test("every word typed must be in the model's name, its id, or the program and id together, in any case", () => {
    expect([modelMatches(OPUS, work, ""), modelMatches(OPUS, work, "opus"), modelMatches(OPUS, work, "X OPUS"), modelMatches(OPUS, work, "opus-x"), modelMatches(OPUS, work, "work-pi/opus"), modelMatches(OPUS, work, "opus haiku")]).toEqual([true, true, true, true, true, false])
    expect([modelMatches(SONNET, work, "lab/son"), modelMatches(SONNET, work, "pi/lab"), modelMatches(SONNET, work, "  sonnet   x ")]).toEqual([true, true, true])
  })

  test("typing hides the rail and finds the matching models of every program, each saying its program, with the cursor on the first and its levels beside it", () => {
    const { dialog, columns, options, under } = shown(READ(SEARCHED), null, "each")
    typed(dialog, "x opus")
    expect([columns(), under()]).toEqual([["Models found", "Effort of Opus X"], ["Opus X"]])
    expect(within(within(dialog).getByRole("listbox", { name: "Models found" })).getAllByRole("option").map((one) => one.textContent)).toEqual(["Opus X · work-pi", "Opus X · spare"])
    expect(options("Models found")).toEqual(["Opus X", "Opus X"])
  })

  test("a model found with levels shows them, and a level picks it on its own program", () => {
    const { dialog, press, chose } = shown(READ(SEARCHED), null, "none")
    typed(dialog, "opus")
    fireEvent.click(within(within(dialog).getByRole("listbox", { name: "Models found" })).getAllByRole("option")[1]!)
    press("high")
    expect(chose).toEqual([picked("spare", "opus-x", "high")])
  })

  test("nothing found reads No matching models", () => {
    const { dialog } = shown(READ(SEARCHED), null, "none")
    typed(dialog, "gemma")
    expect(within(dialog).getByText("No matching models")).toBeDefined()
  })

  test("the words clear when the picker opens again", () => {
    const { dialog, view } = shown(READ(SEARCHED), null, "none")
    typed(dialog, "opus")
    view.unmount()
    const again = shown(READ(SEARCHED), null, "none")
    expect((within(again.dialog).getByRole("searchbox", { name: "Search models" }) as HTMLInputElement).value).toBe("")
  })
})

describe("from the keyboard", () => {
  test("up and down move inside a column, right and left between them, Enter picks, Escape closes", () => {
    const { key, under, chose, closed, columns } = shown(READ(PICKS), null, "each")
    expect(under()).toEqual(["The garden's fallbacks"])
    key("ArrowDown")
    key("ArrowDown")
    key("ArrowDown")
    expect(under()).toEqual(["work-pi"])
    key("ArrowRight")
    expect(under()).toEqual(["the program's own choice"])
    key("ArrowDown")
    expect([under(), columns()]).toEqual([["Opus X"], ["Programs", "Models of work-pi", "Effort of Opus X"]])
    key("ArrowRight")
    expect(under()).toEqual(["the model's own"])
    key("ArrowDown")
    key("ArrowLeft")
    expect(under()).toEqual(["Opus X"])
    key("ArrowRight")
    key("ArrowDown")
    key("Enter")
    expect(chose).toEqual([picked("work-pi", "opus-x", "low")])
    key("Escape")
    expect(closed).toEqual(["close"])
  })

  test("the cursor opens on what is marked: the level picked, or the fallbacks followed", () => {
    expect(shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "each").under()).toEqual(["high"])
    cleanup()
    expect(shown(READ(PICKS), { kind: "ladder", ladder: LadderName.spelled("solo") }, "each").under()).toEqual(["solo"])
  })

  test("the row under the cursor is brought into view each time it moves", () => {
    const { dialog, key } = shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "none")
    const scrolled: string[] = []
    within(dialog).getAllByRole("option").forEach((row) => {
      row.scrollIntoView = () => void scrolled.push(row.getAttribute("aria-label") ?? "")
    })
    key("ArrowUp")
    key("ArrowLeft")
    expect(scrolled).toEqual(["low", "Opus X"])
  })
})

describe("the models picked lately lead (from SessionSurface.tsx)", () => {
  const recent = (program: string, model: string): RecentModel => ({ program: ProgramName.spelled(program), model: ModelId.spelled(model) })
  const SONNET = offer("lab/sonnet-x", "Sonnet X", [])
  const THREE: Pickable = { entries: [entry("work-pi", true, listed([OPUS, HAIKU, SONNET])), entry("spare", true, listed([OPUS, HAIKU]))], ladders: [LadderName.spelled("agents")], maps: [] }

  test("a program's recent models lead its list newest first, after its own choice, then the rest in the list's order; another program's recents and models it no longer lists are passed over", async () => {
    const around: Around = { ...QUIET, recent: [recent("spare", "opus-x"), recent("work-pi", "lab/sonnet-x"), recent("work-pi", "gone-x"), recent("work-pi", "haiku-x")] }
    const { options, press } = shownOn(READ(THREE), null, "none", OPENS_ON_ROUTE, around)
    await act(async () => {})
    expect(options("Models of work-pi")).toEqual(["the program's own choice", "Sonnet X", "Haiku X", "Opus X"])
    press("spare")
    expect(options("Models of spare")).toEqual(["the program's own choice", "Opus X", "Haiku X"])
  })

  test("a pick of a model is recorded with its program, whether chosen at once or through its level; the program's own choice and following the fallbacks record nothing", () => {
    const { dialog, noted, chose, press } = shownOn(READ(THREE), picked("work-pi", null, null), "each", OPENS_ON_ROUTE, QUIET)
    press("Haiku X")
    press("the program's own choice")
    press("The garden's fallbacks")
    fireEvent.click(within(dialog).getByRole("button", { name: "Follow the garden's fallbacks" }))
    press("work-pi")
    press("Opus X")
    press("high")
    expect(noted).toEqual([recent("work-pi", "haiku-x"), recent("work-pi", "opus-x")])
    expect(chose).toHaveLength(4)
  })
})

describe("what a row says of its model (from model-menu.tsx)", () => {
  const WIDE: ModelOffer = { ...offer("router/lab/wide", "Wide", []), route: "router/lab", price: { input: 3, output: 15 }, context: 200000, output: 64000, reasoning: true, images: true }
  const PRICED: ModelOffer = { ...offer("local/small", "Small", []), price: { input: 0.8, output: 4 }, reasoning: false, images: false }
  const DETAILED: Pickable = { entries: [entry("work-pi", true, listed([WIDE, PRICED, HAIKU]))], ladders: [], maps: [] }

  test("beside the name, dim, the route it goes through and its price per million tokens in and out, a part of a dollar in cents; on hover, its context, the most it writes, Reasoning and Images", () => {
    const { dialog } = shown(READ(DETAILED), null, "none")
    const wide = within(dialog).getByRole("option", { name: "Wide" })
    expect([...wide.querySelectorAll("[data-row-facts]")].map((one) => one.textContent)).toEqual(["router/lab · $3 in · $15 out / 1M"])
    expect(wide.getAttribute("title")).toBe("Context 200,000 tokens · Output up to 64,000 tokens · Reasoning · Images")
    expect(wide.getAttribute("aria-description")).toBe("router/lab · $3 in · $15 out / 1M · Context 200,000 tokens · Output up to 64,000 tokens · Reasoning · Images")
    const small = within(dialog).getByRole("option", { name: "Small" })
    expect([[...small.querySelectorAll("[data-row-facts]")].map((one) => one.textContent), small.getAttribute("title")]).toEqual([["$0.80 in · $4 out / 1M"], null])
  })

  test("a row with nothing known is its name alone", () => {
    const { dialog } = shown(READ(DETAILED), null, "none")
    const haiku = within(dialog).getByRole("option", { name: "Haiku X" })
    expect([haiku.textContent, haiku.getAttribute("title"), haiku.getAttribute("aria-description")]).toEqual(["Haiku X", null, null])
  })
})

describe("the route picker opened by /effort (from SessionSurface.tsx's thinking popover)", () => {
  test("it opens on the levels of the model the Tendy runs on, whatever is pinned, with the level in use under the cursor, and a level pressed is chosen for that model", () => {
    const opens: PickerOpens = { kind: "effort", program: ProgramName.spelled("work-pi"), model: ModelId.spelled("opus-x"), effort: Effort.spelled("high") }
    const { options, under, chose, key } = shownOn(READ(PICKS), { kind: "ladder", ladder: LadderName.spelled("agents") }, "each", opens, QUIET)
    expect(options("Effort of Opus X")).toEqual(["the model's own", "low", "high"])
    expect(under()).toEqual(["high"])
    key("ArrowUp")
    key("Enter")
    expect(chose).toEqual([picked("work-pi", "opus-x", "low")])
  })

  test("with no level in use the model's own is under the cursor", () => {
    const opens: PickerOpens = { kind: "effort", program: ProgramName.spelled("work-pi"), model: ModelId.spelled("opus-x"), effort: null }
    expect(shownOn(READ(PICKS), null, "none", opens, QUIET).under()).toEqual(["the model's own"])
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

  test("a program with accounts stands on the rail once on each, the machine's own sign-in first, told apart by a badge; the models column is headed by the account", () => {
    const { rail, dialog, press, chose, column } = shown(READ(ACCOUNTED), null, "none")
    expect(rail()).toEqual(["work-pi · the machine's own sign-in", "work-pi · key tag team", "work-pi · night", "spare"])
    expect(within(column("Programs")).getAllByRole("option").map((one) => one.querySelector("[data-account-badge]")?.textContent ?? null)).toEqual([null, "te", "ni", null])
    press("work-pi · key tag team")
    expect(within(dialog).getByText("key tag team")).toBeDefined()
    press("Haiku X")
    expect(chose).toEqual([onAccount("work-pi", { kind: "tag", name: "team" }, "haiku-x", null)])
    expect(column("Models of work-pi on key tag team")).toBeDefined()
  })

  test("badges tell apart accounts whose names start alike, and maps on the rail carry one too", () => {
    const SEATS: Pickable = { entries: [{ ...entry("work-pi", true, listed([OPUS])), accounts: [{ kind: "home", name: "seat one" }, { kind: "home", name: "seat two" }] }], ladders: [LadderName.spelled("Daily"), LadderName.spelled("Night")], maps: [] }
    const { column } = shown(READ(SEATS), null, "each")
    expect(within(column("Programs")).getAllByRole("option").map((one) => one.querySelector("[data-account-badge]")?.textContent ?? null)).toEqual([null, "da", "ni", null, "so", "st"])
  })

  test("searching, a program is found on the account the Tendy stands on", () => {
    const now = runs("work-pi", { kind: "home", name: "night" }, "work-pi · night · Opus X · high", null)
    const { dialog } = shownOn(READ({ ...ACCOUNTED, ladders: [LadderName.spelled("agents")] }), { kind: "garden" }, "each", OPENS_ON_ROUTE, { ...QUIET, now })
    fireEvent.change(within(dialog).getByRole("searchbox", { name: "Search models" }), { target: { value: "opus" } })
    expect(within(within(dialog).getByRole("listbox", { name: "Models found" })).getAllByRole("option").map((one) => one.textContent)).toEqual(["Opus X · work-pi · night"])
  })

  test("a pick on an account marks that account's mark, model and level, and nothing else", () => {
    expect(shown(READ(ACCOUNTED), onAccount("work-pi", { kind: "home", name: "night" }, "opus-x", "high"), "each").marked()).toEqual(["work-pi · night", "Opus X", "high"])
  })

  test("a pick on an account names it after the program; on the machine's own sign-in it names none", () => {
    const words = [onAccount("work-pi", { kind: "tag", name: "team" }, "opus-x", "high"), picked("work-pi", "opus-x", "high")].map((one) => (one.kind === "picked" ? pickedWords(one.picked, ACCOUNTED.entries) : ""))
    expect(words).toEqual(["work-pi · key tag team · Opus X · high", "work-pi · Opus X · high"])
  })
})

describe("the rail draws each program's mark", () => {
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

  test("each program by the mark of its kind, the plain glyph for a kind Tend has no mark for, read and hovered by its name", () => {
    const { column } = shown(READ(MARKED), picked("claude-code-devbox", null, null), "none")
    const rows = within(column("Programs")).getAllByRole("option")
    expect(rows.map(markBeside)).toEqual([...FOUR_KINDS.map(markOf), PLAIN])
    expect(rows.map((one) => one.getAttribute("title"))).toEqual(["claude-code-devbox", "codex", "pi", "opencode", "my-own"])
  })
})

describe("at phone width", () => {
  test("the rail lies down as a row on top and the levels as a row under the list, every press at least 40 pixels", () => {
    const { column, dialog } = shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "each")
    const has = (element: Element, made: string): boolean => element.classList.contains(made)
    expect([has(column("Programs"), "phone:flex-row"), has(column("Effort of Opus X"), "phone:flex-row")]).toEqual([true, true])
    expect(within(dialog).getAllByRole("option").every((one) => has(one, "phone:min-h-10"))).toBe(true)
  })
})

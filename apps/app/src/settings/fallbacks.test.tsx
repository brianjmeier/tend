import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { useState } from "react"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { Effort, ModelId, ProgramName, RoleId, TendyId, type Json, type PickEntry, type RoleInfo } from "../../../../packages/protocol/src/index"
import { manualClock } from "../../../../packages/world/src/fake"
import { frame, openMenu } from "../../test-support/dom"
import { heldRecents, NEVER_ASKED, pickerHost, UNSAID } from "../../test-support/picker"
import { markBeside, markOf } from "../../test-support/program-marks"
import { renderOnTheMac } from "../../test-support/reach"
import { fakeMeasure, type FakeMeasure } from "../../test-support/measure"
import type { Notice } from "../kit/refusal"
import { TimersContext } from "../kit/timers"
import { FallbackMaps, FallbackView, mapRolesOf, type KeptMap, type MapOffers } from "./fallbacks"

afterEach(cleanup)

const CHECKED = "2026-11-18T09:55:00.000Z"
const OAK = { id: ModelId.spelled("oak"), name: "Oak", efforts: [Effort.spelled("low"), Effort.spelled("high")], defaultEffort: Effort.spelled("high"), preferred: true, ...UNSAID }
const ELM = { id: ModelId.spelled("elm"), name: "Elm", efforts: [], defaultEffort: null, preferred: false, ...UNSAID }
const CLAUDE: PickEntry = { name: ProgramName.spelled("claude"), kind: "claude-code", shown: "claude", on: true, models: { listed: { models: [OAK, ELM], at: CHECKED }, failed: null }, accounts: [{ kind: "home", name: "north" }, { kind: "home", name: "south" }] }
const PI: PickEntry = { name: ProgramName.spelled("pi"), kind: "pi", shown: "pi", on: true, models: { listed: null, failed: { why: "pi is signed out", at: CHECKED } }, accounts: [{ kind: "tag", name: "base" }, { kind: "tag", name: "spare" }] }
const roleOf = (id: string, name: string, pickable: boolean): RoleInfo => ({ id: RoleId.spelled(id), name, palette: "role-1", offeredFirst: false, pickable, worksIn: "folder" })
const ROLES: readonly RoleInfo[] = [roleOf("builder", "Builder", true), roleOf("reviewer", "Reviewer", true), roleOf("safety-reviewer", "Safety reviewer", false)]
const OFFERS: MapOffers = {
  picks: new Map([["local", { kind: "read", readFor: new Map(), pickable: { entries: [CLAUDE, PI], ladders: [], maps: [], banned: [] } }]]),
  machines: [{ value: "local", label: "This Mac" }],
  roles: mapRolesOf(ROLES),
  gardens: [{ value: TendyId.spelled("t-home"), label: "Home" }, { value: TendyId.spelled("t-shop"), label: "Shop" }],
}

const EVERYTHING = { kind: "everything" }
const DEFAULT = { kind: "default" }
const model = (id: string) => ({ kind: "model", model: id })
const account = (id: string, program: string, credential: Json, serves: readonly Json[], restore: boolean, x: number, y: number) => ({ id, program, credential, serves, restore, at: { x, y } })
const NORTH = { kind: "home", name: "north" }
const SOUTH = { kind: "home", name: "south" }
const BASE = { kind: "tag", name: "base" }
const SPARE = { kind: "tag", name: "spare" }

const DAILY = {
  kind: "accounts",
  name: "daily",
  applies: EVERYTHING,
  start: "a",
  cards: [account("a", "claude", NORTH, [model("oak"), model("elm")], true, 184, 0), account("b", "claude", SOUTH, [model("oak")], true, 184, 160), account("c", "pi", BASE, [DEFAULT], true, 184, 320), account("d", "pi", SPARE, [DEFAULT], false, 184, 480)],
  lines: [
    { from: "a", on: "weekly", to: "b" },
    { from: "a", on: "five-hour", to: "b" },
    { from: "b", on: "weekly", to: "c" },
    { from: "c", on: "budget", to: "d" },
  ],
}
const modelCard = (id: string, target: Json, effort: string | null, x: number, y: number) => ({ id, target, effort, at: { x, y } })
const CAREFUL = {
  kind: "models",
  name: "careful",
  applies: EVERYTHING,
  start: "m",
  cards: [modelCard("m", model("oak"), "high", 92, 0), modelCard("n", model("elm"), null, 276, 0), modelCard("o", model("acme/large"), null, 184, 160), modelCard("p", DEFAULT, null, 184, 320)],
  lines: [
    { from: "m", on: "security-blocker", to: "o" },
    { from: "n", on: "security-blocker", to: "o" },
    { from: "o", on: "security-blocker", to: "p" },
  ],
}

const A = "claude · account north"
const B = "claude · account south"
const C = "pi · key tag base"
const D = "pi · key tag spare"
const M = "Oak · high"
const N = "Elm · default effort"
const O = "acme/large · default effort"
const P = "The program's default · default effort"

const kept = (...values: readonly unknown[]): readonly KeptMap[] => values.map((value) => ({ value: value as Json, keptAbove: null }))

const FROM_HOME = { words: "from Home", tone: "plain" } as const
const FROM_SHOP = { words: "from Shop", tone: "plain" } as const
const keptAt = (keptAbove: KeptMap["keptAbove"], ...values: readonly unknown[]): readonly KeptMap[] => values.map((value) => ({ value: value as Json, keptAbove }))

type Writes = (readonly Json[])[]

type Sizes = { readonly wide: number; readonly cardTall: (id: string) => number }

const sized = (sizes: Sizes): FakeMeasure =>
  fakeMeasure((element) => {
    const id = element.getAttribute("data-card-at")
    if (id !== null) return { width: 160, height: sizes.cardTall(id) }
    return { width: sizes.wide, height: 0 }
  })

const AS_ESTIMATED: Sizes = { wide: 640, cardTall: () => 104 }

const hostedBy = (maps: readonly KeptMap[], answer: (writes: Writes) => Promise<Notice | null>, measure: FakeMeasure) => {
  const writes: Writes = []
  const view = renderOnTheMac(
    <TimersContext.Provider value={manualClock(0)}>
      <FallbackMaps was={null}
        maps={maps}
        offers={OFFERS}
        picker={pickerHost(heldRecents([], []), NEVER_ASKED)}
        measure={measure}
        write={async (own) => {
          writes.push(own)
          return answer(writes)
        }}
      />
    </TimersContext.Provider>,
  )
  return { view, writes }
}

const hostedWith = (maps: readonly KeptMap[], answer: Notice | null, measure: FakeMeasure) => hostedBy(maps, async () => answer, measure)

function FedBack({ first, writes }: { readonly first: readonly KeptMap[]; readonly writes: Writes }) {
  const [maps, setMaps] = useState(first)
  return (
    <TimersContext.Provider value={manualClock(0)}>
      <FallbackMaps was={null}
        maps={maps}
        offers={OFFERS}
        picker={pickerHost(heldRecents([], []), NEVER_ASKED)}
        measure={sized(AS_ESTIMATED)}
        write={async (own) => {
          writes.push(own)
          setMaps(kept(...own))
          return null
        }}
      />
    </TimersContext.Provider>
  )
}

const hosted = async (...values: readonly unknown[]) => {
  const shown = hostedWith(kept(...values), null, sized(AS_ESTIMATED))
  await waitFor(() => expect(document.querySelector("[data-fallback-map]")).not.toBeNull())
  return shown
}

const mapRow = (kind: "accounts" | "models", name: string): HTMLElement => document.querySelector(`[data-fallback-map="${name}"][data-kind="${kind}"]`) as HTMLElement
const cards = (row: HTMLElement): readonly string[] => within(row).getAllByRole("button").filter((one) => one.hasAttribute("aria-describedby")).map((one) => one.getAttribute("aria-label")!)
const card = (row: HTMLElement, name: string): HTMLElement => within(row).getByRole("button", { name })
const described = (row: HTMLElement, name: string): string => document.getElementById(card(row, name).getAttribute("aria-describedby")!)!.textContent!
const last = (writes: Writes): readonly Readonly<Record<string, unknown>>[] => writes.at(-1) as never

const press = async (element: HTMLElement): Promise<void> => {
  await act(async () => {
    fireEvent.click(element)
    await frame()
  })
}

const fromMenu = async (trigger: HTMLElement, item: string): Promise<void> => {
  await act(async () => {
    openMenu(trigger)
    await frame()
  })
  await act(async () => {
    fireEvent.click(document.querySelector(`[role="menuitem"][title="${item}"]`) as HTMLElement)
    await frame()
  })
}

const drag = async (from: HTMLElement, start: { readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }): Promise<void> => {
  await act(async () => {
    fireEvent.pointerDown(from, { button: 0, clientX: start.x, clientY: start.y })
    fireEvent.pointerMove(window, { clientX: to.x, clientY: to.y })
    fireEvent.pointerUp(window, { clientX: to.x, clientY: to.y })
    await frame()
  })
}

const mapMenu = (kind: "accounts" | "models", name: string): HTMLElement => within(mapRow(kind, name)).getByRole("button", { name: `Change ${name}` })

const renamed = async (kind: "accounts" | "models", name: string, value: string): Promise<void> => {
  if (within(mapRow(kind, name)).queryByRole("textbox", { name: "Fallback map name" }) === null) await fromMenu(mapMenu(kind, name), "Rename…")
  const field = within(mapRow(kind, name)).getByRole("textbox", { name: "Fallback map name" })
  fireEvent.change(field, { target: { value } })
  await act(async () => void fireEvent.keyDown(field, { key: "Enter" }))
}

const lineFrom = async (row: HTMLElement, from: string, to: string): Promise<void> => fromMenu(card(row, from), `Line to ${to}…`)
const reasons = (row: HTMLElement, name: string): readonly string[] => [...card(row, name).querySelectorAll("[data-card-reason]")].map((one) => one.textContent!.replace(/^ · /, ""))
const IN_ROW = { ...DAILY, cards: DAILY.cards.map((one, at) => ({ ...one, at: { x: at * 240, y: 0 } })) }

const freeAgain = (row: HTMLElement): readonly string[] => [...row.querySelectorAll("[data-free-again]")].map((one) => one.textContent!)

const showDailyMap = () => press(within(mapRow("accounts", "daily")).getByRole("button", { name: "Show map for daily" }))

describe("a straight fallback sequence", () => {
  const ordered = async (value: unknown, wide: number) => {
    const writes: Writes = []
    renderOnTheMac(
      <TimersContext.Provider value={manualClock(0)}>
        <FallbackView.Provider value="order">
          <FallbackMaps was={null} maps={kept(value)} offers={OFFERS} picker={pickerHost(heldRecents([], []), NEVER_ASKED)} measure={sized({ ...AS_ESTIMATED, wide })} write={async (own) => {
            writes.push(own)
            return null
          }} />
        </FallbackView.Provider>
      </TimersContext.Provider>,
    )
    await waitFor(() => expect(document.querySelector("[data-fallback-map]")).not.toBeNull())
    return { writes }
  }

  test("shows the path from the start even with the cards stored out of order, without moving them", async () => {
    const { writes } = await ordered({ ...DAILY, cards: [...DAILY.cards].reverse() }, 900)
    const row = mapRow("accounts", "daily")
    expect(cards(row)).toEqual([`Starts here: ${A}`, B, C, D])
    expect(row.querySelector("[data-canvas]")).toBeNull()
    expect(row.querySelectorAll('[data-line-press] [data-glyph="right"]').length).toBe(3)
    await press(within(row).getByRole("button", { name: /weekly limit, from claude · account north/ }))
    expect(within(row).getByRole("group", { name: `The line from ${A} to ${B}` })).toBeDefined()
    await showDailyMap()
    expect(row.querySelectorAll("[data-canvas] [data-grip]").length).toBe(4)
    await press(within(row).getByRole("button", { name: "Show order for daily" }))
    expect(row.querySelector("[data-canvas]")).toBeNull()
    expect(writes).toEqual([])
  })

  test("a narrow column stacks the steps and the explicit Map button still reaches every card on the canvas", async () => {
    const { writes } = await ordered(IN_ROW, 300)
    const row = mapRow("accounts", "daily")
    expect(row.querySelectorAll('[data-line-press] [data-glyph="down"]').length).toBe(3)
    await showDailyMap()
    expect(row.querySelectorAll("[data-canvas-scroll] [data-grip]").length).toBe(4)
    expect(writes).toEqual([])
  })

  test("branches, cycles and missing links stay on the full map", async () => {
    for (const lines of [
      [...DAILY.lines.slice(0, 2), { from: "a", to: "c", on: "budget" }, DAILY.lines[3]],
      [...DAILY.lines, { from: "d", to: "a", on: "weekly" }],
      DAILY.lines.slice(0, 3),
    ]) {
      await ordered({ ...DAILY, lines }, 900)
      const row = mapRow("accounts", "daily")
      expect(row.querySelectorAll("[data-canvas] [data-card-at]").length).toBe(4)
      expect(within(row).queryByRole("button", { name: "Show map for daily" })).toBeNull()
      cleanup()
    }
  })
})

describe("the fallback editor hosted on its own", () => {
  test("lists Accounts maps and Models maps, each headed by what it applies to alone, and ends on one press to add a map of each kind", async () => {
    const { view } = await hosted(DAILY, { ...CAREFUL, applies: { kind: "roles", roles: ["builder"] } })
    const accounts = within(view.getByRole("list", { name: "Accounts" }))
    const models = within(view.getByRole("list", { name: "Models" }))
    expect(view.getAllByRole("heading").map((one) => one.textContent)).toEqual(["Accounts for everything", "Builder's models"])
    expect(document.querySelectorAll("[data-fallback-map] [data-heading-note]").length).toBe(0)
    expect(within(document.querySelector("[data-map-adds]") as HTMLElement).getAllByRole("button").map((one) => one.textContent)).toEqual(["Add an Accounts map", "Add a Models map"])
    expect([accounts.getByRole("group", { name: "Fallback map daily" }) !== null, models.getByRole("group", { name: "Fallback map careful" }) !== null]).toEqual([true, true])
  })

  test("a map kept above says where with the words it is handed and has no presses", async () => {
    const shown = hostedWith([{ value: DAILY as unknown as Json, keptAbove: FROM_HOME }], null, sized(AS_ESTIMATED))
    await waitFor(() => expect(mapRow("accounts", "daily")).not.toBeNull())
    const row = within(mapRow("accounts", "daily"))
    expect([row.getByText("from Home") !== null, row.queryByRole("button", { name: "Change daily" }), row.queryAllByRole("button").filter((one) => one.hasAttribute("aria-haspopup"))]).toEqual([true, null, []])
    expect(shown.writes).toEqual([])
  })

  test("two maps of one kind and name kept at two places each keep their own row", async () => {
    const said: string[] = []
    const error = console.error
    console.error = (...words: readonly unknown[]) => void said.push(words.map(String).join(" "))
    hostedWith(
      [
        { value: DAILY as unknown as Json, keptAbove: FROM_HOME },
        { value: { ...DAILY, start: "b", applies: { kind: "roles", roles: ["builder"] } } as unknown as Json, keptAbove: FROM_SHOP },
      ],
      null,
      sized(AS_ESTIMATED),
    )
    await waitFor(() => expect(document.querySelectorAll('[data-fallback-map="daily"]').length).toBe(2))
    console.error = error
    expect([said.filter((one) => one.includes("same key")), [...document.querySelectorAll('[data-fallback-map="daily"]')].map((one) => within(one as HTMLElement).getByText(/^from /).textContent)]).toEqual([[], ["from Home", "from Shop"]])
  })

  test("a write refused says its words under the map", async () => {
    hostedWith(kept(DAILY), { tone: "error", words: "the daemon refused it" }, sized(AS_ESTIMATED))
    await waitFor(() => expect(mapRow("accounts", "daily")).not.toBeNull())
    await fromMenu(card(mapRow("accounts", "daily"), D), "Start here")
    await waitFor(() => expect(within(mapRow("accounts", "daily")).getByRole("alert").textContent).toBe("the daemon refused it"))
  })
})

describe("an account card", () => {
  test("draws its program's mark, its account, the model and effort it runs under the Models map beside it, what a security block moves it to, and where the map starts", async () => {
    const GUARDED = { ...DAILY, cards: [{ ...DAILY.cards[0], serves: [model("oak"), model("elm"), model("acme/large")] }, DAILY.cards[1], DAILY.cards[2], DAILY.cards[3]] }
    await hosted(GUARDED, CAREFUL)
    const row = mapRow("accounts", "daily")
    expect(cards(row)).toEqual([`Starts here: ${A}`, B, C, D])
    expect([markBeside(card(row, `Starts here: ${A}`)), markBeside(card(row, C))]).toEqual([markOf("claude-code"), markOf("pi")])
    expect([card(row, `Starts here: ${A}`).textContent, card(row, B).textContent, card(row, C).textContent]).toEqual([
      "claude · northruns Oak · highon a security block, runs acme/large",
      "claude · southruns Oak · high5h limit or weekly limit",
      "pi · key tag baseweekly limit",
    ])
    expect(row.querySelectorAll("[data-starts]").length).toBe(1)
    expect(row.querySelector('[data-card-at="a"] [data-starts]') !== null).toBe(true)
  })

  test("a Models card of a banned model says so in amber, and the cards of other models say nothing", async () => {
    const banned: MapOffers = { ...OFFERS, picks: new Map([["local", { kind: "read", readFor: new Map(), pickable: { entries: [CLAUDE, PI], ladders: [], maps: [], banned: [ELM.id] } }]]) }
    renderOnTheMac(
      <TimersContext.Provider value={manualClock(0)}>
        <FallbackMaps was={null} maps={kept(DAILY, CAREFUL)} offers={banned} picker={pickerHost(heldRecents([], []), NEVER_ASKED)} measure={sized(AS_ESTIMATED)} write={async () => null} />
      </TimersContext.Provider>,
    )
    await waitFor(() => expect(document.querySelector("[data-fallback-map]")).not.toBeNull())
    const row = mapRow("models", "careful")
    const flag = card(row, N).querySelector("[data-card-banned]") as HTMLElement
    expect([flag.textContent, flag.className.includes("text-amber"), row.querySelectorAll("[data-card-banned]").length]).toEqual(["Banned: no Tendy may pick it", true, 1])
  })

  test("while its programs are still being read a card names its program as Programs does, Reading its name…, never by the kept name", async () => {
    renderOnTheMac(
      <TimersContext.Provider value={manualClock(0)}>
        <FallbackMaps was={null} maps={kept(DAILY)} offers={{ ...OFFERS, picks: new Map([["local", { kind: "reading" }]]) }} picker={pickerHost(heldRecents([], []), NEVER_ASKED)} measure={sized(AS_ESTIMATED)} write={async () => null} />
      </TimersContext.Provider>,
    )
    await waitFor(() => expect(document.querySelector("[data-fallback-map]")).not.toBeNull())
    const row = mapRow("accounts", "daily")
    expect(cards(row).slice(0, 2)).toEqual(["Starts here: Reading its name… · account north", "Reading its name… · account south"])
    expect(within(row).queryAllByText("claude")).toEqual([])
  })

  test("with no Models map beside it reads the first model it serves, and serving no card of the Models map beside it says so as the thing to fix", async () => {
    await hosted(DAILY)
    expect([card(mapRow("accounts", "daily"), B).querySelector("[data-card-meta]")!.textContent, reasons(mapRow("accounts", "daily"), B)]).toEqual(["runs Oak", ["5h limit or weekly limit"]])
    cleanup()
    await hosted(DAILY, { ...CAREFUL, cards: [CAREFUL.cards[1]], start: "n", lines: [] })
    expect(within(card(mapRow("accounts", "daily"), B)).getByText("Serves no model on the Models map careful: tick one under Models served").hasAttribute("data-card-refused")).toBe(true)
  })

  test("a map whose accounts each come back once free again says so in one line under its canvas; with some marks off it names the ones that do", async () => {
    await hosted({ ...DAILY, cards: DAILY.cards.map((one) => ({ ...one, restore: true })) })
    expect(freeAgain(mapRow("accounts", "daily"))).toEqual(["Each account comes back when it is free again"])
    expect(described(mapRow("accounts", "daily"), B)).toBe(`Weekly limit goes to ${C}. Back here once free again.`)
    cleanup()
    await hosted(DAILY)
    expect(freeAgain(mapRow("accounts", "daily"))).toEqual([`${A}, ${B}, ${C} come back when they are free again`])
    expect(mapRow("accounts", "daily").querySelectorAll("[data-restore],[data-restore-label]").length).toBe(0)
  })

  test("its menu turns the restore mark on or off", async () => {
    const { writes } = await hosted(DAILY)
    await fromMenu(card(mapRow("accounts", "daily"), D), "Restore here")
    expect((last(writes)[0]!["cards"] as readonly Json[])[3]).toEqual({ ...DAILY.cards[3], restore: true })
    await fromMenu(card(mapRow("accounts", "daily"), B), "Restore here")
    expect((last(writes)[0]!["cards"] as readonly Json[])[1]).toEqual({ ...DAILY.cards[1], restore: false })
  })

  test("Models served… ticks the program's models and its default; a program whose listing is missing says why and offers the picker", async () => {
    const { view, writes } = await hosted(DAILY)
    await fromMenu(card(mapRow("accounts", "daily"), `Starts here: ${A}`), "Models served…")
    const ticks = within(view.getByRole("group", { name: `Models ${A} serves` }))
    expect(ticks.getAllByRole("button").filter((one) => one.hasAttribute("aria-pressed")).map((one) => `${one.textContent} ${one.getAttribute("aria-pressed")}`)).toEqual(["The program's default false", "Oak true", "Elm true"])
    await press(ticks.getByRole("button", { name: "Elm" }))
    expect((last(writes)[0]!["cards"] as readonly Json[])[0]).toEqual({ ...DAILY.cards[0], serves: [model("oak")] })
    await fromMenu(card(mapRow("accounts", "daily"), C), "Models served…")
    const missing = within(view.getByRole("group", { name: `Models ${C} serves` }))
    expect([missing.getByText("pi has not listed its models: pi is signed out") !== null, missing.getByRole("button", { name: "Choose a model…" }) !== null]).toEqual([true, true])
  })

  test("Change account… offers each program's accounts no card of the map is on, to pick, never typed, and keeps what it serves", async () => {
    const { view, writes } = await hosted(DAILY)
    await fromMenu(card(mapRow("accounts", "daily"), D), "Change account…")
    const offered = within(view.getByRole("group", { name: `Which account ${D} becomes` }))
    expect(offered.getAllByRole("button").map((one) => one.textContent)).toEqual(["claudeThe machine's own sign-in", "piThe machine's own sign-in", "Cancel"])
    await press(offered.getByRole("button", { name: "pi · The machine's own sign-in" }))
    expect((last(writes)[0]!["cards"] as readonly Json[])[3]).toEqual({ ...DAILY.cards[3], credential: { kind: "own" } })
  })

  test("Change account… onto another program leaves the card serving that program's default alone", async () => {
    const { view, writes } = await hosted(DAILY)
    await fromMenu(card(mapRow("accounts", "daily"), B), "Change account…")
    await press(within(view.getByRole("group", { name: `Which account ${B} becomes` })).getByRole("button", { name: "pi · The machine's own sign-in" }))
    expect((last(writes)[0]!["cards"] as readonly Json[])[1]).toEqual({ ...DAILY.cards[1], program: "pi", credential: { kind: "own" }, serves: [DEFAULT] })
  })

  test("Models served… removes a served model its program does not list, whether another program lists it or none does", async () => {
    const MOVED = { ...DAILY, cards: [account("a", "pi", BASE, [DEFAULT, model("oak"), model("acme/large")], true, 184, 0)], start: "a", lines: [] }
    const { view, writes } = await hosted(MOVED)
    await fromMenu(card(mapRow("accounts", "daily"), `Starts here: ${C}`), "Models served…")
    await press(within(view.getByRole("group", { name: `Models ${C} serves` })).getByRole("button", { name: "Oak" }))
    const first = (last(writes)[0]!["cards"] as readonly Json[])[0]
    await fromMenu(card(mapRow("accounts", "daily"), `Starts here: ${C}`), "Models served…")
    await press(within(view.getByRole("group", { name: `Models ${C} serves` })).getByRole("button", { name: "acme/large" }))
    expect([first, (last(writes)[0]!["cards"] as readonly Json[])[0]]).toEqual([
      { ...MOVED.cards[0], serves: [DEFAULT, model("acme/large")] },
      { ...MOVED.cards[0], serves: [DEFAULT, model("oak")] },
    ])
  })

  test("Choose a model… never adds a model the card already serves", async () => {
    const SERVING = { ...DAILY, cards: [DAILY.cards[0], DAILY.cards[1], { ...DAILY.cards[2], serves: [DEFAULT, model("elm")] }, DAILY.cards[3]] }
    const { view, writes } = await hosted(SERVING)
    await fromMenu(card(mapRow("accounts", "daily"), C), "Models served…")
    await press(within(view.getByRole("group", { name: `Models ${C} serves` })).getByRole("button", { name: "Choose a model…" }))
    await press(within(view.getByRole("dialog", { name: `A model ${C} serves` })).getAllByRole("option", { name: "Elm" })[0]!)
    expect(writes).toEqual([])
  })

  test("Models served… tells two models that share a name apart by their route, and un-pressing one leaves the other as it was", async () => {
    const TWIN_A = { ...ELM, id: ModelId.spelled("twin/a"), name: "Twin", route: "acme" }
    const TWIN_B = { ...ELM, id: ModelId.spelled("twin/b"), name: "Twin", route: "birch" }
    const TWINNED: PickEntry = { ...CLAUDE, models: { listed: { models: [TWIN_A, TWIN_B], at: CHECKED }, failed: null } }
    const offers: MapOffers = { ...OFFERS, picks: new Map([["local", { kind: "read", readFor: new Map(), pickable: { entries: [TWINNED, PI], ladders: [], maps: [], banned: [] } }]]) }
    const SERVING = { ...DAILY, cards: [{ ...DAILY.cards[0], serves: [DEFAULT, model("twin/a")] }, DAILY.cards[1], DAILY.cards[2], DAILY.cards[3]] }
    const writes: Writes = []
    const view = renderOnTheMac(
      <TimersContext.Provider value={manualClock(0)}>
        <FallbackMaps was={null}
          maps={kept(SERVING)}
          offers={offers}
          picker={pickerHost(heldRecents([], []), NEVER_ASKED)}
          measure={sized(AS_ESTIMATED)}
          write={async (own) => {
            writes.push(own)
            return null
          }}
        />
      </TimersContext.Provider>,
    )
    await waitFor(() => expect(document.querySelector("[data-fallback-map]")).not.toBeNull())
    await fromMenu(card(mapRow("accounts", "daily"), `Starts here: ${A}`), "Models served…")
    const ticks = view.getByRole("group", { name: `Models ${A} serves` })
    const shown = [...ticks.querySelectorAll("button[aria-pressed]")].map((one) => `${one.textContent} ${one.getAttribute("aria-pressed")}`)
    expect(shown).toEqual(["The program's default true", "Twin · acme true", "Twin · birch false"])
    await press(within(ticks).getByRole("button", { name: "Twin · acme" }))
    expect((last(writes)[0]!["cards"] as readonly Json[])[0]).toEqual({ ...SERVING.cards[0], serves: [DEFAULT] })
  })

  test("a card on a program not listed, or on an account its machine lacks, says so on the card", async () => {
    await hosted({ ...DAILY, cards: [{ ...DAILY.cards[0], program: "gone" }, { ...DAILY.cards[1], credential: { kind: "home", name: "away" } }, DAILY.cards[2], DAILY.cards[3]] })
    expect([...mapRow("accounts", "daily").querySelectorAll("[data-card-refused]")].map((one) => one.textContent)).toEqual(["Not on This Mac. Tendies pass it over.", "gone is not listed under Programs for this garden"])
  })
})

describe("an Accounts map on two machines", () => {
  const read = (entries: readonly PickEntry[]) => ({ kind: "read", readFor: new Map(), pickable: { entries, ladders: [], maps: [], banned: [] } }) as const
  const CX: PickEntry = { name: ProgramName.spelled("cx"), kind: "codex", shown: "Codex", on: true, models: { listed: { models: [OAK], at: CHECKED }, failed: null }, accounts: [] }
  const TWO: MapOffers = { ...OFFERS, picks: new Map([["local", read([CLAUDE])], ["box", read([PI])], ["spare", read([CX])]]), machines: [{ value: "local", label: "the machine you sit at" }, { value: "box", label: "box" }, { value: "spare", label: "spare" }] }
  const hostedOnTwo = async (maps: readonly KeptMap[]) => {
    const writes: Writes = []
    function Fed() {
      const [shown, setShown] = useState(maps)
      return (
        <TimersContext.Provider value={manualClock(0)}>
          <FallbackMaps was={null}
            maps={shown}
            offers={TWO}
            picker={pickerHost(heldRecents([], []), NEVER_ASKED)}
            measure={sized(AS_ESTIMATED)}
            write={async (own) => {
              writes.push(own)
              setShown(kept(...own))
              return null
            }}
          />
        </TimersContext.Provider>
      )
    }
    const view = renderOnTheMac(<Fed />)
    await waitFor(() => expect(document.querySelector("[data-fallback-map]")).not.toBeNull())
    return { view, writes }
  }
  const chain = (name: string): HTMLElement => within(mapRow("accounts", "daily")).getByRole("region", { name })

  test("draws one chain per machine that holds cards, under its name, each with its own start; a machine with no card is left out, and the map has one Add an account", async () => {
    await hostedOnTwo(kept(DAILY))
    expect([...mapRow("accounts", "daily").querySelectorAll("[data-chain]")].map((one) => one.getAttribute("aria-label"))).toEqual(["the machine you sit at", "box"])
    expect([cards(chain("the machine you sit at")), cards(chain("box"))]).toEqual([[`Starts here: ${A}`, B], [`Starts here: ${C}`, D]])
    expect(within(mapRow("accounts", "daily")).getAllByRole("button", { name: "Add an account" }).length).toBe(1)
  })

  test("a map on one machine draws its chain with no machine's name over it", async () => {
    await hostedOnTwo(kept({ ...DAILY, cards: [DAILY.cards[0], DAILY.cards[1]], lines: [DAILY.lines[0], DAILY.lines[1]] }))
    expect([mapRow("accounts", "daily").querySelectorAll("[data-chain]").length, within(mapRow("accounts", "daily")).queryByText("the machine you sit at")]).toEqual([1, null])
  })

  test("a line between two machines is dropped when read, so the next save keeps none", async () => {
    const { writes } = await hostedOnTwo(kept(DAILY))
    expect(chain("the machine you sit at").querySelectorAll("[data-line]").length + chain("box").querySelectorAll("[data-line]").length).toBe(2)
    await fromMenu(card(mapRow("accounts", "daily"), D), "Restore here")
    expect(last(writes)[0]!["lines"]).toEqual([DAILY.lines[0], DAILY.lines[1], DAILY.lines[3]])
  })

  test("Add an account offers each machine's programs under its name and joins the new card from that machine's last card on every limit and error", async () => {
    const { view, writes } = await hostedOnTwo(kept(DAILY))
    await press(within(mapRow("accounts", "daily")).getByRole("button", { name: "Add an account" }))
    const asked = within(view.getByRole("group", { name: "Which account daily adds" }))
    expect(asked.getAllByRole("group").map((one) => one.getAttribute("aria-label"))).toEqual(["On the machine you sit at", "On box", "On spare"])
    const offered = within(asked.getByRole("group", { name: "On box" }))
    expect(offered.getAllByRole("button").map((one) => one.getAttribute("aria-label") ?? one.textContent)).toEqual(["pi · The machine's own sign-in"])
    await press(offered.getByRole("button", { name: "pi · The machine's own sign-in" }))
    expect([(last(writes)[0]!["lines"] as readonly Json[]).at(-1), (last(writes)[0]!["cards"] as readonly { readonly id: string }[]).at(-1)!.id]).toEqual([{ from: "d", on: "any-refusal", to: "account-1" }, "account-1"])
    expect(reasons(chain("box"), "pi · The machine's own sign-in")).toEqual(["any limit or error"])
  })

  test("a map read with lines between two machines says so once, with how many, before the next save leaves them out", async () => {
    await hostedOnTwo(kept(DAILY))
    expect([...mapRow("accounts", "daily").querySelectorAll("[role='status'],[data-notice]")].map((one) => one.textContent).filter((words) => words!.includes("two machines"))).toEqual([
      "One line of daily joins cards on two machines. Routing never follows a line between machines, so it is left out the next time fallbacks are saved.",
    ])
  })

  test("a machine's only card has no restore mark; a machine's start with cards behind it keeps it", async () => {
    await hostedOnTwo(kept({ ...DAILY, cards: [DAILY.cards[0], DAILY.cards[1], DAILY.cards[2]], lines: [DAILY.lines[0]] }))
    expect(freeAgain(mapRow("accounts", "daily"))).toEqual(["Each account comes back when it is free again"])
    expect([described(mapRow("accounts", "daily"), `Starts here: ${A}`).includes("Back here"), described(mapRow("accounts", "daily"), `Starts here: ${C}`).includes("Back here")]).toEqual([true, false])
  })

  test("Start here on the second machine makes the card its machine's start and leaves the first machine's", async () => {
    const { writes } = await hostedOnTwo(kept(DAILY))
    await fromMenu(card(chain("box"), D), "Start here")
    expect([last(writes)[0]!["start"], cards(chain("the machine you sit at"))[0], cards(chain("box"))[0]]).toEqual(["a", `Starts here: ${A}`, `Starts here: ${D}`])
  })
})

describe("a model card", () => {
  test("draws its model or the program's default, its effort, and the marks of the programs whose accounts serve it", async () => {
    await hosted(DAILY, CAREFUL)
    const row = mapRow("models", "careful")
    expect(cards(row)).toEqual([`Starts here: ${M}`, N, O, P])
    expect([markBeside(card(row, `Starts here: ${M}`)), markBeside(card(row, P))]).toEqual([markOf("claude-code"), markOf("pi")])
    expect(card(row, O).querySelector("svg")).toBeNull()
  })

  test("draws the marks of every program serving it before its title, and under it those programs, its effort when one is set and what brings routing to it", async () => {
    const both = { ...DAILY, cards: DAILY.cards.map((one) => (one.id === "a" ? { ...one, serves: [...one.serves, DEFAULT] } : one)) }
    await hosted(both, CAREFUL)
    const face = card(mapRow("models", "careful"), P)
    const title = face.querySelector("[data-card-title]") as HTMLElement
    const marks = face.querySelector("[data-card-marks]") as HTMLElement
    expect([title.textContent, title.firstElementChild === marks, marks.querySelectorAll("svg").length]).toEqual(["The program's default", true, 2])
    expect([card(mapRow("models", "careful"), `Starts here: ${M}`).textContent, card(mapRow("models", "careful"), N).textContent, face.textContent]).toEqual(["Oakclaude · high", "Elmclaude", "The program's defaultclaude, pisecurity blocker"])
  })

  test("Add a model, a glyph beside the map's menu, picks a model with the picker and adds it as a card", async () => {
    const { view, writes } = await hosted(CAREFUL)
    const add = within(mapRow("models", "careful")).getByRole("button", { name: "Add a model" })
    expect([add.textContent, add.closest("[data-map-add]")!.nextElementSibling!.hasAttribute("data-map-menu")]).toEqual(["", true])
    await press(add)
    await press(within(view.getByRole("dialog", { name: "New model on careful" })).getAllByRole("option", { name: "Oak" })[0]!)
    await press(within(view.getByRole("dialog", { name: "New model on careful" })).getByRole("option", { name: "low" }))
    expect((last(writes)[0]!["cards"] as readonly { readonly target: Json; readonly effort: string | null }[]).map((one) => [one.target, one.effort]).at(-1)).toEqual([model("oak"), "low"])
  })

  test("Change… picks its model and effort with the picker", async () => {
    const { view, writes } = await hosted(CAREFUL)
    await fromMenu(card(mapRow("models", "careful"), N), "Change…")
    await press(within(view.getByRole("dialog", { name: `Change ${N}` })).getAllByRole("option", { name: "Oak" })[0]!)
    await press(within(view.getByRole("dialog", { name: `Change ${N}` })).getByRole("option", { name: "low" }))
    expect((last(writes)[0]!["cards"] as readonly Json[])[1]).toEqual({ ...CAREFUL.cards[1], target: model("oak"), effort: "low" })
  })

  test("Change… applies a model picked alone, with the card's effort when the model has it and the model's own when it has not, and stays open on the model's levels", async () => {
    const PICKED = { ...CAREFUL, start: "q", cards: [modelCard("q", model("acme/large"), "high", 92, 0), modelCard("r", DEFAULT, "medium", 276, 0)], lines: [] }
    const { view, writes } = await hosted(PICKED)
    await fromMenu(card(mapRow("models", "careful"), "Starts here: acme/large · high"), "Change…")
    const kept = view.getByRole("dialog", { name: "Change acme/large · high" })
    await press(within(kept).getAllByRole("option", { name: "Oak" })[0]!)
    expect([(last(writes)?.[0]?.["cards"] as readonly Json[] | undefined)?.[0], within(kept).queryByRole("listbox", { name: "Effort of Oak" }) !== null]).toEqual([{ ...PICKED.cards[0], target: model("oak"), effort: "high" }, true])
    fireEvent.keyDown(kept, { key: "Escape" })
    await fromMenu(card(mapRow("models", "careful"), "The program's default · medium"), "Change…")
    await press(within(view.getByRole("dialog", { name: "Change The program's default · medium" })).getAllByRole("option", { name: "Oak" })[0]!)
    expect((last(writes)?.[0]?.["cards"] as readonly Json[] | undefined)?.[1]).toEqual({ ...PICKED.cards[1], target: model("oak"), effort: null })
  })

  test("a model press the daemon refuses closes Change… and says the refusal on the map", async () => {
    const { view } = hostedWith(kept(CAREFUL), { tone: "error", words: "The daemon could not keep the map" }, sized(AS_ESTIMATED))
    await waitFor(() => expect(document.querySelector("[data-fallback-map]")).not.toBeNull())
    await fromMenu(card(mapRow("models", "careful"), N), "Change…")
    await press(within(view.getByRole("dialog", { name: `Change ${N}` })).getAllByRole("option", { name: "Oak" })[0]!)
    expect([document.querySelector('[role="dialog"]') === null, mapRow("models", "careful").querySelector('[role="alert"]')?.textContent ?? null]).toEqual([true, "The daemon could not keep the map"])
  })

  test("a refusal answering a model press that lands after the level press's answer is not said over it", async () => {
    const first = Promise.withResolvers<Notice | null>()
    const { view } = hostedBy(kept(CAREFUL), async (writes) => (writes.length === 1 ? first.promise : null), sized(AS_ESTIMATED))
    await waitFor(() => expect(document.querySelector("[data-fallback-map]")).not.toBeNull())
    await fromMenu(card(mapRow("models", "careful"), N), "Change…")
    await press(within(view.getByRole("dialog", { name: `Change ${N}` })).getAllByRole("option", { name: "Oak" })[0]!)
    await press(within(view.getByRole("dialog", { name: `Change ${N}` })).getByRole("option", { name: "low" }))
    await act(async () => {
      first.resolve({ tone: "error", words: "The daemon could not keep the map" })
      await frame()
    })
    expect(within(mapRow("models", "careful")).queryByRole("alert")).toBeNull()
  })

  test("a model that applied stays applied when the level pressed after it is refused: the card reads the model at its own effort and the refusal is said on the map", async () => {
    const writes: Writes = []
    const view = renderOnTheMac(<FedBack first={kept(CAREFUL)} writes={writes} />)
    await waitFor(() => expect(document.querySelector("[data-fallback-map]")).not.toBeNull())
    await fromMenu(card(mapRow("models", "careful"), N), "Change…")
    await press(within(view.getByRole("dialog", { name: `Change ${N}` })).getAllByRole("option", { name: "Oak" })[0]!)
    await press(within(view.getByRole("dialog", { name: "Change Oak · default effort" })).getByRole("option", { name: "high" }))
    expect([cards(mapRow("models", "careful")).includes("Oak · default effort"), view.queryByRole("dialog"), within(mapRow("models", "careful")).getByRole("alert").textContent, writes.length]).toEqual([true, null, `${M} is already a card on careful`, 1])
  })
})

describe("a line", () => {
  test("on an Accounts map ticks only what the card's program reports, in his words, the limits, then the errors, then nearly at a limit", async () => {
    const { view } = await hosted(DAILY)
    const offered = async (from: string, to: string): Promise<readonly (readonly string[])[]> => {
      await lineFrom(mapRow("accounts", "daily"), from, to)
      const asked = within(view.getByRole("group", { name: /^The line from/ }))
      const words = ["Limits", "Errors", "Nearly at a limit"].map((group) => within(asked.getByRole("group", { name: group })).getAllByRole("button").map((one) => `${one.textContent} ${one.getAttribute("aria-pressed")}`))
      await press(asked.getByRole("button", { name: "Done" }))
      return words
    }
    expect(await offered(`Starts here: ${A}`, B)).toEqual([
      ["5h limit reached true", "Weekly limit reached true", "Any other limit reached false"],
      ["Too many requests (429) false", "Overloaded (529) false", "Server error false", "Signed out false"],
      ["Nearly at a limit false"],
    ])
    expect((await offered(C, D))[0]).toEqual(["Budget reached true", "Any other limit reached false"])
  })

  test("Connect… makes a line from the keyboard alone: which card, on every limit and error", async () => {
    const { view, writes } = await hosted(DAILY)
    await fromMenu(card(mapRow("accounts", "daily"), D), "Connect…")
    const asked = within(view.getByRole("group", { name: `Connect ${D}` }))
    await press(asked.getByRole("button", { name: A }))
    expect(last(writes)[0]!["lines"]).toEqual([...DAILY.lines, { from: "d", on: "any-refusal", to: "a" }])
  })

  test("on a Models map is only a security blocker, so Connect… asks only which card", async () => {
    const { view, writes } = await hosted(CAREFUL)
    await fromMenu(card(mapRow("models", "careful"), `Starts here: ${M}`), "Connect…")
    const asked = within(view.getByRole("group", { name: `Connect ${M}` }))
    expect(within(asked.getByRole("group", { name: "Which card it goes to" })).getAllByRole("button").map((one) => one.textContent)).toEqual([N, P])
    await press(asked.getByRole("button", { name: P }))
    expect(last(writes)[0]!["lines"]).toEqual([...CAREFUL.lines, { from: "m", on: "security-blocker", to: "p" }])
  })

  test("drawn from a card's connect arrow onto another card is written at once, on every limit and error; let go elsewhere, nothing is made", async () => {
    const { view, writes } = await hosted(DAILY, CAREFUL)
    const arrow = (kind: "accounts" | "models", name: string, id: string): HTMLElement => mapRow(kind, name).querySelector(`[data-card-at="${id}"] [data-connect]`) as HTMLElement
    await drag(arrow("accounts", "daily", "d"), { x: 264, y: 584 }, { x: 900, y: 900 })
    expect([view.queryByRole("group", { name: /^Connect / }), writes]).toEqual([null, []])
    await drag(arrow("accounts", "daily", "d"), { x: 264, y: 584 }, { x: 260, y: 40 })
    expect(last(writes)[0]!["lines"]).toEqual([...DAILY.lines, { from: "d", on: "any-refusal", to: "a" }])
    await drag(arrow("models", "careful", "n"), { x: 356, y: 104 }, { x: 260, y: 460 })
    expect(last(writes)[1]!["lines"]).toEqual([...CAREFUL.lines, { from: "n", on: "security-blocker", to: "p" }])
  })

  test("drawn onto a card it already goes to opens that line and writes nothing", async () => {
    const { view, writes } = await hosted(CAREFUL)
    const arrow = mapRow("models", "careful").querySelector('[data-card-at="m"] [data-connect]') as HTMLElement
    await drag(arrow, { x: 172, y: 104 }, { x: 264, y: 250 })
    expect([view.getByRole("group", { name: `The line from ${M} to ${O}` }) !== null, writes]).toEqual([true, []])
  })

  test("pressed on the canvas or chosen from its card's menu opens its ticks: every limit and error ticked keeps one catch-all line, unticking one keeps the rest, and it is removed", async () => {
    const writes: Writes = []
    const view = renderOnTheMac(<FedBack first={kept(DAILY)} writes={writes} />)
    await waitFor(() => expect(mapRow("accounts", "daily")).not.toBeNull())
    await press(mapRow("accounts", "daily").querySelector('[data-line-press="0"]') as HTMLElement)
    const tick = async (words: string): Promise<void> => press(within(view.getByRole("group", { name: `The line from ${A} to ${B}` })).getByRole("button", { name: words }))
    for (const words of ["Any other limit reached", "Too many requests (429)", "Overloaded (529)", "Server error", "Signed out"]) await tick(words)
    expect([last(writes)[0]!["lines"], reasons(mapRow("accounts", "daily"), B)]).toEqual([[{ from: "a", on: "any-refusal", to: "b" }, DAILY.lines[2], DAILY.lines[3]], ["any limit or error"]])
    await tick("Overloaded (529)")
    expect((last(writes)[0]!["lines"] as readonly { readonly on: string }[]).map((one) => one.on)).toEqual(["five-hour", "weekly", "usage", "rate-limited", "server-error", "signed-out", "weekly", "budget"])
    await press(within(view.getByRole("group", { name: `The line from ${A} to ${B}` })).getByRole("button", { name: "Done" }))
    await lineFrom(mapRow("accounts", "daily"), B, C)
    await press(within(view.getByRole("group", { name: /^The line from/ })).getByRole("button", { name: "Remove this line" }))
    expect((last(writes)[0]!["lines"] as readonly { readonly from: string }[]).map((one) => one.from)).toEqual(["a", "a", "a", "a", "a", "a", "c"])
  })

  test("two cards one card leads to are tried in turn, and the second can be tried first", async () => {
    const twice = { ...DAILY, lines: [{ from: "a", on: "weekly", to: "b" }, { from: "a", on: "weekly", to: "c" }] }
    const { view, writes } = await hosted(twice)
    expect(reasons(mapRow("accounts", "daily"), C)).toEqual(["weekly limit, tried second"])
    await lineFrom(mapRow("accounts", "daily"), `Starts here: ${A}`, C)
    await press(within(view.getByRole("group", { name: /^The line from/ })).getByRole("button", { name: "Try it earlier" }))
    expect(last(writes)[0]!["lines"]).toEqual([twice.lines[1], twice.lines[0]])
  })
})

describe("a line's words are what routing does", () => {
  test("a catch-all beside a line for the weekly limit reads every case but the weekly limit, and its panel leaves the weekly limit unticked", async () => {
    const { view } = await hosted({ ...DAILY, lines: [{ from: "a", on: "any-refusal", to: "b" }, { from: "a", on: "weekly", to: "c" }] })
    expect([reasons(mapRow("accounts", "daily"), C), reasons(mapRow("accounts", "daily"), B)]).toEqual([["weekly limit"], ["any limit or error but weekly limit"]])
    await lineFrom(mapRow("accounts", "daily"), `Starts here: ${A}`, B)
    const limits = within(within(view.getByRole("group", { name: `The line from ${A} to ${B}` })).getByRole("group", { name: "Limits" }))
    expect(limits.getAllByRole("button").map((one) => `${one.textContent} ${one.getAttribute("aria-pressed")}`)).toEqual(["5h limit reached true", "Weekly limit reached false", "Any other limit reached true"])
  })

  test("a 5h line between two cards whose program is not listed reads its case, and a tick pressed writes only that tick", async () => {
    const GA = "gone · account north"
    const GB = "gone · account south"
    const { view, writes } = await hosted({ ...DAILY, cards: [{ ...DAILY.cards[0], program: "gone" }, { ...DAILY.cards[1], program: "gone" }], lines: [{ from: "a", on: "five-hour", to: "b" }] })
    await lineFrom(mapRow("accounts", "daily"), `Starts here: ${GA}`, GB)
    await press(within(view.getByRole("group", { name: `The line from ${GA} to ${GB}` })).getByRole("button", { name: "Overloaded (529)" }))
    expect(last(writes)[0]!["lines"]).toEqual([{ from: "a", on: "five-hour", to: "b" }, { from: "a", on: "overloaded", to: "b" }])
  })
})

describe("a card's place", () => {
  test("is where its grip is dropped, kept in the map's own steps and snapped to 8; a drag of 3 is a press and moves nothing", async () => {
    const { writes } = await hosted(DAILY)
    const grip = mapRow("accounts", "daily").querySelector('[data-card-at="d"] [data-grip]') as HTMLElement
    await drag(grip, { x: 100, y: 100 }, { x: 103, y: 100 })
    expect(writes).toEqual([])
    await drag(grip, { x: 100, y: 100 }, { x: 46, y: 75 })
    expect((last(writes)[0]!["cards"] as readonly { readonly at: unknown }[])[3]!.at).toEqual({ x: 120, y: 456 })
  })

  test("a drag the pointer cancels writes nothing, and a later let-go anywhere writes nothing and opens nothing", async () => {
    const { view, writes } = await hosted(DAILY)
    const grip = mapRow("accounts", "daily").querySelector('[data-card-at="d"] [data-grip]') as HTMLElement
    const arrow = mapRow("accounts", "daily").querySelector('[data-card-at="d"] [data-connect]') as HTMLElement
    await act(async () => {
      fireEvent.pointerDown(grip, { button: 0, clientX: 100, clientY: 100 })
      fireEvent.pointerMove(window, { clientX: 37, clientY: 75 })
      fireEvent.pointerCancel(window, { clientX: 37, clientY: 75 })
      fireEvent.pointerDown(arrow, { button: 0, clientX: 264, clientY: 584 })
      fireEvent.pointerMove(window, { clientX: 260, clientY: 40 })
      fireEvent.pointerCancel(window, { clientX: 260, clientY: 40 })
      fireEvent.pointerUp(window, { clientX: 260, clientY: 40 })
      await frame()
    })
    expect([writes, view.queryByRole("group", { name: /^Connect / }) === null]).toEqual([[], true])
  })

  test("Move… moves it with the arrow keys, 8 at a time or 40 with shift, says where, and Enter keeps it where a drag would; Escape puts it back", async () => {
    const { writes } = await hosted(DAILY)
    const moved = async (keys: readonly { readonly key: string; readonly shiftKey: boolean }[]): Promise<HTMLElement> => {
      await fromMenu(card(mapRow("accounts", "daily"), D), "Move…")
      const moving = within(mapRow("accounts", "daily")).getByRole("application", { name: `Moving ${D}` })
      for (const key of keys) await act(async () => void fireEvent.keyDown(moving, key))
      return moving
    }
    const keys = [{ key: "ArrowLeft", shiftKey: true }, { key: "ArrowLeft", shiftKey: false }, { key: "ArrowLeft", shiftKey: false }, { key: "ArrowLeft", shiftKey: false }, { key: "ArrowUp", shiftKey: false }, { key: "ArrowUp", shiftKey: false }, { key: "ArrowUp", shiftKey: false }]
    const moving = await moved(keys)
    expect(mapRow("accounts", "daily").querySelector("[aria-live]")?.textContent).toBe(`${D} is 120 across and 456 down`)
    await act(async () => void fireEvent.keyDown(moving, { key: "Escape" }))
    expect(writes).toEqual([])
    await act(async () => void fireEvent.keyDown(await moved(keys), { key: "Enter" }))
    expect((last(writes)[0]!["cards"] as readonly { readonly at: unknown }[])[3]!.at).toEqual({ x: 120, y: 456 })
  })

  test("Move… ends as Escape does when focus leaves the card, and nothing is written", async () => {
    const { writes } = await hosted(DAILY)
    await fromMenu(card(mapRow("accounts", "daily"), D), "Move…")
    const moving = within(mapRow("accounts", "daily")).getByRole("application", { name: `Moving ${D}` })
    await act(async () => void fireEvent.keyDown(moving, { key: "ArrowLeft", shiftKey: false }))
    await act(async () => void fireEvent.blur(moving))
    expect([within(mapRow("accounts", "daily")).queryByRole("application") === null, writes]).toEqual([true, []])
  })

  test("Tidy, on the map's menu, lays the start and any card nothing leads to down the left, and each step from them one place to the right", async () => {
    const { writes } = await hosted({ ...CAREFUL, cards: CAREFUL.cards.map((one) => ({ ...one, at: { x: 400, y: 400 } })) })
    await fromMenu(mapMenu("models", "careful"), "Tidy")
    expect((last(writes)[0]!["cards"] as readonly { readonly at: unknown }[]).map((one) => one.at)).toEqual([{ x: 0, y: 0 }, { x: 0, y: 80 }, { x: 240, y: 0 }, { x: 480, y: 0 }])
  })

  test("Tidy runs a chain along one row, and a branch drops one row under the step it leaves from", async () => {
    const { writes } = await hosted({ ...DAILY, cards: DAILY.cards.map((one) => ({ ...one, at: { x: 0, y: 0 } })) })
    await fromMenu(mapMenu("accounts", "daily"), "Tidy")
    expect((last(writes)[0]!["cards"] as readonly { readonly at: unknown }[]).map((one) => one.at)).toEqual([{ x: 0, y: 0 }, { x: 240, y: 0 }, { x: 480, y: 0 }, { x: 720, y: 0 }])
    cleanup()
    const fork = { ...DAILY, name: "fork", cards: [{ ...DAILY.cards[0]!, restore: false }, DAILY.cards[1]!, DAILY.cards[2]!], lines: [{ from: "a", on: "weekly", to: "b" }, { from: "a", on: "usage", to: "c" }] }
    const forked = await hosted(fork)
    await fromMenu(mapMenu("accounts", "fork"), "Tidy")
    expect((last(forked.writes)[0]!["cards"] as readonly { readonly at: unknown }[]).map((one) => one.at)).toEqual([{ x: 0, y: 0 }, { x: 240, y: 0 }, { x: 240, y: 80 }])
  })
})

describe("a map's name and what it applies to", () => {
  test("a map shows no text field until Rename… on its menu", async () => {
    await hosted(DAILY)
    expect(within(mapRow("accounts", "daily")).queryAllByRole("textbox")).toEqual([])
    await fromMenu(mapMenu("accounts", "daily"), "Rename…")
    expect((within(mapRow("accounts", "daily")).getByRole("textbox", { name: "Fallback map name" }) as HTMLInputElement).value).toBe("daily")
  })

  test("everything, roles or gardens are chosen with pickers and written", async () => {
    const { writes } = await hosted(DAILY)
    await fromMenu(mapMenu("accounts", "daily"), "Applies to…")
    const row = within(mapRow("accounts", "daily"))
    await press(row.getByRole("radio", { name: "Roles" }))
    expect(last(writes)[0]!["applies"]).toEqual({ kind: "roles", roles: [] })
    await press(row.getByRole("radio", { name: "Gardens" }))
    expect(last(writes)[0]!["applies"]).toEqual({ kind: "gardens", gardens: [] })
  })

  test("a role or garden pressed is applied to or no longer, and the name is written on Enter", async () => {
    const { writes } = await hosted({ ...DAILY, applies: { kind: "roles", roles: ["reviewer"] } }, { ...CAREFUL, applies: { kind: "gardens", gardens: [] } })
    await fromMenu(mapMenu("accounts", "daily"), "Applies to…")
    await press(within(mapRow("accounts", "daily")).getByRole("button", { name: "Builder" }))
    expect(last(writes)[0]!["applies"]).toEqual({ kind: "roles", roles: ["reviewer", "builder"] })
    await fromMenu(mapMenu("models", "careful"), "Applies to…")
    await press(within(mapRow("models", "careful")).getByRole("button", { name: "Shop" }))
    expect(last(writes)[1]!["applies"]).toEqual({ kind: "gardens", gardens: ["t-shop"] })
    await renamed("accounts", "daily", "team")
    expect(last(writes)[0]!["name"]).toBe("team")
  })

  test("Safety's reviewer is offered under Roles by its name, though no Tendy is started in it by hand, and pressed it is written by its id", async () => {
    const { writes } = await hosted({ ...DAILY, applies: { kind: "roles", roles: [] } })
    await fromMenu(mapMenu("accounts", "daily"), "Applies to…")
    await press(within(mapRow("accounts", "daily")).getByRole("button", { name: "Safety reviewer" }))
    expect(last(writes)[0]!["applies"]).toEqual({ kind: "roles", roles: ["safety-reviewer"] })
  })

  test("a map kept above reads its roles by their names, a role no longer offered by the name made from it, never an id", async () => {
    hostedWith([{ value: { ...DAILY, applies: { kind: "roles", roles: ["safety-reviewer", "root-digger"] } } as unknown as Json, keptAbove: FROM_HOME }], null, sized(AS_ESTIMATED))
    await waitFor(() => expect(mapRow("accounts", "daily")).not.toBeNull())
    expect(within(mapRow("accounts", "daily")).getByRole("heading").textContent).toBe("Accounts for Safety reviewer, Root digger")
  })

  test("two maps of one kind kept applying to the same Tendies are said on the later one's row as soon as they are read, by their names", async () => {
    const { writes } = await hosted(DAILY, { ...DAILY, name: "spare" })
    expect([...document.querySelectorAll("[data-fallback-map] h4")].map((one) => one.textContent)).toEqual(["Accounts for everything · daily", "Accounts for everything · spare"])
    expect([within(mapRow("accounts", "spare")).queryByText("The Accounts maps daily and spare both apply to everything: one map of a kind applies to everything") !== null, within(mapRow("accounts", "daily")).queryByText(/both apply to/), writes]).toEqual([true, null, []])
  })

  test("two maps applying to Safety's reviewer say so by the role's name, never its id", async () => {
    await hosted({ ...DAILY, applies: { kind: "roles", roles: ["safety-reviewer"] } }, { ...DAILY, name: "spare", applies: { kind: "roles", roles: ["safety-reviewer"] } })
    expect(within(mapRow("accounts", "spare")).getByText(/both apply to/).textContent).toBe("The Accounts maps daily and spare both apply to the role Safety reviewer: a role takes one")
  })

  test("two maps applying to one garden say so by the garden's name, never its id", async () => {
    await hosted({ ...DAILY, applies: { kind: "gardens", gardens: ["t-shop"] } }, { ...DAILY, name: "spare", applies: { kind: "gardens", gardens: ["t-shop"] } })
    expect(within(mapRow("accounts", "spare")).getByText(/both apply to/).textContent).toBe("The Accounts maps daily and spare both apply to the garden Shop: a garden takes one")
  })

  test("a garden's own maps the same as Home's are drawn once, with no clash: Home's copies they replace are left out", async () => {
    const builder = { ...CAREFUL, name: "Builder", applies: { kind: "roles", roles: ["builder"] } }
    hostedWith([...kept(DAILY, builder), ...keptAt(FROM_HOME, DAILY, builder)], null, sized(AS_ESTIMATED))
    await waitFor(() => expect(mapRow("accounts", "daily")).not.toBeNull())
    expect([document.querySelectorAll("[data-fallback-map]").length, document.querySelectorAll("[data-fallback-map] [role=alert]").length, within(document.body).queryByText("from Home")]).toEqual([2, 0, null])
  })

  test("a map from Home stays while it still applies somewhere the garden's own do not, and no clash is said across the two", async () => {
    const builder = { ...CAREFUL, name: "Builder", applies: { kind: "roles", roles: ["builder"] } }
    hostedWith([...kept(builder), ...keptAt(FROM_HOME, { ...builder, name: "Both", applies: { kind: "roles", roles: ["builder", "reviewer"] } })], null, sized(AS_ESTIMATED))
    await waitFor(() => expect(mapRow("models", "Both")).not.toBeNull())
    expect([within(mapRow("models", "Both")).getByText("from Home") !== null, document.querySelectorAll("[data-fallback-map] [role=alert]").length]).toEqual([true, 0])
  })

  test("a map from Home on a program the garden's own everything map leaves is still drawn, since a role fenced off the garden's map runs on Home's", async () => {
    const garden = { ...DAILY, name: "a", start: "c", cards: DAILY.cards.filter((card) => card.id === "c"), lines: [] }
    const home = { ...DAILY, name: "x", start: "a", cards: DAILY.cards.filter((card) => card.id === "a"), lines: [] }
    hostedWith([...kept(garden), ...keptAt(FROM_HOME, home)], null, sized(AS_ESTIMATED))
    await waitFor(() => expect(mapRow("accounts", "a")).not.toBeNull())
    expect([mapRow("accounts", "x") === null ? null : within(mapRow("accounts", "x")).getByText("from Home").textContent, document.querySelectorAll("[data-fallback-map] [role=alert]").length]).toEqual(["from Home", 0])
  })

  test("a map from Home applying only to roles the garden's own maps take is still drawn, since a Tendy pinned to it by name runs on it", async () => {
    const builder = { kind: "roles", roles: ["builder"] }
    hostedWith([...kept({ ...DAILY, name: "a", applies: builder }), ...keptAt(FROM_HOME, { ...DAILY, name: "pinned", start: "b", applies: builder })], null, sized(AS_ESTIMATED))
    await waitFor(() => expect(mapRow("accounts", "a")).not.toBeNull())
    expect([mapRow("accounts", "pinned") === null ? null : within(mapRow("accounts", "pinned")).getByText("from Home").textContent, document.querySelectorAll("[data-fallback-map] [role=alert]").length]).toEqual(["from Home", 0])
  })

  test("two maps from Home applying to the same Tendies still say so", async () => {
    hostedWith(keptAt(FROM_HOME, DAILY, { ...DAILY, name: "spare" }), null, sized(AS_ESTIMATED))
    await waitFor(() => expect(mapRow("accounts", "spare")).not.toBeNull())
    expect(within(mapRow("accounts", "spare")).getByRole("alert").textContent).toBe("The Accounts maps daily and spare both apply to everything: one map of a kind applies to everything")
  })

  test("two maps of one kind applying to the same Tendies is said under the map that clashes, and nothing is written", async () => {
    const { writes } = await hosted(DAILY, { ...DAILY, name: "spare", applies: { kind: "roles", roles: [] } })
    await fromMenu(mapMenu("accounts", "spare"), "Applies to…")
    await press(within(mapRow("accounts", "spare")).getByRole("radio", { name: "Everything" }))
    expect(writes).toEqual([])
    await waitFor(() => expect(within(mapRow("accounts", "spare")).getByRole("alert").textContent).toBe("The Accounts maps daily and spare both apply to everything: one map of a kind applies to everything"))
  })
})

describe("what the editor offers", () => {
  test("Models served… cannot untick the last model a card serves", async () => {
    const { view } = await hosted(DAILY)
    await fromMenu(card(mapRow("accounts", "daily"), B), "Models served…")
    const ticks = within(view.getByRole("group", { name: `Models ${B} serves` }))
    expect([ticks.getByRole("button", { name: "Oak" }).hasAttribute("disabled"), ticks.getByRole("button", { name: "Elm" }).hasAttribute("disabled")]).toEqual([true, false])
  })

  test("a name no map can have, or one another map of its kind has, is said in words and nothing is written", async () => {
    const { writes } = await hosted(DAILY, { ...DAILY, name: "spare", applies: { kind: "roles", roles: [] } })
    const named = async (value: string): Promise<string> => {
      await renamed("accounts", "spare", value)
      return within(mapRow("accounts", "spare")).getByRole("alert").textContent!
    }
    expect([await named("work/map"), await named("daily"), writes]).toEqual([
      "\"work/map\" cannot name a map: use 1 to 128 letters, digits, '.', '_', ':', '-' or one space between words, each word starting with a letter or digit",
      "Another Accounts map is named daily: give each its own name",
      [],
    ])
  })

  test("a model pressed and then a level another card already has: the model is written at its own effort, and the level is said by its words and not written", async () => {
    const { view, writes } = await hosted(CAREFUL)
    await fromMenu(card(mapRow("models", "careful"), N), "Change…")
    await press(within(view.getByRole("dialog", { name: `Change ${N}` })).getAllByRole("option", { name: "Oak" })[0]!)
    await press(within(view.getByRole("dialog", { name: `Change ${N}` })).getByRole("option", { name: "high" }))
    expect([within(mapRow("models", "careful")).getByRole("alert").textContent, writes.map((one) => ((one[0] as Readonly<Record<string, unknown>>)["cards"] as readonly Json[])[1])]).toEqual([`${M} is already a card on careful`, [{ ...CAREFUL.cards[1], target: model("oak"), effort: null }]])
  })

  test("a new map named as another of its kind is said in words and nothing is written", async () => {
    const { view, writes } = await hosted(CAREFUL)
    await press(view.getByRole("button", { name: "Add a Models map" }))
    const form = within(view.getByRole("group", { name: "New Models map" }))
    fireEvent.change(form.getByRole("textbox", { name: "Name" }), { target: { value: "careful" } })
    await press(form.getByRole("button", { name: "Choose the model it starts on" }))
    await press(within(view.getByRole("dialog", { name: "Where the new Models map starts" })).getAllByRole("option", { name: "Elm" })[0]!)
    await press(form.getByRole("button", { name: "Save" }))
    expect([form.getByRole("alert").textContent, writes]).toEqual(["Another Models map is named careful: give each its own name", []])
  })
})

describe("what is kept", () => {
  const rung = (program: string, credential: Json, model: string | null) => ({ program, credential, model, effort: null })
  const LADDER = { name: "old", rungs: [rung("claude", NORTH, "oak"), rung("pi", { kind: "own" }, null)], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["rest"] }

  test("a kept ladder draws as its Accounts map and its Models map, and any write writes both in the new shape", async () => {
    const { writes } = await hosted(LADDER)
    expect([cards(mapRow("accounts", "old")), cards(mapRow("models", "old"))]).toEqual([[`Starts here: ${A}`, "pi · The machine's own sign-in"], [`Starts here: Oak · default effort`, P]])
    await fromMenu(card(mapRow("accounts", "old"), "pi · The machine's own sign-in"), "Start here")
    expect(last(writes).map((one) => [one["kind"], one["name"], one["start"]])).toEqual([
      ["accounts", "old", "account-2"],
      ["models", "old", "model-1"],
    ])
  })

  test("a kept ladder that cannot behave the same as two maps says so under its maps", async () => {
    await hosted({ ...LADDER, rungs: [rung("claude", NORTH, "oak"), rung("claude", NORTH, "elm")] })
    expect(within(mapRow("accounts", "old")).getByText(/Read from the old fallback list old: steps 1 and 2 of the old fallback list old are on one account/) !== null).toBe(true)
  })

  test("an item that reads as no map is drawn with why and can be removed", async () => {
    const { writes } = await hosted({ ...DAILY, start: "z" }, CAREFUL)
    expect(document.querySelector("[data-fallback-unread]")?.textContent).toStartWith("This fallback map does not read:")
    await press(within(document.querySelector("[data-fallback-unread]") as HTMLElement).getByRole("button", { name: "Remove the fallback map that does not read" }))
    expect(last(writes)).toEqual([CAREFUL])
  })
})

describe("a new map", () => {
  test("of accounts asks its name and what it applies to, and writes a map with no card, each machine then adding its own", async () => {
    const { view, writes } = await hosted(CAREFUL)
    await press(view.getByRole("button", { name: "Add an Accounts map" }))
    const form = within(view.getByRole("group", { name: "New Accounts map" }))
    const save = form.getByRole("button", { name: "Save" })
    expect([save.hasAttribute("disabled"), save.parentElement!.querySelector("[data-save-why]")?.textContent]).toEqual([true, "Give it a name."])
    fireEvent.change(form.getByRole("textbox", { name: "Name" }), { target: { value: "solo" } })
    await press(save)
    expect(last(writes)).toEqual([CAREFUL, { kind: "accounts", name: "solo", applies: EVERYTHING, start: null, cards: [], lines: [] }])
  })

  test("an Accounts map may hold spaces in its name, shows as typed, and refuses a second map differing only by spaces", async () => {
    const { view, writes } = await hosted(CAREFUL)
    await press(view.getByRole("button", { name: "Add an Accounts map" }))
    const first = within(view.getByRole("group", { name: "New Accounts map" }))
    fireEvent.change(first.getByRole("textbox", { name: "Name" }), { target: { value: "Meadow accounts" } })
    await press(first.getByRole("button", { name: "Save" }))
    const created = last(writes)[1]!
    expect(created).toEqual({ kind: "accounts", name: "Meadow accounts", applies: EVERYTHING, start: null, cards: [], lines: [] })
    view.unmount()

    const reopened = await hosted(created)
    expect(within(mapRow("accounts", "Meadow accounts")).getByRole("button", { name: "Change Meadow accounts" }) !== null).toBe(true)

    await press(reopened.view.getByRole("button", { name: "Add an Accounts map" }))
    const second = within(reopened.view.getByRole("group", { name: "New Accounts map" }))
    fireEvent.change(second.getByRole("textbox", { name: "Name" }), { target: { value: "Meadow  accounts" } })
    await press(second.getByRole("button", { name: "Save" }))
    const doubled = second.getByRole("alert")
    expect([doubled.textContent, doubled.className.split(/\s+/).includes("whitespace-pre-wrap")]).toEqual([
      "\"Meadow  accounts\" cannot name a map: use 1 to 128 letters, digits, '.', '_', ':', '-' or one space between words, each word starting with a letter or digit",
      true,
    ])

    fireEvent.change(second.getByRole("textbox", { name: "Name" }), { target: { value: "Meadowaccounts" } })
    await press(second.getByRole("button", { name: "Save" }))
    expect([second.getByRole("alert").textContent, reopened.writes]).toEqual(["Another Accounts map is named Meadow accounts, which differs only by spacing: give each its own name", []])
  })

  test("of models says beside its Save that it needs the model it starts on", async () => {
    const { view } = await hosted(CAREFUL)
    await press(view.getByRole("button", { name: "Add a Models map" }))
    const form = within(view.getByRole("group", { name: "New Models map" }))
    fireEvent.change(form.getByRole("textbox", { name: "Name" }), { target: { value: "quick" } })
    expect(form.getByRole("button", { name: "Save" }).parentElement!.querySelector("[data-save-why]")?.textContent).toBe("Choose the model it starts on.")
  })

  test("of models asks its name and the model it starts on, and applies to roles when a map of its kind already applies to everything", async () => {
    const { view, writes } = await hosted(CAREFUL)
    await press(view.getByRole("button", { name: "Add a Models map" }))
    const form = within(view.getByRole("group", { name: "New Models map" }))
    fireEvent.change(form.getByRole("textbox", { name: "Name" }), { target: { value: "quick" } })
    await press(form.getByRole("button", { name: "Choose the model it starts on" }))
    await press(within(view.getByRole("dialog", { name: "Where the new Models map starts" })).getAllByRole("option", { name: "Elm" })[0]!)
    await press(form.getByRole("button", { name: "Save" }))
    expect(last(writes)).toEqual([CAREFUL, { kind: "models", name: "quick", applies: { kind: "roles", roles: [] }, start: "model-1", cards: [modelCard("model-1", model("elm"), null, 0, 0)], lines: [] }])
  })

  test("an account added to a map takes the next place right of its machine's cards, serves every model its program lists, and is joined from the chain's last card", async () => {
    const { view, writes } = await hosted(DAILY)
    await press(within(mapRow("accounts", "daily")).getByRole("button", { name: "Add an account" }))
    await press(within(view.getByRole("group", { name: "Which account daily adds" })).getByRole("button", { name: "claude · The machine's own sign-in" }))
    expect([(last(writes)[0]!["cards"] as readonly Json[])[4], (last(writes)[0]!["lines"] as readonly Json[]).at(-1)]).toEqual([account("account-1", "claude", { kind: "own" }, [DEFAULT, model("oak"), model("elm")], true, 424, 0), { from: "d", on: "any-refusal", to: "account-1" }])
  })

  test("the start removed asks which card starts instead, and its lines go with it", async () => {
    const { view, writes } = await hosted(CAREFUL)
    await fromMenu(card(mapRow("models", "careful"), `Starts here: ${M}`), "Remove")
    await press(within(view.getByRole("group", { name: "Which card starts instead" })).getByRole("button", { name: O }))
    expect([last(writes)[0]!["start"], (last(writes)[0]!["cards"] as readonly unknown[]).length, last(writes)[0]!["lines"]]).toEqual(["o", 3, [CAREFUL.lines[1], CAREFUL.lines[2]]])
  })
})

describe("a map wider than its well", () => {
  test("is a list of its cards in order, with its lines as sentences and the same presses, while a map that fits stays drawn", async () => {
    const { writes } = hostedWith(kept(IN_ROW, { ...CAREFUL, cards: CAREFUL.cards.slice(0, 1), lines: [] }), null, sized({ ...AS_ESTIMATED, wide: 380 }))
    await waitFor(() => expect(mapRow("accounts", "daily")).not.toBeNull())
    const sentences = (row: HTMLElement): readonly string[] => [...row.querySelectorAll("[data-line-sentence]")].map((one) => one.textContent!)
    expect([mapRow("accounts", "daily").querySelector("[data-canvas]") === null, sentences(mapRow("accounts", "daily")), mapRow("models", "careful").querySelector("[data-canvas]") === null]).toEqual([
      true,
      [`5h limit or weekly limit goes to ${B}`, `Weekly limit goes to ${C}`, `Budget goes to ${D}`],
      false,
    ])
    await fromMenu(card(mapRow("accounts", "daily"), B), "Start here")
    expect(last(writes)[0]!["start"]).toBe("b")
  })
})

const CARD_HEIGHT = 104

type Box = { readonly left: number; readonly top: number; readonly width: number; readonly height: number }

const boxOf = (element: HTMLElement, height: number): Box => ({ left: Number.parseFloat(element.style.left), top: Number.parseFloat(element.style.top), width: Number.parseFloat(element.style.width), height })
const crosses = (a: Box, b: Box): boolean => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height

describe("every press", () => {
  const bare = (presses: readonly Element[]): readonly string[] => presses.filter((one) => one.querySelector("svg") === null).map((one) => one.textContent!)

  test("in a card's menu shows a glyph beside its word", async () => {
    await hosted(DAILY, CAREFUL)
    const menuOf = async (row: HTMLElement, name: string): Promise<readonly string[]> => {
      await act(async () => {
        openMenu(card(row, name))
        await frame()
      })
      const items = [...document.querySelectorAll('[role="menuitem"]')]
      await act(async () => {
        fireEvent.keyDown(items[0]!, { key: "Escape" })
        await frame()
      })
      return bare(items)
    }
    expect([await menuOf(mapRow("accounts", "daily"), B), await menuOf(mapRow("models", "careful"), N)]).toEqual([[], []])
  })

  test("on a condition and on a line's sentence shows a glyph beside its word", async () => {
    const { view } = await hosted(DAILY)
    await lineFrom(mapRow("accounts", "daily"), C, D)
    const conditions = within(view.getByRole("group", { name: `The line from ${C} to ${D}` })).getAllByRole("button")
    expect(bare(conditions)).toEqual([])
    cleanup()
    hostedWith(kept(IN_ROW), null, sized({ ...AS_ESTIMATED, wide: 380 }))
    await waitFor(() => expect(mapRow("accounts", "daily")).not.toBeNull())
    const sentences = [...mapRow("accounts", "daily").querySelectorAll("button[data-line-sentence]")]
    expect([bare(sentences), sentences.length]).toEqual([[], 3])
  })
})

describe("the grip a card is dragged by", () => {
  test("is a grip, not the list glyph", async () => {
    await hosted(DAILY)
    const glyph = mapRow("accounts", "daily").querySelector('[data-card-at="a"] [data-grip] svg') as SVGElement
    expect([glyph.classList.contains("lucide-grip-vertical"), glyph.classList.contains("lucide-list")]).toEqual([true, false])
  })
})

type Point = { readonly x: number; readonly y: number }

const pointsOf = (path: string): readonly Point[] => {
  const numbers = path.match(/-?[0-9.]+/g)!.map(Number)
  const points: Point[] = []
  let read = 0
  let at: Point = { x: 0, y: 0 }
  const take = (): Point => {
    const point = { x: numbers[read]!, y: numbers[read + 1]! }
    read += 2
    return point
  }
  for (const command of path.match(/[MLQ]/g)!) {
    if (command === "M") {
      at = take()
      points.push(at)
    }
    if (command === "L") {
      const to = take()
      const from = at
      points.push(...Array.from({ length: 40 }, (_, step) => ({ x: from.x + ((to.x - from.x) * (step + 1)) / 40, y: from.y + ((to.y - from.y) * (step + 1)) / 40 })))
      at = to
    }
    if (command === "Q") {
      const control = take()
      const to = take()
      const from = at
      points.push(
        ...Array.from({ length: 40 }, (_, step) => {
          const t = (step + 1) / 40
          return { x: (1 - t) * (1 - t) * from.x + 2 * (1 - t) * t * control.x + t * t * to.x, y: (1 - t) * (1 - t) * from.y + 2 * (1 - t) * t * control.y + t * t * to.y }
        }),
      )
      at = to
    }
  }
  return points
}

describe("no line passes under a card", () => {
  const grid = (at: number) => ({ x: (at % 3) * 184, y: Math.floor(at / 3) * 160 })
  const TEN = {
    kind: "accounts",
    name: "dense",
    applies: EVERYTHING,
    start: "c1",
    cards: Array.from({ length: 10 }, (_, at) => account(`c${at + 1}`, at % 2 === 0 ? "claude" : "pi", { kind: "home", name: `n${at + 1}` }, [DEFAULT], at % 3 !== 2, grid(at).x, grid(at).y)),
    lines: [
      { from: "c1", on: "weekly", to: "c2" },
      { from: "c1", on: "five-hour", to: "c2" },
      { from: "c1", on: "rate-limited", to: "c4" },
      { from: "c2", on: "budget", to: "c3" },
      { from: "c2", on: "overloaded", to: "c5" },
      { from: "c3", on: "server-error", to: "c6" },
      { from: "c4", on: "signed-out", to: "c7" },
      { from: "c4", on: "any-refusal", to: "c5" },
      { from: "c5", on: "warned", to: "c9" },
      { from: "c5", on: "usage", to: "c8" },
      { from: "c6", on: "any-refusal", to: "c9" },
      { from: "c7", on: "weekly", to: "c10" },
      { from: "c8", on: "budget", to: "c10" },
      { from: "c9", on: "rate-limited", to: "c10" },
      { from: "c1", on: "any-refusal", to: "c10" },
    ],
  }

  const drawnClear = (map: typeof TEN, tallOf: (id: string) => number) => {
    const canvas = mapRow("accounts", map.name).querySelector("[data-canvas]") as HTMLElement
    const cardBoxes = [...canvas.querySelectorAll<HTMLElement>("[data-card-at]")].map((one) => boxOf(one, tallOf(one.getAttribute("data-card-at")!)))
    const tall = Number.parseFloat(canvas.style.height)
    const boxAt = (id: string): Box => boxOf(canvas.querySelector(`[data-card-at="${id}"]`) as HTMLElement, tallOf(id))
    const pairs = map.lines.filter((one, at) => map.lines.findIndex((other) => other.from === one.from && other.to === one.to) === at)
    const under = [...canvas.querySelectorAll<SVGPathElement>("[data-line]")].flatMap((path) => {
      const line = pairs[Number(path.getAttribute("data-line"))]!
      const others = map.cards.filter((one) => one.id !== line.from && one.id !== line.to).map((one) => ({ id: one.id, box: boxAt(one.id) }))
      const points = pointsOf(path.getAttribute("d")!)
      return others.filter(({ box }) => points.some((point) => point.x > box.left + 1 && point.x < box.left + box.width - 1 && point.y > box.top + 1 && point.y < box.top + box.height - 1)).map(({ id }) => `${line.from} to ${line.to} under ${id}`)
    })
    return { count: canvas.querySelectorAll("[data-line]").length, cut: cardBoxes.filter((one) => one.top + one.height > tall), under }
  }
  const CLEAR = { count: 14, cut: [], under: [] }
  const SHORT = (): number => CARD_HEIGHT

  test("on a ten-card map as kept, every line is drawn, none passes under a card it does not join, and the canvas holds every card", async () => {
    await hosted(TEN)
    expect(drawnClear(TEN, SHORT)).toEqual(CLEAR)
  })

  test("the same holds with a card dragged right beside another; the map tidied is wider than its well and is drawn as a list", async () => {
    const beside = { ...TEN, cards: TEN.cards.map((one) => (one.id === "c5" ? { ...one, at: { x: 168, y: 160 } } : one)) }
    await hosted(beside)
    expect(drawnClear(beside, SHORT)).toEqual(CLEAR)
    cleanup()
    const { writes } = await hosted(TEN)
    await fromMenu(mapMenu("accounts", "dense"), "Tidy")
    cleanup()
    const tidied = last(writes)[0] as unknown as typeof TEN
    await hosted(tidied)
    expect([mapRow("accounts", "dense").querySelector("[data-canvas]"), mapRow("accounts", "dense").querySelectorAll("[data-line-sentence]").length]).toEqual([null, 14])
  })

  test("the same holds on cards measured taller than one another, and the canvas is tall enough for its last row", async () => {
    const tall: Readonly<Record<string, number>> = { c1: 212, c2: 136, c5: 180, c9: 248, c10: 196 }
    const tallOf = (id: string): number => tall[id] ?? CARD_HEIGHT
    hostedWith(kept(TEN), null, sized({ wide: 640, cardTall: tallOf }))
    await waitFor(() => expect(mapRow("accounts", "dense")).not.toBeNull())
    await act(async () => frame())
    expect(drawnClear(TEN, tallOf)).toEqual(CLEAR)
  })

  test("a card is as tall as its words: cards measured short draw the rows below them up, the gap between rows unchanged", async () => {
    const topsOf = async (tallOf: (id: string) => number): Promise<readonly number[]> => {
      hostedWith(kept(DAILY), null, sized({ ...AS_ESTIMATED, cardTall: tallOf }))
      await waitFor(() => expect(mapRow("accounts", "daily")).not.toBeNull())
      await act(async () => frame())
      const tops = ["a", "b", "c", "d"].map((id) => Number.parseFloat((mapRow("accounts", "daily").querySelector(`[data-card-at="${id}"]`) as HTMLElement).style.top))
      cleanup()
      return tops.slice(1).map((top, at) => top - tops[at]! - tallOf("a"))
    }
    expect(await topsOf(() => 64)).toEqual(await topsOf(() => CARD_HEIGHT))
  })

  test("Move… draws the card where Enter writes it, even where rows stretch for taller cards", async () => {
    const { writes } = await hosted(TEN)
    const row = mapRow("accounts", "dense")
    const topOf = (id: string): number => Number.parseFloat((row.querySelector(`[data-card-at="${id}"]`) as HTMLElement).style.top)
    const before = topOf("c2")
    const name = (row.querySelector('[data-card-at="c2"] [aria-describedby]') as HTMLElement).getAttribute("aria-label")!
    await fromMenu(card(row, name), "Move…")
    const moving = within(row).getByRole("application", { name: `Moving ${name}` })
    await act(async () => void fireEvent.keyDown(moving, { key: "ArrowDown", shiftKey: false }))
    const drawn = topOf("c2")
    await act(async () => void fireEvent.keyDown(moving, { key: "Enter" }))
    const written = (last(writes)[0]!["cards"] as readonly { readonly id: string; readonly at: { readonly y: number } }[]).find((one) => one.id === "c2")!.at.y
    expect([drawn - before, written]).toEqual([8, 8])
  })

  test("at 380 the same map is sentences under each card, none drawn over another", async () => {
    hostedWith(kept(TEN), null, sized({ ...AS_ESTIMATED, wide: 380 }))
    await waitFor(() => expect(mapRow("accounts", "dense")).not.toBeNull())
    expect([mapRow("accounts", "dense").querySelector("[data-canvas]"), mapRow("accounts", "dense").querySelectorAll("[data-line-sentence]").length]).toEqual([null, 14])
  })
})

describe("a panel that asks", () => {
  test("is scrolled into view with focus moved into it, and Escape closes it and gives focus back to what opened it", async () => {
    const scrolled: string[] = []
    const had = HTMLElement.prototype.scrollIntoView
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push(this.getAttribute("aria-label") ?? "")
    }
    const escape = async (): Promise<void> =>
      act(async () => {
        fireEvent.keyDown(document.activeElement!, { key: "Escape" })
        await frame()
      })
    try {
      const { view } = await hosted(DAILY)
      await fromMenu(card(mapRow("accounts", "daily"), B), "Models served…")
      expect([scrolled, view.getByRole("group", { name: `Models ${B} serves` }).contains(document.activeElement)]).toEqual([[`Models ${B} serves`], true])
      await escape()
      expect([view.queryByRole("group", { name: `Models ${B} serves` }), document.activeElement === card(mapRow("accounts", "daily"), B)]).toEqual([null, true])
      const add = within(mapRow("accounts", "daily")).getByRole("button", { name: "Add an account" })
      await press(add)
      expect(view.getByRole("group", { name: "Which account daily adds" }).contains(document.activeElement)).toBe(true)
      await escape()
      expect([view.queryByRole("group", { name: "Which account daily adds" }), document.activeElement === add]).toEqual([null, true])
    } finally {
      HTMLElement.prototype.scrollIntoView = had
    }
  })
})

describe("a proposal held on an ask card", () => {
  const builder = (ids: readonly string[]) => ({ ...CAREFUL, name: "Builder", applies: { kind: "roles", roles: ["builder"] }, start: ids[0], cards: ids.map((one, at) => modelCard(one, model(one === "elm" ? "elm" : one === "oak" ? "oak" : "acme/large"), null, at * 240, 0)), lines: ids.slice(1).map((to, at) => ({ from: ids[at], on: "security-blocker", to })) })
  const held = async (maps: readonly KeptMap[], was: readonly KeptMap[] | null) => {
    renderOnTheMac(
      <TimersContext.Provider value={manualClock(0)}>
        <FallbackMaps maps={maps} was={was} offers={OFFERS} picker={pickerHost(heldRecents([], []), NEVER_ASKED)} measure={sized(AS_ESTIMATED)} write={async () => null} />
      </TimersContext.Provider>,
    )
    await waitFor(() => expect(document.querySelector("[data-fallback-map]")).not.toBeNull())
    return mapRow("models", "Builder")
  }

  test("marks only the card it adds and the lines that reach it as proposed, drawn once", async () => {
    const row = await held(kept(builder(["oak", "elm", "large"])), kept(builder(["oak", "large"])))
    expect([...row.querySelectorAll("[data-card-at][data-proposed]")].map((one) => one.getAttribute("data-card-at"))).toEqual(["elm"])
    expect([row.querySelectorAll("[data-line][data-proposed]").length, reasons(row, `${"acme/large"} · default effort`)]).toEqual([2, ["security blocker"]])
    expect([document.querySelectorAll("[data-fallback-map]").length, [...row.querySelectorAll("[data-card-at][data-proposed] [data-card-reasons]")].map((one) => one.textContent)]).toEqual([1, ["security blocker · proposed"]])
  })

  test("draws only the maps it changes, with no press to add a map", async () => {
    await held(kept(DAILY, builder(["oak", "elm", "large"])), kept(DAILY, builder(["oak", "large"])))
    expect([[...document.querySelectorAll("[data-fallback-map]")].map((one) => one.getAttribute("data-fallback-map")), document.querySelector("[data-map-adds]")]).toEqual([["Builder"], null])
  })

  test("drawn as a list, says the lines it adds in the board's tone", async () => {
    renderOnTheMac(
      <TimersContext.Provider value={manualClock(0)}>
        <FallbackMaps maps={kept(builder(["oak", "elm", "large"]))} was={kept(builder(["oak", "large"]))} offers={OFFERS} picker={pickerHost(heldRecents([], []), NEVER_ASKED)} measure={sized({ ...AS_ESTIMATED, wide: 380 })} write={async () => null} />
      </TimersContext.Provider>,
    )
    await waitFor(() => expect(document.querySelector("[data-map-list]")).not.toBeNull())
    const toned = [...mapRow("models", "Builder").querySelectorAll("[data-line-sentence]")].map((one) => one.className.split(/\s+/).includes("text-board-accent"))
    expect(toned).toEqual([true, true])
  })

  test("marks nothing on the page, where nothing is proposed", async () => {
    const row = await held(kept(builder(["oak", "elm", "large"])), null)
    expect([row.querySelectorAll("[data-proposed]").length, within(row).queryByText("proposed")]).toEqual([0, null])
  })
})

describe("removing a map", () => {
  test("asks once more in place and Keep it keeps it; a map with no card is removed at once", async () => {
    const BARE = { ...CAREFUL, name: "bare", applies: { kind: "roles", roles: ["builder"] }, start: null, cards: [], lines: [] }
    const { writes } = await hosted(DAILY, BARE)
    const row = within(mapRow("accounts", "daily"))
    await fromMenu(mapMenu("accounts", "daily"), "Remove…")
    await press(row.getByRole("button", { name: "Keep it" }))
    expect([row.queryByRole("button", { name: "Remove this map" }), writes, document.activeElement === mapMenu("accounts", "daily")]).toEqual([null, [], true])
    await fromMenu(mapMenu("accounts", "daily"), "Remove…")
    await press(row.getByRole("button", { name: "Remove this map" }))
    expect(last(writes)).toEqual([BARE])
    await fromMenu(mapMenu("models", "bare"), "Remove…")
    expect(last(writes)).toEqual([DAILY])
  })
})

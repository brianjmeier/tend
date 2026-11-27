import "../../test-support/dom"

import { renderOnTheMac } from "../../test-support/reach"
import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"
import { frame, openMenu } from "../../test-support/dom"

import { answered, fakeClient, type FakeClient, type Frame } from "../../../../packages/client/src/fake"
import { Effort, ModelId, ProgramName, RoleId, SettingId, TendyId, type Json, type ListedSetting, type Pickable, type PicksOf, type SettingChoice } from "../../../../packages/protocol/src/index"
import { PROGRAMS_LIST } from "../../../../packages/programs/src/entries"
import { RESTING_APPEARANCE } from "../../test-support/appearance"
import { FOUR_KINDS, markBeside, markOf, PLAIN } from "../../test-support/program-marks"
import { TEST_VIEWER, UNSAID } from "../../test-support/picker"
import { manualClock } from "../../../../packages/world/src/fake"
import { TimersContext } from "../kit/timers"
import { ScrollContext } from "../transcript/scroll"
import { fakeScroll, type FakeScroll } from "../../test-support/scroll"
import { SettingsPage } from "./settings-page"

afterEach(cleanup)

const HOME = TendyId.spelled("t-home")
const NOW = Date.parse("2026-11-18T10:00:00.000Z")
const CHECKED = "2026-11-18T09:55:00.000Z"

const NEW_MAP = { name: "", serves: [], start: null, cards: [], lines: [] }

const CLAUDE = { name: "claude", kind: "claude-code", machine: "local", executable: "/opt/claude", on: true }
const PI = { name: "work-pi", kind: "pi", machine: "local", executable: "/opt/pi", on: true }
const FAR = { name: "far-pi", kind: "pi", machine: "devbox", executable: "/opt/pi", on: true }

const OPUS = { id: ModelId.spelled("opus-x"), name: "Opus X", efforts: [Effort.spelled("low"), Effort.spelled("high")], defaultEffort: Effort.spelled("high"), preferred: true, ...UNSAID }
const HAIKU = { id: ModelId.spelled("haiku-x"), name: "Haiku X", efforts: [], defaultEffort: null, preferred: false, ...UNSAID }

const OFFERS: Readonly<Record<string, Pickable>> = {
  local: {
    entries: [
      { name: ProgramName.spelled("claude"), kind: "claude-code", on: true, models: { listed: { models: [OPUS, HAIKU], at: CHECKED }, failed: null }, accounts: [{ kind: "home", name: "work" }] },
      { name: ProgramName.spelled("work-pi"), kind: "pi", on: true, models: { listed: null, failed: { why: "pi is signed out", at: CHECKED } }, accounts: [] },
    ],
    ladders: [],
  },
  devbox: { entries: [{ name: ProgramName.spelled("far-pi"), kind: "pi", on: true, models: null, accounts: [] }], ladders: [] },
}

const FOUND: Readonly<Record<string, Json>> = {
  local: [
    { kind: "found", adapter: "claude-code", called: "Claude Code", path: "/opt/claude" },
    { kind: "missing", adapter: "pi", called: "Pi" },
    { kind: "missing", adapter: "codex", called: "Codex" },
  ],
  devbox: [
    { kind: "missing", adapter: "claude-code", called: "Claude Code" },
    { kind: "found", adapter: "pi", called: "Pi", path: "/far/pi" },
    { kind: "missing", adapter: "codex", called: "Codex" },
  ],
}

const own = (value: Json): ListedSetting["items"] => (value as Json[]).map((item) => ({ value: item, from: { kind: "chosen", at: HOME } }))

type Held = { programs: Json; ladders: Json }

const daemon = (held: Held, refuse: (choice: SettingChoice) => string | null) => {
  const listed = (): ListedSetting[] => [
    { setting: { id: SettingId.spelled("programs"), path: [], label: "Programs", control: PROGRAMS_LIST, value: held.programs }, heading: "Tend", chosen: true, from: { kind: "chosen", at: HOME }, above: { kind: "default" }, default: [], items: own(held.programs) },
    { setting: { id: SettingId.spelled("models.ladders"), path: [], label: "Fallbacks", control: { kind: "list", titledBy: "name", starts: NEW_MAP, fields: [{ path: ["name"], label: "Name", control: { kind: "text", trims: false }, when: null }] }, value: held.ladders }, heading: "Tend", chosen: true, from: { kind: "chosen", at: HOME }, above: { kind: "default" }, default: [], items: own(held.ladders) },
  ]
  const client: FakeClient = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(listed()),
      "settings.write": (choice): Frame => {
        const why = refuse(choice)
        if (why !== null) return answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } })
        if (choice.id === "programs") held.programs = choice.value
        else held.ladders = choice.value
        return answered({ kind: "done", done: { written: choice.id } })
      },
      "tendies.picks": (asked: PicksOf) => answered(asked.kind === "garden" ? OFFERS[asked.machine] : { entries: [], ladders: [] }),
      "machines.programs": (asked: { readonly machine: string }) => answered(FOUND[asked.machine] ?? []),
    },
  })
  const writes = (): readonly SettingChoice[] => client.calls.filter((call) => call.name === "settings.write").map((call) => call.input as SettingChoice)
  return { client, writes }
}

const NOBODY = (): null => null

const MACHINES = [
  { value: "local", label: "Home's machine" },
  { value: "devbox", label: "devbox" },
]

const ROLES = [
  { value: RoleId.spelled("builder"), label: "Builder" },
  { value: RoleId.spelled("fixer"), label: "Fixer" },
]

const opened = async (client: FakeClient, scroll: FakeScroll = fakeScroll()) => {
  const view = await act(async () =>
    renderOnTheMac(<ScrollContext.Provider value={scroll}><TimersContext.Provider value={manualClock(0)}><SettingsPage first="home" client={client} here="local" home={HOME} gardens={[]} appearance={RESTING_APPEARANCE} heard={null} secrets={{ given: "given", notGiven: "not given" }} machines={MACHINES} daemons={new Map()} roles={ROLES} now={NOW} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={null} overlay={null} /></TimersContext.Provider></ScrollContext.Provider>),
  )
  await waitFor(() => expect(document.querySelector('[data-setting="programs"]')).not.toBeNull())
  return view
}

const programRow = (name: string): HTMLElement => document.querySelector(`[data-program="${name}"]`) as HTMLElement

const press = (element: HTMLElement): Promise<void> => act(async () => void fireEvent.click(element))

describe("Settings › Programs", () => {
  test("each program is a row: its name, its kind in the words its machine's reading gives, machine and path, on or off as a switch, and one line of what it offers, why its last ask failed, or that it was never asked", async () => {
    const { client } = daemon({ programs: [CLAUDE, PI, FAR], ladders: [] }, NOBODY)
    await opened(client)
    await waitFor(() => expect(programRow("far-pi").textContent).toContain("Not asked for its models yet"))
    expect(within(programRow("claude")).getByText("claude")).toBeDefined()
    await waitFor(() => expect(within(programRow("claude")).getByText("Claude Code · Home's machine · /opt/claude")).toBeDefined())
    expect([within(programRow("work-pi")).getByText("Pi · Home's machine · /opt/pi"), within(programRow("far-pi")).getByText("Pi · devbox · /opt/pi")].length).toBe(2)
    expect(within(programRow("claude")).getByRole("switch", { name: "claude is on" }).getAttribute("aria-checked")).toBe("true")
    expect(within(programRow("claude")).getByRole("status").textContent).toBe("Offers 2 models · checked 5m ago")
    expect(within(programRow("work-pi")).getByRole("status").textContent).toBe("Its last ask for models failed: pi is signed out")
    expect(within(programRow("far-pi")).getByRole("status").textContent).toBe("Not asked for its models yet")
    expect([programRow("claude"), programRow("work-pi"), programRow("far-pi")].map((row) => within(row).queryAllByRole("textbox").length)).toEqual([0, 0, 0])
    expect(client.calls.filter((call) => call.name === "tendies.picks").map((call) => call.input)).toEqual(
      expect.arrayContaining([
        { kind: "garden", garden: HOME, machine: "local" },
        { kind: "garden", garden: HOME, machine: "devbox" },
      ]),
    )
  })

  test("the switch turns a program off by writing the garden's programs whole with that one off", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [] }, NOBODY)
    await opened(shown.client)
    await press(within(programRow("claude")).getByRole("switch", { name: "claude is on" }))
    expect(shown.writes().map((write) => [write.id, write.value])).toEqual([["programs", [{ ...CLAUDE, on: false }, PI]]])
    await waitFor(() => expect(within(programRow("claude")).getByRole("switch", { name: "claude is off" }).getAttribute("aria-checked")).toBe("false"))
  })

  const form = (): HTMLElement => document.querySelector('[role="group"][aria-label="New program"]') as HTMLElement

  const pick = async (label: string, option: string): Promise<void> => {
    await act(async () => {
      openMenu(within(form()).getByRole("button", { name: label }))
      await frame()
    })
    await act(async () => {
      fireEvent.click(await waitFor(() => [...document.querySelectorAll("[role=menuitem]")].find((one) => one.textContent === option) as HTMLElement))
      await frame()
    })
  }

  const notes = (field: string): string => form().querySelector(`[data-field="${field}"] [role="status"]`)?.textContent ?? ""

  const offers = (): HTMLElement => document.querySelector('[role="group"][aria-label="Add a program"]') as HTMLElement

  const offer = (key: string): HTMLElement => offers().querySelector(`[data-offer="${key}"]`) as HTMLElement

  const offering = async (shown: ReturnType<typeof daemon>) => {
    await opened(shown.client)
    await press(within(document.querySelector('[data-setting="programs"]') as HTMLElement).getByRole("button", { name: "Add a program" }))
  }

  const adding = async (shown: ReturnType<typeof daemon>) => {
    await offering(shown)
    await press(within(offers()).getByRole("button", { name: "Add one by its path" }))
  }

  test("Add a program lists the programs Tend can run on each machine: one found is added by one press with its name and path, one kept says Added, and one not found says where", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY)
    await offering(shown)
    await waitFor(() => expect(offer("devbox:pi")).not.toBeNull())
    expect([...offers().querySelectorAll("[data-offer]")].map((one) => [one.getAttribute("data-offer"), one.querySelector("[data-offer-said]")!.textContent])).toEqual([
      ["local:claude-code", "Claude Code Home's machine · /opt/claude"],
      ["local:pi", "Pi not found on Home's machine"],
      ["local:codex", "Codex not found on Home's machine"],
      ["devbox:claude-code", "Claude Code not found on devbox"],
      ["devbox:pi", "Pi devbox · /far/pi"],
      ["devbox:codex", "Codex not found on devbox"],
    ])
    expect(offer("local:claude-code").querySelector("[data-offer-kept]")!.textContent).toBe("Added")
    expect(within(offers()).getAllByRole("button").map((one) => one.getAttribute("aria-label") ?? one.textContent)).toEqual(["Add Pi on devbox", "Add one by its path", "Cancel"])
    expect([...offers().querySelectorAll("button")].every((one) => one.querySelector("svg") !== null)).toBe(true)
    expect(form()).toBeNull()
    await press(within(offers()).getByRole("button", { name: "Add Pi on devbox" }))
    expect(shown.writes().map((write) => write.value)).toEqual([[CLAUDE, { name: "pi", kind: "pi", machine: "devbox", executable: "/far/pi", on: true }]])
    await waitFor(() => expect(programRow("pi")).not.toBeNull())
    expect(offers()).toBeNull()
  })

  test("a kept program that is turned off says so beside Added", async () => {
    const shown = daemon({ programs: [{ ...CLAUDE, on: false }], ladders: [] }, NOBODY)
    await offering(shown)
    await waitFor(() => expect(offer("local:claude-code")).not.toBeNull())
    expect(offer("local:claude-code").querySelector("[data-offer-kept]")!.textContent).toBe("Added, turned off")
  })

  test("a refused add from the list stays open with the daemon's words, and a machine that was read leaves no note", async () => {
    const shown = daemon({ programs: [], ladders: [] }, () => "the program pi's executable /far/pi is not on devbox")
    await offering(shown)
    await waitFor(() => expect(offer("devbox:pi")).not.toBeNull())
    expect(offers().querySelector("[data-offers-note]")).toBeNull()
    await press(within(offers()).getByRole("button", { name: "Add Pi on devbox" }))
    expect(within(offers()).getByRole("alert").textContent).toBe("the program pi's executable /far/pi is not on devbox")
  })

  test("Add asks for a name, a machine, a kind from what that machine can run and a path filled from the one it was found to have, with nothing typed but the name; Save writes it last, its name and path trimmed", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY)
    await adding(shown)
    expect(within(form()).getAllByRole("textbox").map((one) => one.getAttribute("aria-label"))).toEqual(["Name", "Path"])
    expect([within(form()).getByRole("button", { name: "Machine" }).textContent, within(form()).getByRole("button", { name: "Kind" }).textContent, notes("kind"), notes("executable")]).toEqual(["Choose a machine", "Choose a kind", "Choose its machine first.", "Choose its machine first."])
    fireEvent.change(within(form()).getByRole("textbox", { name: "Name" }), { target: { value: " spare  " } })
    await pick("Machine", "devbox")
    await waitFor(() => expect(notes("kind")).toBe(""))
    await pick("Kind", "Pi")
    await waitFor(() => expect((within(form()).getByRole("textbox", { name: "Path" }) as HTMLInputElement).value).toBe("/far/pi"))
    expect(within(form()).queryByRole("button", { name: "Use /far/pi" })).toBeNull()
    fireEvent.change(within(form()).getByRole("textbox", { name: "Path" }), { target: { value: "/usr/bin/pi" } })
    await press(within(form()).getByRole("button", { name: "Use /far/pi" }))
    expect((within(form()).getByRole("textbox", { name: "Path" }) as HTMLInputElement).value).toBe("/far/pi")
    fireEvent.change(within(form()).getByRole("textbox", { name: "Path" }), { target: { value: "/far/pi " } })
    expect([...form().querySelectorAll("button")].every((one) => one.querySelector("svg") !== null)).toBe(true)
    expect(shown.client.calls.filter((call) => call.name === "machines.programs").map((call) => call.input)).toEqual([{ machine: "local" }, { machine: "local" }, { machine: "devbox" }, { machine: "devbox" }])
    await press(within(form()).getByRole("button", { name: "Save" }))
    expect(shown.writes().map((write) => write.value)).toEqual([[CLAUDE, { name: "spare", kind: "pi", machine: "devbox", executable: "/far/pi", on: true }]])
    await waitFor(() => expect(programRow("spare")).not.toBeNull())
    expect(form()).toBeNull()
  })

  test("the kinds and paths are asked again when the machine changes, and a kind the machine was not found to have stays chosen and says so on the kind, and that the path is typed on the path", async () => {
    const shown = daemon({ programs: [], ladders: [] }, NOBODY)
    await adding(shown)
    await pick("Machine", "devbox")
    await pick("Kind", "Codex")
    await waitFor(() => expect(notes("executable")).toBe("devbox has no Codex on its path: type where it is."))
    expect(notes("kind")).toBe("devbox was not found to have Codex: it stays chosen, and its path is typed.")
    await pick("Machine", "Home's machine")
    await waitFor(() => expect(notes("executable")).toBe("Home's machine has no Codex on its path: type where it is."))
    expect([within(form()).getByRole("button", { name: "Kind" }).textContent, notes("kind")]).toEqual(["Codex", "Home's machine was not found to have Codex: it stays chosen, and its path is typed."])
    await pick("Kind", "Claude Code")
    await waitFor(() => expect((within(form()).getByRole("textbox", { name: "Path" }) as HTMLInputElement).value).toBe("/opt/claude"))
    fireEvent.change(within(form()).getByRole("textbox", { name: "Path" }), { target: { value: "/home/me/claude" } })
    expect(within(form()).getByRole("button", { name: "Use /opt/claude" })).toBeDefined()
    expect(within(form()).getAllByRole("textbox").map((one) => one.getAttribute("aria-label"))).toEqual(["Name", "Path"])
    expect(shown.client.calls.filter((call) => call.name === "machines.programs").map((call) => call.input)).toEqual([{ machine: "local" }, { machine: "devbox" }, { machine: "devbox" }, { machine: "local" }])
  })

  test("a refused add keeps the form open with the daemon's words; a refused switch shows its words on that program's row", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, () => "the program spare's executable /opt/other is not on Home's machine")
    await adding(shown)
    fireEvent.change(within(form()).getByRole("textbox", { name: "Name" }), { target: { value: "spare" } })
    await pick("Machine", "Home's machine")
    await pick("Kind", "Claude Code")
    fireEvent.change(within(form()).getByRole("textbox", { name: "Path" }), { target: { value: "/opt/other" } })
    await press(within(form()).getByRole("button", { name: "Save" }))
    expect(within(form()).getByRole("alert").textContent).toBe("the program spare's executable /opt/other is not on Home's machine")
    expect((within(form()).getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("spare")
    await press(within(programRow("claude")).getByRole("switch", { name: "claude is on" }))
    expect(within(programRow("claude")).getByRole("alert").textContent).toBe("the program spare's executable /opt/other is not on Home's machine")
  })

  test("a new program saved with no machine, kind or path sends nothing, and each of those fields says so in words for its control", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY)
    await adding(shown)
    fireEvent.change(within(form()).getByRole("textbox", { name: "Name" }), { target: { value: "spare" } })
    await press(within(form()).getByRole("button", { name: "Save" }))
    const said = [...form().querySelectorAll("[data-field-said]")].map((one) => [one.closest("[data-field]")!.getAttribute("data-field"), one.textContent])
    expect([shown.writes(), said]).toEqual([[], [["machine", "Choose a machine."], ["kind", "Choose a kind."], ["executable", "Type its path, or use one found."]]])
  })

  test("Add a program opens with the cursor on its first press, the form by a path opens with the cursor on its machine, and Escape closes either with focus back on Add a program", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY)
    const add = (): HTMLElement => within(document.querySelector('[data-setting="programs"]') as HTMLElement).getByRole("button", { name: "Add a program" })
    await offering(shown)
    expect(document.activeElement).toBe(within(offers()).getByRole("button", { name: "Add one by its path" }))
    await act(async () => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" }))
    expect(offers()).toBeNull()
    expect(document.activeElement).toBe(add())
    await press(add())
    await press(within(offers()).getByRole("button", { name: "Add one by its path" }))
    expect(offers()).toBeNull()
    expect(document.activeElement).toBe(within(form()).getByRole("button", { name: "Machine" }))
    await act(async () => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" }))
    expect(form()).toBeNull()
    expect(document.activeElement).toBe(add())
    expect(shown.writes()).toEqual([])
  })

  test("the kind is asked before the name, and an empty name fills from the kind chosen while a typed one stays", async () => {
    const shown = daemon({ programs: [], ladders: [] }, NOBODY)
    await adding(shown)
    expect([...form().querySelectorAll("[data-field]")].map((one) => one.getAttribute("data-field"))).toEqual(["machine", "kind", "name", "executable", "on"])
    await pick("Machine", "Home's machine")
    await pick("Kind", "Claude Code")
    const name = within(form()).getByRole("textbox", { name: "Name" }) as HTMLInputElement
    await waitFor(() => expect(name.value).toBe("claude-code"))
    fireEvent.change(name, { target: { value: "mine" } })
    await pick("Kind", "Codex")
    expect(name.value).toBe("mine")
  })

  test("the path follows the kind: emptied for a kind not found on the machine, and filled again when the found kind is chosen again", async () => {
    const shown = daemon({ programs: [], ladders: [] }, NOBODY)
    await adding(shown)
    await pick("Machine", "Home's machine")
    await pick("Kind", "Claude Code")
    const path = within(form()).getByRole("textbox", { name: "Path" }) as HTMLInputElement
    await waitFor(() => expect(path.value).toBe("/opt/claude"))
    await pick("Kind", "Codex")
    expect(path.value).toBe("")
    await pick("Kind", "Claude Code")
    await waitFor(() => expect(path.value).toBe("/opt/claude"))
  })

  test("a name that is not one word is said in plain words as it is typed, and nothing is sent", async () => {
    const shown = daemon({ programs: [], ladders: [] }, NOBODY)
    await adding(shown)
    fireEvent.change(within(form()).getByRole("textbox", { name: "Name" }), { target: { value: "Claude Code" } })
    const said = (): string => form().querySelector('[data-field="name"] [data-field-said]')?.textContent ?? ""
    expect(said()).toBe(`A program's name is one word of letters, digits, '.', '_', ':' or '-', like claude-code, and "Claude Code" is not one.`)
    await press(within(form()).getByRole("button", { name: "Save" }))
    fireEvent.change(within(form()).getByRole("textbox", { name: "Name" }), { target: { value: "claude-code" } })
    expect([said(), shown.writes()]).toEqual(["", []])
  })

  test("a refusal said after Save leaves once the form is edited", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, () => "two programs are named claude: give each its own name")
    await adding(shown)
    await pick("Machine", "Home's machine")
    await pick("Kind", "Claude Code")
    fireEvent.change(within(form()).getByRole("textbox", { name: "Name" }), { target: { value: "claude" } })
    await waitFor(() => expect((within(form()).getByRole("textbox", { name: "Path" }) as HTMLInputElement).value).toBe("/opt/claude"))
    await press(within(form()).getByRole("button", { name: "Save" }))
    expect(within(form()).getByRole("alert").textContent).toBe("two programs are named claude: give each its own name")
    fireEvent.change(within(form()).getByRole("textbox", { name: "Name" }), { target: { value: "claude-2" } })
    expect(within(form()).queryByRole("alert")).toBeNull()
  })

  test("the typed name and path are not capitalised, corrected or spell-checked", async () => {
    const shown = daemon({ programs: [], ladders: [] }, NOBODY)
    await adding(shown)
    expect(within(form()).getAllByRole("textbox").map((one) => [one.getAttribute("aria-label"), one.getAttribute("autocapitalize"), one.getAttribute("autocorrect"), one.getAttribute("spellcheck")])).toEqual([
      ["Name", "off", "off", "false"],
      ["Path", "off", "off", "false"],
    ])
  })

  test("Remove writes the programs without that one", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [] }, NOBODY)
    await opened(shown.client)
    await press(within(programRow("claude")).getByRole("button", { name: "Remove claude" }))
    expect(shown.writes().map((write) => write.value)).toEqual([[PI]])
  })
})

describe("Settings › Fallbacks", () => {
  const RUNG_ONE = { program: "claude", credential: { kind: "home", name: "work" }, model: "opus-x", effort: "high" }
  const RUNG_TWO = { program: "work-pi", credential: { kind: "own" }, model: null, effort: null }
  const AGENTS = { name: "agents", rungs: [RUNG_ONE, RUNG_TWO], onWarning: "stay", returnOnReset: false, onRefusal: { program: "claude", credential: null, model: "haiku-x", effort: null, back: "nextMessage" }, serves: ["builder"] }
  const ONE = "claude · account work · Opus X · high"
  const TWO = "work-pi · Model preview unavailable"
  const CAREFUL_WORK = "claude · account work · Haiku X · no effort setting"
  const CAREFUL_OWN = "claude · Haiku X · no effort setting"
  const DRAWN = { name: "drawn", serves: ["rest"], start: "a", cards: [{ id: "a", route: RUNG_TWO, at: { x: 0, y: 0 } }, { id: "b", route: RUNG_ONE, at: { x: 192, y: 0 } }], lines: [{ from: "a", on: "rate-limited", to: "b" }] }

  const mapRow = (name: string): HTMLElement => document.querySelector(`[data-fallback-map="${name}"]`) as HTMLElement
  const cards = (name: string): readonly string[] => within(mapRow(name)).getAllByRole("button").filter((one) => one.hasAttribute("aria-describedby")).map((one) => one.getAttribute("aria-label")!)
  const written = (shown: ReturnType<typeof daemon>): readonly Readonly<Record<string, unknown>>[] => shown.writes().at(-1)!.value as never
  const described = (name: string, card: string): string => document.getElementById(within(mapRow(name)).getByRole("button", { name: card }).getAttribute("aria-describedby")!)!.textContent!

  const fromMenu = async (view: Awaited<ReturnType<typeof opened>>, trigger: HTMLElement, item: string): Promise<void> => {
    await act(async () => {
      openMenu(trigger)
      await frame()
    })
    await act(async () => {
      fireEvent.click(view.getByRole("menuitem", { name: item }))
      await frame()
    })
  }

  test("a kept ladder draws as its fallback map: a card per rung and per refusal route in the order a Tendy walks them, the first saying it starts there", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [AGENTS] }, NOBODY)
    await opened(shown.client)
    await waitFor(() => expect(cards("agents")).toEqual([`Starts here: ${ONE}`, TWO, CAREFUL_WORK, CAREFUL_OWN]))
    expect(mapRow("agents").querySelector("[data-canvas]")).not.toBeNull()
    expect([...mapRow("agents").querySelectorAll("[data-line-label]")].map((one) => one.textContent)).toEqual(["Any refusal", "Refused the request", "Any refusal", "Refused the request", "Any refusal", "Back after the next message", "Refused the request", "Any refusal", "Back after the next message", "Refused the request"])
    expect(markBeside(within(mapRow("agents")).getByRole("button", { name: `Starts here: ${ONE}` }))).toBe(markOf("claude-code"))
  })

  test("each card says its lines in words to a screen reader, and its words wrap, never cut", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [AGENTS] }, NOBODY)
    await opened(shown.client)
    await waitFor(() => expect(cards("agents")).toHaveLength(4))
    expect(described("agents", `Starts here: ${ONE}`)).toBe(`Any refusal goes to ${TWO}. Refused the request goes to ${CAREFUL_WORK}.`)
    expect(described("agents", CAREFUL_OWN)).toBe(`Any refusal goes to ${ONE}. Back to ${ONE} after the next message. Refused the request goes to ${CAREFUL_OWN}.`)
    expect(mapRow("agents").querySelectorAll(".truncate")).toHaveLength(0)
  })

  test("a card changed with the picker writes the map, a kept ladder written as its map", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [AGENTS] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(cards("agents")).toHaveLength(4))
    await fromMenu(view, within(mapRow("agents")).getByRole("button", { name: `Starts here: ${ONE}` }), "Change…")
    await press(within(view.getByRole("dialog", { name: `Change ${ONE}` })).getByRole("option", { name: "Haiku X" }))
    const map = written(shown)[0]!
    expect(["rungs" in map, map["start"], (map["cards"] as readonly unknown[])[0]]).toEqual([false, "rung-1", { id: "rung-1", route: { ...RUNG_ONE, model: "haiku-x", effort: null }, at: { x: 0, y: 0 } }])
  })

  test("another card made the start writes the map, and the start removed asks which card starts instead", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [DRAWN] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(cards("drawn")).toEqual([`Starts here: ${TWO}`, ONE]))
    await fromMenu(view, within(mapRow("drawn")).getByRole("button", { name: ONE }), "Make it the start")
    expect(written(shown)[0]).toEqual({ ...DRAWN, start: "b" })
    await waitFor(() => expect(cards("drawn")).toEqual([`Starts here: ${ONE}`, TWO]))
    await fromMenu(view, within(mapRow("drawn")).getByRole("button", { name: `Starts here: ${ONE}` }), "Remove")
    const asked = within(view.getByRole("group", { name: "Which card starts instead" }))
    await press(asked.getByRole("button", { name: TWO }))
    expect(written(shown)[0]).toEqual({ ...DRAWN, start: "a", cards: [DRAWN.cards[0]!], lines: [] })
  })

  test("a configuration added takes the first free place, and the last card removed leaves the map starting nowhere", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [DRAWN] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(cards("drawn")).toHaveLength(2))
    await press(within(mapRow("drawn")).getByRole("button", { name: "Add a configuration" }))
    await press(within(view.getByRole("dialog", { name: "New configuration of drawn" })).getByRole("option", { name: "Haiku X" }))
    expect((written(shown)[0]!["cards"] as readonly unknown[])[2]).toEqual({ id: "card-1", route: { program: "claude", credential: { kind: "own" }, model: "haiku-x", effort: null }, at: { x: 368, y: 0 } })
    const lone = { ...DRAWN, cards: [DRAWN.cards[0]!], lines: [] }
    const alone = daemon({ programs: [CLAUDE, PI], ladders: [lone] }, NOBODY)
    cleanup()
    const again = await opened(alone.client)
    await waitFor(() => expect(cards("drawn")).toHaveLength(1))
    await fromMenu(again, within(mapRow("drawn")).getByRole("button", { name: `Starts here: ${TWO}` }), "Remove")
    expect(written(alone)[0]).toEqual({ ...lone, start: null, cards: [] })
  })

  test("a card on a program not listed, or on an account its machine lacks, says so on the card", async () => {
    const away = { ...DRAWN, cards: [{ ...DRAWN.cards[0]!, route: { program: "gone", credential: { kind: "own" }, model: null, effort: null } }, { ...DRAWN.cards[1]!, route: { ...RUNG_ONE, credential: { kind: "home", name: "away" } } }] }
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [away as unknown as Json] }, NOBODY)
    await opened(shown.client)
    await waitFor(() => expect(mapRow("drawn").querySelectorAll("[data-card-refused]")).toHaveLength(2))
    expect([...mapRow("drawn").querySelectorAll("[data-card-refused]")].map((one) => one.textContent)).toEqual(["gone is not listed under Programs for this garden", "Home's machine has no claude account away: a start on it is refused, and a move passes it over."])
  })

  test("under 400 wide the map is a list of its cards in order, each with its lines as sentences, and the same presses", async () => {
    const scroll = fakeScroll()
    scroll.wide = 380
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [AGENTS] }, NOBODY)
    const view = await opened(shown.client, scroll)
    await waitFor(() => expect(cards("agents")).toHaveLength(4))
    expect([mapRow("agents").querySelector("[data-canvas]"), [...mapRow("agents").querySelectorAll("[data-line-sentence]")].map((one) => one.textContent)]).toEqual([
      null,
      [
        `Any refusal goes to ${TWO}`,
        `Refused the request goes to ${CAREFUL_WORK}`,
        `Any refusal goes to ${ONE}`,
        `Refused the request goes to ${CAREFUL_OWN}`,
        `Any refusal goes to ${ONE}`,
        `Back to ${ONE} after the next message`,
        `Refused the request goes to ${CAREFUL_WORK}`,
        `Any refusal goes to ${ONE}`,
        `Back to ${ONE} after the next message`,
        `Refused the request goes to ${CAREFUL_OWN}`,
      ],
    ])
    await fromMenu(view, within(mapRow("agents")).getByRole("button", { name: TWO }), "Make it the start")
    expect(written(shown)[0]!["start"]).toBe("rung-2")
  })

  const grip = (card: string): HTMLElement => mapRow("drawn").querySelector(`[data-card-at="${card}"] [data-grip]`) as HTMLElement
  const drag = async (from: HTMLElement, dx: number, dy: number): Promise<void> => {
    await act(async () => {
      fireEvent.pointerDown(from, { button: 0, clientX: 100, clientY: 100 })
      fireEvent.pointerMove(window, { clientX: 100 + dx, clientY: 100 + dy })
      fireEvent.pointerUp(window, { clientX: 100 + dx, clientY: 100 + dy })
      await frame()
    })
  }

  test("a card dragged by its grip is placed where it is dropped, snapped to 8; a drag of 3 is a press and moves nothing", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [DRAWN] }, NOBODY)
    await opened(shown.client)
    await waitFor(() => expect(cards("drawn")).toHaveLength(2))
    await drag(grip("a"), 3, 0)
    expect(shown.writes()).toEqual([])
    await drag(grip("a"), 61, 203)
    expect((written(shown)[0]!["cards"] as readonly { readonly at: unknown }[]).map((one) => one.at)).toEqual([{ x: 64, y: 200 }, { x: 192, y: 0 }])
  })

  test("Move… moves a card with the arrow keys, 8 at a time or 40 with shift, says where it is, and Enter keeps it where a drag would; Escape puts it back", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [DRAWN] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(cards("drawn")).toHaveLength(2))
    const moved = async (keys: readonly { readonly key: string; readonly shiftKey: boolean }[]): Promise<HTMLElement> => {
      await fromMenu(view, within(mapRow("drawn")).getByRole("button", { name: `Starts here: ${TWO}` }), "Move…")
      const moving = within(mapRow("drawn")).getByRole("application", { name: `Moving ${TWO}` })
      for (const key of keys) await act(async () => void fireEvent.keyDown(moving, key))
      return moving
    }
    const moving = await moved([{ key: "ArrowRight", shiftKey: false }, { key: "ArrowDown", shiftKey: true }, { key: "ArrowDown", shiftKey: true }, { key: "ArrowDown", shiftKey: true }, { key: "ArrowDown", shiftKey: true }, { key: "ArrowDown", shiftKey: true }, { key: "ArrowRight", shiftKey: true }, { key: "ArrowRight", shiftKey: false }, { key: "ArrowRight", shiftKey: false }])
    expect(mapRow("drawn").querySelector("[aria-live]")?.textContent).toBe(`${TWO} is 64 across and 200 down`)
    await act(async () => void fireEvent.keyDown(moving, { key: "Escape" }))
    expect(shown.writes()).toEqual([])
    const again = await moved([{ key: "ArrowRight", shiftKey: true }, { key: "ArrowRight", shiftKey: false }, { key: "ArrowRight", shiftKey: false }, { key: "ArrowRight", shiftKey: false }, { key: "ArrowDown", shiftKey: true }, { key: "ArrowDown", shiftKey: true }, { key: "ArrowDown", shiftKey: true }, { key: "ArrowDown", shiftKey: true }, { key: "ArrowDown", shiftKey: true }])
    await act(async () => void fireEvent.keyDown(again, { key: "Enter" }))
    expect((written(shown)[0]!["cards"] as readonly { readonly at: unknown }[])[0]).toEqual({ ...DRAWN.cards[0], at: { x: 64, y: 200 } })
  })

  test("Tidy lays the map out from its start down, the way a kept ladder is laid out", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [{ ...DRAWN, cards: DRAWN.cards.map((one) => ({ ...one, at: { x: 400, y: 400 } })) }] }, NOBODY)
    await opened(shown.client)
    await waitFor(() => expect(cards("drawn")).toHaveLength(2))
    await press(within(mapRow("drawn")).getByRole("button", { name: "Tidy drawn" }))
    expect((written(shown)[0]!["cards"] as readonly { readonly at: unknown }[]).map((one) => one.at)).toEqual([{ x: 0, y: 0 }, { x: 0, y: 160 }])
  })

  test("a line drawn from a card's connect arrow onto another card asks when and writes the line; let go elsewhere, nothing is made", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [DRAWN] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(cards("drawn")).toHaveLength(2))
    const arrow = mapRow("drawn").querySelector('[data-card-at="a"] [data-connect]') as HTMLElement
    const pulled = async (x: number, y: number): Promise<void> => {
      await act(async () => {
        fireEvent.pointerDown(arrow, { button: 0, clientX: 176, clientY: 52 })
        fireEvent.pointerMove(window, { clientX: x, clientY: y })
        fireEvent.pointerUp(window, { clientX: x, clientY: y })
        await frame()
      })
    }
    await pulled(500, 400)
    expect(view.queryByRole("group", { name: /^Connect / })).toBeNull()
    await pulled(280, 52)
    const asked = within(view.getByRole("group", { name: `Connect ${TWO} to ${ONE}` }))
    await press(asked.getByRole("button", { name: "Overloaded (529)" }))
    expect(written(shown)[0]!["lines"]).toEqual([...DRAWN.lines, { from: "a", on: "overloaded", to: "b" }])
  })

  test("Connect… makes a line from the keyboard alone: when, then which card by its words; a line the map has is not offered, nor a line back from the start", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [DRAWN] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(cards("drawn")).toHaveLength(2))
    await fromMenu(view, within(mapRow("drawn")).getByRole("button", { name: `Starts here: ${TWO}` }), "Connect…")
    const asked = within(view.getByRole("group", { name: `Connect ${TWO}` }))
    expect([asked.queryByRole("button", { name: "Too many requests (429)" }), asked.queryByRole("button", { name: "Back when free again" }), asked.queryByRole("button", { name: "Back after the next message" })]).toEqual([null, null, null])
    await press(asked.getByRole("button", { name: "Out of usage" }))
    await press(asked.getByRole("button", { name: ONE }))
    expect(written(shown)[0]!["lines"]).toEqual([...DRAWN.lines, { from: "a", on: "spent", to: "b" }])
    await waitFor(() => expect(described("drawn", `Starts here: ${TWO}`)).toBe(`Too many requests (429) goes to ${ONE}. Out of usage goes to ${ONE}.`))
  })

  test("going back is a line of its own: Connect… from a fallback offers going back up to the card it came by, drawn with its own words and an open arrow", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [DRAWN] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(cards("drawn")).toHaveLength(2))
    await fromMenu(view, within(mapRow("drawn")).getByRole("button", { name: ONE }), "Connect…")
    await press(within(view.getByRole("group", { name: `Connect ${ONE}` })).getByRole("button", { name: "Back when free again" }))
    await press(within(view.getByRole("group", { name: `Connect ${ONE}` })).getByRole("button", { name: TWO }))
    expect(written(shown)[0]!["lines"]).toEqual([...DRAWN.lines, { from: "b", on: "free-again", to: "a" }])
    await waitFor(() => expect([...mapRow("drawn").querySelectorAll("[data-line-label]")].map((one) => one.textContent)).toEqual(["Too many requests (429)", "Back when free again"]))
    const ends = [...mapRow("drawn").querySelectorAll("[data-line]")].map((one) => [one.hasAttribute("data-back"), one.getAttribute("marker-end")])
    expect([ends.map(([back]) => back), ends[0]![1] === ends[1]![1]]).toEqual([[false, true], false])
    expect(described("drawn", ONE)).toBe(`Back to ${TWO} when it is free again.`)
  })

  test("a line back that no longer goes up the map is removed when the map is written, and the note says which and why", async () => {
    const back = { ...DRAWN, lines: [...DRAWN.lines, { from: "b", on: "free-again", to: "a" }] }
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [back] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(cards("drawn")).toHaveLength(2))
    await fromMenu(view, within(mapRow("drawn")).getByRole("button", { name: ONE }), "Make it the start")
    expect(written(shown)[0]).toEqual({ ...DRAWN, start: "b" })
    await waitFor(() => expect(within(mapRow("drawn")).getByText(`The line back from ${ONE} to ${TWO} was removed: a Tendy no longer passes ${TWO} on its way to ${ONE}.`)).toBeDefined())
  })

  test("a line's label opens its choices: its condition is changed there, it is tried earlier or later, and removed; how it comes back is a line of its own", async () => {
    const twice = { ...DRAWN, cards: [...DRAWN.cards, { id: "c", route: { ...RUNG_ONE, model: "haiku-x", effort: null }, at: { x: 384, y: 0 } }], lines: [...DRAWN.lines, { from: "a", on: "rate-limited", to: "c" }] }
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [twice] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(cards("drawn")).toHaveLength(3))
    const label = (): HTMLElement => within(mapRow("drawn")).getByRole("button", { name: `Too many requests (429), tried second, from ${TWO} to ${CAREFUL_WORK}` })
    await press(label())
    await press(within(view.getByRole("group", { name: /^The line from/ })).getByRole("button", { name: "Try it earlier" }))
    expect(written(shown)[0]!["lines"]).toEqual([twice.lines[1], twice.lines[0]])
    await press(within(mapRow("drawn")).getByRole("button", { name: `Too many requests (429), tried first, from ${TWO} to ${CAREFUL_WORK}` }))
    await press(within(view.getByRole("group", { name: /^The line from/ })).getByRole("button", { name: "Server error" }))
    expect(written(shown)[0]!["lines"]).toEqual([{ ...twice.lines[1], on: "server-error" }, twice.lines[0]])
    await press(within(mapRow("drawn")).getByRole("button", { name: `Server error, from ${TWO} to ${CAREFUL_WORK}` }))
    const choices = within(view.getByRole("group", { name: /^The line from/ }))
    expect([choices.queryByRole("group", { name: "Then" }), choices.queryByRole("button", { name: "Back when free again" })]).toEqual([null, null])
    await press(within(view.getByRole("group", { name: /^The line from/ })).getByRole("button", { name: "Remove this line" }))
    expect(written(shown)[0]!["lines"]).toEqual([twice.lines[0]])
  })

  test("a kept item that reads as no map is drawn with why and can be removed", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [{ ...DRAWN, start: "z" }] }, NOBODY)
    await opened(shown.client)
    await waitFor(() => expect(document.querySelector("[data-fallback-unread]")?.textContent).toBe("This fallback map does not read: value: it starts on z, a card this map does not have"))
    await press(within(document.querySelector("[data-fallback-unread]") as HTMLElement).getByRole("button", { name: "Remove the fallback map that does not read" }))
    expect(shown.writes().at(-1)!.value).toEqual([])
  })

  test("a role pressed is served or no longer served, and the name is written on Enter", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [DRAWN] }, NOBODY)
    await opened(shown.client)
    await waitFor(() => expect(mapRow("drawn")).not.toBeNull())
    await press(within(mapRow("drawn")).getByRole("button", { name: "Builder" }))
    expect(written(shown)[0]).toEqual({ ...DRAWN, serves: ["rest", "builder"] })
    const name = within(mapRow("drawn")).getByRole("textbox", { name: "Fallback map name" })
    fireEvent.change(name, { target: { value: "team" } })
    await act(async () => void fireEvent.keyDown(name, { key: "Enter" }))
    expect(written(shown)[0]).toEqual({ ...DRAWN, name: "team", serves: ["rest", "builder"] })
  })

  test("Add asks for the name, where it starts and the roles it serves, and writes a map of one card", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY)
    const view = await opened(shown.client)
    await press(within(document.querySelector('[data-setting="models.ladders"]') as HTMLElement).getByRole("button", { name: "Add a fallback map" }))
    const form = within(view.getByRole("group", { name: "New fallback map" }))
    fireEvent.change(form.getByRole("textbox", { name: "Name" }), { target: { value: "solo" } })
    await press(form.getByRole("button", { name: "Choose where it starts" }))
    await press(within(view.getByRole("dialog", { name: "Where the new fallback map starts" })).getByRole("option", { name: "Haiku X" }))
    await press(form.getByRole("button", { name: "Save" }))
    expect(shown.writes().at(-1)!.value).toEqual([{ name: "solo", serves: ["rest"], start: "card-1", cards: [{ id: "card-1", route: { program: "claude", credential: { kind: "own" }, model: "haiku-x", effort: null }, at: { x: 0, y: 0 } }], lines: [] }])
  })
})

describe("Settings › Programs draws each program's mark", () => {
  const CODEX = { name: "my-codex", kind: "codex", machine: "local", executable: "/opt/codex", on: true }
  const OPEN = { name: "oc", kind: "opencode", machine: "local", executable: "/opt/opencode", on: true }
  const MINE = { name: "mine", kind: "my-own-agent", machine: "local", executable: "/opt/mine", on: true }

  const offers = (): HTMLElement => document.querySelector('[role="group"][aria-label="Add a program"]') as HTMLElement
  const form = (): HTMLElement => document.querySelector('[role="group"][aria-label="New program"]') as HTMLElement

  test("each kept program's row draws the mark of its kind before its name, and a kind Tend has no mark for the plain glyph", async () => {
    const { client } = daemon({ programs: [CLAUDE, CODEX, PI, OPEN, MINE], ladders: [] }, NOBODY)
    await opened(client)
    expect(["claude", "my-codex", "work-pi", "oc", "mine"].map((name) => markBeside(programRow(name)))).toEqual([...FOUR_KINDS.map(markOf), PLAIN])
    expect(within(programRow("claude")).getByRole("switch", { name: "claude is on" })).toBeDefined()
  })

  test("each program Tend can run is offered with the mark of its kind", async () => {
    const { client } = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY)
    await opened(client)
    await press(within(document.querySelector('[data-setting="programs"]') as HTMLElement).getByRole("button", { name: "Add a program" }))
    await waitFor(() => expect(offers().querySelector('[data-offer="devbox:pi"]')).not.toBeNull())
    expect([...offers().querySelectorAll("[data-offer]")].map((one) => markBeside(one.querySelector("[data-offer-said]")!))).toEqual([markOf("claude-code"), markOf("pi"), markOf("codex"), markOf("claude-code"), markOf("pi"), markOf("codex")])
  })

  test("the kind of a program added by its path is chosen from a menu whose rows and press draw each kind's mark", async () => {
    const { client } = daemon({ programs: [], ladders: [] }, NOBODY)
    await opened(client)
    await press(within(document.querySelector('[data-setting="programs"]') as HTMLElement).getByRole("button", { name: "Add a program" }))
    await press(within(offers()).getByRole("button", { name: "Add one by its path" }))
    expect(markBeside(within(form()).getByRole("button", { name: "Kind" }))).toBe(PLAIN)
    await act(async () => {
      openMenu(within(form()).getByRole("button", { name: "Machine" }))
      await frame()
    })
    await act(async () => {
      fireEvent.click(await waitFor(() => [...document.querySelectorAll("[role=menuitem]")].find((one) => one.textContent === "Home's machine") as HTMLElement))
      await frame()
    })
    await act(async () => {
      openMenu(within(form()).getByRole("button", { name: "Kind" }))
      await frame()
    })
    const rows = await waitFor(() => {
      const shown = [...document.querySelectorAll("[role=menuitem]")]
      expect(shown.map((one) => one.textContent)).toEqual(["Claude Code", "Pi", "Codex"])
      return shown
    })
    expect(rows.map(markBeside)).toEqual([markOf("claude-code"), markOf("pi"), markOf("codex")])
    await act(async () => {
      fireEvent.click(rows[1]!)
      await frame()
    })
    expect(markBeside(within(form()).getByRole("button", { name: "Kind" }))).toBe(markOf("pi"))
  })
})

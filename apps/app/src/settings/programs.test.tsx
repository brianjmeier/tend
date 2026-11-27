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
import { SettingsPage } from "./settings-page"

afterEach(cleanup)

const HOME = TendyId.spelled("t-home")
const NOW = Date.parse("2026-11-18T10:00:00.000Z")
const CHECKED = "2026-11-18T09:55:00.000Z"

const NEW_LADDER = { name: "", rungs: [], onRefusal: null, serves: [] }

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
    { setting: { id: SettingId.spelled("models.ladders"), path: [], label: "Models", control: { kind: "list", titledBy: "name", starts: NEW_LADDER, fields: [{ path: ["name"], label: "Name", control: { kind: "text", trims: false }, when: null }] }, value: held.ladders }, heading: "Tend", chosen: true, from: { kind: "chosen", at: HOME }, above: { kind: "default" }, default: [], items: own(held.ladders) },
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

const opened = async (client: FakeClient) => {
  const view = await act(async () =>
    renderOnTheMac(<TimersContext.Provider value={manualClock(0)}><SettingsPage first="home" client={client} here="local" home={HOME} gardens={[]} appearance={RESTING_APPEARANCE} heard={null} secrets={{ given: "given", notGiven: "not given" }} machines={MACHINES} daemons={new Map()} roles={ROLES} now={NOW} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={null} overlay={null} /></TimersContext.Provider>),
  )
  await waitFor(() => expect(document.querySelector('[data-setting="programs"]')).not.toBeNull())
  return view
}

const programRow = (name: string): HTMLElement => document.querySelector(`[data-program="${name}"]`) as HTMLElement

const ladderRow = (name: string): HTMLElement => document.querySelector(`[data-ladder="${name}"]`) as HTMLElement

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

describe("Settings › Models", () => {
  const RUNG_ONE = { program: "claude", credential: { kind: "home", name: "work" }, model: "opus-x", effort: "high" }
  const RUNG_TWO = { program: "work-pi", credential: { kind: "own" }, model: null, effort: null }
  const AGENTS = { name: "agents", rungs: [RUNG_ONE, RUNG_TWO], onWarning: "stay", returnOnReset: false, onRefusal: { program: "claude", credential: null, model: null, effort: null, back: "nextMessage" }, serves: ["builder"] }

  const rungs = (): readonly string[] => [...ladderRow("agents").querySelectorAll("[data-rung]")].map((one) => one.querySelector("[data-rung-words]")!.textContent!)

  const lastLadder = (shown: ReturnType<typeof daemon>): Json => (shown.writes().at(-1)!.value as Json[])[0]!

  const rules = (name: string): readonly string[] => [...ladderRow(name).querySelectorAll("[data-rule]")].map((one) => one.textContent!)

  const chosen = async (view: Awaited<ReturnType<typeof opened>>, menu: string, choice: string): Promise<void> => {
    await act(async () => {
      openMenu(view.getByRole("button", { name: menu }))
      await frame()
    })
    await act(async () => {
      fireEvent.click(view.getByRole("menuitem", { name: choice }))
      await frame()
    })
  }

  test("a ladder is its name, the roles it serves and its rungs in order, each rung named by program, model and effort", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [AGENTS] }, NOBODY)
    await opened(shown.client)
    await waitFor(() => expect(rungs()).toEqual(["claude · account work · Opus X · high", "work-pi · Model preview unavailable"]))
    expect((within(ladderRow("agents")).getByRole("textbox", { name: "Ladder name" }) as HTMLInputElement).value).toBe("agents")
    const serves = within(within(ladderRow("agents")).getByRole("group", { name: "Roles agents serves" }))
    expect(serves.getAllByRole("button").map((one) => [one.textContent, one.getAttribute("aria-pressed")])).toEqual([
      ["Builder", "true"],
      ["Fixer", "false"],
      ["Every other role", "false"],
    ])
  })

  test("a rung is picked with the picker and keeps its credential; the fields the page does not draw are written back as they were", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [AGENTS] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(rungs()[0]).toBe("claude · account work · Opus X · high"))
    await press(within(ladderRow("agents")).getByRole("button", { name: "Change rung 1: claude · account work · Opus X · high" }))
    const picker = within(view.getByRole("dialog", { name: "Rung 1 of agents" }))
    expect(picker.getAllByRole("option").filter((one) => one.getAttribute("data-chosen") !== null).map((one) => one.textContent?.split(" · ")[0])).toEqual(["claude", "work", "Opus X", "high"])
    await press(picker.getByRole("option", { name: "Haiku X" }))
    expect(lastLadder(shown)).toEqual({ ...AGENTS, rungs: [{ ...RUNG_ONE, model: "haiku-x", effort: null }, RUNG_TWO] })
  })

  test("a rung moves up and down and is removed; a new rung has the program's own sign-in", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [AGENTS] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(rungs()).toHaveLength(2))
    expect((within(ladderRow("agents")).getByRole("button", { name: "Move rung 1 up" }) as HTMLButtonElement).disabled).toBe(true)
    await press(within(ladderRow("agents")).getByRole("button", { name: "Move rung 1 down" }))
    expect(lastLadder(shown)).toEqual({ ...AGENTS, rungs: [RUNG_TWO, RUNG_ONE] })
    await waitFor(() => expect(rungs()).toEqual(["work-pi · Model preview unavailable", "claude · account work · Opus X · high"]))
    await press(within(ladderRow("agents")).getByRole("button", { name: "Move rung 2 up" }))
    expect(lastLadder(shown)).toEqual(AGENTS)
    await waitFor(() => expect(rungs()[0]).toBe("claude · account work · Opus X · high"))
    await press(within(ladderRow("agents")).getByRole("button", { name: "Remove rung 1" }))
    expect(lastLadder(shown)).toEqual({ ...AGENTS, rungs: [RUNG_TWO] })
    await waitFor(() => expect(rungs()).toHaveLength(1))
    await press(within(ladderRow("agents")).getByRole("button", { name: "Add a rung" }))
    await press(within(view.getByRole("dialog", { name: "New rung of agents" })).getByRole("option", { name: "the program's own choice" }))
    expect(lastLadder(shown)).toEqual({ ...AGENTS, rungs: [RUNG_TWO, { program: "claude", credential: { kind: "own" }, model: null, effort: null }] })
  })

  test("a role pressed is served or no longer served, and the name is written on Enter", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [AGENTS] }, NOBODY)
    await opened(shown.client)
    await waitFor(() => expect(ladderRow("agents")).not.toBeNull())
    await press(within(ladderRow("agents")).getByRole("button", { name: "Every other role" }))
    expect(lastLadder(shown)).toEqual({ ...AGENTS, serves: ["builder", "rest"] })
    await waitFor(() => expect(within(ladderRow("agents")).getByRole("button", { name: "Every other role" }).getAttribute("aria-pressed")).toBe("true"))
    await press(within(ladderRow("agents")).getByRole("button", { name: "Builder" }))
    expect(lastLadder(shown)).toEqual({ ...AGENTS, serves: ["rest"] })
    const name = within(ladderRow("agents")).getByRole("textbox", { name: "Ladder name" })
    fireEvent.change(name, { target: { value: "team" } })
    await act(async () => void fireEvent.keyDown(name, { key: "Enter" }))
    expect(lastLadder(shown)).toEqual({ ...AGENTS, name: "team", serves: ["rest"] })
  })

  const addLadder = async (view: Awaited<ReturnType<typeof opened>>) => {
    await press(within(document.querySelector('[data-setting="models.ladders"]') as HTMLElement).getByRole("button", { name: "Add a ladder" }))
    return within(view.getByRole("group", { name: "New ladder" }))
  }

  test("each rung and the refusal fallback draw the mark of their program's kind before their words", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [AGENTS] }, NOBODY)
    await opened(shown.client)
    await waitFor(() => expect(rungs()).toEqual(["claude · account work · Opus X · high", "work-pi · Model preview unavailable"]))
    expect([...ladderRow("agents").querySelectorAll("[data-rung]")].map(markBeside)).toEqual([markOf("claude-code"), markOf("pi")])
    expect(markBeside(within(ladderRow("agents")).getByRole("button", { name: /^Change the refusal fallback of agents/ }))).toBe(markOf("claude-code"))
  })

  test("the first rung of a new ladder draws the mark of its program's kind once it is picked", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY)
    const view = await opened(shown.client)
    const form = await addLadder(view)
    await press(form.getByRole("button", { name: "Choose the first rung" }))
    await press(within(view.getByRole("dialog", { name: "First rung of the new ladder" })).getByRole("option", { name: "Haiku X" }))
    expect(markBeside(form.getByRole("button", { name: /^Change the first rung/ }))).toBe(markOf("claude-code"))
  })

  test("Add asks in one form for the name, the first rung picked with the picker and the roles it serves, with the rules already on their usual choices; Save needs a name and a rung, and a refusal is said on the form", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, (choice) => (choice.id === "models.ladders" && JSON.stringify(choice.value).includes("taken") ? "two ladders are named taken: give each its own name" : null))
    const view = await opened(shown.client)
    const form = await addLadder(view)
    const saving = () => !(form.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled
    const rules = [...view.getByRole("group", { name: "New ladder" }).querySelectorAll("[data-rule]")].map((one) => one.textContent)
    const serves = form.getAllByRole("button").filter((one) => one.hasAttribute("aria-pressed")).map((one) => [one.textContent, one.getAttribute("aria-pressed")])
    const name = form.getByRole("textbox", { name: "Name" })
    const typed = [name.getAttribute("autocapitalize"), name.getAttribute("autocorrect"), name.getAttribute("spellcheck")]
    const empty = saving()
    fireEvent.change(name, { target: { value: "taken" } })
    const named = saving()
    await press(form.getByRole("button", { name: "Choose the first rung" }))
    await press(within(view.getByRole("dialog", { name: "First rung of the new ladder" })).getByRole("option", { name: "Haiku X" }))
    expect([rules, serves, typed, empty, named, saving(), view.queryByRole("dialog"), shown.writes()]).toEqual([
      ["WarningStay until the limit is spent", "ReturnGo back when the limit resets"],
      [["Builder", "false"], ["Fixer", "false"], ["Every other role", "true"]],
      ["off", "off", "false"],
      false,
      false,
      true,
      null,
      [],
    ])
    expect(form.getByRole("button", { name: "Change the first rung: claude · Haiku X · no effort setting" })).toBeDefined()
    await press(form.getByRole("button", { name: "Builder" }))
    await chosen(view, "On a warning, the new ladder: Stay until the limit is spent", "Write a handoff, then move")
    await press(form.getByRole("button", { name: "Save" }))
    expect(form.getByRole("alert").textContent).toBe("two ladders are named taken: give each its own name")
    fireEvent.change(form.getByRole("textbox", { name: "Name" }), { target: { value: "solo" } })
    await press(form.getByRole("button", { name: "Save" }))
    expect(shown.writes().at(-1)!.value).toEqual([{ ...NEW_LADDER, name: "solo", rungs: [{ program: "claude", credential: { kind: "own" }, model: "haiku-x", effort: null }], serves: ["builder", "rest"], onWarning: "handOff", returnOnReset: true }])
  })

  test("a new ladder starts serving no role when a saved ladder already serves every other role", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [{ ...AGENTS, serves: ["rest"] }] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(ladderRow("agents")).not.toBeNull())
    const form = await addLadder(view)
    expect(form.getByRole("button", { name: "Every other role" }).getAttribute("aria-pressed")).toBe("false")
  })

  test("each rule reads as its chosen words, and a choice writes the ladder whole with that rule changed", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [AGENTS] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(rules("agents")).toHaveLength(4))
    expect(rules("agents")).toEqual(["Refusedclaude · Opus X · high", "WarningStay until the limit is spent", "ReturnStay on the fallback", "BackGo back on the next message"])
    await chosen(view, "On a warning, agents: Stay until the limit is spent", "Write a handoff, then move")
    expect(lastLadder(shown)).toEqual({ ...AGENTS, onWarning: "handOff" })
    await waitFor(() => expect(rules("agents")[1]).toBe("WarningWrite a handoff, then move"))
    await chosen(view, "After the reset, agents: Stay on the fallback", "Go back when the limit resets")
    expect(lastLadder(shown)).toEqual({ ...AGENTS, onWarning: "handOff", returnOnReset: true })
    await waitFor(() => expect(rules("agents")[2]).toBe("ReturnGo back when the limit resets"))
    await chosen(view, "After a refusal, agents: Go back on the next message", "Stay on the refusal fallback")
    expect(lastLadder(shown)).toEqual({ ...AGENTS, onWarning: "handOff", returnOnReset: true, onRefusal: { ...AGENTS.onRefusal, back: "stay" } })
  })

  test("a refusal fallback is picked with the picker and written only once where it goes after is chosen; clearing it writes none", async () => {
    const plain = { ...AGENTS, rungs: [RUNG_ONE], onRefusal: null }
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [plain] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(rules("agents")).toEqual(["RefusedNone — a refused turn stopsSet refusal fallback", "WarningStay until the limit is spent", "ReturnStay on the fallback"]))
    await press(within(ladderRow("agents")).getByRole("button", { name: "Set refusal fallback" }))
    await press(within(view.getByRole("dialog", { name: "Refusal fallback of agents" })).getByRole("option", { name: "Haiku X" }))
    const pending = [rules("agents")[0], rules("agents")[3], shown.writes().length]
    await chosen(view, "After a refusal, agents: Choose…", "Go back on the next message")
    expect(pending).toEqual(["Refusedclaude · Haiku X · no effort setting", "BackChoose…", 0])
    expect(lastLadder(shown)).toEqual({ ...plain, onRefusal: { program: "claude", credential: null, model: "haiku-x", effort: null, back: "nextMessage" } })
    await waitFor(() => expect(rules("agents")).toHaveLength(4))
    await press(within(ladderRow("agents")).getByRole("button", { name: "Clear the refusal fallback of agents" }))
    expect(lastLadder(shown)).toEqual({ ...plain, onRefusal: null })
  })

  test("a rung that names no model or no effort reads what it would start on, from the program's kept list; a list that does not say reads so", async () => {
    const OWN_RUNG = { program: "claude", credential: { kind: "own" }, model: null, effort: null }
    const NO_EFFORT = { program: "claude", credential: { kind: "own" }, model: "haiku-x", effort: null }
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [{ ...AGENTS, rungs: [OWN_RUNG, NO_EFFORT, RUNG_TWO] }] }, NOBODY)
    await opened(shown.client)
    await waitFor(() => expect(rungs()).toEqual(["claude · Opus X · high", "claude · Haiku X · no effort setting", "work-pi · Model preview unavailable"]))
  })

  test("a rung's account is chosen in the picker from that program's accounts on its machine, the machine's own sign-in first, and written on the rung", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [AGENTS] }, NOBODY)
    const view = await opened(shown.client)
    await waitFor(() => expect(rungs()[0]).toBe("claude · account work · Opus X · high"))
    await press(within(ladderRow("agents")).getByRole("button", { name: "Change rung 1: claude · account work · Opus X · high" }))
    const picker = within(view.getByRole("dialog", { name: "Rung 1 of agents" }))
    expect(within(picker.getByRole("group", { name: "Accounts of claude" })).getAllByRole("option").map((one) => one.textContent)).toEqual(["The machine's own sign-in", "work · account"])
    await press(picker.getByRole("option", { name: "The machine's own sign-in" }))
    await press(picker.getByRole("option", { name: "the program's own choice" }))
    expect(lastLadder(shown)).toEqual({ ...AGENTS, rungs: [{ ...RUNG_ONE, credential: { kind: "own" }, model: null, effort: null }, RUNG_TWO] })
  })

  test("a rung or a refusal fallback on an account its machine does not have says so, and that a start on it is refused; one the machine has says nothing", async () => {
    const GONE = { program: "work-pi", credential: { kind: "tag", name: "gone" }, model: null, effort: null }
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [{ ...AGENTS, rungs: [RUNG_ONE, GONE], onRefusal: { ...GONE, credential: { kind: "home", name: "away" }, program: "claude", back: "stay" } }] }, NOBODY)
    await opened(shown.client)
    await waitFor(() => expect(rungs()).toEqual(["claude · account work · Opus X · high", "work-pi · key tag gone · Model preview unavailable"]))
    expect([...ladderRow("agents").querySelectorAll("[data-missing-account]")].map((one) => one.textContent)).toEqual([
      "Home's machine has no work-pi key tag gone: a start on it is refused, and a move passes it over.",
      "Home's machine has no claude account away: a start on it is refused, and a move passes it over.",
    ])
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

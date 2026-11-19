import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, fakeClient, type FakeClient, type Frame } from "../../../../packages/client/src/fake"
import { Effort, ModelId, ProgramName, RoleId, SettingId, TendyId, type Json, type ListedSetting, type Pickable, type PicksOf, type SettingChoice } from "../../../../packages/protocol/src/index"
import { fakeAppearanceEdge } from "../../test-support/appearance"
import { keptAppearance } from "./appearance"
import { SettingsPage } from "./settings-page"

afterEach(cleanup)

const HOME = TendyId.spelled("t-home")
const NOW = Date.parse("2026-11-18T10:00:00.000Z")
const CHECKED = "2026-11-18T09:55:00.000Z"

const NEW_PROGRAM = { name: "", kind: "", machine: "", executable: "", on: true }
const NEW_LADDER = { name: "", rungs: [], returnOnReset: true, onRefusal: null, serves: [] }

const CLAUDE = { name: "claude", kind: "claude-code", machine: "local", executable: "/opt/claude", on: true }
const PI = { name: "work-pi", kind: "pi", machine: "local", executable: "/opt/pi", on: true, passes: ["--quiet"] }
const FAR = { name: "far-pi", kind: "pi", machine: "devbox", executable: "/opt/pi", on: true, passes: [] }

const OPUS = { id: ModelId.spelled("opus-x"), name: "Opus X", efforts: [Effort.spelled("low"), Effort.spelled("high")], defaultEffort: null, preferred: true }
const HAIKU = { id: ModelId.spelled("haiku-x"), name: "Haiku X", efforts: [], defaultEffort: null, preferred: false }

const OFFERS: Readonly<Record<string, Pickable>> = {
  local: {
    entries: [
      { name: ProgramName.spelled("claude"), kind: "claude-code", on: true, models: { listed: { models: [OPUS, HAIKU], at: CHECKED }, failed: null } },
      { name: ProgramName.spelled("work-pi"), kind: "pi", on: true, models: { listed: null, failed: { why: "pi is signed out", at: CHECKED } } },
    ],
    ladders: [],
  },
  devbox: { entries: [{ name: ProgramName.spelled("far-pi"), kind: "pi", on: true, models: null }], ladders: [] },
}

const own = (value: Json): ListedSetting["items"] => (value as Json[]).map((item) => ({ value: item, from: { kind: "chosen", at: HOME } }))

type Held = { programs: Json; ladders: Json }

const daemon = (held: Held, refuse: (choice: SettingChoice) => string | null) => {
  const listed = (): ListedSetting[] => [
    { setting: { id: SettingId.spelled("programs"), path: [], label: "Programs", control: { kind: "list", titledBy: "name", starts: NEW_PROGRAM }, value: held.programs }, chosen: true, from: { kind: "chosen", at: HOME }, above: { kind: "default" }, default: [], items: own(held.programs) },
    { setting: { id: SettingId.spelled("models.ladders"), path: [], label: "Models", control: { kind: "list", titledBy: "name", starts: NEW_LADDER }, value: held.ladders }, chosen: true, from: { kind: "chosen", at: HOME }, above: { kind: "default" }, default: [], items: own(held.ladders) },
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
  const edge = fakeAppearanceEdge({ kind: "working", holds: null }, false)
  const view = await act(async () =>
    render(<SettingsPage first="home" client={client} home={HOME} gardens={[]} appearance={keptAppearance(edge)} heard={null} secrets={{ given: "given", notGiven: "not given" }} machines={MACHINES} roles={ROLES} now={NOW} onHealth={() => {}} />),
  )
  await waitFor(() => expect(document.querySelector('[data-setting="programs"]')).not.toBeNull())
  return view
}

const programRow = (name: string): HTMLElement => document.querySelector(`[data-program="${name}"]`) as HTMLElement

const ladderRow = (name: string): HTMLElement => document.querySelector(`[data-ladder="${name}"]`) as HTMLElement

const press = (element: HTMLElement): Promise<void> => act(async () => void fireEvent.click(element))

describe("Settings › Programs", () => {
  test("each program is a row: its name, kind, machine and path, on or off as a switch, and one line of what it offers, why its last ask failed, or that it was never asked", async () => {
    const { client } = daemon({ programs: [CLAUDE, PI, FAR], ladders: [] }, NOBODY)
    await opened(client)
    await waitFor(() => expect(programRow("far-pi").textContent).toContain("Not asked for its models yet"))
    expect(within(programRow("claude")).getByText("claude")).toBeDefined()
    expect(within(programRow("claude")).getByText("claude-code · Home's machine · /opt/claude")).toBeDefined()
    expect(within(programRow("claude")).getByRole("switch", { name: "claude is on" }).getAttribute("aria-checked")).toBe("true")
    expect(within(programRow("claude")).getByRole("status").textContent).toBe("Offers 2 models · checked 5m ago")
    expect(within(programRow("work-pi")).getByRole("status").textContent).toBe("Its last ask for models failed: pi is signed out")
    expect(within(programRow("far-pi")).getByRole("status").textContent).toBe("Not asked for its models yet")
    expect((within(programRow("work-pi")).getByRole("textbox", { name: "What work-pi passes on" }) as HTMLInputElement).value).toBe("--quiet")
    expect(within(programRow("claude")).queryByRole("textbox", { name: /passes on/ })).toBeNull()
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

  test("Add asks for a name, a kind from the kinds there are, a machine and a path, and Pi's, Codex's and OpenCode's also for what they pass on; Save writes it last", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, NOBODY)
    const view = await opened(shown.client)
    const programs = document.querySelector('[data-setting="programs"]') as HTMLElement
    await press(within(programs).getByRole("button", { name: "Add a program" }))
    const form = within(view.getByRole("group", { name: "New program" }))
    expect(form.getAllByRole("radio").map((one) => one.textContent)).toEqual(["claude-code", "pi", "codex", "opencode", "Home's machine", "devbox"])
    expect(form.queryByRole("textbox", { name: "What it passes on" })).toBeNull()
    await press(form.getByRole("radio", { name: "codex" }))
    expect(form.getByRole("textbox", { name: "What it passes on" })).not.toBeNull()
    await press(form.getByRole("radio", { name: "claude-code" }))
    expect(form.queryByRole("textbox", { name: "What it passes on" })).toBeNull()
    await press(form.getByRole("radio", { name: "opencode" }))
    expect(form.getByRole("textbox", { name: "What it passes on" })).not.toBeNull()
    fireEvent.change(form.getByRole("textbox", { name: "Name" }), { target: { value: "spare" } })
    await press(form.getByRole("radio", { name: "pi" }))
    await press(form.getByRole("radio", { name: "devbox" }))
    fireEvent.change(form.getByRole("textbox", { name: "Path" }), { target: { value: "/opt/spare" } })
    fireEvent.change(form.getByRole("textbox", { name: "What it passes on" }), { target: { value: "--a  --b" } })
    expect([...form.getAllByRole("button")].every((one) => one.querySelector("svg") !== null)).toBe(true)
    await press(form.getByRole("button", { name: "Save" }))
    expect(shown.writes().map((write) => write.value)).toEqual([[CLAUDE, { ...NEW_PROGRAM, name: "spare", kind: "pi", machine: "devbox", executable: "/opt/spare", passes: ["--a", "--b"] }]])
    await waitFor(() => expect(programRow("spare")).not.toBeNull())
    expect(view.queryByRole("group", { name: "New program" })).toBeNull()
  })

  test("a refused add keeps the form open with the daemon's words; a refused switch shows its words on that program's row", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, () => "the program spare's executable opt is not an absolute path")
    const view = await opened(shown.client)
    await press(within(document.querySelector('[data-setting="programs"]') as HTMLElement).getByRole("button", { name: "Add a program" }))
    const form = within(view.getByRole("group", { name: "New program" }))
    fireEvent.change(form.getByRole("textbox", { name: "Name" }), { target: { value: "spare" } })
    await press(form.getByRole("radio", { name: "claude-code" }))
    await press(form.getByRole("radio", { name: "Home's machine" }))
    fireEvent.change(form.getByRole("textbox", { name: "Path" }), { target: { value: "opt" } })
    await press(form.getByRole("button", { name: "Save" }))
    expect(form.getByRole("alert").textContent).toBe("the program spare's executable opt is not an absolute path")
    expect((form.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("spare")
    await press(within(programRow("claude")).getByRole("switch", { name: "claude is on" }))
    expect(within(programRow("claude")).getByRole("alert").textContent).toBe("the program spare's executable opt is not an absolute path")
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
  const AGENTS = { name: "agents", rungs: [RUNG_ONE, RUNG_TWO], returnOnReset: false, onRefusal: { program: "claude", credential: null, model: null, effort: null }, serves: ["builder"] }

  const rungs = (): readonly string[] => [...ladderRow("agents").querySelectorAll("[data-rung]")].map((one) => one.querySelector("[data-rung-words]")!.textContent!)

  const lastLadder = (shown: ReturnType<typeof daemon>): Json => (shown.writes().at(-1)!.value as Json[])[0]!

  test("a ladder is its name, the roles it serves and its rungs in order, each rung named by program, model and effort", async () => {
    const shown = daemon({ programs: [CLAUDE, PI], ladders: [AGENTS] }, NOBODY)
    await opened(shown.client)
    await waitFor(() => expect(rungs()).toEqual(["claude · Opus X · high", "work-pi · the program's own choice"]))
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
    await waitFor(() => expect(rungs()[0]).toBe("claude · Opus X · high"))
    await press(within(ladderRow("agents")).getByRole("button", { name: "Change rung 1: claude · Opus X · high" }))
    const picker = within(view.getByRole("dialog", { name: "Rung 1 of agents" }))
    expect(picker.getAllByRole("option").filter((one) => one.getAttribute("data-chosen") !== null).map((one) => one.textContent?.split(" · ")[0])).toEqual(["claude", "Opus X", "high"])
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
    await waitFor(() => expect(rungs()).toEqual(["work-pi · the program's own choice", "claude · Opus X · high"]))
    await press(within(ladderRow("agents")).getByRole("button", { name: "Move rung 2 up" }))
    expect(lastLadder(shown)).toEqual(AGENTS)
    await waitFor(() => expect(rungs()[0]).toBe("claude · Opus X · high"))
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

  test("Add asks for a name and writes a new ladder from what one starts as; a refusal is said on the form", async () => {
    const shown = daemon({ programs: [CLAUDE], ladders: [] }, (choice) => (choice.id === "models.ladders" && JSON.stringify(choice.value).includes("taken") ? "two ladders are named taken: give each its own name" : null))
    const view = await opened(shown.client)
    const models = document.querySelector('[data-setting="models.ladders"]') as HTMLElement
    await press(within(models).getByRole("button", { name: "Add a ladder" }))
    const form = within(view.getByRole("group", { name: "New ladder" }))
    fireEvent.change(form.getByRole("textbox", { name: "Name" }), { target: { value: "taken" } })
    await press(form.getByRole("button", { name: "Save" }))
    expect(form.getByRole("alert").textContent).toBe("two ladders are named taken: give each its own name")
    fireEvent.change(form.getByRole("textbox", { name: "Name" }), { target: { value: "solo" } })
    await press(form.getByRole("button", { name: "Save" }))
    expect(shown.writes().at(-1)!.value).toEqual([{ ...NEW_LADDER, name: "solo" }])
  })
})

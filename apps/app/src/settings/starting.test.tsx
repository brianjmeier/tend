import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, fakeClient } from "../../../../packages/client/src/fake"
import { ComponentId, isRecord, RoleId, SettingId, TendyId, ToolkitId, type Json, type ListedSetting, type ListItem, type RoleBoard, type RolesStarted, type SettingChoice } from "../../../../packages/protocol/src/index"
import { manualClock } from "../../../../packages/world/src/fake"
import { RESTING_APPEARANCE } from "../../test-support/appearance"
import { TEST_VIEWER } from "../../test-support/picker"
import { TimersContext } from "../kit/timers"
import { SettingsPage } from "./settings-page"

afterEach(cleanup)

const HOME = TendyId.spelled("t-home")
const OUTER = TendyId.spelled("t-outer")
const ROLES = [
  { value: RoleId.spelled("builder"), label: "Builder" },
  { value: RoleId.spelled("fixer"), label: "Fixer" },
]
const OWN_BOARD: Readonly<Record<string, string>> = { builder: "board.garden", fixer: "pr.pull-request" }
const BOARD = "roles.board"
const component = (id: string): ComponentId => ComponentId.spelled(id)
const SHIPPED: RolesStarted["kits"] = [
  { id: ToolkitId.spelled("board"), name: "Board", from: "tend", components: ["board.home", "board.garden", "board.blank", "board.agent", "board.code-tendy"].map(component) },
  { id: ToolkitId.spelled("pr"), name: "Pull requests", from: "tend", components: [component("pr.pull-request")] },
]
const WITH_OWN: RolesStarted["kits"] = [...SHIPPED, { id: ToolkitId.spelled("greeting"), name: "Greeting", from: "yours", components: [component("greeting.desk")] }]
const CONTROL = {
  kind: "list",
  titledBy: "role",
  starts: { role: "", component: "" },
  fields: [
    { path: ["role"], label: "Role", control: { kind: "role", none: null }, when: null },
    { path: ["component"], label: "Board starts from", control: { kind: "component" }, when: null },
  ],
} as const

type Pair = { readonly role: string; readonly component: string }

type Writes = { readonly kind: "kept" } | { readonly kind: "refused"; readonly why: string }

const KEPT: Writes = { kind: "kept" }

const passedWhy = (id: string): string => `no loaded toolkit declares ${id}: its toolkit is gone, or the folder that holds it was refused`

const gardenWith = (home: readonly Pair[], outer: readonly Pair[], kits: RolesStarted["kits"], answers: Writes) => {
  const kept = new Map<TendyId, readonly Json[]>([
    [HOME, home],
    [OUTER, outer],
  ])
  const items = (): ListItem[] => [OUTER, HOME].flatMap((at) => kept.get(at)!.map((value): ListItem => ({ value, from: { kind: "chosen", at } })))
  const listed = (): ListedSetting[] => [
    {
      setting: { id: SettingId.spelled(BOARD), path: [], label: "The board each role starts from here", control: CONTROL, value: items().map((item) => item.value) },
      heading: "Tend",
      chosen: kept.get(OUTER)!.length > 0,
      from: kept.get(OUTER)!.length > 0 ? { kind: "chosen", at: OUTER } : { kind: "chosen", at: HOME },
      above: { kind: "chosen", at: HOME },
      default: [],
      items: items(),
    },
  ]
  const loaded = new Set(kits.flatMap((kit) => kit.components))
  const pairs = (): readonly (Pair & { readonly at: TendyId })[] =>
    items().flatMap((item) => (isRecord(item.value) && item.from.kind === "chosen" ? [{ role: item.value.role as string, component: item.value.component as string, at: item.from.at }] : []))
  const startOf = (role: string): RoleBoard => {
    const mine = pairs().filter((pair) => pair.role === role)
    const picked = mine.findIndex((pair) => loaded.has(component(pair.component)))
    const passed = picked === -1 ? mine : mine.slice(0, picked)
    const skipped = passed.map((pair) => ({ component: component(pair.component), at: pair.at, why: passedWhy(pair.component) }))
    const kept = mine.map((pair) => ({ component: component(pair.component), at: pair.at }))
    if (picked !== -1) return { role: RoleId.spelled(role), component: component(mine[picked]!.component), from: { kind: "garden", at: mine[picked]!.at }, skipped, kept }
    const own = OWN_BOARD[role]
    return { role: RoleId.spelled(role), component: own === undefined ? null : component(own), from: { kind: "role" }, skipped, kept }
  }
  const started = (): RolesStarted => ({
    roles: ROLES.map((one) => ({ id: one.value, name: one.label })),
    kits,
    started: [...new Set(pairs().map((pair) => pair.role))].map(startOf),
  })
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered([]),
      "tendies.settings": () => answered(listed()),
      "tendies.starts": () => answered(started()),
      "tendies.picks": () => answered({ entries: [], ladders: [] }),
      "settings.write": (choice) => {
        if (answers.kind === "refused") return answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: answers.why } })
        kept.set(choice.tendy, (choice.value ?? []) as readonly Json[])
        return answered({ kind: "done", done: { written: choice.id } })
      },
    },
  })
  const writes = (): readonly Json[] => client.calls.filter((call) => call.name === "settings.write").map((call) => (call.input as SettingChoice).value as Json)
  return { client, writes }
}

const opened = async (client: ReturnType<typeof gardenWith>["client"]) =>
  act(async () =>
    render(
      <TimersContext.Provider value={manualClock(0)}>
        <SettingsPage
          first={OUTER}
          client={client}
          here="mac"
          home={HOME}
          gardens={[{ id: OUTER, name: "Outer" }]}
          appearance={RESTING_APPEARANCE}
          heard={null}
          secrets={{ given: "given", notGiven: "not given" }}
          machines={[{ value: "mac", label: "This machine" }]}
          daemons={new Map()}
          roles={ROLES}
          now={0}
          viewer={TEST_VIEWER}
          onHealth={() => {}}
          updates={null}
        />
      </TimersContext.Provider>,
    ),
  )

const section = async (): Promise<HTMLElement> => {
  await waitFor(() => expect(document.querySelector(`[data-setting="${BOARD}"][data-starting-read]`)).not.toBeNull())
  return document.querySelector(`[data-setting="${BOARD}"]`) as HTMLElement
}

const linesOf = (role: string): readonly string[] =>
  [...document.querySelectorAll(`[data-starts="${role}"] [data-kept]`)].map((line) => [...line.querySelectorAll("span, button, p")].map((part) => part.textContent).join(" | "))

const saidOf = (role: string): string | null => document.querySelector(`[data-starts="${role}"] [data-starts-said]`)?.textContent ?? null

const menuOf = async (trigger: string): Promise<HTMLElement> => {
  await act(async () => void fireEvent.click(within(document.body).getByRole("button", { name: trigger })))
  return waitFor(() => document.querySelector(`[aria-label="${trigger}"][role="menu"]`) as HTMLElement)
}

const pick = async (trigger: string, option: string): Promise<void> => {
  const menu = await menuOf(trigger)
  await act(async () => void fireEvent.click(within(menu).getByRole("menuitem", { name: option })))
}

const groupsIn = (menu: HTMLElement): readonly (readonly string[])[] =>
  [...menu.children].reduce<string[][]>((groups, one) => (one.getAttribute("role") === "separator" ? [...groups, []] : [...groups.slice(0, -1), [...(groups.at(-1) ?? []), one.textContent ?? ""]]), [[]])

describe("the board each role starts from is picked from what loaded toolkits declare", () => {
  test("a role's board is picked from every component the loaded toolkits declare, grouped by toolkit and named by both, with nothing typed, and the pick writes what typing it wrote", async () => {
    const shown = gardenWith([], [], WITH_OWN, KEPT)
    await opened(shown.client)
    const drawn = await section()
    expect(drawn.querySelectorAll("textarea, input").length).toBe(0)
    await pick("Choose a board for a role", "Builder")
    const menu = await menuOf("Choose the board Builder starts from")
    expect(groupsIn(menu)).toEqual([
      ["Board · home", "Board · garden", "Board · blank", "Board · agent", "Board · code-tendy"],
      ["Greeting, from your folder · desk"],
      ["Pull requests · pull-request"],
    ])
    await act(async () => void fireEvent.click(within(menu).getByRole("menuitem", { name: "Board · garden" })))
    await waitFor(() => expect(shown.writes()).toEqual([[{ role: "builder", component: "board.garden" }]]))
    await waitFor(() => expect(linesOf("builder")).toEqual(["Board · garden | Chosen here | Remove"]))
  })

  test("picking again for a role replaces its pair kept here in its place, keeps every other pair, and leaves the pairs kept above to their garden", async () => {
    const shown = gardenWith([{ role: "builder", component: "board.home" }], [{ role: "fixer", component: "board.blank" }, { role: "builder", component: "board.garden" }], SHIPPED, KEPT)
    await opened(shown.client)
    await section()
    await waitFor(() => expect(linesOf("builder")).toEqual(["Board · garden | Chosen here | Remove", "Board · home | Chosen in Home: change it there | Not used: the pair above it comes first."]))
    await pick("Choose the board Builder starts from", "Board · agent")
    await waitFor(() =>
      expect(shown.writes()).toEqual([
        [
          { role: "fixer", component: "board.blank" },
          { role: "builder", component: "board.agent" },
        ],
      ]),
    )
  })

  test("a pair kept here whose toolkit is not loaded now is still listed, said not loaded and passed over in the words startOf gives, and the role's board comes from the next pair; the other pairs are still picked", async () => {
    const shown = gardenWith([{ role: "builder", component: "board.home" }], [{ role: "builder", component: "greeting.desk" }, { role: "fixer", component: "board.blank" }], SHIPPED, KEPT)
    await opened(shown.client)
    await section()
    await waitFor(() =>
      expect(linesOf("builder")).toEqual([
        `greeting.desk | Chosen here | Remove | Passed over: ${passedWhy("greeting.desk")}.`,
        "Board · home | Chosen in Home: change it there",
      ]),
    )
    await pick("Choose the board Fixer starts from", "Board · garden")
    await waitFor(() =>
      expect(shown.writes()).toEqual([
        [
          { role: "builder", component: "greeting.desk" },
          { role: "fixer", component: "board.garden" },
        ],
      ]),
    )
  })

  test("with every pair for a role passed over it says the role's own board is used; a pair below the one used whose toolkit went says it is not loaded", async () => {
    const shown = gardenWith([{ role: "fixer", component: "greeting.desk" }], [{ role: "builder", component: "greeting.desk" }, { role: "fixer", component: "board.blank" }], SHIPPED, KEPT)
    await opened(shown.client)
    await section()
    await waitFor(() => expect(saidOf("builder")).toBe("Starts from its own board, Board · garden."))
    expect([saidOf("fixer"), linesOf("fixer")]).toEqual([null, ["Board · blank | Chosen here | Remove", "greeting.desk | Chosen in Home: change it there | No loaded toolkit declares greeting.desk now."]])
  })

  test("a component of your folder's toolkit is offered while the folder is loaded, and a pair naming it is said not loaded once it is not", async () => {
    const loaded = gardenWith([], [{ role: "builder", component: "greeting.desk" }], WITH_OWN, KEPT)
    await opened(loaded.client)
    await section()
    await waitFor(() => expect(linesOf("builder")).toEqual(["Greeting, from your folder · desk | Chosen here | Remove"]))
    cleanup()
    const gone = gardenWith([], [{ role: "builder", component: "greeting.desk" }], SHIPPED, KEPT)
    await opened(gone.client)
    await section()
    await waitFor(() => expect(linesOf("builder")).toEqual([`greeting.desk | Chosen here | Remove | Passed over: ${passedWhy("greeting.desk")}.`]))
    const menu = await menuOf("Choose the board Builder starts from")
    expect(within(menu).queryByRole("menuitem", { name: /desk/ })).toBeNull()
  })

  test("a pair kept here is removed with one press, and a refused write is said with the role still drawn", async () => {
    const shown = gardenWith([], [{ role: "builder", component: "board.garden" }, { role: "fixer", component: "board.blank" }], SHIPPED, KEPT)
    await opened(shown.client)
    await section()
    await waitFor(() => expect(linesOf("fixer")).toEqual(["Board · blank | Chosen here | Remove"]))
    await act(async () => void fireEvent.click(within(document.body).getByRole("button", { name: "Remove Board · blank from Fixer" })))
    await waitFor(() => expect(shown.writes()).toEqual([[{ role: "builder", component: "board.garden" }]]))
    await waitFor(() => expect(document.querySelector('[data-starts="fixer"]')).toBeNull())
    cleanup()
    const refused = gardenWith([], [], SHIPPED, { kind: "refused", why: "the garden's machine is away" })
    await opened(refused.client)
    await section()
    await pick("Choose a board for a role", "Fixer")
    await pick("Choose the board Fixer starts from", "Board · blank")
    await waitFor(() => expect(within(document.body).getByRole("alert").textContent).toContain("the garden's machine is away"))
    expect(document.querySelector('[data-starts="fixer"]')).not.toBeNull()
  })
})

import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { RoleId, TendyId, type ItemField, type Json, type ListItem } from "../../../../packages/protocol/src/index"
import type { ToolsRead } from "../../../../packages/view/src/item-fields"
import type { ProgramsRead } from "../../../../packages/view/src/set-up"
import type { Notice } from "../kit/refusal"
import { FOLDERS_NOWHERE } from "./folder-picker"
import type { ItemOffers } from "./item-entry"
import { ListRows } from "./list-items"

afterEach(cleanup)

const HOME = TendyId.spelled("t-home")

const FIELDS: readonly ItemField[] = [
  { path: ["name"], label: "Name", control: { kind: "text" }, when: null },
  { path: ["where", "machine"], label: "Machine", control: { kind: "machine" }, when: null },
  { path: ["who"], label: "Role", control: { kind: "role", none: "Every role" }, when: null },
  { path: ["until"], label: "Until", control: { kind: "moment" }, when: null },
]

const STARTS = { name: "", where: { machine: "" }, who: null, until: "" }

const offers = (asked: string[]): ItemOffers => ({
  machines: [
    { value: "local", label: "This machine" },
    { value: "devbox", label: "devbox" },
  ],
  roles: [{ value: RoleId.spelled("fixer"), label: "Fixer" }],
  timeZone: "Europe/Madrid",
  folders: FOLDERS_NOWHERE,
  hosts: async () => ({ kind: "read", hosts: { hosts: [], notes: [] } }),
  programsOn: async (machine): Promise<ProgramsRead> => {
    asked.push(machine)
    return { kind: "read", found: [] }
  },
  toolsOf: async (): Promise<ToolsRead> => ({ kind: "unsaved" }),
})

const shown = (items: readonly Json[]) => {
  const saved: (readonly Json[])[] = []
  const save = async (own: readonly Json[]): Promise<Notice | null> => {
    saved.push(own)
    return null
  }
  const listed: readonly ListItem[] = items.map((value) => ({ value, from: { kind: "chosen", at: HOME } }))
  render(<ListRows label="Shifts" titledBy="name" starts={STARTS} fields={FIELDS} offers={offers([])} items={listed} isOwn={() => true} words={() => "chosen here"} write={() => {}} save={save} />)
  return { saved }
}

const press = (element: HTMLElement): Promise<void> => act(async () => void fireEvent.click(element))

const entry = (): HTMLElement => document.querySelector("[data-list-entry]") as HTMLElement

const pick = async (label: string, option: string): Promise<void> => {
  await press(within(entry()).getByRole("button", { name: label }))
  const menu = await waitFor(() => document.querySelector(`[aria-label="${label}"][role="menu"]`) as HTMLElement)
  await press(within(menu).getByRole("menuitem", { name: option }))
}

describe("a list's item is drawn from the fields the list declares", () => {
  test("a new item names its machine and its role by the names people use and its until on the viewer's clock, at the places its fields name, with only its name typed", async () => {
    const { saved } = shown([])
    await press(document.querySelector("button") as HTMLElement)
    expect(within(entry()).getAllByRole("textbox").map((one) => one.getAttribute("aria-label"))).toEqual(["Name"])
    fireEvent.change(within(entry()).getByRole("textbox", { name: "Name" }), { target: { value: "night" } })
    await pick("Machine", "devbox")
    await pick("Role", "Fixer")
    fireEvent.change(within(entry()).getByLabelText("Until"), { target: { value: "2027-01-31T18:00" } })
    await press(within(entry()).getByRole("button", { name: "Save" }))
    expect(saved).toEqual([[{ name: "night", where: { machine: "devbox" }, who: "fixer", until: "2027-01-31T17:00:00.000Z" }]])
  })

  test("an item kept before its fields, with no place for some of them and a machine that is not linked, opens, says so, and is saved as it was", async () => {
    const kept = { name: "old", where: { machine: "attic" }, extra: 1 }
    const { saved } = shown([kept])
    await press(document.querySelector("li button") as HTMLElement)
    expect([within(entry()).getByRole("button", { name: "Machine" }).textContent, within(entry()).getByRole("button", { name: "Role" }).textContent, (within(entry()).getByLabelText("Until") as HTMLInputElement).value]).toEqual(["attic", "Choose a role", ""])
    expect(within(entry()).getByRole("status").textContent).toBe("attic is not linked: link it under This machine, or choose another.")
    await press(within(entry()).getByRole("button", { name: "Save" }))
    expect(saved).toEqual([[kept]])
  })

  test("saving one item writes every other item as it was kept, in its order, and keeps a field of a type its kind does not draw", async () => {
    const first = { name: "dawn", where: { machine: "local" }, who: null, until: "", note: { deep: [1, "two"] } }
    const second = { name: 7, where: { machine: "devbox", rack: 3 }, who: "fixer", until: "2027-01-31T17:00:00Z", own: "kept" }
    const third = { name: "dusk", where: { machine: "devbox" }, who: null, until: "" }
    const { saved } = shown([first, second, third])
    await press((document.querySelectorAll("li")[1] as HTMLElement).querySelector("button") as HTMLElement)
    await pick("Role", "Every role")
    await press(within(entry()).getByRole("button", { name: "Save" }))
    expect(saved).toEqual([[first, { ...second, who: null }, third]])
  })

  test("a field offered from the machine shows what the machine chosen last has, though an earlier machine answers after it", async () => {
    const answers = new Map<string, (read: ProgramsRead) => void>()
    const fields: readonly ItemField[] = [
      { path: ["machine"], label: "Machine", control: { kind: "machine" }, when: null },
      { path: ["kind"], label: "Kind", control: { kind: "programKind", machine: ["machine"] }, when: null },
    ]
    const slow: ItemOffers = { ...offers([]), programsOn: (machine) => new Promise((resolve) => void answers.set(machine, resolve)) }
    render(<ListRows label="Programs" titledBy="name" starts={{ machine: "", kind: "" }} fields={fields} offers={slow} items={[]} isOwn={() => true} words={() => "chosen here"} write={() => {}} save={async () => null} />)
    await press(document.querySelector("button") as HTMLElement)
    await pick("Machine", "devbox")
    await pick("Machine", "This machine")
    await act(async () => answers.get("local")!({ kind: "read", found: [{ kind: "found", adapter: "pi", called: "Pi", path: "/bin/pi" }] }))
    await act(async () => answers.get("devbox")!({ kind: "read", found: [{ kind: "found", adapter: "codex", called: "Codex", path: "/bin/codex" }] }))
    await press(within(entry()).getByRole("button", { name: "Kind" }))
    const menu = await waitFor(() => document.querySelector('[aria-label="Kind"][role="menu"]') as HTMLElement)
    expect(within(menu).getAllByRole("menuitem").map((one) => one.textContent)).toEqual(["Pi"])
  })

  test("the title of a row wraps and is never cut", async () => {
    shown([{ name: "a shift whose name is long enough to wrap onto a second line", where: { machine: "local" }, who: null, until: "" }])
    expect((document.querySelector("li button") as HTMLElement).className.includes("truncate")).toBe(false)
  })
})

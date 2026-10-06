
import "../../renderer/test-support/test-dom"
import { setScreenWidth } from "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "../../renderer/test-support/render"

import { StationRefusal, StationSettings } from "./index"

afterEach(cleanup)

const schema = {
  machine: { kind: "machine" as const, title: "Where workers run" },
  login: { kind: "text" as const, title: "GitHub login" },
  repositories: { kind: "list" as const, title: "Repositories" },
}
const values = { machine: "dev-brian", login: "example", repositories: ["example-org/monorepo"] }
const machines = ["local", "dev-brian", "brian@devbox"]
const switchSchema = { tunnels: { kind: "switch" as const, title: "Port forwarding through this Mac's tunnels station" } }

describe("StationSettings", () => {
  test("draws one field per declared setting with the values it was handed, and the file named", () => {
    const view = render(<StationSettings title="Alpha" schema={schema} values={values} file="/Users/sample/.config/tend/stations/alpha/settings.json" machines={machines} onSave={() => {}} onCancel={() => {}} />)
    const sheet = view.getByRole("dialog", { name: "Configure Alpha" })
    expect(within(sheet).getByText("/Users/sample/.config/tend/stations/alpha/settings.json")).toBeDefined()
    expect((within(sheet).getByLabelText("GitHub login") as HTMLInputElement).value).toBe("example")
    expect((within(sheet).getByLabelText("Repositories") as HTMLTextAreaElement).value).toBe("example-org/monorepo")
    expect(within(sheet).getByRole("button", { name: "dev-brian" })).toBeDefined()
    expect(within(sheet).getByRole("button", { name: "Save" })).toBeDefined()
    expect(within(sheet).getByRole("button", { name: "Cancel" })).toBeDefined()
  })

  test("Save answers the values with the list split on its lines and the machine as chosen", () => {
    const saved: Readonly<Record<string, unknown>>[] = []
    const view = render(<StationSettings title="Alpha" schema={schema} values={values} file="/alpha/settings.json" machines={machines} onSave={(next) => saved.push(next)} />)
    const sheet = view.getByRole("dialog", { name: "Configure Alpha" })
    fireEvent.input(within(sheet).getByLabelText("GitHub login"), { target: { value: "me" } })
    fireEvent.input(within(sheet).getByLabelText("Repositories"), { target: { value: "a\n\nb\n" } })
    fireEvent.click(within(sheet).getByRole("button", { name: "dev-brian" }))
    fireEvent.click(within(sheet).getByRole("menuitem", { name: "local" }))
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }))
    expect(saved).toEqual([{ machine: "local", login: "me", repositories: ["a", "b"] }])
  })

  test("the machine field chooses among local and the machines this Tend knows", () => {
    const saved: Readonly<Record<string, unknown>>[] = []
    const view = render(<StationSettings title="Alpha" schema={schema} values={values} file="/alpha/settings.json" machines={machines} onSave={(next) => saved.push(next)} />)
    const sheet = view.getByRole("dialog", { name: "Configure Alpha" })
    fireEvent.click(within(sheet).getByRole("button", { name: "dev-brian" }))
    expect(within(sheet).getByRole("menuitem", { name: "local" })).toBeDefined()
    expect(within(sheet).getByRole("menuitem", { name: "brian@devbox" })).toBeDefined()
    fireEvent.click(within(sheet).getByRole("menuitem", { name: "brian@devbox" }))
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }))
    expect(saved).toEqual([{ machine: "brian@devbox", login: "example", repositories: ["example-org/monorepo"] }])
  })

  test("a declared switch draws the kit's Switch, off by default, and Save answers true once it is flipped", () => {
    const saved: Readonly<Record<string, unknown>>[] = []
    const view = render(<StationSettings title="Alpha" schema={switchSchema} values={{}} file="/alpha/settings.json" machines={machines} onSave={(next) => saved.push(next)} />)
    const sheet = view.getByRole("dialog", { name: "Configure Alpha" })
    const toggle = within(sheet).getByRole("switch", { name: "Port forwarding through this Mac's tunnels station" }) as HTMLButtonElement
    expect(toggle.getAttribute("aria-checked")).toBe("false")
    fireEvent.click(toggle)
    expect(toggle.getAttribute("aria-checked")).toBe("true")
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }))
    expect(saved).toEqual([{ tunnels: true }])
  })

  test("an agent stands beside Save when the caller lends one, and Cancel is absent when the surface must stand", () => {
    const fixes: string[] = []
    const view = render(<StationSettings title="Alpha" schema={schema} values={values} file="/alpha/settings.json" machines={machines} onSave={() => {}} onFix={() => fixes.push("fix")} />)
    const sheet = view.getByRole("dialog", { name: "Configure Alpha" })
    fireEvent.click(within(sheet).getByRole("button", { name: "Fix with an agent" }))
    expect(fixes).toEqual(["fix"])
    expect(within(sheet).queryByRole("button", { name: "Cancel" })).toBeNull()
  })

  test("the wider form keeps the keyboard save and cancel gestures, and a busy save cannot submit again", () => {
    const saved: Readonly<Record<string, unknown>>[] = []
    const cancelled: string[] = []
    const view = render(<StationSettings title="Alpha" schema={schema} values={values} file="/alpha/settings.json" machines={machines} onSave={(next) => saved.push(next)} onCancel={() => cancelled.push("cancel")} />)
    const sheet = view.getByRole("dialog", { name: "Configure Alpha" })
    expect(sheet.className).toContain("max-w-[820px]")
    const machine = within(sheet).getByRole("button", { name: "dev-brian" })
    expect(machine.getAttribute("aria-describedby")).toBeTruthy()
    fireEvent.keyDown(sheet, { key: "Enter", metaKey: true })
    expect(saved).toEqual([values])
    fireEvent.keyDown(sheet, { key: "Escape" })
    expect(cancelled).toEqual(["cancel"])

    view.rerender(<StationSettings title="Alpha" schema={schema} values={values} file="/alpha/settings.json" machines={machines} saving onSave={(next) => saved.push(next)} onCancel={() => cancelled.push("cancel")} />)
    expect(within(sheet).getByRole("button", { name: "Save…" }).hasAttribute("disabled")).toBe(true)
    fireEvent.keyDown(sheet, { key: "Enter", metaKey: true })
    expect(saved).toHaveLength(1)
  })
})

describe("StationRefusal", () => {
  test("the sentence in a lost banner, with the agent and Machines hands when the caller lends them", () => {
    const presses: string[] = []
    const view = render(<StationRefusal sentence="A repository is missing." onFix={() => presses.push("fix")} onMachines={() => presses.push("machines")} />)
    const banner = view.getByRole("alert")
    expect(banner.textContent).toContain("A repository is missing.")
    fireEvent.click(within(banner).getByRole("button", { name: "Fix with an agent" }))
    fireEvent.click(within(banner).getByRole("button", { name: "Open Machines" }))
    expect(presses).toEqual(["fix", "machines"])
  })

  test("neither hand when the caller lends none", () => {
    const view = render(<StationRefusal sentence="The daemon refused." />)
    expect(within(view.getByRole("alert")).queryByRole("button")).toBeNull()
  })
})


test("embedded phone settings stay in the owning dialog and preserve schema submission", () => {
  setScreenWidth(390)
  try {
    const saved: object[] = []
    const view = render(<dialog open aria-label="Day settings"><StationSettings embedded title="General" schema={{ name: { kind: "text", title: "Name" } }} values={{ name: "Original" }} file="/private/settings.json" machines={[]} onSave={(value) => saved.push(value)} /></dialog>)
    expect(view.getAllByRole("dialog")).toHaveLength(1)
    expect(view.getByRole("group", { name: "Configure General" })).toBeDefined()
    fireEvent.change(view.getByRole("textbox", { name: "Name" }), { target: { value: "Changed" } })
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    expect(saved).toEqual([{ name: "Changed" }])
  } finally { setScreenWidth(1440) }
})

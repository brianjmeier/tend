
import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../renderer/test-support/render"

import { EmptyState, Intake, IntakeChoice, IntakeField, IntakeInput, IntakeText, Row } from "./index"

afterEach(cleanup)

describe("the intake", () => {
  test("⌘↵ submits, Esc cancels, the primary press wears the station's verb, a refusal prints under the fields", () => {
    const spoken: string[] = []
    const view = render(
      <Intake title="New worker" submitLabel="Start worker" refusal="The clone is busy" onSubmit={() => spoken.push("submit")} onCancel={() => spoken.push("cancel")}>
        <IntakeField label="Goal">
          <IntakeText value="Scope THE-4335" onInput={() => {}} />
        </IntakeField>
      </Intake>,
    )
    expect(view.getByRole("dialog", { name: "New worker" })).toBeDefined()
    expect(view.getByText("The clone is busy")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Start worker" }))
    fireEvent.keyDown(view.getByRole("dialog"), { key: "Enter", metaKey: true })
    fireEvent.keyDown(view.getByRole("dialog"), { key: "Escape" })
    fireEvent.click(view.getByRole("button", { name: "Cancel" }))
    expect(spoken).toEqual(["submit", "submit", "cancel", "cancel"])
  })

  test("a disabled submit ignores ⌘↵; busy prints the verb with an ellipsis", () => {
    const spoken: string[] = []
    const view = render(
      <Intake title="New plan" submitLabel="Plan" canSubmit={false} onSubmit={() => spoken.push("submit")} onCancel={() => {}}>
        <span />
      </Intake>,
    )
    fireEvent.keyDown(view.getByRole("dialog"), { key: "Enter", metaKey: true })
    expect(spoken).toEqual([])
    view.rerender(
      <Intake title="New plan" submitLabel="Plan" busy onSubmit={() => {}} onCancel={() => {}}>
        <span />
      </Intake>,
    )
    expect(view.getByRole("button", { name: "Plan…" })).toBeDefined()
  })

  test("a choice opens its options and speaks the pick", () => {
    const picked: string[] = []
    const view = render(
      <IntakeChoice value="main · fresh clone" options={[{ label: "main · fresh clone", value: "fresh" }, { label: "reuse spare", value: "spare" }]} onChoose={(value) => picked.push(value)} />,
    )
    fireEvent.click(view.getByRole("button", { name: /fresh clone/ }))
    fireEvent.click(view.getByRole("menuitem", { name: "reuse spare" }))
    expect(picked).toEqual(["spare"])
    expect(view.queryByRole("menu")).toBeNull()
  })

  test("Esc with a choice menu open closes the menu first, the intake stays (ledger 132)", () => {
    const spoken: string[] = []
    const view = render(
      <Intake title="New worker" submitLabel="Start worker" onSubmit={() => {}} onCancel={() => spoken.push("cancel")}>
        <IntakeChoice value="main · fresh clone" options={[{ label: "main · fresh clone", value: "fresh" }, { label: "reuse spare", value: "spare" }]} onChoose={() => {}} />
      </Intake>,
    )
    fireEvent.click(view.getByRole("button", { name: /fresh clone/ }))
    expect(view.getByRole("menu")).toBeDefined()
    fireEvent.keyDown(view.getByRole("menuitem", { name: "reuse spare" }), { key: "Escape" })
    expect(view.queryByRole("menu")).toBeNull()
    expect(spoken).toEqual([])
    fireEvent.keyDown(view.getByRole("dialog"), { key: "Escape" })
    expect(spoken).toEqual(["cancel"])
  })
})

describe("a row's inline rename", () => {
  test("Enter commits, Escape cancels, the row's click is held while editing", () => {
    const spoken: string[] = []
    const view = render(
      <Row
        name="Extract"
        state="settled"
        word="settled"
        age="2h"
        editing={{ value: "Extract Sprint", onInput: (value) => spoken.push(`input:${value}`), onCommit: () => spoken.push("commit"), onCancel: () => spoken.push("cancel") }}
        onOpen={() => spoken.push("open")}
      />,
    )
    const input = view.getByRole("textbox", { name: "Rename" }) as HTMLInputElement
    expect(input.value).toBe("Extract Sprint")
    fireEvent.input(input, { target: { value: "Extract Sprint Grooming" } })
    fireEvent.keyDown(input, { key: "Enter" })
    fireEvent.keyDown(input, { key: "Escape" })
    fireEvent.click(input)
    expect(spoken).toEqual(["input:Extract Sprint Grooming", "commit", "cancel"])
  })
})

describe("the empty state", () => {
  test("icon · one line · the verb", () => {
    const view = render(
      <EmptyState icon="users" verb={<button type="button">New worker</button>}>
        No workers yet
      </EmptyState>,
    )
    expect(view.getByText("No workers yet")).toBeDefined()
    expect(view.getByRole("button", { name: "New worker" })).toBeDefined()
  })
})


test("IntakeInput associates an optional reason and validity without changing its value", () => {
  const view = render(<><IntakeField label="Port"><IntakeInput id="port-input" value="0" invalid describedBy="port-reason" onInput={() => {}} /></IntakeField><span id="port-reason">Choose a valid port.</span></>)
  const field = view.getByRole("textbox", { name: "Port" }) as HTMLInputElement
  expect(field.id).toBe("port-input")
  expect(field.value).toBe("0")
  expect(field.getAttribute("aria-invalid")).toBe("true")
  expect(document.getElementById(field.getAttribute("aria-describedby")!)?.textContent).toBe("Choose a valid port.")
  view.rerender(<IntakeField label="Port"><IntakeInput value="3000" onInput={() => {}} /></IntakeField>)
  const valid = view.getByRole("textbox", { name: "Port" })
  expect(valid.getAttribute("aria-invalid")).toBeNull()
  expect(valid.getAttribute("aria-describedby")).toBeNull()
})

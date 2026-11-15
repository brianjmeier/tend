import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { useState } from "react"

import { Composer, type Unbuilt } from "./composer"

afterEach(cleanup)

const composing = (working: boolean, refusal: string | null) => {
  const sent: string[] = []
  const unbuilt: Unbuilt[] = []
  const Held = () => {
    const [draft, setDraft] = useState("")
    return <Composer placeholder="Message…" draft={draft} onDraft={setDraft} working={working} refusal={refusal} onSend={() => sent.push(draft)} onUnbuilt={(control) => unbuilt.push(control)} />
  }
  const view = render(<Held />)
  return { view, sent, unbuilt, field: view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement }
}

describe("the composer box", () => {
  test("⏎ sends, ⇧⏎ is a newline, the round press sends", () => {
    const { view, sent, field } = composing(false, null)
    expect(field.getAttribute("placeholder")).toBe("Message…")
    fireEvent.change(field, { target: { value: "put jam on the shelf" } })
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true })
    expect(sent).toEqual([])
    fireEvent.keyDown(field, { key: "Enter" })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(sent).toEqual(["put jam on the shelf", "put jam on the shelf"])
  })

  test("a composing ⏎ is left to the IME", () => {
    const { sent, field } = composing(false, null)
    fireEvent.change(field, { target: { value: "にほん" } })
    fireEvent.keyDown(field, { key: "Enter", isComposing: true })
    expect(sent).toEqual([])
  })

  test("the bottom bar keeps attach, the model, pin and the round send in their places, each with a glyph", () => {
    const { view } = composing(false, null)
    const bar = view.container.querySelector("[data-composer] textarea + div")!
    expect([...bar.querySelectorAll("button")].map((button) => button.getAttribute("aria-label"))).toEqual(["Attach", "Provider and model: choose model", "Pin to a ladder", "Send"])
    expect([...bar.querySelectorAll("button")].every((button) => button.querySelector("svg") !== null)).toBe(true)
    const send = view.getByRole("button", { name: "Send" })
    expect(send.className).toContain("size-[26px]")
    expect(send.className).toContain("bg-ink")
  })

  test("a control the daemon does not serve yet is still pressed and says which it was", () => {
    const { view, unbuilt } = composing(false, null)
    fireEvent.click(view.getByRole("button", { name: "Attach" }))
    fireEvent.click(view.getByRole("button", { name: "Provider and model: choose model" }))
    fireEvent.click(view.getByRole("button", { name: "Pin to a ladder" }))
    expect(unbuilt).toEqual(["attach", "model", "pin"])
  })

  test("while the Tendy works and the box is empty, the send press is a red Stop; words make it Send again", () => {
    const { view, sent, unbuilt, field } = composing(true, null)
    const stop = view.getByRole("button", { name: "Stop" })
    expect(stop.className).toContain("bg-red")
    expect(view.queryByRole("button", { name: "Send" })).toBeNull()
    fireEvent.click(stop)
    expect(unbuilt).toEqual(["stop"])
    fireEvent.change(field, { target: { value: "and also this" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(sent).toEqual(["and also this"])
  })

  test("a refusal stands under the box in red", () => {
    const { view } = composing(false, "words must not be empty")
    const alert = view.getByRole("alert")
    expect(alert.textContent).toBe("Not delivered: words must not be empty")
    expect(alert.className).toContain("text-red")
  })
})

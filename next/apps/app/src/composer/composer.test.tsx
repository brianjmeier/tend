import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { useState } from "react"

import { Composer, type Route, type Stop, type Unbuilt } from "./composer"

afterEach(cleanup)

const NO_ROUTE: Route | null = null

const NOT_STOPPING: Stop = { kind: "none" }

const composing = (working: boolean, refusal: string | null, route: Route | null = NO_ROUTE, stop: Stop = NOT_STOPPING) => {
  const sent: string[] = []
  const unbuilt: Unbuilt[] = []
  const stops: string[] = []
  const routes: string[] = []
  const Held = () => {
    const [draft, setDraft] = useState("")
    return (
      <Composer
        placeholder="Message…"
        draft={draft}
        onDraft={setDraft}
        working={working}
        refusal={refusal}
        route={route}
        onRoute={() => routes.push("route")}
        picker={null}
        routeRefusal={null}
        stop={stop}
        onSend={() => sent.push(draft)}
        onStop={() => stops.push("stop")}
        onUnbuilt={(control) => unbuilt.push(control)}
      />
    )
  }
  const view = render(<Held />)
  return { view, sent, unbuilt, stops, routes, field: view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement }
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

  test("the bottom bar keeps attach, what it runs on and the round send in their places, each with a glyph", () => {
    const { view } = composing(false, null)
    const bar = view.container.querySelector("[data-composer] textarea + div")!
    expect([...bar.querySelectorAll("button")].map((button) => button.getAttribute("aria-label"))).toEqual(["Attach", "Runs on: Choose a program", "Send"])
    expect([...bar.querySelectorAll("button")].every((button) => button.querySelector("svg") !== null)).toBe(true)
    const send = view.getByRole("button", { name: "Send" })
    expect(send.className).toContain("size-[26px]")
    expect(send.className).toContain("bg-ink")
  })

  test("Attach, which the daemon does not serve yet, is still pressed and says so; the route press asks for the picker", () => {
    const { view, unbuilt, routes } = composing(false, null)
    fireEvent.click(view.getByRole("button", { name: "Attach" }))
    fireEvent.click(view.getByRole("button", { name: "Runs on: Choose a program" }))
    expect([unbuilt, routes]).toEqual([["attach"], ["route"]])
  })

  test("the route press names the program, the short model and the effort; with no route it asks for a program, and a route with no model names the program's own choice", () => {
    const { view } = composing(false, null, { program: "work-pi", model: "litellm/anthropic/us/Claude Opus 5 us-east-1 (bedrock)", effort: "high" })
    const press = view.getByRole("button", { name: "Runs on: work-pi · Claude Opus 5 · high" })
    expect([press.textContent, press.getAttribute("title"), press.querySelector("svg") !== null]).toEqual(["work-pi · Claude Opus 5 · high", "work-pi · Claude Opus 5 · high", true])
    cleanup()
    const bare = composing(false, null)
    expect(bare.view.getByRole("button", { name: "Runs on: Choose a program" }).textContent).toBe("Choose a program")
    cleanup()
    const own = composing(false, null, { program: "work-pi", model: null, effort: null })
    expect(own.view.getByRole("button", { name: "Runs on: work-pi · the program's own choice" }).textContent).toBe("work-pi · the program's own choice")
  })

  test("while the Tendy works and the box is empty, the send press is a red Stop; words make it Send again", () => {
    const { view, sent, stops, field } = composing(true, null)
    const stop = view.getByRole("button", { name: "Stop" })
    expect(stop.className).toContain("bg-red")
    expect(view.queryByRole("button", { name: "Send" })).toBeNull()
    fireEvent.click(stop)
    expect(stops).toEqual(["stop"])
    fireEvent.change(field, { target: { value: "and also this" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(sent).toEqual(["and also this"])
  })

  test("while a Stop is on its way the press and the line above the box say Stopping…, then Still stopping…", () => {
    const { view } = composing(true, null, NO_ROUTE, { kind: "stopping" })
    expect(view.getByRole("button", { name: "Stopping…" }).className).toContain("bg-red")
    expect(view.getByRole("status").textContent).toBe("Stopping…")
    cleanup()
    const late = composing(true, null, NO_ROUTE, { kind: "stillStopping" })
    expect(late.view.getByRole("button", { name: "Still stopping…" })).toBeDefined()
    expect(late.view.getByRole("status").textContent).toBe("Still stopping…")
  })

  test("a refusal stands under the box in red", () => {
    const { view } = composing(false, "words must not be empty")
    const alert = view.getByRole("alert")
    expect(alert.textContent).toBe("Not delivered: words must not be empty")
    expect(alert.className).toContain("text-red")
  })
})

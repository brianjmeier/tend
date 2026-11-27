import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "@testing-library/react"

import { KIT } from "../../../../packages/kit/src/kit"
import { manualClock } from "../../../../packages/world/src/fake"
import { TimersContext } from "../kit/timers"
import { KitPage as Page } from "./kit-page"

const KitPage = () => (
  <TimersContext.Provider value={manualClock(0)}>
    <Page />
  </TimersContext.Provider>
)

afterEach(cleanup)

describe("the kit page", () => {
  test("it shows every part of the kit under its name and its line, drawn from a description it also shows", () => {
    const view = render(<KitPage />)
    for (const part of KIT) {
      const shown = view.getByRole("region", { name: part.name })
      expect(within(shown).getByText(part.description)).toBeTruthy()
      expect(shown.querySelector("pre")?.textContent).toContain(`${part.name}(`)
    }
    expect(document.querySelector("[data-problems]")).toBeNull()
  })

  test("a part whose sample asks for a narrow box is drawn a second time in 360px, and only such a part", () => {
    const view = render(<KitPage />)
    for (const part of KIT) {
      const shown = within(view.getByRole("region", { name: part.name }))
      expect(shown.queryByText(`The same ${part.name} in 360px`) !== null).toBe(part.sample.narrow)
    }
  })

  test("no sample covers the window or takes focus when the page opens, and one in its box still reports closing", () => {
    const view = render(<KitPage />)
    expect(document.querySelector('[data-dimmed="window"], [data-toast="window"]')).toBeNull()
    expect(document.activeElement).toBe(document.body)
    const sheet = within(view.getByRole("region", { name: "Sheet" }))
    fireEvent.click(sheet.getAllByRole("button", { name: "Close" })[0]!)
    expect(view.getByRole("status").textContent).toBe('You pressed "Close": Close the question about the ledger, and ask it again later.')
  })

  test("pressing a Press on the page says what the description named", () => {
    const view = render(<KitPage />)
    const press = within(view.getByRole("region", { name: "Press" }))
    fireEvent.click(press.getAllByRole("button")[0]!)
    expect(view.getByRole("status").textContent).toBe('You pressed "Open": Open a new garden beside this one.')
  })

  test("a part that reads live data reads the page's sample data, and its press says what it did", () => {
    const view = render(<KitPage />)
    const plot = within(view.getByRole("region", { name: "Plot" }))
    fireEvent.click(plot.getAllByRole("button", { name: "Step in" })[0]!)
    expect(view.getByRole("status").textContent).toContain('"open t-moss"')
  })
})

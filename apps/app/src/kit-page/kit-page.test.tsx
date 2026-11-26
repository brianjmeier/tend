import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "@testing-library/react"

import { KIT } from "../../../../packages/kit/src/kit"
import { KitPage } from "./kit-page"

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

  test("pressing a Press on the page says what the description named", () => {
    const view = render(<KitPage />)
    const press = within(view.getByRole("region", { name: "Press" }))
    fireEvent.click(press.getAllByRole("button")[0]!)
    expect(view.getByRole("status").textContent).toContain('"open"')
  })
})

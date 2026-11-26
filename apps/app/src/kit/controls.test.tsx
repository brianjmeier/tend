import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

import { StateDot } from "./primitives"
import { Segmented } from "./segmented"
import { Switch } from "./switch"

afterEach(cleanup)

describe("the settings controls", () => {
  test("a Segmented is a radio group named by its label, with the value checked", () => {
    const chosen: string[] = []
    const view = render(
      <Segmented
        label="Appearance"
        value="light"
        options={[
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" },
        ]}
        onChange={(value) => chosen.push(value)}
      />,
    )
    expect(view.getByRole("radiogroup", { name: "Appearance" })).toBeDefined()
    expect(view.getByRole("radio", { name: "Light" }).getAttribute("aria-checked")).toBe("true")
    fireEvent.click(view.getByRole("radio", { name: "Dark" }))
    expect(chosen).toEqual(["dark"])
  })

  test("a Switch says whether it is on and flips to the other side", () => {
    const flips: boolean[] = []
    const view = render(<Switch label="Sound" on={false} onFlip={(on) => flips.push(on)} />)
    const track = view.getByRole("switch", { name: "Sound" })
    expect(track.getAttribute("aria-checked")).toBe("false")
    fireEvent.click(track)
    expect(flips).toEqual([true])
  })
})

describe("the state dot", () => {
  test("a dot that says it needs you is drawn in the one colour that means waits on you, never in amber", () => {
    const view = render(<StateDot state="needs" size={8} className="" />)
    const dot = view.container.querySelector("[data-state=needs]")!
    expect([dot.className.includes("bg-waits"), dot.className.includes("border-waits"), dot.className.includes("amber")]).toEqual([true, true, false])
  })
})

import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "../../renderer/test-support/render"

import { BILLING_SOURCES, BILLING_TEMPLATE, boardOf, HOME_BOARD, HOME_SOURCES } from "../test-support/boards"
import { addRegion, GardenBoard, sourcesOf, HOME_TEMPLATE, type Act, type Board, type Template } from "./index"

afterEach(cleanup)

const regionIds = (): string[] => [...document.querySelectorAll("[data-region]")].map((section) => section.getAttribute("data-region")!)
const region = (id: string): HTMLElement => document.querySelector(`[data-region="${id}"]`) as HTMLElement

const drawn = (board: Board) => {
  const acts: Act[] = []
  const view = render(<GardenBoard board={board} onAct={(act) => acts.push(act)} />)
  return { view, acts }
}

const edited = (outcome: ReturnType<typeof addRegion>): Template => {
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
  return outcome.template
}

describe("a garden's board", () => {
  test("draws each region of its template, in order, from the source it is bound to", () => {
    drawn(HOME_BOARD)

    expect(regionIds()).toEqual(["tendy", "gardens", "asks", "running"])
    expect(within(region("tendy")).getByRole("heading", { name: "Home" })).toBeDefined()
    expect(within(region("gardens")).getByRole("button", { name: /Billing rewrite/ })).toBeDefined()
    expect(region("asks").textContent).toContain("Fall back to a 6-digit code, or show an error?")
    expect(region("running").textContent).toContain("disk 94%")
    expect(region("gardens").style.gridColumn).toBe("span 8")
    expect(region("gardens").style.gridRow).toBe("span 2")
  })

  test("adding a sidebar region to Home's template changes the render, with the same components and sources", () => {
    const withSidebar = edited(
      addRegion(HOME_TEMPLATE, {
        id: "sidebar",
        title: "Gardens",
        area: { columns: 3, rows: 3, order: -1 },
        component: "gardens",
        source: { name: "garden.gardens", params: { garden: "home" } },
      }),
    )
    drawn(boardOf(withSidebar, HOME_SOURCES, "Home"))

    expect(regionIds()).toEqual(["sidebar", "tendy", "gardens", "asks", "running"])
    expect(region("sidebar").style.gridColumn).toBe("span 3")
    expect(region("sidebar").style.gridRow).toBe("span 3")
    expect(within(region("sidebar")).getByRole("button", { name: /Phone pairing/ })).toBeDefined()
    expect(within(region("gardens")).getByRole("button", { name: /Phone pairing/ })).toBeDefined()
  })

  test("a region whose component throws shows its failure in place, and the rest of the board still draws", () => {
    const quiet = spyOn(console, "error").mockImplementation(() => {})
    const broken = sourcesOf([
      [
        { name: "garden.gardens", params: { garden: "home" } },
        {
          shape: "gardens",
          view: {
            garden: "home",
            get gardens(): never {
              throw new Error("the feed broke")
            },
            suggestion: null,
          },
        },
      ],
    ])
    try {
      drawn(boardOf(HOME_TEMPLATE, { ...HOME_SOURCES, ...broken }, "Home"))
    } finally {
      quiet.mockRestore()
    }

    expect(within(region("gardens")).getByRole("alert").textContent).toBe("Gardens could not draw: the feed broke")
    expect(region("asks").textContent).toContain("Fall back to a 6-digit code")
    expect(within(region("tendy")).getByRole("heading", { name: "Home" })).toBeDefined()
  })

  test("a region whose source has sent nothing says so, inside the region", () => {
    const silent = Object.fromEntries(Object.entries(HOME_SOURCES).filter(([key]) => !key.startsWith("garden.running")))
    drawn(boardOf(HOME_TEMPLATE, silent, "Home"))

    expect(region("running").textContent).toContain("Always running")
    expect(region("running").textContent).toContain("Nothing from garden.running yet.")
  })

  test("Tendies sort into Needs you and Working, a Tendy another started sits under it, and Answer is its own press", () => {
    const { acts } = drawn(boardOf(BILLING_TEMPLATE, BILLING_SOURCES, "Billing rewrite"))
    const tendies = region("tendies")

    expect(within(tendies).getByRole("button", { name: /Needs you/ }).textContent).toContain("1")
    expect(within(tendies).getByRole("button", { name: /Working/ }).textContent).toContain("2")
    const rows = [...tendies.querySelectorAll("[data-tendy]")].map((row) => [row.getAttribute("data-tendy"), (row as HTMLElement).style.marginLeft])
    expect(rows).toEqual([["tidal-wren", "0px"], ["quiet-heron", "0px"], ["calm-moth", "40px"]])

    fireEvent.click(within(tendies).getByRole("button", { name: "Answer" }))
    expect(acts).toEqual([{ kind: "answer-tendy", tendy: "tidal-wren" }])
  })

  test("the board's Tendy stands at the bottom right with its bubble, and opens the chat tray and closes it again", () => {
    const { view, acts } = drawn(HOME_BOARD)
    const talk = view.getByRole("button", { name: "Talk to Home" })

    expect(view.getByText("Three things need you.")).toBeDefined()
    expect(document.querySelector("[data-chat-tray]")).toBeNull()

    fireEvent.click(talk)
    expect(talk.getAttribute("aria-expanded")).toBe("true")
    expect(view.queryByText("Three things need you.")).toBeNull()
    const box = view.getByRole("textbox", { name: "Message Home" })
    fireEvent.input(box, { target: { value: "Ship it." } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(acts).toEqual([{ kind: "message", to: "Home", text: "Ship it." }])
    expect((box as HTMLInputElement).value).toBe("")

    fireEvent.click(talk)
    expect(document.querySelector("[data-chat-tray]")).toBeNull()
  })
})

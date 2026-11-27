import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react"

import { RenameTendyDialog, type Renamed } from "./rename"

afterEach(cleanup)

const dialogWith = (answer: Renamed) => {
  const sent: string[] = []
  const closed: string[] = []
  const view = render(
    <RenameTendyDialog
      name="moss"
      onRename={async (name) => {
        sent.push(name)
        return answer
      }}
      onClose={() => closed.push("close")}
    />,
  )
  const dialog = () => view.getByRole("dialog", { name: "Rename Tendy" })
  const box = () => within(dialog()).getByRole("textbox", { name: "Tendy name" }) as HTMLInputElement
  const typed = (words: string) => fireEvent.change(box(), { target: { value: words } })
  const entered = () => act(async () => fireEvent.keyDown(box(), { key: "Enter" }))
  return { view, sent, closed, dialog, box, typed, entered }
}

describe("the Rename Tendy dialog", () => {
  test("opens on the Tendy's name, selected, and every press carries a glyph", () => {
    const { box, dialog } = dialogWith({ kind: "renamed" })
    expect(document.activeElement).toBe(box())
    expect(box().value).toBe("moss")
    expect([box().selectionStart, box().selectionEnd]).toEqual([0, 4])
    expect(within(dialog()).getAllByRole("button").every((press) => press.querySelector("svg") !== null)).toBe(true)
  })

  test("Enter sends one rename with the typed name, trimmed", async () => {
    const { sent, closed, typed, entered } = dialogWith({ kind: "renamed" })
    typed("  moss two  ")
    await entered()
    expect(sent).toEqual(["moss two"])
    expect(closed).toEqual(["close"])
  })

  test("Save sends what the box holds", async () => {
    const { sent, typed, dialog } = dialogWith({ kind: "renamed" })
    typed("moss two")
    await act(async () => fireEvent.click(within(dialog()).getByRole("button", { name: "Save" })))
    expect(sent).toEqual(["moss two"])
  })

  test("an unchanged name sends nothing and closes; an empty one is sent, so the daemon's words say why it is refused", async () => {
    const unchanged = dialogWith({ kind: "renamed" })
    await unchanged.entered()
    expect([unchanged.sent, unchanged.closed]).toEqual([[], ["close"]])
    cleanup()

    const empty = dialogWith({ kind: "refused", why: "A name cannot be empty: type the name moss should go by." })
    empty.typed("   ")
    await act(async () => fireEvent.click(within(empty.dialog()).getByRole("button", { name: "Save" })))
    expect([empty.sent, empty.closed, within(empty.dialog()).getByRole("alert").textContent]).toEqual([[""], [], "A name cannot be empty: type the name moss should go by."])
  })

  test("a refused rename stays open, says why, keeps what was typed, and may be sent again", async () => {
    const { sent, closed, typed, entered, dialog, box } = dialogWith({ kind: "refused", why: "No procedure tendies.rename" })
    typed("moss two")
    await entered()
    expect(within(dialog()).getByRole("alert").textContent).toBe("No procedure tendies.rename")
    expect(box().value).toBe("moss two")
    await entered()
    expect(sent).toEqual(["moss two", "moss two"])
    expect(closed).toEqual([])
  })

  test("Escape, Cancel and a press outside it close it and send nothing", () => {
    const { sent, closed, dialog, view } = dialogWith({ kind: "renamed" })
    fireEvent.keyDown(dialog(), { key: "Escape" })
    fireEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }))
    fireEvent.click(view.container.firstElementChild!)
    expect(closed).toEqual(["close", "close", "close"])
    expect(sent).toEqual([])
  })
})

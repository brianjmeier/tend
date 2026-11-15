import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

import { PinControl } from "./pin"

afterEach(cleanup)

describe("the conversation's pin", () => {
  test("a pinned conversation shows the ladder it is pinned to, and Unpin gives it back", () => {
    const unpinned: string[] = []
    const view = render(<PinControl pinned="us-only" ladders={{ kind: "read", names: ["us-only", "default"] }} onPin={() => {}} onUnpin={() => unpinned.push("unpin")} />)
    expect(view.getByText("Pinned to us-only").getAttribute("data-pinned")).toBe("us-only")
    expect(view.queryByRole("button", { name: "Pin to a ladder" })).toBeNull()
    const unpin = view.getByRole("button", { name: "Unpin" })
    expect(unpin.querySelector("svg")).not.toBeNull()
    fireEvent.click(unpin)
    expect(unpinned).toEqual(["unpin"])
  })

  test("an unpinned conversation's Pin lists the ladders its role allows and pins to the one chosen", async () => {
    const pins: string[] = []
    const view = render(<PinControl pinned={null} ladders={{ kind: "read", names: ["us-only", "default"] }} onPin={(ladder) => pins.push(ladder)} onUnpin={() => {}} />)
    expect(view.queryByText(/Pinned to/)).toBeNull()
    const press = view.getByRole("button", { name: "Pin to a ladder" })
    expect(press.textContent).toBe("Pin")
    expect(press.querySelector("svg")).not.toBeNull()
    fireEvent.click(press)
    expect((await view.findAllByRole("menuitem")).map((item) => item.textContent)).toEqual(["us-only", "default"])
    fireEvent.click(view.getByRole("menuitem", { name: "us-only" }))
    expect(pins).toEqual(["us-only"])
  })

  test("with no ladder to pin to, Pin opens on a row that says so and pins nothing", async () => {
    const pins: string[] = []
    const view = render(<PinControl pinned={null} ladders={{ kind: "read", names: [] }} onPin={(ladder) => pins.push(ladder)} onUnpin={() => {}} />)
    fireEvent.click(view.getByRole("button", { name: "Pin to a ladder" }))
    const row = await view.findByRole("menuitem", { name: "No ladder fits this Tendy's role" })
    expect(row.getAttribute("aria-disabled")).toBe("true")
    fireEvent.click(row)
    expect(pins).toEqual([])
  })

  test("while the ladders are read, Pin opens on a row that says so", async () => {
    const view = render(<PinControl pinned={null} ladders={{ kind: "reading" }} onPin={() => {}} onUnpin={() => {}} />)
    fireEvent.click(view.getByRole("button", { name: "Pin to a ladder" }))
    expect((await view.findByRole("menuitem", { name: "Reading the ladders…" })).getAttribute("aria-disabled")).toBe("true")
  })
})

import "../../test-support/test-dom"
import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { PinControl } from "./pin-control"

afterEach(cleanup)

describe("the conversation's pin", () => {
  test("a pinned conversation shows the ladder it is pinned to, and Unpin gives it back", async () => {
    const unpinned: string[] = []
    const view = render(<PinControl pinned="us-only" loadLadders={async () => []} onPin={async () => {}} onUnpin={async () => { unpinned.push("unpin") }} />)
    expect(view.getByText("Pinned to us-only")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Unpin" }))
    await waitFor(() => expect(unpinned).toEqual(["unpin"]))
  })

  test("an unpinned conversation's Pin lists the ladders the fence allows and pins to the one chosen", async () => {
    const pins: string[] = []
    const view = render(<PinControl pinned={undefined} loadLadders={async () => ["us-only", "default"]} onPin={async (ladder) => { pins.push(ladder) }} onUnpin={async () => {}} />)
    expect(view.queryByText(/Pinned to/)).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Pin to a ladder" }))
    fireEvent.click(await view.findByRole("menuitem", { name: "us-only" }))
    await waitFor(() => expect(pins).toEqual(["us-only"]))
  })

  test("a refused pin says why beside the press", async () => {
    const view = render(<PinControl pinned={undefined} loadLadders={async () => ["claude"]} onPin={async () => { throw new Error('The ladder "claude" crosses the fence of the station "sensitive".') }} onUnpin={async () => {}} />)
    fireEvent.click(view.getByRole("button", { name: "Pin to a ladder" }))
    fireEvent.click(await view.findByRole("menuitem", { name: "claude" }))
    expect(await view.findByRole("status")).toHaveProperty("textContent", 'The ladder "claude" crosses the fence of the station "sensitive".')
  })
})

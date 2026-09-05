import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render, waitFor } from "@testing-library/react"

import { LEAF_PHRASES, TailLoader } from "./Transcript"

afterEach(cleanup)

describe("the leaf's calm working words", () => {
  test("keeps twenty capitalized phrases, including Tending and never the rejected line", () => {
    expect(LEAF_PHRASES).toHaveLength(20)
    expect(new Set(LEAF_PHRASES).size).toBe(20)
    expect(LEAF_PHRASES).toContain("Tending")
    expect(LEAF_PHRASES).not.toContain("Listening for the answer")
    expect(LEAF_PHRASES.every((phrase) => /^[A-Z]/.test(phrase))).toBe(true)
  })

  test("rotates to another phrase without changing the leaf's accessible state", async () => {
    const view = render(<TailLoader word="working" random={() => 0} rotateEveryMs={100} />)

    expect(view.getByText("Tending")).toBeDefined()
    expect(view.getByRole("status", { name: "working" })).toBeDefined()

    await waitFor(() => expect(view.getByText("Meditating")).toBeDefined())
    expect(view.getByRole("status", { name: "working" })).toBeDefined()
  })
})

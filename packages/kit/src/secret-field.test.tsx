import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "../../renderer/test-support/render"

import { SecretField } from "./secret-field"

afterEach(cleanup)

describe("the secret field", () => {
  test("is masked, ⏎ sends the trimmed words and clears once taken, Esc clears, empty sends nothing", async () => {
    const sent: string[] = []
    let take = true
    const view = render(<SecretField label="Authorization code" busy={false} onSend={async (words) => { sent.push(words); return take }} />)
    const field = view.getByLabelText("Authorization code") as HTMLInputElement
    expect(field.type).toBe("password")
    expect(field.autocomplete).toBe("off")
    fireEvent.keyDown(field, { key: "Enter" })
    expect(sent).toEqual([])
    fireEvent.input(field, { target: { value: "  4/0AX-code  " } })
    fireEvent.keyDown(field, { key: "Enter" })
    expect(sent).toEqual(["4/0AX-code"])
    await waitFor(() => expect(field.value).toBe(""))
    /* A refusal keeps the words for a second try. */
    take = false
    fireEvent.input(field, { target: { value: "again" } })
    fireEvent.keyDown(field, { key: "Enter" })
    expect(sent).toEqual(["4/0AX-code", "again"])
    await Promise.resolve()
    expect(field.value).toBe("again")
    fireEvent.keyDown(field, { key: "Escape" })
    expect(field.value).toBe("")
  })

  test("its keys never reach the surface around it", () => {
    let reached = 0
    const view = render(
      <div onKeyDown={() => { reached += 1 }}>
        <SecretField label="Code" busy={false} onSend={async () => true} />
      </div>,
    )
    const field = view.getByLabelText("Code")
    fireEvent.keyDown(field, { key: "Escape" })
    fireEvent.keyDown(field, { key: "b" })
    fireEvent.keyDown(field, { key: "Enter" })
    expect(reached).toBe(0)
  })
})

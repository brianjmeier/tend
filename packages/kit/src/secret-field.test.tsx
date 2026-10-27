import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "../../renderer/test-support/render"

import { SecretField, SignInLink } from "./secret-field"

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

  test("with an address, a sign-in link beside the field names the page's host and opens the address only when pressed", () => {
    const opened: string[] = []
    const address = "https://accounts.google.com/o/oauth2/auth?x"
    const view = render(<SecretField label="Code" busy={false} open={{ address, onOpen: (href) => { opened.push(href) } }} onSend={async () => true} />)
    expect(opened).toEqual([])
    expect(view.getByText("accounts.google.com")).toBeDefined()
    expect(view.container.textContent).not.toContain("oauth2")
    fireEvent.click(view.getByRole("button", { name: "Open sign-in page" }))
    expect(opened).toEqual([address])
  })

  test("without an address, no link", () => {
    const view = render(<SecretField label="Code" busy={false} onSend={async () => true} />)
    expect(view.queryByRole("button", { name: "Open sign-in page" })).toBeNull()
  })

  test("the link alone serves a group's own masked field the same way", () => {
    const opened: string[] = []
    const view = render(<SignInLink address="https://accounts.google.com/o/oauth2/auth?y" onOpen={(href) => { opened.push(href) }} />)
    expect(view.getByText("accounts.google.com")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Open sign-in page" }))
    expect(opened).toEqual(["https://accounts.google.com/o/oauth2/auth?y"])
  })
})

import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../test-support/render"

import { PairingScreen } from "./PairingScreen"

afterEach(cleanup)

describe("QR-only phone pairing screen", () => {
  test("asks for the computer's QR and offers no code entry", () => {
    const view = render(<PairingScreen pending={false} refusal={null} onScan={() => {}} />)
    expect(view.getByText("Scan the pairing QR shown by Tend on your computer.")).toBeDefined()
    expect(view.getByText("Settings › Connections on your computer")).toBeDefined()
    expect(view.queryByRole("textbox")).toBeNull()
    expect(view.queryByRole("button", { name: "Pair" })).toBeNull()
  })

  test("Scan opens the camera once per press and is disabled while pending", () => {
    let scans = 0
    const view = render(<PairingScreen pending={false} refusal={null} onScan={() => { scans++ }} />)
    fireEvent.click(view.getByRole("button", { name: "Scan" }))
    expect(scans).toBe(1)
    view.rerender(<PairingScreen pending refusal={null} onScan={() => { scans++ }} />)
    fireEvent.click(view.getByRole("button", { name: "Scan" }))
    expect(scans).toBe(1)
  })

  test("a refusal is shown and another scan remains available", () => {
    let scans = 0
    const view = render(<PairingScreen pending={false} refusal="That code was refused." onScan={() => { scans++ }} />)
    expect(view.getByRole("alert").textContent).toBe("That code was refused.")
    fireEvent.click(view.getByRole("button", { name: "Scan" }))
    expect(scans).toBe(1)
  })

  test("a browser without a native camera has no typed fallback", () => {
    const view = render(<PairingScreen pending={false} refusal={null} />)
    expect(view.queryByRole("button", { name: "Scan" })).toBeNull()
    expect(view.queryByRole("textbox")).toBeNull()
  })
})

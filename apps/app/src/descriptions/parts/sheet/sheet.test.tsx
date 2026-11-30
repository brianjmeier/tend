import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { drawnFrom, drawnPressing } from "../../../../test-support/descriptions/seen"
import { computedStyleOf, PHONE_LIGHT } from "../../../../test-support/drawn-style"

afterEach(cleanup)

const SHEET = 'root = Stack("stack", [Sheet("Opened in place, in Billing rewrite", @Do("close"), [Title("Which ledger?"), Press("The new ledger", "check", @Do("new ledger"))])])'

test("a Sheet is one card over the dimmed window, named at its top, and takes focus onto itself", () => {
  const view = drawnFrom(SHEET)
  const sheet = view.getByRole("dialog", { name: "Opened in place, in Billing rewrite" })
  expect(sheet.getAttribute("aria-modal")).toBe("true")
  expect(within(sheet).getByText("Opened in place, in Billing rewrite")).toBeTruthy()
  expect(within(sheet).getByRole("heading", { name: "Which ledger?" })).toBeTruthy()
  expect(document.activeElement).toBe(sheet)
})

test("Close, Esc and pressing the dimmed page report what closing does; the presses it holds report their own", () => {
  const pressed: string[] = []
  const view = drawnPressing(SHEET, ({ what }) => pressed.push(what))
  const sheet = view.getByRole("dialog")
  fireEvent.click(within(sheet).getByRole("button", { name: "Close" }))
  fireEvent.keyDown(sheet, { key: "Escape" })
  fireEvent.click(sheet.closest("[data-dimmed]")!)
  fireEvent.click(within(sheet).getByRole("button", { name: "The new ledger" }))
  expect(pressed).toEqual(["close", "close", "close", "new ledger"])
})

test("the keyboard cannot leave an open Sheet", () => {
  const view = drawnFrom(SHEET)
  const sheet = view.getByRole("dialog")
  const presses = within(sheet).getAllByRole("button")
  presses[presses.length - 1]!.focus()
  fireEvent.keyDown(document.activeElement!, { key: "Tab" })
  expect(document.activeElement).toBe(presses[0]!)
  fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true })
  expect(document.activeElement).toBe(presses[presses.length - 1]!)
})

test("a Sheet balances its name and heading lines so no orphan word is left alone", () => {
  const view = drawnFrom('root = Stack("stack", [Sheet("Opened in place, in Billing rewrite", @Do("close"), [Title("Which ledger do invoices move to?"), Press("The new ledger", "check", @Do("new ledger"))])])')
  const sheet = view.getByRole("dialog")
  const name = within(sheet).getByText("Opened in place, in Billing rewrite")
  const heading = within(sheet).getByRole("heading", { name: "Which ledger do invoices move to?" })
  expect([computedStyleOf(name, PHONE_LIGHT).get("text-wrap"), computedStyleOf(heading, PHONE_LIGHT).get("text-wrap")]).toEqual(["balance", "balance"])
})

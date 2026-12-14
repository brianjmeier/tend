import "../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

import { HomeWelcome, type WelcomeState } from "./home-welcome"

afterEach(cleanup)

const welcome = (state: WelcomeState) => {
  const actions: string[] = []
  const draw = (state: WelcomeState) => (
    <HomeWelcome
      state={state}
      onPick={(adapter) => actions.push(adapter)}
      onRetry={() => actions.push("retry")}
      onManual={() => actions.push("manual")}
    />
  )
  const view = render(draw(state))
  return { ...view, actions, update: (next: WelcomeState) => view.rerender(draw(next)) }
}

test("Home's Tendy is visible during discovery and stays in place as a single program starts without a prompt", () => {
  const page = welcome({ kind: "looking" })
  const tendy = page.container.querySelector('[data-sprite="home"]')
  expect(tendy).not.toBeNull()
  expect(page.container.querySelector('[data-wordmark][data-glyph-at="initial"]')).not.toBeNull()
  expect(page.getByRole("heading", { level: 1 }).textContent).toContain("Tendy")
  expect(page.getByRole("status").textContent).toMatch(/looking/i)
  expect(page.queryAllByRole("button")).toHaveLength(0)
  page.update({ kind: "starting", program: "Claude Code" })
  expect(page.container.querySelector('[data-sprite="home"]')).toBe(tendy)
  expect(page.getByRole("status").textContent).toMatch(/starting.*Claude Code/i)
  expect(page.queryAllByRole("button")).toHaveLength(0)
  expect(page.actions).toEqual([])
})

test("the only decision is which detected program to use, by name, and a press passes its adapter", () => {
  const programs = [{ adapter: "claude-code", called: "Claude Code" }, { adapter: "opencode", called: "OpenCode" }]
  const page = welcome({ kind: "choose", programs })
  expect(page.getAllByRole("button").map((button) => button.textContent)).toEqual(["Claude Code", "OpenCode"])
  expect(page.actions).toEqual([])
  fireEvent.click(page.getByRole("button", { name: "Claude Code" }))
  expect(page.actions).toEqual(["claude-code"])
  page.update({ kind: "starting", program: "Claude Code" })
  expect(page.queryAllByRole("button")).toHaveLength(0)
})

test("no program offers a fresh search or manual setup without choosing either", () => {
  const page = welcome({ kind: "missing" })
  expect(page.getByRole("status").textContent).toBe("No supported program found on this computer.")
  expect(page.actions).toEqual([])
  fireEvent.click(page.getByRole("button", { name: "Try again" }))
  page.update({ kind: "looking" })
  expect(page.queryAllByRole("button")).toHaveLength(0)
  page.update({ kind: "missing" })
  fireEvent.click(page.getByRole("button", { name: "Set up manually" }))
  expect(page.actions).toEqual(["retry", "manual"])
})

test("startup failure keeps the full reason and both recovery actions available", () => {
  const why = "Claude Code could not start because the program is signed out."
  const page = welcome({ kind: "failed", why })
  expect(page.getByRole("alert").textContent).toContain(why)
  fireEvent.click(page.getByRole("button", { name: "Set up manually" }))
  fireEvent.click(page.getByRole("button", { name: "Try again" }))
  expect(page.actions).toEqual(["manual", "retry"])
  page.update({ kind: "starting", program: "Pi" })
  expect(page.queryByRole("alert")).toBeNull()
})

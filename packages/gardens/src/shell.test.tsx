import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "../../renderer/test-support/render"

import { BILLING_SOURCES, BILLING_TEMPLATE, boardOf, HOME_BOARD } from "../test-support/boards"
import { GardenShell, type Act, type Board, type OpenTab, type Tab } from "./index"

afterEach(cleanup)

const BILLING_BOARD = boardOf(BILLING_TEMPLATE, BILLING_SOURCES, "Billing rewrite")

const boards = (tab: Tab): Board | null => {
  if (tab.kind === "home") return HOME_BOARD
  if (tab.kind === "garden" && tab.id === "billing") return BILLING_BOARD
  return null
}

const shell = (opening: readonly OpenTab[], active: Tab) => {
  const acts: Act[] = []
  const view = render(<GardenShell initialTabs={opening} initialActive={active} boardOf={boards} onAct={(act) => acts.push(act)} />)
  return { view, acts }
}

const tabNames = (): string[] => [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent!.trim())
const selected = (): string => document.querySelector('[role="tab"][aria-selected="true"]')!.textContent!.trim()
const shownBoard = (): string | null => document.querySelector("[data-board]")?.getAttribute("data-board") ?? null

describe("the garden shell", () => {
  test("opens on Home, the one tab that cannot close, beside the jump box and nothing else", () => {
    const { view } = shell([], { kind: "home" })

    expect(tabNames()).toEqual(["Home"])
    expect(selected()).toBe("Home")
    expect(shownBoard()).toBe("home")
    expect(view.queryByRole("button", { name: "Close Home" })).toBeNull()
    expect(view.getByRole("button", { name: /Jump to a garden or a Tendy/ })).toBeDefined()
    expect(document.querySelector("nav, aside")).toBeNull()
  })

  test("pressing a garden card opens its board in a tab; pressing it again goes back to that tab, not a second one", () => {
    const { view } = shell([], { kind: "home" })

    fireEvent.click(view.getByRole("button", { name: /^Billing rewrite/ }))
    expect(tabNames()).toEqual(["Home", "Billing rewrite"])
    expect(selected()).toBe("Billing rewrite")
    expect(shownBoard()).toBe("billing")

    fireEvent.click(view.getByRole("tab", { name: /Home/ }))
    expect(shownBoard()).toBe("home")
    fireEvent.click(view.getByRole("button", { name: /^Billing rewrite/ }))
    expect(tabNames()).toEqual(["Home", "Billing rewrite"])
    expect(selected()).toBe("Billing rewrite")
  })

  test("pressing a Tendy's row opens that Tendy's garden in a tab", () => {
    const { view } = shell([{ kind: "garden", id: "billing", name: "Billing rewrite" }], { kind: "garden", id: "billing", name: "Billing rewrite" })

    fireEvent.click(document.querySelector('[data-tendy="calm-moth"]')!)
    expect(tabNames()).toEqual(["Home", "Billing rewrite", "calm-moth"])
    expect(selected()).toBe("calm-moth")
    expect(within(view.getByRole("tabpanel")).getByText("calm-moth has no board yet.")).toBeDefined()
  })

  test("closing the open tab goes back to Home", () => {
    const { view } = shell([{ kind: "garden", id: "billing", name: "Billing rewrite" }], { kind: "garden", id: "billing", name: "Billing rewrite" })

    fireEvent.click(view.getByRole("button", { name: "Close Billing rewrite" }))
    expect(tabNames()).toEqual(["Home"])
    expect(shownBoard()).toBe("home")
  })

  test("presses the shell does not own reach the caller", () => {
    const { view, acts } = shell([], { kind: "home" })

    fireEvent.click(view.getByRole("button", { name: /Jump to a garden or a Tendy/ }))
    fireEvent.click(within(document.querySelector('[data-region="asks"]') as HTMLElement).getByRole("button", { name: /6-digit code/ }))
    expect(acts).toEqual([{ kind: "jump" }, { kind: "answer", ask: "ask-1", option: "A" }])
  })
})

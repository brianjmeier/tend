import "../../test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"

import type { AgentAccountRow } from "../../../protocol/src/agents-wire"
import { AccountSettings } from "./AccountSettings"

afterEach(cleanup)

const LABELS: Readonly<Record<string, string>> = { "claude-code": "Claude Code", pi: "Pi" }

const settingsOf = (initial: readonly AgentAccountRow[]) => {
  const calls: unknown[][] = []
  const agents = {
    addAccount: async (machine: string, program: string, name: string) => {
      calls.push(["add", machine, program, name])
      return { program, name, state: "tag" as const }
    },
    removeAccount: async (machine: string, program: string, name: string) => { calls.push(["remove", machine, program, name]) },
    beginSignIn: async () => { throw new Error("no sign-in here") },
    completeSignIn: async () => ({ state: "pending" as const }),
    signInStatus: async () => ({ state: "pending" as const }),
  }
  const settings = (rows: readonly AgentAccountRow[]) => (
    <AccountSettings machine="local" accounts={rows} programLabel={(program) => LABELS[program] ?? program} agents={agents} onChanged={() => {}} />
  )
  const view = render(settings(initial))
  return { view, calls, rerender: (next: readonly AgentAccountRow[]) => view.rerender(settings(next)) }
}

test("a Pi key tag is added by its name alone, and stands as a key tag with nothing to sign in to", async () => {
  const { view, calls, rerender } = settingsOf([
    { program: "claude-code", name: "own", state: "own" },
    { program: "pi", name: "own", state: "own" },
  ])
  const pi = view.getByRole("region", { name: "Pi accounts" })
  expect(within(view.getByRole("region", { name: "Claude Code accounts" })).getByRole("button", { name: "Add account" })).toBeDefined()

  fireEvent.click(within(pi).getByRole("button", { name: "Add key tag" }))
  fireEvent.change(within(pi).getByRole("textbox", { name: "New Pi key tag name" }), { target: { value: "tend-prs" } })
  fireEvent.click(within(pi).getByRole("button", { name: "Add" }))
  await waitFor(() => expect(calls).toEqual([["add", "local", "pi", "tend-prs"]]))

  rerender([
    { program: "claude-code", name: "own", state: "own" },
    { program: "pi", name: "own", state: "own" },
    { program: "pi", name: "tend-prs", state: "tag" },
  ])
  const tag = view.container.querySelector('[data-account-row="pi/tend-prs"]') as HTMLElement
  expect(within(tag).getByText("tend-prs")).toBeDefined()
  expect(within(tag).getByText("key tag")).toBeDefined()
  expect(within(tag).queryByRole("button", { name: "Sign in" })).toBeNull()
  expect(within(tag).getByRole("button", { name: "Remove tend-prs" })).toBeDefined()
})

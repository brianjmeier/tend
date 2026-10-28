import "../../test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"

import type { AgentAccountRow } from "../../../protocol/src/agents-wire"
import { AccountSettings } from "./AccountSettings"
import { ViewerZoneContext } from "./clock"
import { testClock } from "../../../protocol/src/test-clock"
import { renderWithClock } from "../../test-support/render"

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
    scheduleAccount: async (machine: string, program: string, name: string, availability: AgentAccountRow["availability"] & {}) => {
      calls.push(["schedule", machine, program, name, availability])
      return { program, name, state: "tag" as const, availability }
    },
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

const BUENOS_AIRES = "America/Argentina/Buenos_Aires"
const BUDGET_AT_MIDNIGHT_UTC = [{ kind: "scheduled" as const, window: "budget", at: "00:00", zone: "UTC" }]

const settingsInBuenosAires = (rows: readonly AgentAccountRow[]) => {
  const calls: unknown[][] = []
  const agents = {
    addAccount: async () => { throw new Error("no adding here") },
    removeAccount: async () => {},
    scheduleAccount: async (machine: string, program: string, name: string, availability: AgentAccountRow["availability"] & {}) => {
      calls.push(["schedule", machine, program, name, availability])
      return { program, name, state: "tag" as const, availability }
    },
    beginSignIn: async () => { throw new Error("no sign-in here") },
    completeSignIn: async () => ({ state: "pending" as const }),
    signInStatus: async () => ({ state: "pending" as const }),
  }
  const { view } = renderWithClock(
    <ViewerZoneContext.Provider value={BUENOS_AIRES}>
      <AccountSettings machine="local" accounts={rows} programLabel={(program) => LABELS[program] ?? program} agents={agents} onChanged={() => {}} />
    </ViewerZoneContext.Provider>,
    testClock({ startsAt: Date.parse("2026-10-28T17:20:00.000Z") }),
  )
  return { view, calls }
}

test("a spent key tag says when it is free again on a Buenos Aires person's clock, and what its daily reset is", () => {
  const { view } = settingsInBuenosAires([
    { program: "pi", name: "own", state: "own" },
    { program: "pi", name: "tend-base", state: "tag", availability: BUDGET_AT_MIDNIGHT_UTC, exhausted: { window: "budget", until: "2026-10-29T00:00:00.000Z" } },
    { program: "pi", name: "tend-backup", state: "tag", exhausted: { window: "rate_limited", until: null } },
    { program: "pi", name: "tend-prs", state: "tag", exhausted: { window: "signed_out", until: null } },
  ])
  const base = view.container.querySelector('[data-account-row="pi/tend-base"]') as HTMLElement
  expect(within(base).getByText("Limit reached · free again at 21:00")).toBeDefined()
  expect(within(base).getByRole("button", { name: "Resets daily 00:00 UTC" })).toBeDefined()
  const backup = view.container.querySelector('[data-account-row="pi/tend-backup"]') as HTMLElement
  expect(within(backup).getByText("Limit reached · checking until it answers")).toBeDefined()
  const prs = view.container.querySelector('[data-account-row="pi/tend-prs"]') as HTMLElement
  expect(within(prs).getByText("Signed out · until you sign in")).toBeDefined()
})

test("a key tag's daily reset is set beside it, and cleared the same way", async () => {
  const { view, calls } = settingsInBuenosAires([
    { program: "pi", name: "own", state: "own" },
    { program: "pi", name: "tend-base", state: "tag" },
    { program: "pi", name: "tend-prs", state: "tag", availability: BUDGET_AT_MIDNIGHT_UTC },
  ])
  const base = view.container.querySelector('[data-account-row="pi/tend-base"]') as HTMLElement
  fireEvent.click(within(base).getByRole("button", { name: "Set daily reset" }))
  fireEvent.change(within(base).getByRole("textbox", { name: "tend-base resets daily at" }), { target: { value: "00:00" } })
  fireEvent.change(within(base).getByRole("textbox", { name: "tend-base reset time zone" }), { target: { value: "UTC" } })
  fireEvent.click(within(base).getByRole("button", { name: "Save" }))
  await waitFor(() => expect(calls).toEqual([["schedule", "local", "pi", "tend-base", BUDGET_AT_MIDNIGHT_UTC]]))

  const prs = view.container.querySelector('[data-account-row="pi/tend-prs"]') as HTMLElement
  fireEvent.click(within(prs).getByRole("button", { name: "Resets daily 00:00 UTC" }))
  fireEvent.click(within(prs).getByRole("button", { name: "No daily reset" }))
  await waitFor(() => expect(calls.at(-1)).toEqual(["schedule", "local", "pi", "tend-prs", []]))
})

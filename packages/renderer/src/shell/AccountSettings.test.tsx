import "../../test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"

import type { AgentAccountRow, AgentSignInStatus } from "../../../protocol/src/agents-wire"
import { renderOnClock } from "../../../kit/test-support/render-on-clock"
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
    probeAccount: async (machine: string, program: string, name: string) => {
      calls.push(["probe", machine, program, name])
      if (name === "tend-backup") throw new Error("pi tend-backup refused the probe, so it stays spent.")
      return { program, name, state: "tag" as const }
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

test("Claude Code and Codex show no row for the machine's own sign-in; Pi still does", () => {
  const { view } = settingsOf([
    { program: "claude-code", name: "own", state: "own" },
    { program: "claude-code", name: "work", state: "signed-in" },
    { program: "codex", name: "own", state: "own" },
    { program: "pi", name: "own", state: "own" },
  ])
  const claude = view.getByRole("region", { name: "Claude Code accounts" })
  expect(within(claude).queryByText("This machine's sign-in")).toBeNull()
  expect(view.container.querySelector('[data-account-row="claude-code/own"]')).toBeNull()
  expect(view.container.querySelector('[data-account-row="codex/personal"]')).toBeNull()
  expect(within(claude).getByText("work")).toBeDefined()
  expect(within(view.getByRole("region", { name: "Pi accounts" })).getByText("This machine's sign-in")).toBeDefined()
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
    probeAccount: async (machine: string, program: string, name: string) => {
      calls.push(["probe", machine, program, name])
      if (name === "tend-backup") throw new Error("pi tend-backup refused the probe, so it stays spent.")
      return { program, name, state: "tag" as const }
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
  expect(within(base).getByText("budget · frees at 21:00")).toBeDefined()
  expect(within(base).getByRole("button", { name: "Resets daily 00:00 UTC" })).toBeDefined()
  const backup = view.container.querySelector('[data-account-row="pi/tend-backup"]') as HTMLElement
  expect(within(backup).getByText("rate limit · checking until it answers")).toBeDefined()
  const prs = view.container.querySelector('[data-account-row="pi/tend-prs"]') as HTMLElement
  expect(within(prs).getByText("Signed out · until you sign in")).toBeDefined()
})

test("a spent account shows the kind of limit, when it frees and the provider's reason, in visible words", () => {
  const { view } = settingsInBuenosAires([
    { program: "claude-code", name: "own", state: "own" },
    { program: "claude-code", name: "work", state: "signed-in", exhausted: { window: "five_hour", until: "2026-10-28T23:20:00.000Z", kind: "individual spend limit", reason: "You've hit your individual spend limit" } },
  ])
  const work = view.container.querySelector('[data-account-row="claude-code/work"]') as HTMLElement
  expect(within(work).getByText("individual spend limit · frees at 20:20 · You've hit your individual spend limit")).toBeDefined()
})

test("a spent account says when Tend tries it again by itself, beside its limit", () => {
  const { view } = settingsInBuenosAires([
    { program: "pi", name: "tend-base", state: "tag", exhausted: { window: "budget", until: "2026-10-29T00:00:00.000Z" }, nextTry: "2026-10-28T17:35:00.000Z" },
    { program: "codex", name: "personal", state: "signed-in", exhausted: { window: "usage", until: null }, nextTry: "2026-10-28T17:35:00.000Z" },
  ])
  const base = view.container.querySelector('[data-account-row="pi/tend-base"]') as HTMLElement
  expect(within(base).getByText("budget · frees at 21:00 · tries again at 14:35")).toBeDefined()
  const codex = view.container.querySelector('[data-account-row="codex/personal"]') as HTMLElement
  expect(within(codex).getByText("usage limit · tries again at 14:35")).toBeDefined()
  expect(within(codex).getByRole("button", { name: "Try it now" })).toBeDefined()
})

test("a spent key tag offers Try it now, which probes it on its machine and shows a refusal", async () => {
  const { view, calls } = settingsInBuenosAires([
    { program: "pi", name: "own", state: "own" },
    { program: "pi", name: "tend-base", state: "tag", exhausted: { window: "budget", until: "2026-10-29T00:00:00.000Z" } },
    { program: "pi", name: "tend-backup", state: "tag", exhausted: { window: "rate_limited", until: null } },
    { program: "pi", name: "tend-prs", state: "tag", exhausted: { window: "signed_out", until: null } },
    { program: "pi", name: "tend-spare", state: "tag" },
  ])
  const rowOf = (name: string) => view.container.querySelector(`[data-account-row="pi/${name}"]`) as HTMLElement
  expect(within(rowOf("tend-prs")).queryByRole("button", { name: "Try it now" })).toBeNull()
  expect(within(rowOf("tend-spare")).queryByRole("button", { name: "Try it now" })).toBeNull()

  fireEvent.click(within(rowOf("tend-base")).getByRole("button", { name: "Try it now" }))
  await waitFor(() => expect(calls).toEqual([["probe", "local", "pi", "tend-base"]]))

  fireEvent.click(within(rowOf("tend-backup")).getByRole("button", { name: "Try it now" }))
  await waitFor(() => expect(view.getByText("pi tend-backup refused the probe, so it stays spent.")).toBeDefined())
  expect(calls.at(-1)).toEqual(["probe", "local", "pi", "tend-backup"])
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

test("a code still being checked replaces the code field with Checking the code…, and offers Start over once the daemon does; a late answer from the old run is ignored", async () => {
  const calls: unknown[][] = []
  const statuses: AgentSignInStatus[] = [{ state: "checking", startOver: true }]
  const oldRun = Promise.withResolvers<AgentSignInStatus>()
  const agents = {
    addAccount: async () => { throw new Error("no adding here") },
    removeAccount: async () => {},
    scheduleAccount: async () => { throw new Error("no schedule here") },
    probeAccount: async () => { throw new Error("no probe here") },
    beginSignIn: async (machine: string, program: string, name: string) => {
      calls.push(["begin", machine, program, name])
      return { key: `k${calls.filter(([verb]) => verb === "begin").length}`, url: "https://claude.ai/oauth/authorize?code=true" }
    },
    completeSignIn: async (machine: string, key: string, code: string) => {
      calls.push(["complete", machine, key, code])
      return oldRun.promise
    },
    signInStatus: async (machine: string, key: string) => {
      calls.push(["status", machine, key])
      return statuses.shift() ?? { state: "pending" as const }
    },
  }
  const { view, advanceSettled } = renderOnClock(
    <AccountSettings machine="local" accounts={[{ program: "claude-code", name: "personal", state: "signed-out" }]} programLabel={(program) => LABELS[program] ?? program} agents={agents} onChanged={() => {}} pollMs={10} />,
  )
  const row = view.container.querySelector('[data-account-row="claude-code/personal"]') as HTMLElement
  fireEvent.click(within(row).getByRole("button", { name: "Sign in" }))
  const code = (await within(row).findByLabelText("Sign-in code")) as HTMLInputElement
  fireEvent.input(code, { target: { value: "pasted-code" } })
  fireEvent.keyDown(code, { key: "Enter" })

  expect(await within(row).findByText("Checking the code…")).toBeDefined()
  expect(within(row).queryByLabelText("Sign-in code")).toBeNull()
  expect(within(row).queryByRole("button", { name: "Start over" })).toBeNull()

  await advanceSettled(10)
  fireEvent.click(await within(row).findByRole("button", { name: "Start over" }))
  await waitFor(() => expect(calls).toContainEqual(["begin", "local", "claude-code", "personal"]))
  expect(await within(row).findByLabelText("Sign-in code")).toBeDefined()
  expect(calls.filter(([verb]) => verb === "begin")).toHaveLength(2)

  await act(async () => { oldRun.resolve({ state: "failed", detail: "A newer sign-in replaced this one." }) })
  expect(within(row).getByLabelText("Sign-in code")).toBeDefined()
  expect(view.container.textContent).not.toContain("A newer sign-in replaced this one.")
})

test("Pi offers the ChatGPT subscription beside its key tags: one press adds chatgpt, which reads as the subscription and signs in", async () => {
  const { view, calls, rerender } = settingsOf([
    { program: "pi", name: "own", state: "own" },
    { program: "pi", name: "automations", state: "tag" },
  ])
  const pi = view.getByRole("region", { name: "Pi accounts" })

  fireEvent.click(within(pi).getByRole("button", { name: "Add chatgpt · ChatGPT subscription" }))
  await waitFor(() => expect(calls).toEqual([["add", "local", "pi", "chatgpt"]]))

  rerender([
    { program: "pi", name: "own", state: "own" },
    { program: "pi", name: "automations", state: "tag" },
    { program: "pi", name: "chatgpt", state: "signed-out" },
  ])
  const subscription = view.container.querySelector('[data-account-row="pi/chatgpt"]') as HTMLElement
  expect(within(subscription).getByText("chatgpt · ChatGPT subscription")).toBeDefined()
  expect(within(subscription).getByRole("button", { name: "Sign in" })).toBeDefined()
  expect(within(view.getByRole("region", { name: "Pi accounts" })).queryByRole("button", { name: "Add chatgpt · ChatGPT subscription" })).toBeNull()
})


import "../../test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"

import type { AgentPolicyHost, AgentPolicyListing, AgentSignInStatus } from "../../../protocol/src/agents-wire"
import type { TendAgentsPort } from "../../../protocol/src/client"
import type { CredentialListing } from "../../../protocol/src/credentials-wire"
import { WAIT_DELAY_MS } from "../../../kit/src/loader"
import { renderOnClock } from "../../../kit/test-support/render-on-clock"
import { CredentialSettings, READING_WORDS } from "./CredentialSettings"

afterEach(cleanup)

const SECRET = "ya29.never-drawn"

const NO_AGENTS: AgentPolicyListing = { hosts: [], unreachable: [] }

const agentsOf = (initial: AgentPolicyListing, calls: unknown[][], statuses: AgentSignInStatus[]): TendAgentsPort => {
  let listing = initial
  const hostsWith = (change: (host: AgentPolicyHost) => AgentPolicyHost) => {
    listing = { ...listing, hosts: listing.hosts.map(change) }
  }
  return {
    policy: async () => listing,
    configure: async () => ({ hosts: [], unreachable: [] }),
    listAccounts: async () => ({ hosts: [], unreachable: [] }),
    addAccount: async (machine, program, name) => {
      calls.push(["add", machine, program, name])
      const row = { program, name, state: "signed-out" as const }
      hostsWith((host) => (host.machine === machine ? { ...host, accounts: [...host.accounts, row] } : host))
      return row
    },
    scheduleAccount: async (_machine, program, name, availability) => ({ program, name, state: "tag" as const, availability }),
    probeAccount: async (_machine, program, name) => ({ program, name, state: "tag" as const }),
    removeAccount: async (machine, program, name) => {
      calls.push(["remove", machine, program, name])
      hostsWith((host) => ({ ...host, accounts: host.accounts.filter((row) => !(row.program === program && row.name === name)) }))
    },
    beginSignIn: async (machine, program, name) => {
      calls.push(["begin", machine, program, name])
      return program === "codex"
        ? { key: "k-device", url: "https://auth.openai.com/codex/device", userCode: "ABCD-1234" }
        : { key: "k-code", url: "https://claude.ai/oauth/authorize?code=true" }
    },
    completeSignIn: async (machine, key, code) => {
      calls.push(["complete", machine, key, code])
      hostsWith((host) => ({ ...host, accounts: host.accounts.map((row) => (row.name === "work" ? { ...row, state: "signed-in" as const } : row)) }))
      return { state: "signed-in" }
    },
    signInStatus: async (machine, key) => {
      calls.push(["status", machine, key])
      return statuses.shift() ?? { state: "pending" }
    },
    beginProxiedSignIn: async () => { throw new Error("no proxied sign-in here") },
    completeProxiedSignIn: async () => { throw new Error("no proxied sign-in here") },
    signOutProxied: async () => {},
  }
}

const daemon = (initial: CredentialListing, refusal?: string, agents: AgentPolicyListing = NO_AGENTS, statuses: AgentSignInStatus[] = []) => {
  let listing = initial
  const entered: Array<{ name: string; value: string }> = []
  const calls: unknown[][] = []
  const client = {
    agents: agentsOf(agents, calls, statuses),
    listCredentials: async () => listing,
    enterCredential: async (name: string, value: string) => {
      if (refusal !== undefined) throw new Error(refusal)
      entered.push({ name, value })
      listing = {
        ...listing,
        hosts: listing.hosts.map((host) => ({
          ...host,
          credentials: host.credentials.map((row) => (row.name === name ? { ...row, entered: true } : row)),
        })),
      }
    },
  }
  return { client, entered, calls }
}

const HERE: CredentialListing["hosts"][number] = {
  machine: "local",
  local: true,
  credentials: [{ name: "GOOGLE_REFRESH_TOKEN", entered: false, stations: [{ id: "day", writable: true }] }],
}

const THERE: CredentialListing["hosts"][number] = {
  machine: "brian@dev-brian",
  local: false,
  credentials: [
    { name: "JEV_KEY", entered: true, stations: [{ id: "jev", writable: false }] },
    { name: "LINEAR_API_KEY", entered: false, stations: [{ id: "backlog", writable: false }, { id: "day", writable: false }] },
  ],
}

const rowOf = (name: string): HTMLElement => document.querySelector(`[data-credential-row="${name}"]`) as HTMLElement

test("every declared credential stands as a row under its host, entered or not", async () => {
  const { client } = daemon({ hosts: [HERE, THERE], unreachable: [] })
  const view = render(<CredentialSettings client={client} />)

  await view.findByText("GOOGLE_REFRESH_TOKEN")
  const here = view.getByRole("region", { name: "local" })
  const there = view.getByRole("region", { name: "brian@dev-brian" })
  expect(within(here).getByText("GOOGLE_REFRESH_TOKEN")).toBeDefined()
  expect(within(there).getByText("JEV_KEY")).toBeDefined()
  expect(rowOf("GOOGLE_REFRESH_TOKEN").dataset.credentialState).toBe("not entered")
  expect(rowOf("JEV_KEY").dataset.credentialState).toBe("entered")
  expect(within(rowOf("LINEAR_API_KEY")).getByText("backlog, day")).toBeDefined()
})

test("entering a value on this host goes through the masked field, flips the row, and never draws the value", async () => {
  const { client, entered } = daemon({ hosts: [HERE], unreachable: [] })
  const view = render(<CredentialSettings client={client} />)

  fireEvent.click(await view.findByRole("button", { name: "Enter GOOGLE_REFRESH_TOKEN" }))
  const field = view.getByLabelText("GOOGLE_REFRESH_TOKEN value") as HTMLInputElement
  expect(field.type).toBe("password")
  fireEvent.input(field, { target: { value: SECRET } })
  fireEvent.keyDown(field, { key: "Enter" })

  await waitFor(() => expect(rowOf("GOOGLE_REFRESH_TOKEN").dataset.credentialState).toBe("entered"))
  expect(entered).toEqual([{ name: "GOOGLE_REFRESH_TOKEN", value: SECRET }])
  expect(view.queryByLabelText("GOOGLE_REFRESH_TOKEN value")).toBeNull()
  expect(view.container.innerHTML).not.toContain(SECRET)
  expect(view.getByRole("button", { name: "Replace GOOGLE_REFRESH_TOKEN" })).toBeDefined()
})

test("a refused value keeps the field and says why in the daemon's words", async () => {
  const refusal = "A credential's value must be a non-empty string of at most 65536 characters."
  const { client } = daemon({ hosts: [HERE], unreachable: [] }, refusal)
  const view = render(<CredentialSettings client={client} />)

  fireEvent.click(await view.findByRole("button", { name: "Enter GOOGLE_REFRESH_TOKEN" }))
  const field = view.getByLabelText("GOOGLE_REFRESH_TOKEN value") as HTMLInputElement
  fireEvent.input(field, { target: { value: SECRET } })
  fireEvent.keyDown(field, { key: "Enter" })

  expect(await view.findByText(refusal)).toBeDefined()
  expect(rowOf("GOOGLE_REFRESH_TOKEN").dataset.credentialState).toBe("not entered")
  expect(view.getByLabelText("GOOGLE_REFRESH_TOKEN value")).toBeDefined()
})

test("a remote host's rows carry no enter press and say the value is entered on that host", async () => {
  const { client } = daemon({ hosts: [THERE], unreachable: [] })
  const view = render(<CredentialSettings client={client} />)

  await view.findByText("JEV_KEY")
  const there = view.getByRole("region", { name: "brian@dev-brian" })
  expect(within(rowOf("JEV_KEY")).queryAllByRole("button")).toEqual([])
  expect(within(rowOf("LINEAR_API_KEY")).queryAllByRole("button")).toEqual([])
  expect(within(there).getByText("Entered on dev-brian itself; only whether each is entered reaches here.")).toBeDefined()
})

test("a host not answering is named calmly beside the hosts that answered", async () => {
  const detail = 'The machine "brian@laptop" is unreachable.'
  const { client } = daemon({ hosts: [HERE], unreachable: [{ machineId: "brian@laptop", detail }] })
  const view = render(<CredentialSettings client={client} />)

  expect(await view.findByText("waiting")).toBeDefined()
  expect(view.queryByText(detail)).toBeNull()
  expect(view.getByText("GOOGLE_REFRESH_TOKEN")).toBeDefined()
})

test("no declared credential anywhere says so", async () => {
  const { client, entered } = daemon({ hosts: [{ machine: "local", local: true, credentials: [] }], unreachable: [] })
  const view = render(<CredentialSettings client={client} />)

  expect(await view.findByText("No station declares a credential")).toBeDefined()
  expect(view.queryByText(/Credentials are secrets declared by stations/)).toBeNull()
  expect(entered).toEqual([])
})

test("until the credentials are read the page says it is reading, the leaf arriving after its delay; the answer replaces it", async () => {
  const { client } = daemon({ hosts: [HERE], unreachable: [] })
  let answer: (listing: CredentialListing) => void = () => {}
  const held = { ...client, listCredentials: () => new Promise<CredentialListing>((resolve) => { answer = resolve }) }
  const { view, advance, advanceSettled } = renderOnClock(<CredentialSettings client={held} />)

  const reading = view.getByRole("status")
  expect(reading.textContent).toBe(READING_WORDS)
  expect(reading.getAttribute("data-wait")).toBe("hidden")
  advance(WAIT_DELAY_MS)
  expect(view.getByRole("status").getAttribute("data-wait")).toBe("waiting")
  expect(view.queryByRole("region", { name: "local" })).toBeNull()

  answer({ hosts: [HERE], unreachable: [] })
  await advanceSettled(0)
  expect(view.getByRole("region", { name: "local" })).toBeDefined()
  expect(view.queryByText(READING_WORDS)).toBeNull()
})

test("a read that fails says why in place of the reading words", async () => {
  const { client } = daemon({ hosts: [HERE], unreachable: [] })
  const refused = { ...client, listCredentials: async () => { throw new Error("The daemon could not read the credentials.") } }
  const view = render(<CredentialSettings client={refused} />)
  expect(await view.findByText("The daemon could not read the credentials.")).toBeDefined()
  expect(view.queryByText(READING_WORDS)).toBeNull()
})

const program = (id: string, label: string) => ({ id, label, state: "ready" as const, available: true, catalog: null })

const AGENT_HOST: AgentPolicyHost = {
  machine: "brian@dev-brian",
  local: false,
  ladders: {},
  handoff: "compact-on-target",
  stations: [{ stationId: "workers", title: "Workers", declared: "claude-code", programs: [program("claude-code", "Claude Code"), program("codex", "Codex")], pinnable: [] }],
  accounts: [
    { program: "claude-code", name: "home", state: "unknown", exhausted: { window: "signed_out", until: null } },
    { program: "claude-code", name: "work", state: "signed-out", exhausted: { window: "five_hour", until: "2026-09-30T14:10:00.000Z" } },
    { program: "codex", name: "personal", state: "signed-in", exhausted: { window: "usage", until: null } },
  ],
  proxied: [],
}

test("each machine's sign-in accounts stand under it beside its credentials, per program, with their state and limit", async () => {
  const { client } = daemon({ hosts: [HERE, THERE], unreachable: [] }, undefined, { hosts: [AGENT_HOST], unreachable: [] })
  const view = render(<CredentialSettings client={client} />)
  const claude = await view.findByRole("region", { name: "Claude Code accounts" })
  const there = view.getByRole("region", { name: "brian@dev-brian" })
  expect(there.contains(claude)).toBe(true)
  expect(within(there).getByText("JEV_KEY")).toBeDefined()
  expect(within(view.getByRole("region", { name: "local" })).queryByRole("region", { name: "Claude Code accounts" })).toBeNull()

  const work = claude.querySelector('[data-account-row="claude-code/work"]') as HTMLElement
  expect(work.dataset.accountState).toBe("signed-out")
  expect(within(work).getByText(/^five-hour window · frees /)).toBeDefined()
  expect(view.container.textContent).not.toContain("five_hour")
  const codex = view.getByRole("region", { name: "Codex accounts" })
  expect(within(codex.querySelector('[data-account-row="codex/personal"]') as HTMLElement).getByText("usage limit · checking until it answers")).toBeDefined()
  const home = claude.querySelector('[data-account-row="claude-code/home"]') as HTMLElement
  expect(within(home).getByRole("button", { name: "Sign in" })).toBeDefined()
  expect(home.textContent).toContain("Signed out · until you sign in")
  expect(home.textContent).not.toContain("frees")
})

test("a machine with sign-ins but no declared credential still stands", async () => {
  const { client } = daemon({ hosts: [{ machine: "brian@dev-brian", local: false, credentials: [] }], unreachable: [] }, undefined, { hosts: [AGENT_HOST], unreachable: [] })
  const view = render(<CredentialSettings client={client} />)
  expect(await view.findByRole("region", { name: "Codex accounts" })).toBeDefined()
  expect(view.queryByText("No station declares a credential")).toBeNull()
  expect(view.queryByText(/only whether each is entered reaches here/)).toBeNull()
})

test("Add account reveals the name field; the account is added on its own machine and removed again", async () => {
  const { client, calls } = daemon({ hosts: [], unreachable: [] }, undefined, { hosts: [AGENT_HOST], unreachable: [] })
  const view = render(<CredentialSettings client={client} />)
  const codex = await view.findByRole("region", { name: "Codex accounts" })
  expect(within(codex).queryByRole("textbox")).toBeNull()
  const addPress = within(codex).getByRole("button", { name: "Add account" })
  expect(addPress.querySelector("svg")).not.toBeNull()

  fireEvent.click(addPress)
  fireEvent.change(within(codex).getByRole("textbox", { name: "New Codex account name" }), { target: { value: "spare" } })
  fireEvent.click(within(codex).getByRole("button", { name: "Add" }))
  await waitFor(() => expect(calls).toContainEqual(["add", "brian@dev-brian", "codex", "spare"]))
  expect(await within(view.getByRole("region", { name: "Codex accounts" })).findByText("spare")).toBeDefined()
  expect(within(view.getByRole("region", { name: "Codex accounts" })).queryByRole("textbox")).toBeNull()

  fireEvent.click(view.getByRole("button", { name: "Remove spare" }))
  await waitFor(() => expect(calls).toContainEqual(["remove", "brian@dev-brian", "codex", "spare"]))
  await waitFor(() => expect(view.queryByText("spare")).toBeNull())
})

test("a revealed name field is put away without adding", async () => {
  const { client, calls } = daemon({ hosts: [], unreachable: [] }, undefined, { hosts: [AGENT_HOST], unreachable: [] })
  const view = render(<CredentialSettings client={client} />)
  const codex = await view.findByRole("region", { name: "Codex accounts" })
  fireEvent.click(within(codex).getByRole("button", { name: "Add account" }))
  fireEvent.click(within(codex).getByRole("button", { name: "Cancel the new Codex account" }))
  expect(within(codex).queryByRole("textbox")).toBeNull()
  expect(within(codex).getByRole("button", { name: "Add account" })).toBeDefined()
  expect(calls).toEqual([])
})

test("signing in with a pasted code goes through the masked field; a device code is shown and watched until it settles", async () => {
  const agents: AgentPolicyListing = { hosts: [{ ...AGENT_HOST, accounts: [...AGENT_HOST.accounts, { program: "codex", name: "spare", state: "signed-out" }] }], unreachable: [] }
  const { client, calls } = daemon({ hosts: [], unreachable: [] }, undefined, agents, [{ state: "pending" }, { state: "signed-in" }])
  const { view, advanceSettled } = renderOnClock(<CredentialSettings client={client} signInPollMs={10} />)
  const claude = await view.findByRole("region", { name: "Claude Code accounts" })
  const work = claude.querySelector('[data-account-row="claude-code/work"]') as HTMLElement
  fireEvent.click(within(work).getByRole("button", { name: "Sign in" }))
  const code = (await within(work).findByLabelText("Sign-in code")) as HTMLInputElement
  expect(code.type).toBe("password")
  expect(within(work).getByRole("link", { name: /Open the sign-in page/ }).getAttribute("href")).toBe("https://claude.ai/oauth/authorize?code=true")
  fireEvent.input(code, { target: { value: "pasted-code" } })
  fireEvent.keyDown(code, { key: "Enter" })
  await waitFor(() => expect(calls).toContainEqual(["complete", "brian@dev-brian", "k-code", "pasted-code"]))
  await waitFor(() => expect((view.container.querySelector('[data-account-row="claude-code/work"]') as HTMLElement).dataset.accountState).toBe("signed-in"))
  expect(view.container.textContent).not.toContain("pasted-code")

  const spare = view.container.querySelector('[data-account-row="codex/spare"]') as HTMLElement
  await act(async () => { fireEvent.click(within(spare).getByRole("button", { name: "Sign in" })) })
  expect(await within(spare).findByText("ABCD-1234")).toBeDefined()
  await advanceSettled(10)
  await advanceSettled(10)
  await waitFor(() => expect(calls.filter(([verb]) => verb === "status")).toHaveLength(2))
  await waitFor(() => expect(view.container.querySelector('[data-account-row="codex/spare"] [data-account-sign-in]')).toBeNull())
})

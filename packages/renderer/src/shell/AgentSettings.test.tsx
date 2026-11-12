
import "../../test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"

import { laddersEdited, type AgentLaunchPreview, type AgentPolicyChange, type AgentPolicyHost, type AgentPolicyListing, type AgentSignInStatus } from "../../../protocol/src/agents-wire"
import type { TendAgentsPort, TendStationDefaultsChange } from "../../../protocol/src/client"
import { WAIT_DELAY_MS } from "../../../kit/src/loader"
import { renderOnClock } from "../../../kit/test-support/render-on-clock"
import { AgentSettings, READING_WORDS } from "./AgentSettings"

afterEach(cleanup)

const catalogOf = (models: ReadonlyArray<{ value: string; label: string }>) => ({ status: "ok", models: { models } })

const SERVED = ["workers", "prs"]

const STAYING = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] } as const

const preview = (model: AgentLaunchPreview["model"], effort: AgentLaunchPreview["effort"]): AgentLaunchPreview => ({
  program: { id: "claude-code", label: "Claude Code" },
  model, effort,
})

const HERE: AgentPolicyHost = {
  machine: "brian@dev-brian",
  local: true,
  default: { program: "claude-code", model: { modelId: "claude-opus-5-5" }, effort: "medium" },
  defaultPreview: preview({ kind: "named", value: "claude-opus-5-5", name: "Opus 5.5" }, { kind: "named", name: "medium" }),
  ladders: { default: { rungs: [{ program: "codex", effort: "high" }, { program: "claude-code", account: "work" }], rules: STAYING, stations: SERVED } },
  handoff: "compact-on-target",
  stations: [{
    stationId: "workers",
    title: "Workers",
    declared: "pi",
    launchPreview: preview({ kind: "named", value: "claude-opus-5-5", name: "Opus 5.5" }, { kind: "named", name: "medium" }),
    effective: { program: "claude-code", model: { modelId: "claude-opus-5-5" }, effort: "medium" },
    programs: [
      { id: "pi", label: "Pi", state: "installed", available: true, catalog: catalogOf([{ value: "litellm/sol", label: "Sol" }]) },
      { id: "claude-code", label: "Claude Code", state: "ready", available: true, efforts: ["low", "medium", "high", "xhigh", "max"], catalog: catalogOf([{ value: "claude-opus-5-5", label: "Opus 5.5" }, { value: "claude-sonnet-5", label: "Sonnet 5" }]) },
      { id: "codex", label: "Codex", state: "ready", available: true, efforts: ["minimal", "low", "medium", "high", "xhigh"], catalog: { status: "unavailable", message: "Codex's catalog is unavailable; retry shortly.", models: { models: [] } } },
    ],
    pinnable: [],
  }, {
    stationId: "prs",
    title: "PRs",
    declared: "codex",
    override: { program: "codex", effort: "low" },
    effective: { program: "codex", effort: "low" },
    programs: [{ id: "codex", label: "Codex", state: "ready", available: true, efforts: ["minimal", "low", "medium", "high", "xhigh"], catalog: null }],
    pinnable: [],
  }],
  accounts: [
    { program: "claude-code", name: "own", state: "own" },
    { program: "claude-code", name: "work", state: "signed-out", exhausted: { window: "five_hour", until: "2026-09-30T14:10:00.000Z" } },
    { program: "codex", name: "own", state: "own" },
  ],
  proxied: [],
}

const daemon = (initial: AgentPolicyListing, options: { readonly statuses?: AgentSignInStatus[]; readonly refusal?: string } = {}) => {
  let listing = initial
  const calls: unknown[][] = []
  const statuses = [...(options.statuses ?? [])]
  const hostsWith = (change: (host: AgentPolicyHost) => AgentPolicyHost) => {
    listing = { ...listing, hosts: listing.hosts.map(change) }
  }
  const agents: TendAgentsPort = {
    policy: async () => listing,
    configure: async (change: AgentPolicyChange) => {
      calls.push(["configure", change])
      if (options.refusal !== undefined) throw new Error(options.refusal)
      hostsWith((standing) => standing.machine !== change.machine ? standing : (({ default: _default, defaultPreview, ...host }) => ({
        ...host,
        ...(change.default === undefined && defaultPreview !== undefined ? { defaultPreview } : {}),
        ...(change.default === null ? {} : { default: change.default ?? _default! }),
        ladders: laddersEdited(host.ladders, change.ladders),
      }))(standing))
      return { hosts: listing.hosts.map(({ machine, local }) => ({ machine, local })), unreachable: [] }
    },
    listAccounts: async () => ({ hosts: [], unreachable: [] }),
    addAccount: async (machine, program, name) => {
      calls.push(["add", machine, program, name])
      const row = { program, name, state: "signed-out" as const }
      hostsWith((host) => ({ ...host, accounts: [...host.accounts, row] }))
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
    beginProxiedSignIn: async (machine, server) => {
      calls.push(["proxied-begin", machine, server])
      return { key: "k-proxied", url: `https://${server}.example.test/authorize` }
    },
    completeProxiedSignIn: async (machine, key, landing) => {
      calls.push(["proxied-complete", machine, key, landing])
      hostsWith((host) => ({ ...host, proxied: host.proxied.map((row) => ({ ...row, signedIn: true })) }))
      return { ...listing.hosts[0]!.proxied[0]!, signedIn: true }
    },
    signOutProxied: async (machine, server) => {
      calls.push(["proxied-sign-out", machine, server])
      hostsWith((host) => ({ ...host, proxied: host.proxied.map((row) => ({ ...row, signedIn: false })) }))
    },
  }
  const configureStationDefaults = async (stationId: string, change: TendStationDefaultsChange) => {
    calls.push(["configureStationDefaults", stationId, change])
  }
  return { client: { agents, configureStationDefaults }, calls }
}

const configured = (calls: unknown[][]) => calls.filter(([verb]) => verb === "configure").map(([, change]) => change)

test("the policy stands once, each host's stations say what they start on, and a machine not answering is listed as waiting, never as unreachable", async () => {
  const { client } = daemon({ hosts: [HERE], unreachable: [{ machineId: "brian@laptop", detail: "The machine \"brian@laptop\" is unreachable." }] })
  const view = render(<AgentSettings client={client} />)

  const policy = await view.findByRole("region", { name: "brian@dev-brian" })
  expect(within(policy).getByRole("group", { name: "Default" }).textContent).toContain("Opus 5.5")
  expect(within(within(policy).getByRole("group", { name: "Default effort" })).getByText("medium")).toBeDefined()
  expect(within(policy).getByRole("group", { name: "Fallback 1" })).toBeDefined()
  expect(within(within(policy).getByRole("group", { name: "Fallback 2 account" })).getByText("work")).toBeDefined()
  expect(within(policy).queryByText("compact-on-target")).toBeNull()
  expect(within(policy).queryByText("Handoff")).toBeNull()
  expect(within(policy).queryByRole("button", { name: /handoff/i })).toBeNull()

  const host = view.getByRole("region", { name: "brian@dev-brian" })
  const workers = host.querySelector('[data-agent-station="workers"]') as HTMLElement
  expect(within(workers).getByText("Claude Code · Opus 5.5 · medium")).toBeDefined()
  const prs = host.querySelector('[data-agent-station="prs"]') as HTMLElement
  expect(within(prs).getByText("override")).toBeDefined()
  expect(within(prs).getByText("Codex · low")).toBeDefined()
  expect(within(prs).getByRole("button", { name: "Clear PRs's override" })).toBeDefined()
  expect(within(workers).queryByRole("button", { name: /override/ })).toBeNull()

  const away = view.getByRole("region", { name: "brian@laptop" })
  expect(within(away).getByText("waiting")).toBeDefined()
  expect(within(away).queryByText(/unreachable/)).toBeNull()
})

test("every press on the page carries a glyph", async () => {
  const { client } = daemon({ hosts: [HERE], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  await view.findByRole("region", { name: "brian@dev-brian" })
  const presses = view.getAllByRole("button")
  expect(presses.length).toBeGreaterThan(10)
  for (const press of presses) expect({ press: press.textContent, glyph: press.querySelector("svg") !== null }).toEqual({ press: press.textContent, glyph: true })
})

test("the default is chosen program, then model, then effort, and each choice is written to every machine", async () => {
  const { client, calls } = daemon({ hosts: [{ ...HERE, ladders: {} }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  const choice = await view.findByRole("group", { name: "Default" })

  fireEvent.click(within(choice).getByRole("button", { name: "Default model: Opus 5.5" }))
  fireEvent.click(within(view.getByRole("menu", { name: "Default model" })).getByRole("menuitemradio", { name: /Sonnet 5/ }))
  await waitFor(() => expect(configured(calls)).toEqual([
    { machine: "brian@dev-brian", default: { program: "claude-code", model: { modelId: "claude-sonnet-5" }, effort: "medium" } },
  ]))

  fireEvent.click(within(view.getByRole("group", { name: "Default effort" })).getByRole("button"))
  fireEvent.click(view.getByRole("menuitem", { name: "max" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", default: { program: "claude-code", model: { modelId: "claude-sonnet-5" }, effort: "max" } }))

  fireEvent.click(within(view.getByRole("group", { name: "Default" })).getByRole("button", { name: /^Provider: / }))
  fireEvent.click(view.getByRole("menuitemradio", { name: "Codex" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", default: { program: "codex" } }))

  fireEvent.click(view.getByRole("button", { name: "Clear the default" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", default: null }))
  expect(await view.findByText("Each station's own agent")).toBeDefined()
  fireEvent.click(view.getByRole("button", { name: "Set default" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", default: { program: "pi" } }))
})

test("each machine keeps its own policy: its default is chosen from what that machine runs, written to that machine alone, and the pick drops the old program's model, effort and account", async () => {
  const signedOut = { id: "codex", label: "Codex", state: "signed-out", available: false, reason: "Not signed in", catalog: null } as const
  const mac: AgentPolicyHost = {
    ...HERE,
    machine: "brian@mac",
    default: { program: "claude-code", model: { modelId: "claude-opus-5-5" }, effort: "high", account: "work" },
    ladders: {},
    stations: HERE.stations.map((station) => ({ ...station, programs: station.programs.map((program) => (program.id === "codex" ? signedOut : program)) })),
  }
  const devbox: AgentPolicyHost = { ...HERE, machine: "brian@dev-brian", local: false, default: mac.default, ladders: {} }
  const { client, calls } = daemon({ hosts: [mac, devbox], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  const onMac = within(await view.findByRole("region", { name: "brian@mac" })).getByRole("group", { name: "Default" })
  fireEvent.pointerDown(within(onMac).getByRole("button", { name: "Provider: Claude Code" }))
  fireEvent.click(within(onMac).getByRole("button", { name: "Provider: Claude Code" }))
  expect(within(view.getByRole("menu", { name: "Provider" })).getByRole("menuitemradio", { name: "Codex" }).getAttribute("aria-disabled")).toBe("true")
  fireEvent.keyDown(view.getByRole("menu", { name: "Provider" }), { key: "Escape" })
  const choice = within(view.getByRole("region", { name: "brian@dev-brian" })).getByRole("group", { name: "Default" })

  fireEvent.pointerDown(within(choice).getByRole("button", { name: "Provider: Claude Code" }))
  fireEvent.click(within(choice).getByRole("button", { name: "Provider: Claude Code" }))
  const codex = within(view.getByRole("menu", { name: "Provider" })).getByRole("menuitemradio", { name: "Codex" })
  expect(codex.getAttribute("aria-disabled")).toBeNull()
  fireEvent.pointerDown(codex)
  fireEvent.click(codex)

  await waitFor(() => expect(configured(calls)).toEqual([{ machine: "brian@dev-brian", default: { program: "codex" } }]))
  expect(await within(within(view.getByRole("region", { name: "brian@dev-brian" })).getByRole("group", { name: "Default" })).findByRole("button", { name: "Provider: Codex" })).toBeDefined()
  expect(within(view.getByRole("region", { name: "brian@dev-brian" })).getByRole("button", { name: "Default model: Model" })).toBeDefined()
  expect(within(view.getByRole("region", { name: "brian@mac" })).getByRole("group", { name: "Default" }).textContent).toContain("Claude Code")
  expect(view.queryByRole("menu", { name: "Provider" })).toBeNull()
})

test("an effort-only station override shows its inherited resolved model, not the catalog's first row", async () => {
  const host: AgentPolicyHost = {
    ...HERE,
    default: { program: "claude-code", model: { modelId: "claude-sonnet-5" }, effort: "medium" },
    defaultPreview: preview({ kind: "named", value: "claude-sonnet-5", name: "Sonnet 5" }, { kind: "named", name: "medium" }),
    stations: [{
      ...HERE.stations[0]!, override: { effort: "low" },
      effective: { program: "claude-code", model: { modelId: "claude-sonnet-5" }, effort: "low" },
      launchPreview: preview({ kind: "named", value: "claude-sonnet-5", name: "Sonnet 5" }, { kind: "named", name: "low" }),
    }],
  }
  const { client, calls } = daemon({ hosts: [host], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  const policy = await view.findByRole("region", { name: "brian@dev-brian" })
  expect(within(policy).getByRole("button", { name: "Default model: Sonnet 5" })).toBeDefined()
  const workers = view.container.querySelector('[data-agent-station="workers"]') as HTMLElement
  expect(within(workers).getByText("Claude Code · Sonnet 5 · low")).toBeDefined()
  fireEvent.click(within(workers).getByRole("button", { name: "Change Workers's agent" }))
  expect(within(workers).getByRole("button", { name: "Workers override model: Sonnet 5" })).toBeDefined()
  expect(within(workers).getByRole("group", { name: "Workers override effort" }).textContent).toContain("low")
  fireEvent.click(within(workers).getByRole("button", { name: "Clear Workers's override" }))
  await waitFor(() => expect(calls.filter(([verb]) => verb === "configureStationDefaults")).toEqual([["configureStationDefaults", "workers", { agent: null }]]))
})

test("unknown inherited model and effort remain unknown rather than taking a catalog row", async () => {
  const host: AgentPolicyHost = {
    ...HERE,
    default: { program: "claude-code" },
    defaultPreview: preview({ kind: "unknown" }, { kind: "unknown" }),
    stations: [{ ...HERE.stations[0]!, effective: { program: "claude-code" }, launchPreview: preview({ kind: "unknown" }, { kind: "unknown" }) }],
  }
  const view = render(<AgentSettings client={daemon({ hosts: [host], unreachable: [] }).client} />)
  const policy = await view.findByRole("region", { name: "brian@dev-brian" })
  expect(within(policy).getByRole("button", { name: "Default model: Model preview unavailable" })).toBeDefined()
  const workers = view.container.querySelector('[data-agent-station="workers"]') as HTMLElement
  expect(within(workers).getByText("Claude Code · model preview unavailable · effort preview unavailable")).toBeDefined()
  fireEvent.click(within(workers).getByRole("button", { name: "Change Workers's agent" }))
  expect(within(workers).getByRole("button", { name: "Workers override model: Model preview unavailable" })).toBeDefined()
  expect(view.container.textContent).not.toContain("Opus 5.5")
})

test("an old daemon without preview facts leaves its model unchosen instead of inventing its first catalog row", async () => {
  const { defaultPreview: _preview, ...legacy } = HERE
  const view = render(<AgentSettings client={daemon({ hosts: [{ ...legacy, default: { program: "claude-code" } }], unreachable: [] }).client} />)
  const policy = await view.findByRole("region", { name: "brian@dev-brian" })
  expect(within(policy).getByRole("button", { name: "Default model: Model" })).toBeDefined()
  expect(within(policy).getByRole("group", { name: "Default effort" }).textContent).toBe("Effort")
  expect(view.container.textContent).not.toContain("preview unavailable")
})

test("an explicit opaque alias stays unknown until the program proves its name", async () => {
  const host: AgentPolicyHost = {
    ...HERE,
    default: { program: "claude-code", model: { modelId: "default" } },
    defaultPreview: preview({ kind: "unknown" }, { kind: "unknown" }),
  }
  const view = render(<AgentSettings client={daemon({ hosts: [host], unreachable: [] }).client} />)
  const policy = await view.findByRole("region", { name: "brian@dev-brian" })
  expect(within(policy).getByRole("button", { name: "Default model: Model preview unavailable" })).toBeDefined()
  expect(within(policy).queryByRole("button", { name: "Default model: default" })).toBeNull()
})

test("a reported native alias names its actual model without showing the raw alias", async () => {
  const host: AgentPolicyHost = {
    ...HERE,
    default: { program: "claude-code", model: { modelId: "default" } },
    defaultPreview: preview({ kind: "named", value: "default", name: "Opus 5.5" }, { kind: "unknown" }),
  }
  const view = render(<AgentSettings client={daemon({ hosts: [host], unreachable: [] }).client} />)
  const policy = await view.findByRole("region", { name: "brian@dev-brian" })
  expect(within(policy).getByRole("button", { name: "Default model: Opus 5.5" })).toBeDefined()
  expect(within(policy).queryByRole("button", { name: "Default model: default" })).toBeNull()
})

test("a saved model reads by name, while a choice without one never guesses the catalog's first", async () => {
  const host: AgentPolicyHost = {
    ...HERE,
    default: { program: "claude-code", model: { modelId: "claude-opus-4-8" } },
    defaultPreview: preview({ kind: "named", value: "claude-opus-4-8", name: "Opus 4.8" }, { kind: "unknown" }),
    ladders: { default: { rungs: [{ program: "claude-code", model: { modelId: "claude-sonnet-5" } }, { program: "claude-code" }], rules: STAYING, stations: SERVED } },
    stations: [{ ...HERE.stations[0]!, effective: { program: "claude-code", model: { modelId: "claude-opus-4-8" } }, launchPreview: preview({ kind: "named", value: "claude-opus-4-8", name: "Opus 4.8" }, { kind: "unknown" }) }],
  }
  const { client } = daemon({ hosts: [host], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  await view.findByRole("group", { name: "Default" })

  expect(view.getByRole("button", { name: "Default model: Opus 4.8" })).toBeDefined()
  expect(view.getByRole("button", { name: "Fallback 1 model: Sonnet 5" })).toBeDefined()
  expect(view.getByRole("button", { name: "Fallback 2 model: Model" })).toBeDefined()
  const workers = view.container.querySelector('[data-agent-station="workers"]') as HTMLElement
  expect(within(workers).getByText("Claude Code · Opus 4.8 · effort preview unavailable")).toBeDefined()
  expect(view.container.textContent).not.toContain("claude-")
  expect(view.container.textContent).not.toContain("default model")
})

test("a program no machine can run stays blocked in the default's menu", async () => {
  const signedOut = { id: "codex", label: "Codex", state: "signed-out", available: false, reason: "Not signed in", catalog: null } as const
  const host: AgentPolicyHost = { ...HERE, stations: HERE.stations.map((station) => ({ ...station, programs: station.programs.map((program) => (program.id === "codex" ? signedOut : program)) })) }
  const { client, calls } = daemon({ hosts: [host], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  fireEvent.click(within(await view.findByRole("group", { name: "Default" })).getByRole("button", { name: "Provider: Claude Code" }))
  const codex = within(view.getByRole("menu", { name: "Provider" })).getByRole("menuitemradio", { name: "Codex" })
  expect(codex.getAttribute("aria-disabled")).toBe("true")
  fireEvent.click(codex)
  expect(configured(calls)).toEqual([])
})

test("a Claude Code choice naming no account reads as the first signed-in account, never this machine's sign-in, and choosing it writes no account", async () => {
  const { client, calls } = daemon({ hosts: [{ ...HERE, default: { program: "claude-code", account: "work" } }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  const account = await view.findByRole("group", { name: "Default account" })
  fireEvent.click(within(account).getByRole("button", { name: "work" }))
  expect(view.queryByRole("menuitem", { name: "This machine's sign-in" })).toBeNull()
  fireEvent.click(view.getByRole("menuitem", { name: "First signed-in account" }))
  await waitFor(() => expect(configured(calls)).toEqual([{ machine: "brian@dev-brian", default: { program: "claude-code" } }]))
  expect(await within(view.getByRole("group", { name: "Default account" })).findByRole("button", { name: "First signed-in account" })).toBeDefined()
  expect(view.queryByText("own")).toBeNull()
})

test("a Pi rung offers this machine's Pi key tags, and choosing one writes it as the rung's account", async () => {
  const accounts = [...HERE.accounts, { program: "pi", name: "own", state: "own" as const }, { program: "pi", name: "tend-base", state: "tag" as const }]
  const { client, calls } = daemon({ hosts: [{ ...HERE, ladders: { default: { rungs: [{ program: "pi", account: "own" }], rules: STAYING, stations: SERVED } }, accounts }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  const account = await view.findByRole("group", { name: "Fallback 1 account" })
  fireEvent.click(within(account).getByRole("button", { name: "This machine's sign-in" }))
  fireEvent.click(view.getByRole("menuitem", { name: "tend-base" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", ladders: { default: { rungs: [{ program: "pi", account: "tend-base" }], rules: STAYING, stations: SERVED } } }))
})

test("a program whose catalog cannot be read says why instead of offering models", async () => {
  const { defaultPreview: _preview, ...host } = HERE
  const { client } = daemon({ hosts: [{ ...host, default: { program: "codex" } }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  const choice = await view.findByRole("group", { name: "Default" })
  fireEvent.click(within(choice).getByRole("button", { name: "Default model: Model" }))
  const menu = view.getByRole("menu", { name: "Default model" })
  expect(within(menu).getByText("Codex's catalog is unavailable; retry shortly.")).toBeDefined()
  expect(within(menu).getAllByRole("menuitemradio").map((row) => row.textContent)).toEqual(["Codex's default"])
})

test("the fallback ladder is added to, reordered and cut, each time written whole", async () => {
  const { client, calls } = daemon({ hosts: [HERE], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  await view.findByRole("group", { name: "Fallback 2" })

  expect((view.getByRole("button", { name: "Move fallback 1 up" }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(view.getByRole("button", { name: "Move fallback 2 up" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", ladders: { default: { rungs: [{ program: "claude-code", account: "work" }, { program: "codex", effort: "high" }], rules: STAYING, stations: SERVED } } }))

  await waitFor(() => expect(within(view.getByRole("group", { name: "Fallback 1 account" })).getByText("work")).toBeDefined())
  fireEvent.click(view.getByRole("button", { name: "Remove fallback 2" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", ladders: { default: { rungs: [{ program: "claude-code", account: "work" }], rules: STAYING, stations: SERVED } } }))

  fireEvent.click(await view.findByRole("button", { name: "Add fallback" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", ladders: { default: { rungs: [{ program: "claude-code", account: "work" }, { program: "pi" }], rules: STAYING, stations: SERVED } } }))

  fireEvent.click(await view.findByRole("button", { name: "Remove fallback 1" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", ladders: { default: { rungs: [{ program: "pi" }], rules: STAYING, stations: SERVED } } }))

  fireEvent.click(await view.findByRole("button", { name: "Remove fallback 1" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", ladders: { default: null } }))
  expect(await view.findByText("None — a spent agent waits for its limit to reset")).toBeDefined()
})

test("the ladder serving the rest reads as serving every other station, and the editor sets and clears it", async () => {
  const prs = { rungs: [{ program: "pi", account: "tend-prs" }], rules: STAYING, stations: ["prs"] }
  const rest = { rungs: [{ program: "claude-code", account: "work" }], rules: STAYING, stations: "rest" as const }
  const { client, calls } = daemon({ hosts: [{ ...HERE, ladders: { default: rest, prs } }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  await view.findByRole("group", { name: "default fallback 1" })
  const restSwitch = view.getByRole("switch", { name: "default fallback serves every other station" })
  expect(restSwitch.getAttribute("aria-checked")).toBe("true")
  expect(view.queryByRole("switch", { name: "default fallback serves PRs" })).toBeNull()
  expect(view.getByRole("switch", { name: "prs fallback serves every other station" }).getAttribute("aria-disabled")).toBe("true")
  fireEvent.click(restSwitch)
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", ladders: { default: { ...rest, stations: [] } } }))
  const named = await view.findByRole("switch", { name: "default fallback serves every other station" })
  await waitFor(() => expect(named.getAttribute("aria-checked")).toBe("false"))
  fireEvent.click(view.getByRole("switch", { name: "prs fallback serves every other station" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", ladders: { prs: { ...prs, stations: "rest" } } }))
})

test("each ladder names the stations it serves: a station switched on moves to it in one write, and a new ladder is named before its first rung", async () => {
  const prs = { rungs: [{ program: "pi", account: "tend-prs" }], rules: STAYING, stations: ["prs"] }
  const workers = { rungs: [{ program: "claude-code", account: "work" }], rules: STAYING, stations: ["workers"] }
  const { client, calls } = daemon({ hosts: [{ ...HERE, ladders: { default: workers, prs } }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  await view.findByRole("group", { name: "prs fallback 1" })
  expect(view.getByRole("group", { name: "default fallback 1" })).toBeDefined()
  const servesPrs = view.getByRole("switch", { name: "default fallback serves PRs" })
  expect(servesPrs.getAttribute("aria-checked")).toBe("false")
  expect(view.getByRole("switch", { name: "prs fallback serves PRs" }).getAttribute("aria-checked")).toBe("true")
  fireEvent.click(servesPrs)
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", ladders: { prs: { ...prs, stations: [] }, default: { ...workers, stations: ["workers", "prs"] } } }))

  const add = view.getByRole("button", { name: "Add ladder" }) as HTMLButtonElement
  expect(add.disabled).toBe(true)
  fireEvent.change(view.getByRole("textbox", { name: "New ladder name" }), { target: { value: "us-only" } })
  fireEvent.click(add)
  expect(await view.findByRole("group", { name: "us-only fallback 1" })).toBeDefined()
  expect(configured(calls)).toHaveLength(1)
  fireEvent.click(view.getByRole("button", { name: "Discard the us-only new fallback" }))
  await waitFor(() => expect(view.queryByRole("group", { name: "us-only fallback 1" })).toBeNull())
})

test("with no fallback, Add fallback opens the first rung beside its rules, and nothing is written until every rule is chosen", async () => {
  const { client, calls } = daemon({ hosts: [{ ...HERE, ladders: {} }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  expect(await view.findByText("None — a spent agent waits for its limit to reset")).toBeDefined()
  expect(view.queryByRole("group", { name: "On a warning" })).toBeNull()

  fireEvent.click(view.getByRole("button", { name: "Add fallback" }))
  expect(view.getByRole("group", { name: "Fallback 1" })).toBeDefined()
  expect(within(view.getByRole("group", { name: "On a warning" })).getByText("Choose…")).toBeDefined()
  expect(view.queryByText("None — a spent agent waits for its limit to reset")).toBeNull()

  fireEvent.click(within(view.getByRole("group", { name: "Fallback 1" })).getByRole("button", { name: /^Provider: / }))
  fireEvent.click(view.getByRole("menuitemradio", { name: "Codex" }))
  fireEvent.click(within(view.getByRole("group", { name: "On a warning" })).getByRole("button"))
  fireEvent.click(view.getByRole("menuitem", { name: "Write a handoff, then move" }))
  fireEvent.click(within(view.getByRole("group", { name: "Compact from" })).getByRole("button"))
  fireEvent.click(view.getByRole("menuitem", { name: "from 30% full" }))
  expect(configured(calls)).toEqual([])

  fireEvent.click(within(view.getByRole("group", { name: "After the reset" })).getByRole("button"))
  fireEvent.click(view.getByRole("menuitem", { name: "Go back when the limit resets" }))
  await waitFor(() => expect(configured(calls)).toEqual([
    { machine: "brian@dev-brian", ladders: { default: { rungs: [{ program: "codex" }], rules: { onWarning: "write-handoff-and-move", compactFromPercent: 30, returnOnReset: true, probes: [] }, stations: "rest" } } },
  ]))
  expect(await view.findByRole("button", { name: "Remove fallback 1" })).toBeDefined()
})

test("a new fallback can be discarded before it is written", async () => {
  const { client, calls } = daemon({ hosts: [{ ...HERE, ladders: {} }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  fireEvent.click(await view.findByRole("button", { name: "Add fallback" }))
  fireEvent.click(view.getByRole("button", { name: "Discard the new fallback" }))
  expect(view.getByText("None — a spent agent waits for its limit to reset")).toBeDefined()
  expect(view.queryByRole("group", { name: "Fallback 1" })).toBeNull()
  expect(configured(calls)).toEqual([])
})

test("a Pi default with no saved effort offers Pi's thinking levels and saves the one chosen", async () => {
  const piEfforts = ["off", "minimal", "low", "medium", "high", "xhigh"]
  const host: AgentPolicyHost = {
    ...HERE,
    default: { program: "pi" },
    defaultPreview: { program: { id: "pi", label: "Pi" }, model: { kind: "unknown" }, effort: { kind: "unknown" } },
    ladders: {},
    stations: [{ ...HERE.stations[0]!, programs: HERE.stations[0]!.programs.map((program) => (program.id === "pi" ? { ...program, efforts: piEfforts } : program)) }],
  }
  const { client, calls } = daemon({ hosts: [host], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  fireEvent.click(within(await view.findByRole("group", { name: "Default effort" })).getByRole("button"))
  for (const effort of piEfforts) expect(view.getByRole("menuitem", { name: effort })).toBeDefined()
  fireEvent.click(view.getByRole("menuitem", { name: "medium" }))
  await waitFor(() => expect(configured(calls)).toEqual([{ machine: "brian@dev-brian", default: { program: "pi", effort: "medium" } }]))
})

test("a rung with no effort of its own reads the effort it would launch on", async () => {
  const { client } = daemon({ hosts: [{
    ...HERE,
    ladders: { default: { rungs: [{ program: "claude-code" }], rules: STAYING, stations: SERVED } },
    ladderPreviews: { default: [preview({ kind: "named", value: "claude-opus-5-5", name: "Opus 5.5" }, { kind: "named", name: "medium" })] },
  }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  expect(within(await view.findByRole("group", { name: "Fallback 1 effort" })).getByText("medium")).toBeDefined()
  expect(view.getByRole("button", { name: "Fallback 1 model: Opus 5.5" })).toBeDefined()
  expect(view.container.textContent).not.toContain("Effort preview unavailable")
})

test("changing a fallback rule keeps the probes the policy already names", async () => {
  const probes = [{ program: "pi", model: { provider: "litellm", modelId: "cheap" }, effort: "off", everyMinutes: 15 }]
  const probing = { ...HERE, ladders: { default: { ...HERE.ladders.default!, rules: { ...HERE.ladders.default!.rules, probes }, stations: SERVED } } }
  const { client, calls } = daemon({ hosts: [probing], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  fireEvent.click(within(await view.findByRole("group", { name: "Compact from" })).getByRole("button"))
  fireEvent.click(view.getByRole("menuitem", { name: "from 40% full" }))
  await waitFor(() => expect(configured(calls).at(-1)).toMatchObject({ machine: "brian@dev-brian", ladders: { default: { rules: { compactFromPercent: 40, probes }, stations: SERVED } } }))
})

test("the fallback's rules read as their chosen words, and each is written whole when changed", async () => {
  const { client, calls } = daemon({ hosts: [HERE], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  expect(within(await view.findByRole("group", { name: "On a warning" })).getByText("Stay until the limit is spent")).toBeDefined()
  expect(within(view.getByRole("group", { name: "Compact from" })).getByText("from 20% full")).toBeDefined()
  expect(within(view.getByRole("group", { name: "After the reset" })).getByText("Go back when the limit resets")).toBeDefined()
  expect(view.queryByText(/On a usage warning/)).toBeNull()

  fireEvent.click(within(view.getByRole("group", { name: "On a warning" })).getByRole("button"))
  fireEvent.click(view.getByRole("menuitem", { name: "Write a handoff, then move" }))
  const rungs = HERE.ladders.default!.rungs
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", ladders: { default: { rungs, rules: { onWarning: "write-handoff-and-move", compactFromPercent: 20, returnOnReset: true, probes: [] }, stations: SERVED } } }))
  expect(await within(view.getByRole("group", { name: "On a warning" })).findByText("Write a handoff, then move")).toBeDefined()

  fireEvent.click(within(view.getByRole("group", { name: "Compact from" })).getByRole("button"))
  fireEvent.click(view.getByRole("menuitem", { name: "from 40% full" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", ladders: { default: { rungs, rules: { onWarning: "write-handoff-and-move", compactFromPercent: 40, returnOnReset: true, probes: [] }, stations: SERVED } } }))

  fireEvent.click(within(await view.findByRole("group", { name: "After the reset" })).getByRole("button"))
  fireEvent.click(view.getByRole("menuitem", { name: "Stay on the fallback" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", ladders: { default: { rungs, rules: { onWarning: "write-handoff-and-move", compactFromPercent: 40, returnOnReset: false, probes: [] }, stations: SERVED } } }))
  expect(await within(view.getByRole("group", { name: "After the reset" })).findByText("Stay on the fallback")).toBeDefined()
})

test("the refusal fallback stands beside the ladder in the same chooser, keeps the ladder when changed, and its return rule is written whole", async () => {
  const kimi = { program: "pi", model: { provider: "litellm", modelId: "modal/us/kimi-k3" } }
  const refusing = { ...HERE, ladders: { default: { ...HERE.ladders.default!, onRefusal: kimi, stations: SERVED } } }
  const { client, calls } = daemon({ hosts: [refusing], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  const choice = await view.findByRole("group", { name: "On a refusal" })
  expect(within(view.getByRole("group", { name: "After a refusal" })).getByText("Go back on the next message")).toBeDefined()

  fireEvent.click(within(choice).getByRole("button", { name: /^Provider: / }))
  fireEvent.click(view.getByRole("menuitemradio", { name: "Codex" }))
  const { rungs, rules } = HERE.ladders.default!
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", ladders: { default: { rungs, rules, onRefusal: { program: "codex" }, stations: SERVED } } }))

  fireEvent.click(within(view.getByRole("group", { name: "After a refusal" })).getByRole("button"))
  fireEvent.click(view.getByRole("menuitem", { name: "Stay on the refusal fallback" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", ladders: { default: { rungs, rules: { ...rules, returnAfterRefusal: "stay" }, onRefusal: { program: "codex" }, stations: SERVED } } }))

  fireEvent.click(view.getByRole("button", { name: "Move fallback 2 up" }))
  await waitFor(() => expect(configured(calls).at(-1)).toMatchObject({ ladders: { default: { onRefusal: { program: "codex" }, stations: SERVED } } }))

  fireEvent.click(view.getByRole("button", { name: "Clear the refusal fallback" }))
  await waitFor(() => expect(configured(calls).at(-1)).not.toHaveProperty("ladders.default.onRefusal"))
  expect(await view.findByText("None — a refused turn stops")).toBeDefined()
  fireEvent.click(view.getByRole("button", { name: "Set refusal fallback" }))
  await waitFor(() => expect(configured(calls).at(-1)).toMatchObject({ ladders: { default: { onRefusal: { program: "pi" }, stations: SERVED } } }))
})

test("a rung's effort shows even when its program lists none", async () => {
  const { client } = daemon({ hosts: [{ ...HERE, ladders: { default: { rungs: [{ program: "pi", effort: "xhigh" }], rules: STAYING, stations: SERVED } } }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  expect(within(await view.findByRole("group", { name: "Fallback 1 effort" })).getByText("xhigh")).toBeDefined()
})

test("until the policy is read the page says it is reading, the leaf arriving after its delay; the answer replaces it", async () => {
  const { client } = daemon({ hosts: [HERE], unreachable: [] })
  let answer: (listing: AgentPolicyListing) => void = () => {}
  const held = { ...client, agents: { ...client.agents, policy: () => new Promise<AgentPolicyListing>((resolve) => { answer = resolve }) } }
  const { view, advance, advanceSettled } = renderOnClock(<AgentSettings client={held} />)

  const reading = view.getByRole("status")
  expect(reading.textContent).toBe(READING_WORDS)
  expect(reading.getAttribute("data-wait")).toBe("hidden")
  advance(WAIT_DELAY_MS)
  expect(view.getByRole("status").getAttribute("data-wait")).toBe("waiting")
  expect(view.queryByRole("region", { name: "brian@dev-brian" })).toBeNull()

  answer({ hosts: [HERE], unreachable: [] })
  await advanceSettled(0)
  expect(view.getByRole("region", { name: "brian@dev-brian" })).toBeDefined()
  expect(view.queryByText(READING_WORDS)).toBeNull()
})

test("a read that fails says why in place of the reading words", async () => {
  const { client } = daemon({ hosts: [HERE], unreachable: [] })
  const refused = { ...client, agents: { ...client.agents, policy: async () => { throw new Error("The daemon could not read the agent policy.") } } }
  const view = render(<AgentSettings client={refused} />)
  expect(await view.findByText("The daemon could not read the agent policy.")).toBeDefined()
  expect(view.queryByText(READING_WORDS)).toBeNull()
})

test("a refused write says the daemon's reason and changes nothing drawn", async () => {
  const { client } = daemon({ hosts: [HERE], unreachable: [] }, { refusal: "The machine \"brian@laptop\" refused the policy." })
  const view = render(<AgentSettings client={client} />)
  fireEvent.click(await view.findByRole("button", { name: "Clear the default" }))
  expect(await view.findByText("The machine \"brian@laptop\" refused the policy.")).toBeDefined()
  expect(view.getByRole("group", { name: "Default" })).toBeDefined()
})

test("a station's override is picked in the same editor and written as the station's agent; clearing it writes null", async () => {
  const { client, calls } = daemon({ hosts: [HERE], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  fireEvent.click(await view.findByRole("button", { name: "Change Workers's agent" }))
  const editor = view.getByRole("group", { name: "Workers override" })
  expect(within(editor).getByRole("button", { name: "Provider: Claude Code" })).toBeDefined()
  fireEvent.click(within(editor).getByRole("button", { name: "Provider: Claude Code" }))
  fireEvent.click(within(editor).getByRole("menuitemradio", { name: "Pi" }))
  await waitFor(() => expect(calls.filter(([verb]) => verb === "configureStationDefaults")).toEqual([["configureStationDefaults", "workers", { agent: { program: "pi" } }]]))

  fireEvent.click(view.getByRole("button", { name: "Clear PRs's override" }))
  await waitFor(() => expect(calls.filter(([verb]) => verb === "configureStationDefaults").at(-1)).toEqual(["configureStationDefaults", "prs", { agent: null }]))
})

test("scope and preview availability distinguish unknown, known, unsupported effort and refusal without writing", async () => {
  const host: AgentPolicyHost = {
    ...HERE,
    default: { program: "claude-code" },
    defaultPreview: preview({ kind: "unknown" }, { kind: "unknown" }),
    stations: [
      { ...HERE.stations[0]!, launchPreview: preview({ kind: "named", value: "claude-opus-5-5", name: "Opus 5.5" }, { kind: "not-offered" }) },
      { ...HERE.stations[1]!, refusal: "This station's launch cannot be resolved." },
    ],
  }
  const { client, calls } = daemon({ hosts: [host], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  const policy = await view.findByRole("region", { name: "brian@dev-brian" })
  expect(view.queryByText(/Manage agent defaults/)).toBeNull()
  expect(view.queryByText("written to each reachable host")).toBeNull()
  expect(within(policy).getByRole("button", { name: "Default model: Model preview unavailable" })).toBeDefined()
  expect(within(policy).getByRole("group", { name: "Default effort" }).textContent).toContain("Effort preview unavailable")
  expect(view.getByText("Claude Code · Opus 5.5 · no effort setting")).toBeDefined()
  expect(view.getByText("This station's launch cannot be resolved.")).toBeDefined()
  fireEvent.click(view.getByRole("button", { name: "Change Workers's agent" }))
  expect(view.queryByText(/Changes here apply to this station/)).toBeNull()
  expect(calls).toEqual([])
})

test("sign-in accounts are not on the agents page", async () => {
  const { client } = daemon({ hosts: [HERE], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  await view.findByRole("region", { name: "brian@dev-brian" })
  expect(view.queryByRole("region", { name: "Claude Code accounts" })).toBeNull()
  expect(view.queryByRole("button", { name: "Add account" })).toBeNull()
  expect(view.queryByRole("button", { name: "Sign in" })).toBeNull()
})

test("each choice's program chip names the program beside its mark", async () => {
  const { client } = daemon({ hosts: [HERE], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  const chipOf = (group: string) => within(view.getByRole("group", { name: group })).getByRole("button", { name: /^Provider: / })
  await view.findByRole("group", { name: "Default" })
  expect(chipOf("Default").textContent).toBe("Claude Code")
  expect(chipOf("Default").querySelector("[data-program-mark]")).not.toBeNull()
  expect(chipOf("Fallback 1").textContent).toBe("Codex")
  fireEvent.click(view.getByRole("button", { name: "Change PRs's agent" }))
  expect(chipOf("PRs override").textContent).toBe("Codex")
})

test("a row carries one remove control, and the model is cleared from its own picker", async () => {
  const { client, calls } = daemon({ hosts: [{ ...HERE, ladders: {} }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  const defaultRow = (await view.findByRole("group", { name: "Default" })).closest("[data-agent-default]") as HTMLElement
  expect(within(defaultRow).getAllByRole("button", { name: /^(Clear|Remove) / }).map((press) => press.getAttribute("aria-label"))).toEqual(["Clear the default"])

  fireEvent.click(within(defaultRow).getByRole("button", { name: "Default model: Opus 5.5" }))
  const menu = view.getByRole("menu", { name: "Default model" })
  expect(within(menu).getByRole("menuitemradio", { name: "Claude Code's default" }).getAttribute("aria-checked")).toBe("false")
  fireEvent.click(within(menu).getByRole("menuitemradio", { name: "Claude Code's default" }))
  await waitFor(() => expect(configured(calls)).toEqual([{ machine: "brian@dev-brian", default: { program: "claude-code", effort: "medium" } }]))

  fireEvent.click(view.getByRole("button", { name: "Change PRs's agent" }))
  const prs = view.container.querySelector('[data-agent-station="prs"]') as HTMLElement
  expect(within(prs).getAllByRole("button", { name: /^(Clear|Remove) / }).map((press) => press.getAttribute("aria-label"))).toEqual(["Clear PRs's override"])
})

test("a fallback rung being drafted shows what is chosen, never a missing preview", async () => {
  const { client } = daemon({ hosts: [{ ...HERE, ladders: {} }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  fireEvent.click(await view.findByRole("button", { name: "Add fallback" }))
  const rung = () => view.getByRole("group", { name: "Fallback 1" })
  fireEvent.click(within(rung()).getByRole("button", { name: /^Provider: / }))
  fireEvent.click(view.getByRole("menuitemradio", { name: "Claude Code" }))
  expect(within(rung()).getByRole("button", { name: "Fallback 1 model: Model" })).toBeDefined()
  expect(within(rung()).getByRole("group", { name: "Fallback 1 effort" }).textContent).toBe("Effort")
  expect(view.container.textContent).not.toContain("preview unavailable")

  fireEvent.click(within(rung()).getByRole("button", { name: "Fallback 1 model: Model" }))
  fireEvent.click(within(view.getByRole("menu", { name: "Fallback 1 model" })).getByRole("menuitemradio", { name: /Sonnet 5/ }))
  fireEvent.click(within(view.getByRole("group", { name: "Fallback 1 effort" })).getByRole("button"))
  fireEvent.click(view.getByRole("menuitem", { name: "high" }))
  expect(within(rung()).getByRole("button", { name: "Fallback 1 model: Sonnet 5" })).toBeDefined()
  expect(within(rung()).getByRole("group", { name: "Fallback 1 effort" }).textContent).toBe("high")
  expect(view.container.textContent).not.toContain("preview unavailable")
})

test("idle conversations: the Release row reads the minutes the policy names, and writes the minutes chosen, or none", async () => {
  const { client, calls } = daemon({ hosts: [{ ...HERE, release: { afterIdleMinutes: 15 } }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  const release = within(await view.findByRole("group", { name: "Release idle conversations" }))
  expect(release.getByText("after 15 minutes idle")).toBeDefined()
  fireEvent.click(release.getByRole("button"))
  fireEvent.click(view.getByRole("menuitem", { name: "after 30 minutes idle" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", release: { afterIdleMinutes: 30 } }))
  fireEvent.click(release.getByRole("button"))
  fireEvent.click(view.getByRole("menuitem", { name: "never" }))
  await waitFor(() => expect(configured(calls).at(-1)).toEqual({ machine: "brian@dev-brian", release: null }))
})

test("a capped station's override picker keeps its over-cap rows disabled, while the daemon-wide default picker lists them freely", async () => {
  const refusal = "Opus 5.5 costs $15.00 per 1M input tokens; Workers allows at most $0.50."
  const capped = { ...HERE, stations: [{ ...HERE.stations[0]!, programs: HERE.stations[0]!.programs.map(program => program.id === "claude-code"
    ? { ...program, catalog: { status: "ok", models: { models: [{ value: "claude-opus-5-5", label: "Opus 5.5", refusal }, { value: "claude-sonnet-5", label: "Sonnet 5" }] } } }
    : program) }] }
  const { client, calls } = daemon({ hosts: [capped], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  fireEvent.click(within(await view.findByRole("group", { name: "Default" })).getByRole("button", { name: "Default model: Opus 5.5" }))
  expect(within(view.getByRole("menu", { name: "Default model" })).getByRole("menuitemradio", { name: /Opus 5.5/ }).getAttribute("aria-disabled")).toBeNull()

  fireEvent.click(view.getByRole("button", { name: "Change Workers's agent" }))
  const override = view.getByRole("group", { name: "Workers override" })
  fireEvent.click(within(override).getByRole("button", { name: /^Workers override model/ }))
  expect(within(view.getByRole("menu", { name: "Workers override model" })).queryByRole("menuitemradio", { name: /Opus 5.5/ })).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Show 1 refused" }))
  const opus = within(view.getByRole("menu", { name: "Workers override model" })).getByRole("menuitemradio", { name: /Opus 5.5/ })
  expect(opus.getAttribute("aria-disabled")).toBe("true")
  expect(opus.textContent).toContain(refusal)
  fireEvent.click(opus)
  expect(calls.filter(([verb]) => verb === "configureStationDefaults")).toEqual([])
})

test("a pi choice on the chatgpt subscription offers only its openai-codex models, and the picker says so", async () => {
  const workers = HERE.stations[0]!
  const pi = { id: "pi", label: "Pi", state: "installed" as const, available: true, catalog: catalogOf([{ value: "litellm/sol", label: "Sol" }, { value: "openai-codex/gpt-6.1-sol", label: "GPT 6.1 Sol" }]) }
  const host: AgentPolicyHost = {
    ...HERE,
    default: { program: "pi", account: "chatgpt" },
    stations: [{ ...workers, programs: [pi, ...workers.programs.slice(1)] }],
    accounts: [{ program: "pi", name: "own", state: "own" }, { program: "pi", name: "chatgpt", state: "signed-in" }],
  }
  const { client, calls } = daemon({ hosts: [{ ...host, ladders: {} }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  const choice = await view.findByRole("group", { name: "Default" })
  expect(within(within(choice).getByRole("group", { name: "Default account" })).getByText("chatgpt · ChatGPT subscription")).toBeDefined()

  fireEvent.click(within(choice).getByRole("button", { name: /^Default model: / }))
  const menu = view.getByRole("menu", { name: "Default model" })
  expect(within(menu).getByText("Only ChatGPT subscription models are offered.")).toBeDefined()
  expect(within(menu).queryByRole("menuitemradio", { name: /^Sol/ })).toBeNull()
  fireEvent.click(within(menu).getByRole("menuitemradio", { name: /GPT 6.1 Sol/ }))

  await waitFor(() => expect(configured(calls)).toEqual([
    { machine: "brian@dev-brian", default: { program: "pi", account: "chatgpt", model: { provider: "openai-codex", modelId: "gpt-6.1-sol" } } },
  ]))
})

test("a proxied MCP server says whether it is signed in, and its Sign in press takes the address the sign-in landed on", async () => {
  const signedOut = { name: "honeycomb", url: "https://mcp.honeycomb.io/mcp", pinned: [], signedIn: false }
  const { client, calls } = daemon({ hosts: [{ ...HERE, proxied: [signedOut] }], unreachable: [] })
  const view = render(<AgentSettings client={client} />)
  const host = await view.findByRole("region", { name: "brian@dev-brian" })
  const row = await waitFor(() => host.querySelector('[data-proxied-server="honeycomb"]') as HTMLElement)
  expect(row.dataset.proxiedSignedIn).toBe("no")
  expect(within(row).getByText("signed out")).toBeDefined()

  fireEvent.click(within(row).getByRole("button", { name: "Sign in" }))
  const landing = (await within(row).findByLabelText("Address the sign-in page landed on")) as HTMLInputElement
  expect(landing.type).toBe("password")
  expect(within(row).getByRole("link", { name: /Open the sign-in page/ }).getAttribute("href")).toBe("https://honeycomb.example.test/authorize")
  fireEvent.input(landing, { target: { value: "http://127.0.0.1:7253/tend/proxied-mcp/signed-in?code=c-1&state=s" } })
  fireEvent.keyDown(landing, { key: "Enter" })
  await waitFor(() => expect(calls).toContainEqual(["proxied-complete", "brian@dev-brian", "k-proxied", "http://127.0.0.1:7253/tend/proxied-mcp/signed-in?code=c-1&state=s"]))
  await waitFor(() => expect((view.container.querySelector('[data-proxied-server="honeycomb"]') as HTMLElement).dataset.proxiedSignedIn).toBe("yes"))
  expect(calls).toContainEqual(["proxied-begin", "brian@dev-brian", "honeycomb"])

  fireEvent.click(within(view.container.querySelector('[data-proxied-server="honeycomb"]') as HTMLElement).getByRole("button", { name: "Sign out" }))
  await waitFor(() => expect((view.container.querySelector('[data-proxied-server="honeycomb"]') as HTMLElement).dataset.proxiedSignedIn).toBe("no"))
})

test("Settings > Agents reopened while the daemon is still discovering models shows the last known settings and models at once", async () => {
  const { client } = daemon({ hosts: [{ ...HERE, ladders: {} }], unreachable: [] })
  const first = render(<AgentSettings client={client} />)
  await first.findByRole("group", { name: "Default" })
  cleanup()

  Object.assign(client.agents, { policy: () => new Promise<AgentPolicyListing>(() => {}) })
  const reopened = render(<AgentSettings client={client} />)
  expect(reopened.queryByText(READING_WORDS)).toBeNull()
  const choice = reopened.getByRole("group", { name: "Default" })
  fireEvent.click(within(choice).getByRole("button", { name: "Default model: Opus 5.5" }))
  expect(within(reopened.getByRole("menu", { name: "Default model" })).getByRole("menuitemradio", { name: /Sonnet 5/ })).toBeDefined()
  expect(reopened.getByRole("searchbox", { name: "Search models" })).toBeDefined()
})

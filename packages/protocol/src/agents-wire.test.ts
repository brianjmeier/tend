import { expect, test } from "bun:test"

import {
  decodeAgentAccountListing,
  decodeAgentPolicyConfigured,
  decodeAgentPolicyListing,
  decodeAgentSignInStarted,
  decodeAgentSignInStatus,
} from "./agents-wire"

test("a policy listing keeps each host's policy, stations and accounts, and nothing else", () => {
  const catalog = { status: "ok", models: { models: [{ value: "litellm/sol", label: "Sol" }] } }
  const listing = decodeAgentPolicyListing({
    hosts: [{
      machine: "brian@dev-brian",
      local: false,
      default: { program: "codex", effort: "high", token: "leak" },
      ladders: { default: { rungs: [{ program: "claude-code", account: "work", token: "leak" }], rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [{ program: "pi", model: { provider: "litellm", modelId: "cheap", key: "x" }, effort: "off", everyMinutes: 15, token: "leak" }], extra: 1 }, stations: ["workers"], note: "x" } },
      handoff: "compact-on-target",
      home: "/Users/brian",
      stations: [{
        stationId: "workers",
        title: "Workers",
        declared: "pi",
        override: { model: { provider: "litellm", modelId: "sol", key: "x" } },
        effective: { program: "pi", model: { provider: "litellm", modelId: "sol" } },
        programs: [{ id: "pi", label: "pi", state: "installed", available: true, catalog, path: "/bin/pi" }],
      }],
      accounts: [
        { program: "claude-code", name: "work", state: "signed-in", home: "/x", exhausted: { window: "five_hour", until: "2026-09-30T14:10:00.000Z" } },
        { program: "pi", name: "own", state: "own", exhausted: { window: "usage", until: null } },
      ],
      proxied: [{ name: "honeycomb", url: "https://mcp.honeycomb.io/mcp", pinned: ["run_query"], signedIn: true, token: "leak" }],
    }],
    unreachable: [{ machineId: "brian@laptop", detail: "The machine \"brian@laptop\" is unreachable.", extra: 1 }],
  })

  expect(listing).toEqual({
    hosts: [{
      machine: "brian@dev-brian",
      local: false,
      default: { program: "codex", effort: "high" },
      ladders: { default: { rungs: [{ program: "claude-code", account: "work" }], rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [{ program: "pi", model: { provider: "litellm", modelId: "cheap" }, effort: "off", everyMinutes: 15 }] }, stations: ["workers"] } },
      handoff: "compact-on-target",
      stations: [{
        stationId: "workers",
        title: "Workers",
        declared: "pi",
        override: { model: { provider: "litellm", modelId: "sol" } },
        effective: { program: "pi", model: { provider: "litellm", modelId: "sol" } },
        programs: [{ id: "pi", label: "pi", state: "installed", available: true, catalog }],
        pinnable: [],
      }],
      accounts: [
        { program: "claude-code", name: "work", state: "signed-in", exhausted: { window: "five_hour", until: "2026-09-30T14:10:00.000Z" } },
        { program: "pi", name: "own", state: "own", exhausted: { window: "usage", until: null } },
      ],
      proxied: [{ name: "honeycomb", url: "https://mcp.honeycomb.io/mcp", pinned: ["run_query"], signedIn: true }],
    }],
    unreachable: [{ machineId: "brian@laptop", detail: "The machine \"brian@laptop\" is unreachable." }],
  })
})

test("a policy listing keeps the refusal fallback and its return rule", () => {
  const kimi = { program: "pi", model: { provider: "litellm", modelId: "modal/us/kimi-k3" } }
  const listing = decodeAgentPolicyListing({
    hosts: [{
      machine: "brian@dev-brian", local: true,
      ladders: { prs: { rungs: [{ program: "codex" }], rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [], returnAfterRefusal: "on-next-prompt" }, onRefusal: { ...kimi, token: "leak" }, stations: ["prs"] } },
      handoff: "compact-on-target", stations: [], accounts: [],
    }],
    unreachable: [],
  })
  expect(listing.hosts[0]!.ladders.prs).toEqual({ rungs: [{ program: "codex" }], rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [], returnAfterRefusal: "on-next-prompt" }, onRefusal: kimi, stations: ["prs"] })
})

test("a policy listing that is not the shape is refused", () => {
  const host = { machine: "local", local: true, ladders: {}, handoff: "compact-on-target", stations: [], accounts: [] }
  expect(() => decodeAgentPolicyListing({ hosts: [host] })).toThrow("The agents answer was refused.")
  expect(() => decodeAgentPolicyListing({ hosts: [{ ...host, default: { effort: "high" } }], unreachable: [] })).toThrow("The agents answer was refused.")
  expect(() => decodeAgentPolicyListing({ hosts: [{ ...host, ladders: { default: { rungs: [{ program: "pi" }], stations: [] } } }], unreachable: [] })).toThrow("The agents answer was refused.")
  expect(() => decodeAgentPolicyListing({ hosts: [{ ...host, ladders: [] }], unreachable: [] })).toThrow("The agents answer was refused.")
  expect(() => decodeAgentPolicyListing({ hosts: [{ ...host, ladders: undefined }], unreachable: [] })).toThrow("The agents answer was refused.")
  expect(() => decodeAgentPolicyListing({ hosts: [{ ...host, accounts: [{ program: "codex", name: "own", state: "asleep" }] }], unreachable: [] }))
    .toThrow("The agents answer was refused.")
})

test("a policy listing carries a resolved launch preview, refusing malformed or extra model facts", () => {
  const launchPreview = { program: { id: "codex", label: "Codex" }, model: { kind: "named", value: "gpt-5.6", name: "GPT 5.6" }, effort: { kind: "named", name: "high" } } as const
  const station = { stationId: "workers", title: "Workers", declared: "pi", effective: { program: "codex" }, launchPreview, programs: [] }
  const host = { machine: "dev-brian", local: false, default: { program: "codex" }, defaultPreview: launchPreview, ladders: {}, handoff: "compact-on-target", stations: [station], accounts: [] }
  const listing = decodeAgentPolicyListing({ hosts: [host], unreachable: [] })
  expect(listing.hosts[0]?.defaultPreview).toEqual(launchPreview)
  const laddered = decodeAgentPolicyListing({ hosts: [{ ...host, ladders: { default: { rungs: [{ program: "codex" }, { program: "pi" }], rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }, stations: ["workers"] } }, ladderPreviews: { default: [launchPreview, null] } }], unreachable: [] })
  expect(laddered.hosts[0]?.ladderPreviews).toEqual({ default: [launchPreview, null] })
  expect(() => decodeAgentPolicyListing({ hosts: [{ ...host, ladderPreviews: { default: [{ ...launchPreview, model: { kind: "secret" } }] } }], unreachable: [] })).toThrow("The agents answer was refused.")
  expect(listing.hosts[0]?.stations[0]?.launchPreview).toEqual(launchPreview)
  const bad = { ...launchPreview, model: { ...launchPreview.model, token: "secret" } }
  expect(() => decodeAgentPolicyListing({ hosts: [{ ...host, stations: [{ ...station, launchPreview: bad }] }], unreachable: [] })).toThrow("The agents answer was refused.")
})

test("an account listing and the configure answer keep only their fields", () => {
  expect(decodeAgentAccountListing({
    hosts: [{ machine: "local", local: true, accounts: [{ program: "codex", name: "own", state: "own", secret: "s" }] }],
    unreachable: [],
  })).toEqual({ hosts: [{ machine: "local", local: true, accounts: [{ program: "codex", name: "own", state: "own" }] }], unreachable: [] })
  expect(decodeAgentPolicyConfigured({ hosts: [{ machine: "local", local: true, stray: 1 }], unreachable: [] }))
    .toEqual({ hosts: [{ machine: "local", local: true }], unreachable: [] })
})

test("a spent account row keeps when Tend tries it again", () => {
  const spent = { program: "codex", name: "own", state: "own" as const, exhausted: { window: "usage", until: null }, nextTry: "2026-10-30T11:35:00.000Z" }
  expect(decodeAgentAccountListing({ hosts: [{ machine: "local", local: true, accounts: [spent] }], unreachable: [] }))
    .toEqual({ hosts: [{ machine: "local", local: true, accounts: [spent] }], unreachable: [] })
})

test("a sign-in start carries its key and address; its status is one of three", () => {
  expect(decodeAgentSignInStarted({ key: "k-1", url: "https://auth.openai.com/device", userCode: "ABCD-EFGH", child: 42 }))
    .toEqual({ key: "k-1", url: "https://auth.openai.com/device", userCode: "ABCD-EFGH" })
  expect(decodeAgentSignInStatus({ state: "pending" })).toEqual({ state: "pending" })
  expect(decodeAgentSignInStatus({ state: "checking", startOver: true, code: "abc" })).toEqual({ state: "checking", startOver: true })
  expect(() => decodeAgentSignInStatus({ state: "checking" })).toThrow("The agents answer was refused.")
  expect(decodeAgentSignInStatus({ state: "failed", detail: "The code was refused.", code: "abc" })).toEqual({ state: "failed", detail: "The code was refused." })
  expect(() => decodeAgentSignInStatus({ state: "done" })).toThrow("The agents answer was refused.")
  expect(() => decodeAgentSignInStarted({ key: "k-1" })).toThrow("The agents answer was refused.")
})

test("a station's program keeps the efforts it accepts, and a choice may name a model by its bare id", () => {
  const host = {
    machine: "local", local: true, handoff: "compact-on-target", accounts: [],
    default: { program: "claude-code", model: { modelId: "claude-opus-5-5" } },
    ladders: {},
    stations: [{ stationId: "workers", title: "Workers", declared: "codex", programs: [
      { id: "codex", label: "Codex", state: "ready", available: true, efforts: ["low", "high"], catalog: null },
    ] }],
  }
  const [decoded] = decodeAgentPolicyListing({ hosts: [host], unreachable: [] }).hosts
  expect(decoded!.default).toEqual({ program: "claude-code", model: { modelId: "claude-opus-5-5" } })
  expect(decoded!.stations[0]!.programs[0]!.efforts).toEqual(["low", "high"])
  const withEfforts = (efforts: unknown) => ({ ...host, stations: [{ ...host.stations[0]!, programs: [{ ...host.stations[0]!.programs[0]!, efforts }] }] })
  expect(() => decodeAgentPolicyListing({ hosts: [withEfforts("high")], unreachable: [] })).toThrow("The agents answer was refused.")
  expect(() => decodeAgentPolicyListing({ hosts: [withEfforts([""])], unreachable: [] })).toThrow("The agents answer was refused.")
})

test("a host still on one fallback reads as the ladder named default, serving every station it lists", () => {
  const rules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] } as const
  const host = {
    machine: "brian@dev", local: false, handoff: "compact-on-target", accounts: [],
    fallback: { rungs: [{ program: "pi", account: "tend-base" }], rules },
    stations: [{ stationId: "workers", title: "Workers", declared: "pi", programs: [] }, { stationId: "prs", title: "PRs", declared: "pi", programs: [] }],
  }
  expect(decodeAgentPolicyListing({ hosts: [host], unreachable: [] }).hosts[0]!.ladders)
    .toEqual({ default: { rungs: [{ program: "pi", account: "tend-base" }], rules, stations: ["workers", "prs"] } })
  expect(decodeAgentPolicyListing({ hosts: [{ ...host, fallback: null }], unreachable: [] }).hosts[0]!.ladders).toEqual({})
})

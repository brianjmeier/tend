import { expect, test } from "bun:test"
import { Window } from "happy-dom"

import { rememberHomeMachineLines, readHomeMachineCatalog, fetchFromMountedDestination } from "./machine-destinations"

const home = "a".repeat(26), machine = "b".repeat(26)
const homeLine = `wss://relay.example/h/${home}/pipe`
const machineLine = `wss://relay.example/i/${home}/m/${machine}/pipe`

test("a paired home page remembers its route and machine links without another code", async () => {
  const window = new Window()
  try {
    const answer = { fingerprint: "c".repeat(32), lines: [{ kind: "relay", url: homeLine }], machines: [{ machineId: "brian@devbox", routeId: machine, fingerprint: "d".repeat(32), line: machineLine }] }
    expect(await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(answer) })).toBe(true)
    expect(JSON.parse(window.localStorage.getItem("tend.home-line")!)).toEqual({ kind: "sealed", lines: [homeLine], fingerprint: answer.fingerprint })
    expect(JSON.parse(window.localStorage.getItem("tend.machine-lines")!)).toEqual([{ kind: "sealed", lines: [machineLine], fingerprint: "d".repeat(32) }])
  } finally { await window.happyDOM.close() }
})

test("a machine's own line answer or a foreign installation cannot rewrite the home catalog", async () => {
  const window = new Window()
  try {
    const base = { fingerprint: "c".repeat(32), lines: [{ kind: "relay", url: homeLine }] }
    expect(await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(base) })).toBe(false)
    expect(window.localStorage.getItem("tend.home-line")).toBeNull()
    const foreign = { ...base, machines: [{ machineId: "elsewhere", routeId: machine, fingerprint: "d".repeat(32), line: `wss://relay.example/i/${"e".repeat(26)}/m/${machine}/pipe` }] }
    expect(await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(foreign) })).toBe(false)
    expect(window.localStorage.getItem("tend.machine-lines")).toBeNull()
  } finally { await window.happyDOM.close() }
})

test("the cached catalog preserves canonical owners and admits only the remembered pinned home", async () => {
  const window = new Window()
  try {
    const answer = { fingerprint: "c".repeat(32), lines: [{ kind: "relay", url: homeLine }], machines: [{ machineId: "brian@devbox", routeId: machine, fingerprint: "d".repeat(32), line: machineLine }] }
    expect(await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(answer), expectedFingerprint: "e".repeat(32) })).toBe(false)
    expect(readHomeMachineCatalog(window.localStorage)).toBeNull()
    expect(await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(answer), expectedFingerprint: answer.fingerprint })).toBe(true)
    expect(readHomeMachineCatalog(window.localStorage)?.machines[0]?.machineId).toBe("brian@devbox")
    expect(await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json({ ...answer, machines: [...answer.machines, { ...answer.machines[0], routeId: "f".repeat(26), line: `wss://relay.example/i/${home}/m/${"f".repeat(26)}/pipe` }] }) })).toBe(false)
    expect(readHomeMachineCatalog(window.localStorage)?.machines).toHaveLength(1)
  } finally { await window.happyDOM.close() }
})

test("mounted fetches address the pinned native base directly and refuse other paths and origins", async () => {
  const calls: string[] = []
  const base = `http://127.0.0.1:4200/_tend/peers/${"a".repeat(64)}/`
  const fetch = fetchFromMountedDestination(async path => { calls.push(path); return Response.json({}) }, base, "http://127.0.0.1:4200")
  await fetch("/v1/rpc/sessions.prompt", { method: "POST", body: "{}" })
  expect(calls).toEqual([`${base}v1/rpc/sessions.prompt`])
  await expect(fetch("https://elsewhere.example/v1/session")).rejects.toThrow("origin")
  await expect(fetch("/outside")).rejects.toThrow("route")
  expect(() => fetchFromMountedDestination(async () => Response.json({}), base, "http://127.0.0.1:4300")).toThrow("origin")
})

test("an aborted home catalog reply cannot overwrite a newer admission or sync retired peers", async () => {
  const window = new Window()
  try {
    const answer = { fingerprint: "c".repeat(32), lines: [{ kind: "relay", url: homeLine }], machines: [] }
    await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(answer) })
    const abort = new AbortController()
    let release!: (response: Response) => void
    let synced = false
    const pending = rememberHomeMachineLines({ storage: window.localStorage, signal: abort.signal,
      fetch: async () => new Promise<Response>(resolve => { release = resolve }), syncNative: async () => { synced = true } })
    abort.abort()
    release(Response.json({ ...answer, machines: [{ machineId: "retired", routeId: machine, fingerprint: "d".repeat(32), line: machineLine }] }))
    expect(await pending).toBe(false)
    expect(readHomeMachineCatalog(window.localStorage)?.machines).toEqual([])
    expect(synced).toBe(false)
  } finally { await window.happyDOM.close() }
})

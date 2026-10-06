import { expect, test } from "bun:test"
import { Window } from "happy-dom"

import { rememberHomeMachineLines, readHomeMachineCatalog, fetchFromMountedDestination, decodeMountedMachineCatalog } from "./machine-destinations"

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

test("native API ports carry only credentialed API fetches while the key stays on the trusted app origin", async () => {
  const calls: string[] = []
  const options: RequestInit[] = []
  const base = `http://127.0.0.1:4201/_tend/peers/${"a".repeat(64)}/`
  const fetch = fetchFromMountedDestination(async (path, init) => { calls.push(path); options.push(init!); return Response.json({}) }, base, "http://127.0.0.1:4200")
  await fetch("/v1/rpc/sessions.prompt", { method: "POST", body: "{}" })
  expect(calls).toEqual([`${base}v1/rpc/sessions.prompt`])
  expect(options[0]).toMatchObject({ credentials: "include", mode: "cors", redirect: "error", method: "POST", body: "{}" })
  await expect(fetch("https://elsewhere.example/v1/session")).rejects.toThrow("origin")
  await expect(fetch("/outside")).rejects.toThrow("route")
  await expect(fetch("/assets/app.js")).rejects.toThrow("route")
  await expect(fetch("/v1/rpc/%61ctions")).rejects.toThrow("route")
  expect(() => fetchFromMountedDestination(async () => Response.json({}), base, "https://foreign.example")).toThrow("origin")
})

test.each(["https://127.0.0.1:4201", "http://localhost:4201", "http://127.0.0.2:4201", "http://evil.example:4201", "http://user@127.0.0.1:4201", "http://127.0.0.1:4200", "http://127.0.0.1:80", "http://127.0.0.1:0", "http://2130706433:4201"])("a non-native or shared API origin is refused: %s", origin => {
  expect(() => fetchFromMountedDestination(async () => Response.json({}), `${origin}/_tend/peers/${"a".repeat(64)}/`, "http://127.0.0.1:4200")).toThrow("origin")
})

test("only bounded native IPC catalogs with independent API origins become transports", () => {
  const native = { home: { lines: [homeLine], fingerprint: "c".repeat(32), baseUrl: `http://127.0.0.1:4201/_tend/peers/${"a".repeat(64)}/` }, machines: [{ lines: [machineLine], fingerprint: "d".repeat(32), baseUrl: `http://127.0.0.1:4202/_tend/peers/${"b".repeat(64)}/` }] }
  expect(decodeMountedMachineCatalog(null, "http://127.0.0.1:4200")).toBeNull()
  expect(decodeMountedMachineCatalog(native, "http://127.0.0.1:4200")?.machines[0]?.kind).toBe("sealed")
  expect(() => decodeMountedMachineCatalog(native, "null")).toThrow("origin")
  expect(() => decodeMountedMachineCatalog({ ...native, machines: [{ ...native.machines[0], baseUrl: native.home.baseUrl }] }, "http://127.0.0.1:4200")).toThrow("origin")
  expect(() => decodeMountedMachineCatalog({ ...native, machines: [null] }, "http://127.0.0.1:4200")).toThrow("catalog")
  expect(() => decodeMountedMachineCatalog({ ...native, machines: Array.from({ length: 33 }, () => native.machines[0]) }, "http://127.0.0.1:4200")).toThrow("catalog")
  expect(() => decodeMountedMachineCatalog({ ...native, home: { ...native.home, baseUrl: native.home.baseUrl + "?elsewhere=1" } }, "http://127.0.0.1:4200")).toThrow("origin")
  expect(() => decodeMountedMachineCatalog({ ...native, machines: [{ ...native.machines[0], lines: [`wss://relay.example/i/${"e".repeat(26)}/m/${machine}/pipe`] }] }, "http://127.0.0.1:4200")).toThrow("catalog")
})

test("native home metadata preserves bounded pinned LAN and relay alternatives, including LAN-only homes", () => {
  const root = "http://127.0.0.1:4200"
  const nativeHome = { lines: ["ws://192.168.0.217:7420/pipe", homeLine], fingerprint: "c".repeat(32), baseUrl: `http://127.0.0.1:4201/_tend/peers/${"a".repeat(64)}/` }
  const peer = { lines: [machineLine], fingerprint: "d".repeat(32), baseUrl: `http://127.0.0.1:4202/_tend/peers/${"b".repeat(64)}/` }
  expect(decodeMountedMachineCatalog({ home: nativeHome, machines: [peer] }, root)?.home.lines).toEqual(nativeHome.lines)
  expect(decodeMountedMachineCatalog({ home: { ...nativeHome, lines: ["ws://192.168.0.217:7420/pipe"] }, machines: [] }, root)?.home.lines).toEqual(["ws://192.168.0.217:7420/pipe"])
  expect(() => decodeMountedMachineCatalog({ home: { ...nativeHome, lines: ["ws://192.168.0.217:7420/pipe"] }, machines: [peer] }, root)).toThrow("catalog")
  expect(() => decodeMountedMachineCatalog({ home: { ...nativeHome, lines: [...nativeHome.lines, machineLine] }, machines: [] }, root)).toThrow("catalog")
  expect(() => decodeMountedMachineCatalog({ home: { ...nativeHome, lines: [homeLine, `wss://relay.example/h/${"e".repeat(26)}/pipe`] }, machines: [] }, root)).toThrow("catalog")
  expect(() => decodeMountedMachineCatalog({ home: { ...nativeHome, lines: Array.from({ length: 17 }, () => homeLine) }, machines: [] }, root)).toThrow("catalog")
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

test("new HOME ids mount and cache only their exact installation, without widening machine IDs", async () => {
  const id = "h2-" + "a".repeat(52), other = "h2-" + "b".repeat(51) + "q", route = "c".repeat(26)
  const homeLine = `wss://relay.example/h/${id}/pipe`, peerLine = `wss://relay.example/i/${id}/m/${route}/pipe`
  const native = { home: { lines: [homeLine], fingerprint: "a".repeat(32), baseUrl: `http://127.0.0.1:4201/_tend/peers/${"a".repeat(64)}/` }, machines: [{ lines: [peerLine], fingerprint: "b".repeat(32), baseUrl: `http://127.0.0.1:4202/_tend/peers/${"b".repeat(64)}/` }] }
  expect(decodeMountedMachineCatalog(native, "http://127.0.0.1:4200")?.machines).toHaveLength(1)
  expect(() => decodeMountedMachineCatalog({ ...native, machines: [{ ...native.machines[0], lines: [`wss://relay.example/i/${other}/m/${route}/pipe`] }] }, "http://127.0.0.1:4200")).toThrow()
  expect(() => decodeMountedMachineCatalog({ ...native, machines: [{ ...native.machines[0], lines: [`wss://relay.example/i/${id}/m/${id}/pipe`] }] }, "http://127.0.0.1:4200")).toThrow()
  const window = new Window()
  try {
    expect(await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json({ fingerprint: native.home.fingerprint, lines: [{ kind: "relay", url: homeLine }], machines: [{ machineId: "owned-peer", routeId: route, fingerprint: "b".repeat(32), line: peerLine }] }) })).toBe(true)
    expect(readHomeMachineCatalog(window.localStorage)?.machines[0]?.line).toBe(peerLine)
  } finally { await window.happyDOM.close() }
})

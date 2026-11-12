
import "../../../../packages/renderer/test-support/test-dom"
import { setScreenWidth } from "../../../../packages/renderer/test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "../../../../packages/renderer/test-support/render"

import { reloadBoardPreferences } from "../../../../packages/renderer/src/boards/board-preferences"
import { DEVICE_UNPAIRED_CODE, OUTDATED_SENTENCE, REOPEN_LADDER_MS, SESSION_PROOF_OUTDATED_CODE } from "../../../../packages/renderer/src/client/page-client"
import {
  createDeviceCredentialPort,
  createMemoryKeyVault,
  createStorageDeviceStore,
  type DeviceStore,
  type StoredDevice,
} from "../../../../packages/renderer/src/shell/device-credential"
import type { FetchLike } from "../../../../packages/renderer/src/shell/pairing"
import { manualTimers } from "../../../../packages/renderer/src/shell/manual-timers.test-support"
import { installPairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { PairedRoot, pagePorts, createPairedInstallationClient } from "./PairedRoot"
import { rememberHomeMachineLines, type MountedMachineCatalog } from "./machine-destinations"
import { nativePairingScanner } from "./native-pairing"
import { sessionProofMessage } from "../../../../packages/protocol/src/phone-gateway-wire"

test("only the native machine shell marker selects isolated view loading", () => {
  expect(pagePorts(window).isolatedViews).toBeNull()
  const meta = document.createElement("meta")
  meta.name = "tend-isolated-machine-views"
  meta.content = "required"
  document.head.append(meta)
  try {
    const isolated = pagePorts(window).isolatedViews
    expect(isolated?.frameUrl).toBe("/isolated-view.html")
    expect(typeof isolated?.postFrame).toBe("function")
  }
  finally { meta.remove() }
})

afterEach(() => {
  cleanup()
  installPairingScanner()
  Reflect.deleteProperty(globalThis, "__TAURI__")
  Reflect.deleteProperty(window, "__TAURI__")
  window.localStorage.clear()
  window.sessionStorage.clear()
  reloadBoardPreferences()
  setScreenWidth(1440)
})

const memoryStore = (): DeviceStore & { readonly held: () => StoredDevice | null } => {
  let held: StoredDevice | null = null
  return { held: () => held, read: () => held, write: (device) => { held = device } }
}

const envelope = (sequence: number) => ({ protocolVersion: 1, daemonInstanceId: "d-1", streamId: "s-1", sequence })
const snapshotOf = (stations: readonly { id: string; title: string }[], revision: number) => ({
  revision,
  homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
  stations: stations.map((station) => ({ id: station.id, title: station.title, childRoles: [], updatedRevision: revision, draw: null, view: null, sessions: [], frame: null })),
  machinePins: [],
})

const liveStream = () => {
  const encoder = new TextEncoder()
  let controller!: ReadableStreamDefaultController<Uint8Array>
  let sequence = 0
  const stream = new ReadableStream<Uint8Array>({ start: (c) => { controller = c } })
  const line = (payload: object) => controller.enqueue(encoder.encode(`${JSON.stringify({ ...envelope(sequence++), ...payload })}\n`))
  line({ type: "hello", buildId: TEND_BUILD_ID })
  line({ type: "status", status: "ready" })
  return {
    stream,
    snapshot: (stations: readonly { id: string; title: string }[], revision: number) => line({ type: "snapshot", snapshot: snapshotOf(stations, revision) }),
    end: () => controller.close(),
  }
}

const networkArm = () => {
  const calls: string[] = []
  let revoked = false
  let opened: ReturnType<typeof liveStream> | null = null
  const fetch: FetchLike = async (path, init) => {
    calls.push(`${init?.method ?? "GET"} ${path}`)
    if (path === "/v1/pair") return Response.json({ deviceId: "phone-1" })
    if (path === "/v1/session/nonce") return Response.json({ nonce: "fresh-home-nonce" }, { headers: { "tend-line-audience": `home.${"a".repeat(32)}` } })
    if (revoked) {
      return new Response(JSON.stringify({ error: { code: DEVICE_UNPAIRED_CODE, message: "This device is not paired with Tend." } }), { status: 401, headers: { "content-type": "application/json" } })
    }
    if (path === "/v1/session") return Response.json({ deviceId: "phone-1", expiresAt: new Date(3_600_000).toISOString() })
    if (path === "/v1/session/heartbeat") return new Response(null, { status: 204 })
    if (path === "/v1/rpc/sessions.archived") return Response.json({ sessions: [] })
    if (path === "/v1/board/stream") {
      opened = liveStream()
      return new Response(opened.stream)
    }
    return new Response("{}", { status: 200 })
  }
  return {
    fetch,
    calls,
    stream: () => {
      if (opened === null) throw new Error("no stream is open")
      return opened
    },
    revoke: () => { revoked = true },
  }
}

const home = (view: ReturnType<typeof render>) => view.container.querySelector("[data-phone-home]")

const nativeBrowser = (): Window => {
  const browser = new EventTarget()
  Object.defineProperty(browser, "location", { value: new URL("http://127.0.0.1:4200/") })
  return browser as unknown as Window
}

test("cold home recovery and peer refusal keep the same key; only a fresh home unknown-device verdict offers QR pairing", async () => {
  setScreenWidth(390)
  installPairingScanner(async () => {})
  const clock = manualTimers({ startsAt: 0 }), store = memoryStore(), vault = createMemoryKeyVault()
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault, store, now: clock.now })
  const enrolment = await credential.enrol(), fingerprint = "z".repeat(32), installation = "a".repeat(26), route = "b".repeat(26)
  const device = await enrolment.remember("retained-phone", { fingerprint })
  const pair = await vault.load(device.deviceId)
  const publicKey = await crypto.subtle.importKey("jwk", enrolment.publicKey!, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"])
  const homeLine = `wss://relay.example/r/${installation}/pipe`, peerLine = `wss://relay.example/r/${route}/pipe`
  const answer = { fingerprint, lines: [{ kind: "relay", url: homeLine }], machines: [{ machineId: "owner@peer", routeId: route, fingerprint: "c".repeat(32), line: peerLine }] }
  await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(answer) })
  const browser = nativeBrowser(), arm = networkArm(), peer = networkArm()
  const homeBase = `http://127.0.0.1:4201/_tend/peers/${"a".repeat(64)}/`, peerBase = `http://127.0.0.1:4202/_tend/peers/${"b".repeat(64)}/`
  let homeOffline = true, homeRevoked = false, peerRevoked = false
  const cookies = { home: false, peer: false }, nonces = { home: "", peer: "" }, proofs = { home: 0, peer: 0 }
  let nonceId = 0
  const fetch: FetchLike = async (path, init) => {
    const isHome = path.startsWith(homeBase), base = isHome ? homeBase : peerBase
    if (!path.startsWith(base)) throw new Error("request escaped native owner")
    const owner = isHome ? "home" : "peer", wire = `/${path.slice(base.length)}`
    if (isHome && homeOffline) return new Response("home offline", { status: 503 })
    const audience = { route: isHome ? "home" : route, fingerprint: isHome ? fingerprint : answer.machines[0]!.fingerprint }
    if (wire === "/v1/session/nonce") {
      nonces[owner] = (++nonceId).toString(16).padStart(32, "0")
      return Response.json({ nonce: nonces[owner] }, { headers: { "tend-line-audience": `${audience.route}.${audience.fingerprint}` } })
    }
    if (wire === "/v1/session") {
      proofs[owner] += 1
      if (isHome ? homeRevoked : peerRevoked) return Response.json({ error: { code: DEVICE_UNPAIRED_CODE } }, { status: 401 })
      const body = JSON.parse(init!.body as string), proof = body.proof
      expect(body.deviceId).toBe(device.deviceId)
      expect(proof.nonce).toBe(nonces[owner])
      expect(proof.route).toBe(audience.route)
      expect(proof.fingerprint).toBe(audience.fingerprint)
      expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, publicKey,
        new Uint8Array(Buffer.from(proof.signature, "base64url")),
        new TextEncoder().encode(sessionProofMessage(proof.nonce, body.deviceId, proof.ts, audience)))).toBe(true)
      cookies[owner] = true
      return Response.json({ deviceId: device.deviceId, expiresAt: new Date(clock.now() + 3_600_000).toISOString() })
    }
    if (!cookies[owner]) return Response.json({ error: { code: DEVICE_UNPAIRED_CODE } }, { status: 401 })
    if (wire === "/v1/lines") { expect(isHome).toBe(true); return Response.json(answer) }
    return (isHome ? arm : peer).fetch(wire, init)
  }
  const view = render(<PairedRoot isolatedViews={{ frameUrl: "/isolated-view.html", postFrame: () => {} }} page={document} browser={browser}
    credential={credential} fetch={fetch} storage={window.localStorage} timers={clock.timers} now={clock.now} leaseId={() => "lease"}
    hash="" replaceHash={() => {}} userAgent="iPhone" forgetNativeTrust={async () => {}} mountNativeDestinations={async () => ({
      home: { kind: "sealed", fingerprint, lines: [homeLine], baseUrl: homeBase, audience: "home" },
      machines: [{ kind: "sealed", fingerprint: answer.machines[0]!.fingerprint, lines: [peerLine], baseUrl: peerBase, audience: route }],
    })} />)
  try {
    await waitFor(() => expect(peer.calls).toContain("GET /v1/board/stream"))
    await act(async () => { peer.stream().snapshot([{ id: "workers", title: "Workers" }], 1) })
    await waitFor(() => expect(view.getByRole("button", { name: "Workers" })).toBeDefined())
    homeOffline = false
    await act(async () => { await clock.next() })
    await waitFor(() => expect(proofs.home).toBe(1))
    expect(store.held()).toEqual(device)
    expect(await vault.load(device.deviceId)).toBe(pair)
    await act(async () => { await clock.next() })
    await waitFor(() => expect(arm.calls).toContain("GET /v1/board/stream"))
    await act(async () => { arm.stream().snapshot([{ id: "tunnels", title: "Tunnels" }], 1) })
    await waitFor(() => expect(view.getByRole("button", { name: "Tunnels" })).toBeDefined())
    peerRevoked = true; cookies.peer = false
    await act(async () => { peer.stream().end() })
    await act(async () => { await clock.next() })
    await waitFor(() => expect(proofs.peer).toBe(2))
    expect(store.held()).toEqual(device)
    expect(await vault.load(device.deviceId)).toBe(pair)
    homeRevoked = true; cookies.home = false
    await act(async () => { arm.stream().end() })
    await act(async () => { await clock.next() })
    await waitFor(() => expect(store.held()).toBeNull())
    await waitFor(() => expect(view.getByRole("button", { name: /scan/i })).toBeDefined())
    expect(await vault.load(device.deviceId)).toBeNull()
    expect(proofs.home).toBe(2)
  } finally { view.unmount() }
})

test("a phone pairs into an empty world and stays paired: 'No stations yet', New station… to Settings › Stations and back, the last station leaving, and only revocation clears the credential", async () => {
  setScreenWidth(390)
  installPairingScanner()
  const arm = networkArm()
  const clock = manualTimers({ startsAt: 0 })
  const store = memoryStore()
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault: createMemoryKeyVault(), store, now: clock.now })
  const view = render(
    <PairedRoot isolatedViews={null} page={document} browser={window} timers={clock.timers} now={clock.now} leaseId={() => "lease"} credential={credential} fetch={arm.fetch} hash="#pair=7KQ4-M2XD" replaceHash={() => {}}
      takePairingInvitation={async () => ({ code: "7KQ4-M2XD", fingerprint: "a".repeat(32) })}
      userAgent="iPhone" reload={() => {}} skewStore={window.sessionStorage} forgetNativeTrust={async () => {}} />,
  )

  /* Nothing remembered: only the matching native QR intent starts pairing. */
  await waitFor(() => expect(store.held()?.deviceId).toBe("phone-1"))

  await waitFor(() => expect(arm.calls).toContain("GET /v1/board/stream"))
  await act(async () => {
    arm.stream().snapshot([], 1)
  })
  await waitFor(() => expect(home(view)).not.toBeNull())
  expect(within(home(view) as HTMLElement).getByText("No stations yet")).toBeDefined()
  expect(store.held()?.deviceId).toBe("phone-1")
  expect(arm.calls).toEqual(expect.arrayContaining(["POST /v1/pair", "POST /v1/session", "GET /v1/board/stream"]))
  await act(async () => clock.next())
  expect(arm.calls).toContain("POST /v1/session/heartbeat")

  fireEvent.click(within(home(view) as HTMLElement).getByRole("button", { name: "New station…" }))
  await waitFor(() => expect(view.container.querySelector("[data-settings-section='stations']")).not.toBeNull())
  expect((view.getByRole("button", { name: "New station…" }) as HTMLButtonElement).disabled).toBe(true)
  const offer = view.container.querySelector("[data-new-station]") as HTMLElement
  expect(offer.dataset.newStation).toBe("absent")
  fireEvent.click(within(view.container.querySelector("[data-page-header]") as HTMLElement).getByRole("button", { name: "Back" }))
  await waitFor(() => expect(home(view)).not.toBeNull())

  await act(async () => {
    arm.stream().snapshot([{ id: "workers", title: "Workers" }], 2)
  })
  await waitFor(() => expect(within(home(view) as HTMLElement).queryByText("Workers")).not.toBeNull())
  await act(async () => {
    arm.stream().snapshot([], 3)
  })
  await waitFor(() => expect(within(home(view) as HTMLElement).queryByText("No stations yet")).not.toBeNull())
  expect(store.held()?.deviceId).toBe("phone-1")
  expect(view.queryByRole("textbox", { name: "Pairing code" })).toBeNull()

  arm.revoke()
  await act(async () => {
    arm.stream().end()
  })
  await waitFor(() => expect(clock.pending()).toContain(REOPEN_LADDER_MS[0]))
  await act(async () => {
    await clock.next()
  })
  await waitFor(() => expect(view.container.querySelector("[data-pairing]")).not.toBeNull())
  expect(view.queryByRole("textbox", { name: "Pairing code" })).toBeNull()
  expect(store.held()).toBeNull()
  expect(view.getByText("This device is no longer paired.")).toBeDefined()
  expect(home(view)).toBeNull()
})

test("revocation in the native phone returns to QR-only pairing and hands a fresh scan to the launcher", async () => {
  setScreenWidth(390)
  const nativeCalls: unknown[] = []
  Reflect.set(globalThis, "__TAURI__", { core: { invoke: async (...args: unknown[]) => { nativeCalls.push(args) } } })
  installPairingScanner(nativePairingScanner())
  const arm = networkArm()
  const clock = manualTimers({ startsAt: 0 })
  const store = memoryStore()
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault: createMemoryKeyVault(), store, now: () => 0 })
  const view = render(
    <PairedRoot isolatedViews={null} page={document} browser={window} credential={credential} fetch={arm.fetch} hash="#pair=7KQ4-M2XD" takePairingInvitation={async () => ({ code: "7KQ4-M2XD", fingerprint: "a".repeat(32) })} replaceHash={() => {}} userAgent="Android" reload={() => {}} skewStore={window.sessionStorage} timers={clock.timers} now={clock.now} leaseId={() => "lease"} forgetNativeTrust={async () => {}} />,
  )
  await waitFor(() => expect(arm.calls).toContain("GET /v1/board/stream"))
  await act(async () => { arm.stream().snapshot([], 1) })
  await waitFor(() => expect(home(view)).not.toBeNull())
  expect(store.held()?.deviceId).toBe("phone-1")

  arm.revoke()
  await act(async () => { arm.stream().end() })
  await waitFor(() => expect(clock.pending()).toContain(REOPEN_LADDER_MS[0]))
  await act(async () => { await clock.next() })
  await waitFor(() => expect(view.getByText("This device is no longer paired.")).toBeDefined())
  await waitFor(() => expect(store.held()).toBeNull())
  expect(home(view)).toBeNull()
  expect(view.queryByRole("textbox")).toBeNull()
  expect(view.queryByText("Enter the code or scan the QR code.")).toBeNull()
  expect(view.getByText("Scan the pairing QR shown by Tend on your computer.")).toBeDefined()
  fireEvent.click(view.getByRole("button", { name: "Scan" }))
  await waitFor(() => expect(nativeCalls).toEqual([["plugin:pairing|open_scanner", {
    initialCode: "",
    appearance: document.documentElement.dataset.appearance === "dark" ? "dark" : "light",
  }]]))
  expect(arm.calls.filter(call => call === "POST /v1/pair")).toHaveLength(1)
})

test("a phone whose Tend app is older than the daemon's proof is told to update it, keeps its pairing, and is never sent to pair again", async () => {
  setScreenWidth(390)
  installPairingScanner()
  const calls: string[] = []
  const fetch: FetchLike = async (path, init) => {
    calls.push(`${init?.method ?? "GET"} ${path}`)
    if (path === "/v1/session/nonce") {
      return Response.json({ nonce: "n-1" }, { headers: { "tend-line-audience": `home.${"a".repeat(32)}` } })
    }
    if (path === "/v1/session") {
      return new Response(JSON.stringify({ error: { code: SESSION_PROOF_OUTDATED_CODE, message: "Update Tend." } }), { status: 426, headers: { "content-type": "application/json" } })
    }
    return new Response(JSON.stringify({ error: { code: DEVICE_UNPAIRED_CODE, message: "This device is not paired with Tend." } }), { status: 401, headers: { "content-type": "application/json" } })
  }
  const clock = manualTimers({ startsAt: 0 })
  const store = memoryStore()
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault: createMemoryKeyVault(), store, now: clock.now })
  const device = await (await credential.enrol()).remember("phone-1", { fingerprint: "a".repeat(32) })
  const view = render(
    <PairedRoot isolatedViews={null} page={document} browser={window} credential={credential} fetch={fetch} hash="" replaceHash={() => {}} userAgent="iPhone" reload={() => {}} skewStore={window.sessionStorage} timers={clock.timers} now={clock.now} leaseId={() => "lease"} forgetNativeTrust={async () => {}} />,
  )
  await waitFor(() => expect(view.getByText(OUTDATED_SENTENCE)).toBeDefined())
  expect(view.container.querySelector("[data-app-outdated]")).not.toBeNull()
  expect(view.queryByRole("textbox", { name: "Pairing code" })).toBeNull()
  expect(view.queryByText(/pair/i)).toBeNull()
  expect(store.held()).toEqual(device)
  expect(calls).toEqual(["GET /v1/session/nonce", "POST /v1/session"])
})

test("a ready paired home refreshes its machine destinations once per connection", async () => {
  const arm = networkArm()
  const store = memoryStore()
  const clock = manualTimers({ startsAt: 0 })
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault: createMemoryKeyVault(), store, now: clock.now })
  await (await credential.enrol()).remember("phone-1", { fingerprint: "c".repeat(32) })
  const installation = "a".repeat(26), route = "b".repeat(26)
  let lineCalls = 0
  const fetch: FetchLike = async (path, init) => {
    if (path === "/v1/lines") {
      lineCalls += 1
      return Response.json({ fingerprint: "c".repeat(32), lines: [{ kind: "relay", url: `wss://relay.example/r/${installation}/pipe` }], machines: [{ machineId: "brian@devbox", routeId: route, fingerprint: "d".repeat(32), line: `wss://relay.example/r/${route}/pipe` }] })
    }
    return arm.fetch(path, init)
  }
  render(<PairedRoot isolatedViews={null} page={document} browser={window} timers={clock.timers} now={clock.now} leaseId={() => "lease"} credential={credential} fetch={fetch} storage={window.localStorage} hash="" replaceHash={() => {}} userAgent="iPhone" forgetNativeTrust={async () => {}} />)
  await waitFor(() => expect(arm.calls).toContain("GET /v1/board/stream"))
  await act(async () => { arm.stream().snapshot([], 1) })
  await waitFor(() => expect(lineCalls).toBe(1))
  expect(JSON.parse(window.localStorage.getItem("tend.machine-lines")!)).toEqual([{ kind: "sealed", lines: [`wss://relay.example/r/${route}/pipe`], fingerprint: "d".repeat(32), audience: route }])
  await act(async () => { arm.stream().snapshot([], 2) })
  expect(lineCalls).toBe(1)
})

test("a native phone joins its authenticated home and peer concurrently without asking a peer for the home catalog", async () => {
  setScreenWidth(390)
  const arm = networkArm(), peer = networkArm()
  const store = memoryStore()
  const clock = manualTimers({ startsAt: 0 })
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault: createMemoryKeyVault(), store, now: clock.now })
  const fingerprint = "c".repeat(32), installation = "a".repeat(26), route = "b".repeat(26)
  await (await credential.enrol()).remember("phone-1", { fingerprint })
  const answer = { fingerprint, lines: [{ kind: "relay", url: `wss://relay.example/r/${installation}/pipe` }], machines: [{ machineId: "brian@devbox", routeId: route, fingerprint: "d".repeat(32), line: `wss://relay.example/r/${route}/pipe` }] }
  await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(answer) })
  const browser = nativeBrowser()
  const homeBase = `http://127.0.0.1:4201/_tend/peers/${"a".repeat(64)}/`, peerBase = `http://127.0.0.1:4202/_tend/peers/${"b".repeat(64)}/`
  const catalog: MountedMachineCatalog = { home: { kind: "sealed", fingerprint, lines: ["ws://192.168.0.217:7420/pipe", answer.lines[0].url], baseUrl: homeBase, audience: "home" }, machines: [{ kind: "sealed", fingerprint: "d".repeat(32), lines: [answer.machines[0].line], baseUrl: peerBase, audience: route }] }
  const paths: string[] = [], proofs: { route: string; fingerprint: string }[] = []
  let homeCatalogCalls = 0
  const fetch: FetchLike = async (path, init) => {
    paths.push(path)
    const isHome = path.startsWith(homeBase)
    const base = isHome ? homeBase : peerBase
    if (!path.startsWith(base)) throw new Error("an owner was proxied through the root")
    const wire = `/${path.slice(base.length)}`
    if (wire === "/v1/lines") {
      if (!isHome) throw new Error("the peer cannot supply the home catalog")
      homeCatalogCalls += 1
      return Response.json(answer)
    }
    if (wire === "/v1/session/nonce") return Response.json({ nonce: "owner-nonce" }, { headers: { "tend-line-audience": `${isHome ? "home" : route}.${isHome ? fingerprint : "d".repeat(32)}` } })
    if (wire === "/v1/session") proofs.push(JSON.parse(init!.body as string).proof)
    return (isHome ? arm : peer).fetch(wire, init)
  }
  const view = render(<PairedRoot isolatedViews={{ frameUrl: "/isolated-view.html", postFrame: () => {} }} page={document} browser={browser}
    timers={clock.timers} now={clock.now} leaseId={() => "lease"} credential={credential} fetch={fetch} storage={window.localStorage}
    hash="" replaceHash={() => {}} userAgent="iPhone" forgetNativeTrust={async () => {}} mountNativeDestinations={async () => catalog} />)
  await waitFor(() => expect(arm.calls).toContain("GET /v1/board/stream"))
  await waitFor(() => expect(peer.calls).toContain("GET /v1/board/stream"))
  await act(async () => { arm.stream().snapshot([{ id: "tunnels", title: "Tunnels" }], 1); peer.stream().snapshot([{ id: "workers", title: "Workers" }], 1) })
  await waitFor(() => expect(within(home(view) as HTMLElement).getByText("Tunnels")).toBeDefined())
  expect(within(home(view) as HTMLElement).getByText("Workers")).toBeDefined()
  expect(proofs.map(proof => [proof.route, proof.fingerprint])).toEqual(expect.arrayContaining([["home", fingerprint], [route, "d".repeat(32)]]))
  expect(homeCatalogCalls).toBe(1)
  expect(paths.some(path => path.startsWith(peerBase))).toBe(true)
  view.unmount()
  await act(async () => {})
  expect(clock.pending()).toEqual([])
})

test("a cached peer opens from the trusted installation origin while the Mac is off, and receives its actions directly", async () => {
  const clock = manualTimers({ startsAt: 0 }), peer = networkArm(), store = memoryStore()
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault: createMemoryKeyVault(), store, now: clock.now })
  const fingerprint = "c".repeat(32), installation = "a".repeat(26), route = "b".repeat(26)
  const device = await (await credential.enrol()).remember("phone-1", { fingerprint })
  const answer = { fingerprint, lines: [{ kind: "relay", url: `wss://relay.example/r/${installation}/pipe` }], machines: [{ machineId: "brian@devbox", routeId: route, fingerprint: "d".repeat(32), line: `wss://relay.example/r/${route}/pipe` }] }
  await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(answer) })
  const browser = nativeBrowser(), homeBase = `http://127.0.0.1:4201/_tend/peers/${"a".repeat(64)}/`, peerBase = `http://127.0.0.1:4202/_tend/peers/${"b".repeat(64)}/`
  const paths: string[] = []
  const fetch: FetchLike = async (path, init) => {
    paths.push(path)
    if (path.startsWith(homeBase)) return new Response("Mac is off", { status: 503 })
    if (!path.startsWith(peerBase)) throw new Error("an owner was proxied through the root")
    const wire = `/${path.slice(peerBase.length)}`
    if (wire === "/v1/session/nonce") return Response.json({ nonce: "peer-nonce" }, { headers: { "tend-line-audience": `${route}.${"d".repeat(32)}` } })
    if (wire === "/v1/lines") throw new Error("peer catalog admission")
    return peer.fetch(wire, init)
  }
  const client = createPairedInstallationClient({ isolatedViews: { frameUrl: "/isolated-view.html", postFrame: () => {} }, page: document, browser, credential, fetch,
    storage: window.localStorage, timers: clock.timers, now: clock.now, leaseId: () => "lease", hash: "", replaceHash: () => {}, userAgent: "iPhone", forgetNativeTrust: async () => {},
    mountNativeDestinations: async () => ({ home: { kind: "sealed", fingerprint, lines: [answer.lines[0].url], baseUrl: homeBase, audience: "home" }, machines: [{ kind: "sealed", fingerprint: "d".repeat(32), lines: [answer.machines[0].line], baseUrl: peerBase, audience: route }] }),
  }, device)
  await client.start()
  await waitFor(() => expect(peer.calls).toContain("GET /v1/board/stream"))
  peer.stream().snapshot([{ id: "workers", title: "Workers" }], 1)
  await waitFor(() => expect(client.getState().status).toBe("ready"))
  expect(client.getState().snapshot?.stations.map(station => station.id)).toEqual(["workers"])
  await client.dispatchAction("workers", "run", { opaque: true })
  expect(paths).toContain(`${peerBase}v1/rpc/actions.workers.run`)
  expect(paths.some(path => path.endsWith("/v1/lines"))).toBe(false)
  expect(store.held()?.deviceId).toBe("phone-1")
  await client.stop()
  expect(clock.pending()).toEqual([])
})

test("a successful home heartbeat admits a late machine grant and retires a revoked source without fallback", async () => {
  const clock = manualTimers({ startsAt: 0 }), arm = networkArm(), peer = networkArm(), store = memoryStore()
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault: createMemoryKeyVault(), store, now: clock.now })
  const fingerprint = "c".repeat(32), installation = "a".repeat(26), route = "b".repeat(26)
  const device = await (await credential.enrol()).remember("phone-1", { fingerprint })
  const homeLine = `wss://relay.example/r/${installation}/pipe`
  const machine = { machineId: "brian@devbox", routeId: route, fingerprint: "d".repeat(32), line: `wss://relay.example/r/${route}/pipe` }
  let granted = false, lineReads = 0
  const answer = () => ({ fingerprint, lines: [{ kind: "relay", url: homeLine }], machines: granted ? [machine] : [] })
  await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(answer()) })
  const browser = nativeBrowser(), homeBase = `http://127.0.0.1:4201/_tend/peers/${"a".repeat(64)}/`, peerBase = `http://127.0.0.1:4202/_tend/peers/${"b".repeat(64)}/`
  let mounted: MountedMachineCatalog = { home: { kind: "sealed", lines: [homeLine], fingerprint, baseUrl: homeBase, audience: "home" }, machines: [] }
  const fetch: FetchLike = async (path, init) => {
    const isHome = path.startsWith(homeBase), base = isHome ? homeBase : peerBase
    if (!path.startsWith(base)) throw new Error("a source escaped its pinned native base")
    const wire = `/${path.slice(base.length)}`
    if (wire === "/v1/lines") { expect(isHome).toBe(true); lineReads += 1; return Response.json(answer()) }
    if (wire === "/v1/session/nonce") return Response.json({ nonce: "nonce" }, { headers: { "tend-line-audience": `${isHome ? "home" : route}.${isHome ? fingerprint : machine.fingerprint}` } })
    return (isHome ? arm : peer).fetch(wire, init)
  }
  const client = createPairedInstallationClient({ isolatedViews: { frameUrl: "/isolated-view.html", postFrame: () => {} }, page: document, browser, credential, fetch,
    storage: window.localStorage, timers: clock.timers, now: clock.now, leaseId: () => "lease", hash: "", replaceHash: () => {}, userAgent: "iPhone", forgetNativeTrust: async () => {},
    mountNativeDestinations: async () => mounted,
    syncNativeDestinations: async (_home, machines) => { mounted = { ...mounted, machines: machines.map(destination => ({ ...destination, baseUrl: peerBase })) } },
  }, device)
  await client.start()
  await waitFor(() => expect(arm.calls).toContain("GET /v1/board/stream"))
  arm.stream().snapshot([{ id: "tunnels", title: "Tunnels" }], 1)
  await waitFor(() => expect(lineReads).toBe(1))
  granted = true
  await client.heartbeat()
  await waitFor(() => expect(peer.calls).toContain("GET /v1/board/stream"))
  peer.stream().snapshot([{ id: "workers", title: "Workers" }], 1)
  await waitFor(() => expect(client.getState().snapshot?.stations.some(station => station.id === "workers")).toBe(true))
  await client.dispatchAction("workers", "run", {})
  granted = false
  await client.heartbeat()
  expect(client.getState().snapshot?.stations.map(station => station.id)).toEqual(["tunnels"])
  await expect(client.dispatchAction("workers", "run", {})).rejects.toThrow("owner")
  expect(peer.calls.filter(call => call === "POST /v1/rpc/actions.workers.run")).toHaveLength(1)
  expect(arm.calls).not.toContain("POST /v1/rpc/actions.workers.run")
  expect(store.held()?.deviceId).toBe("phone-1")
  await client.stop()
  expect(clock.pending()).toEqual([])
})

test("home and six peer API origins share one device key and keep owner actions usable when home disconnects", async () => {
  const clock = manualTimers({ startsAt: 0 }), store = memoryStore(), browser = nativeBrowser()
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault: createMemoryKeyVault(), store, now: clock.now })
  const fingerprint = "z".repeat(32), installation = "a".repeat(26)
  const device = await (await credential.enrol()).remember("phone-1", { fingerprint })
  const homeLine = `wss://relay.example/r/${installation}/pipe`
  const machines = [..."bcdefg"].map((letter, index) => ({ machineId: `owner@peer-${index}.internal`, routeId: letter.repeat(26), fingerprint: letter.repeat(32), line: `wss://relay.example/r/${letter.repeat(26)}/pipe` }))
  const answer = { fingerprint, lines: [{ kind: "relay", url: homeLine }], machines }
  await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(answer) })
  const homeBase = `http://127.0.0.1:4201/_tend/peers/${"a".repeat(64)}/`
  const peers = machines.map((machine, index) => ({ ...machine, arm: networkArm(), baseUrl: `http://127.0.0.1:${4202 + index}/_tend/peers/${String(index).repeat(64)}/` }))
  const arm = networkArm(), calls: { path: string; options?: RequestInit }[] = [], proofs: string[] = []
  let homeOffline = false
  const fetch: FetchLike = async (path, options) => {
    calls.push({ path, options })
    const isHome = path.startsWith(homeBase), peer = peers.find(peer => path.startsWith(peer.baseUrl))
    if (!isHome && peer === undefined) throw new Error("an API request escaped the native catalog")
    const base = isHome ? homeBase : peer!.baseUrl, route = `/${path.slice(base.length)}`
    if (isHome && homeOffline) return new Response("Mac is off", { status: 503 })
    if (route === "/v1/lines") { expect(isHome).toBe(true); return Response.json(answer) }
    if (route === "/v1/session/nonce") return Response.json({ nonce: "native-owner-nonce" }, { headers: { "tend-line-audience": `${isHome ? "home" : peer!.routeId}.${isHome ? fingerprint : peer!.fingerprint}` } })
    if (route === "/v1/session") proofs.push(JSON.parse(options!.body as string).proof.route)
    return (isHome ? arm : peer!.arm).fetch(route, options)
  }
  const client = createPairedInstallationClient({ isolatedViews: { frameUrl: "/isolated-view.html", postFrame: () => {} }, page: document, browser, credential, fetch,
    storage: window.localStorage, timers: clock.timers, now: clock.now, leaseId: () => "lease", hash: "", replaceHash: () => {}, userAgent: "iPhone", forgetNativeTrust: async () => {},
    mountNativeDestinations: async () => ({ home: { kind: "sealed", lines: [homeLine], fingerprint, baseUrl: homeBase, audience: "home" }, machines: peers.map(peer => ({ kind: "sealed", lines: [peer.line], fingerprint: peer.fingerprint, baseUrl: peer.baseUrl, audience: peer.routeId })) }),
  }, device)
  await client.start()
  await waitFor(() => expect(peers.every(peer => peer.arm.calls.includes("GET /v1/board/stream"))).toBe(true))
  arm.stream().snapshot([{ id: "tunnels", title: "Tunnels" }], 1)
  for (let index = 0; index < peers.length; index += 1) peers[index]!.arm.stream().snapshot([{ id: `peer-${index}`, title: `Peer ${index}` }], 1)
  await waitFor(() => expect(client.getState().snapshot?.stations).toHaveLength(7))
  expect(proofs).toEqual(expect.arrayContaining(["home", ...machines.map(machine => machine.routeId)]))
  expect(proofs).toHaveLength(7)
  await client.dispatchAction("peer-5", "run", {})
  expect(peers[5]!.arm.calls).toContain("POST /v1/rpc/actions.peer-5.run")
  expect(arm.calls).not.toContain("POST /v1/rpc/actions.peer-5.run")
  homeOffline = true
  arm.stream().end()
  await waitFor(() => expect(client.getState().snapshot?.stations.find(station => station.id === "tunnels")?.frame?.kind).toBe("reconnecting"))
  await client.dispatchAction("peer-5", "run", {})
  expect(client.getState().status).toBe("ready")
  expect(calls.every(call => call.options?.credentials === "include" && call.options.mode === "cors" && call.options.redirect === "error")).toBe(true)
  expect(store.held()).toEqual(device)
  await client.stop()
  expect(clock.pending()).toEqual([])
})

test("a pinned LAN-only home opens through its native API port without a relay catalog or another device key", async () => {
  const clock = manualTimers({ startsAt: 0 }), store = memoryStore(), arm = networkArm(), browser = nativeBrowser()
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault: createMemoryKeyVault(), store, now: clock.now })
  const fingerprint = "a".repeat(32), device = await (await credential.enrol()).remember("phone-1", { fingerprint })
  const base = `http://127.0.0.1:4201/_tend/peers/${"a".repeat(64)}/`
  const paths: string[] = []
  const fetch: FetchLike = async (path, options) => {
    paths.push(path)
    if (!path.startsWith(base)) throw new Error("the LAN home left its native API port")
    const route = `/${path.slice(base.length)}`
    if (route === "/v1/lines") return Response.json({ fingerprint, lines: [{ kind: "lan", url: "ws://192.168.0.217:7420/pipe" }], machines: [] })
    return arm.fetch(route, options)
  }
  const client = createPairedInstallationClient({ isolatedViews: { frameUrl: "/isolated-view.html", postFrame: () => {} }, page: document, browser, credential, fetch,
    storage: window.localStorage, timers: clock.timers, now: clock.now, leaseId: () => "lease", hash: "", replaceHash: () => {}, userAgent: "iPhone", forgetNativeTrust: async () => {},
    mountNativeDestinations: async () => ({ home: { kind: "sealed", lines: ["ws://192.168.0.217:7420/pipe"], fingerprint, baseUrl: base, audience: "home" }, machines: [] }),
  }, device)
  await client.start()
  await waitFor(() => expect(arm.calls).toContain("GET /v1/board/stream"))
  arm.stream().snapshot([{ id: "tunnels", title: "Tunnels" }], 1)
  await waitFor(() => expect(client.getState().status).toBe("ready"))
  await client.dispatchAction("tunnels", "run", {})
  expect(paths).toContain(`${base}v1/rpc/actions.tunnels.run`)
  expect(store.held()).toEqual(device)
  await client.stop()
  expect(clock.pending()).toEqual([])
})

test("a home refusal wipes the page's saved lines, catalog, device and key and calls the native forget once", async () => {
  setScreenWidth(390)
  installPairingScanner()
  const nativeCalls: unknown[] = []
  Reflect.set(window, "__TAURI__", { core: { invoke: async (...args: unknown[]) => { nativeCalls.push(args) } } })
  const clock = manualTimers({ startsAt: 0 })
  const vault = createMemoryKeyVault()
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault, store: createStorageDeviceStore(window.localStorage), now: clock.now })
  const fingerprint = "a".repeat(32), installation = "c".repeat(26)
  await (await credential.enrol()).remember("phone-1", { fingerprint })
  const homeLine = `wss://relay.example/r/${installation}/pipe`
  const answer = { fingerprint, lines: [{ kind: "relay", url: homeLine }], machines: [] }
  await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(answer) })
  expect(window.localStorage.getItem("tend.device")).not.toBeNull()
  expect(window.localStorage.getItem("tend.line")).not.toBeNull()
  expect(window.localStorage.getItem("tend.home-line")).not.toBeNull()
  expect(window.localStorage.getItem("tend.machine-lines")).not.toBeNull()
  expect(window.localStorage.getItem("tend.machine-catalog")).not.toBeNull()
  expect(await vault.load("phone-1")).not.toBeNull()
  const fetch: FetchLike = async path => {
    if (path === "/v1/session/nonce") return Response.json({ nonce: "n" }, { headers: { "tend-line-audience": `home.${fingerprint}` } })
    if (path === "/v1/session") return Response.json({ error: { code: "session-refused" } }, { status: 403 })
    return new Response("offline", { status: 503 })
  }
  const view = render(<PairedRoot {...pagePorts(window)} credential={credential} fetch={fetch} hash="" replaceHash={() => {}}
    timers={clock.timers} now={clock.now} leaseId={() => "lease"} />)
  await waitFor(() => expect(view.container.querySelector("[data-pairing]")).not.toBeNull())
  expect(window.localStorage.getItem("tend.device")).toBeNull()
  expect(window.localStorage.getItem("tend.line")).toBeNull()
  expect(window.localStorage.getItem("tend.home-line")).toBeNull()
  expect(window.localStorage.getItem("tend.machine-lines")).toBeNull()
  expect(window.localStorage.getItem("tend.machine-catalog")).toBeNull()
  expect(await vault.load("phone-1")).toBeNull()
  expect(nativeCalls.filter(call => (call as unknown[])[0] === "plugin:pairing|forget_trust")).toHaveLength(1)
  view.unmount()
})

test("a peer refused its session is rebuilt on the next home heartbeat and opens once its grant returns", async () => {
  const clock = manualTimers({ startsAt: 0 }), arm = networkArm(), peer = networkArm(), store = memoryStore()
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault: createMemoryKeyVault(), store, now: clock.now })
  const fingerprint = "c".repeat(32), installation = "a".repeat(26), route = "b".repeat(26)
  const device = await (await credential.enrol()).remember("phone-1", { fingerprint })
  const homeLine = `wss://relay.example/r/${installation}/pipe`
  const machine = { machineId: "brian@devbox", routeId: route, fingerprint: "d".repeat(32), line: `wss://relay.example/r/${route}/pipe` }
  const answer = { fingerprint, lines: [{ kind: "relay", url: homeLine }], machines: [machine] }
  await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(answer) })
  const browser = nativeBrowser(), homeBase = `http://127.0.0.1:4201/_tend/peers/${"a".repeat(64)}/`, peerBase = `http://127.0.0.1:4202/_tend/peers/${"b".repeat(64)}/`
  const mounted: MountedMachineCatalog = {
    home: { kind: "sealed", lines: [homeLine], fingerprint, baseUrl: homeBase, audience: "home" },
    machines: [{ kind: "sealed", lines: [machine.line], fingerprint: machine.fingerprint, baseUrl: peerBase, audience: route }],
  }
  let refusing = true, peerProofs = 0
  const fetch: FetchLike = async (path, init) => {
    const isHome = path.startsWith(homeBase), base = isHome ? homeBase : peerBase
    if (!path.startsWith(base)) throw new Error("a source escaped its pinned native base")
    const wire = `/${path.slice(base.length)}`
    if (wire === "/v1/lines") return Response.json(answer)
    if (wire === "/v1/session/nonce") return Response.json({ nonce: "nonce" }, { headers: { "tend-line-audience": `${isHome ? "home" : route}.${isHome ? fingerprint : machine.fingerprint}` } })
    if (!isHome && wire === "/v1/session") {
      peerProofs += 1
      if (refusing) return Response.json({ error: { code: "session-refused" } }, { status: 403 })
    }
    return (isHome ? arm : peer).fetch(wire, init)
  }
  const client = createPairedInstallationClient({ isolatedViews: { frameUrl: "/isolated-view.html", postFrame: () => {} }, page: document, browser, credential, fetch,
    storage: window.localStorage, timers: clock.timers, now: clock.now, leaseId: () => "lease", hash: "", replaceHash: () => {}, userAgent: "iPhone", forgetNativeTrust: async () => {},
    mountNativeDestinations: async () => mounted, syncNativeDestinations: async () => {},
  }, device)
  await client.start()
  await waitFor(() => expect(arm.calls).toContain("GET /v1/board/stream"))
  arm.stream().snapshot([{ id: "tunnels", title: "Tunnels" }], 1)
  await waitFor(() => expect(peerProofs).toBeGreaterThanOrEqual(1))
  await waitFor(() => expect(client.getState().snapshot?.stations.map(station => station.id)).toEqual(["tunnels"]))
  refusing = false
  await client.heartbeat()
  await waitFor(() => expect(peer.calls).toContain("GET /v1/board/stream"))
  peer.stream().snapshot([{ id: "workers", title: "Workers" }], 1)
  await waitFor(() => expect(client.getState().snapshot?.stations.some(station => station.id === "workers")).toBe(true))
  expect(store.held()?.deviceId).toBe("phone-1")
  await client.stop()
})

test("a peer refusal wipes nothing", async () => {
  setScreenWidth(390)
  installPairingScanner()
  const nativeCalls: unknown[] = []
  const clock = manualTimers({ startsAt: 0 })
  const vault = createMemoryKeyVault()
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault, store: createStorageDeviceStore(window.localStorage), now: clock.now })
  const fingerprint = "z".repeat(32), installation = "a".repeat(26), route = "b".repeat(26)
  const device = await (await credential.enrol()).remember("phone-1", { fingerprint })
  const homeLine = `wss://relay.example/r/${installation}/pipe`, peerLine = `wss://relay.example/r/${route}/pipe`
  const answer = { fingerprint, lines: [{ kind: "relay", url: homeLine }], machines: [{ machineId: "owner@peer", routeId: route, fingerprint: "d".repeat(32), line: peerLine }] }
  await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(answer) })
  const browser = nativeBrowser(), arm = networkArm(), peer = networkArm()
  const homeBase = `http://127.0.0.1:4201/_tend/peers/${"a".repeat(64)}/`, peerBase = `http://127.0.0.1:4202/_tend/peers/${"b".repeat(64)}/`
  let peerRefusals = 0
  const fetch: FetchLike = async (path, init) => {
    const isHome = path.startsWith(homeBase), base = isHome ? homeBase : peerBase
    if (!path.startsWith(base)) throw new Error("request escaped native owner")
    const wire = `/${path.slice(base.length)}`
    if (wire === "/v1/lines") { expect(isHome).toBe(true); return Response.json(answer) }
    if (wire === "/v1/session/nonce") return Response.json({ nonce: "n" }, { headers: { "tend-line-audience": `${isHome ? "home" : route}.${isHome ? fingerprint : answer.machines[0]!.fingerprint}` } })
    if (!isHome && wire === "/v1/session") { peerRefusals += 1; return Response.json({ error: { code: "session-refused" } }, { status: 403 }) }
    return (isHome ? arm : peer).fetch(wire, init)
  }
  const view = render(<PairedRoot isolatedViews={{ frameUrl: "/isolated-view.html", postFrame: () => {} }} page={document} browser={browser}
    credential={credential} fetch={fetch} storage={window.localStorage} timers={clock.timers} now={clock.now} leaseId={() => "lease"}
    hash="" replaceHash={() => {}} userAgent="iPhone" forgetNativeTrust={async () => { nativeCalls.push("forget") }}
    mountNativeDestinations={async () => ({
      home: { kind: "sealed", fingerprint, lines: [homeLine], baseUrl: homeBase, audience: "home" },
      machines: [{ kind: "sealed", fingerprint: answer.machines[0]!.fingerprint, lines: [peerLine], baseUrl: peerBase, audience: route }],
    })} />)
  await waitFor(() => expect(arm.calls).toContain("GET /v1/board/stream"))
  await act(async () => { arm.stream().snapshot([{ id: "tunnels", title: "Tunnels" }], 1) })
  await waitFor(() => expect(view.container.querySelector("[data-phone-home]")).not.toBeNull())
  expect(peerRefusals).toBeGreaterThanOrEqual(1)
  expect(nativeCalls).toEqual([])
  expect(window.localStorage.getItem("tend.device")).not.toBeNull()
  expect(window.localStorage.getItem("tend.line")).not.toBeNull()
  expect(window.localStorage.getItem("tend.home-line")).not.toBeNull()
  expect(window.localStorage.getItem("tend.machine-lines")).not.toBeNull()
  expect(window.localStorage.getItem("tend.machine-catalog")).not.toBeNull()
  expect(await vault.load(device.deviceId)).not.toBeNull()
  view.unmount()
})

/**
 * The phone's real composition, driven end to end with fakes only at the
 * edges: PairedRoot → usePhoneCredential → the real page client and its
 * board-stream decoder → TendApp, over a fake `fetch` that plays the
 * daemon's network arm and a memory credential store. What it proves
 * (UX-04's empty phone Home): pairing into an empty world keeps the
 * credential and shows 'No stations yet'; New station… reaches Settings ›
 * Contexts and ‹ returns Home; the last context leaving keeps the pairing;
 * only the daemon's own device-unpaired refusal clears it back to the code.
 */

import "../../../../packages/renderer/test-support/test-dom"
import { setScreenWidth } from "../../../../packages/renderer/test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { reloadBoardPreferences } from "../../../../packages/renderer/src/boards/board-preferences"
import { DEVICE_UNPAIRED_CODE, OUTDATED_SENTENCE, REOPEN_LADDER_MS, SESSION_PROOF_OUTDATED_CODE } from "../../../../packages/renderer/src/client/page-client"
import {
  createDeviceCredentialPort,
  createMemoryKeyVault,
  type DeviceStore,
  type StoredDevice,
} from "../../../../packages/renderer/src/shell/device-credential"
import type { FetchLike } from "../../../../packages/renderer/src/shell/pairing"
import { installPairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { PairedRoot, pagePorts } from "./PairedRoot"

test("only the native machine shell marker selects isolated view loading", () => {
  expect(pagePorts(window).isolateMachineViews).toBe(false)
  const meta = document.createElement("meta")
  meta.name = "tend-isolated-machine-views"
  meta.content = "required"
  document.head.append(meta)
  try { expect(pagePorts(window).isolateMachineViews).toBe(true) }
  finally { meta.remove() }
})

afterEach(() => {
  cleanup()
  installPairingScanner()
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
const snapshotOf = (contexts: readonly { id: string; title: string }[], revision: number) => ({
  revision,
  contexts: contexts.map((context) => ({ id: context.id, title: context.title, updatedRevision: revision, draw: null, view: null, pendingVersion: null, sessions: [], frame: null })),
  machinePins: [],
})

/** A board stream the test keeps writing into — the arm's live NDJSON. */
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
    snapshot: (contexts: readonly { id: string; title: string }[], revision: number) => line({ type: "snapshot", snapshot: snapshotOf(contexts, revision) }),
    end: () => controller.close(),
  }
}

/** The daemon's paired arm: a scanned pinned QR installs a public key, the
 *  session signs the home nonce, and the stream is whatever `streams` says. */
const networkArm = () => {
  const calls: string[] = []
  let revoked = false
  let opened: ReturnType<typeof liveStream> | null = null
  const fetch: FetchLike = async (path, init) => {
    calls.push(`${init?.method ?? "GET"} ${path}`)
    if (path === "/v1/pair") return Response.json({ deviceId: "phone-1" })
    if (revoked) {
      return new Response(JSON.stringify({ error: { code: DEVICE_UNPAIRED_CODE, message: "This device is not paired with Tend." } }), { status: 401, headers: { "content-type": "application/json" } })
    }
    if (path === "/v1/session/nonce") return Response.json({ nonce: "fresh-home-nonce" }, { headers: { "tend-line-audience": `home.${"a".repeat(32)}` } })
    if (path === "/v1/session") return Response.json({ deviceId: "phone-1", expiresAt: new Date(Date.now() + 3_600_000).toISOString() })
    if (path === "/v1/session/heartbeat") return new Response(null, { status: 204 })
    if (path === "/v1/board/stream") {
      opened = liveStream()
      return new Response(opened.stream)
    }
    return new Response("{}", { status: 200 })
  }
  return {
    fetch,
    calls,
    /** The open stream — the test writes snapshots into it. */
    stream: () => {
      if (opened === null) throw new Error("no stream is open")
      return opened
    },
    /** Revoke the device on the Mac: every authenticated answer is now 401 device-unpaired. */
    revoke: () => { revoked = true },
  }
}

const home = (view: ReturnType<typeof render>) => view.container.querySelector("[data-phone-home]")

test("a phone paired from a native QR sees an empty world and stays paired until revocation", async () => {
  setScreenWidth(390)
  installPairingScanner()
  const arm = networkArm()
  const store = memoryStore()
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault: createMemoryKeyVault(), store })
  const view = render(
    <PairedRoot credential={credential} fetch={arm.fetch} hash="#pair=7KQ4-M2XD" replaceHash={() => {}}
      takePairingInvitation={async () => ({ code: "7KQ4-M2XD", fingerprint: "a".repeat(32) })}
      userAgent="iPhone" reload={() => {}} skewStore={window.sessionStorage} />,
  )

  /* Nothing remembered: only the matching native QR intent starts pairing. */
  await waitFor(() => expect(store.held()?.deviceId).toBe("phone-1"))

  /* The daemon authenticates the device and streams a ready, empty world. */
  await waitFor(() => expect(arm.calls).toContain("GET /v1/board/stream"))
  await act(async () => {
    arm.stream().snapshot([], 1)
  })
  await waitFor(() => expect(home(view)).not.toBeNull())
  expect(within(home(view) as HTMLElement).getByText("No stations yet")).toBeDefined()
  /* An empty home is not a lost credential. */
  expect(store.held()?.deviceId).toBe("phone-1")
  expect(arm.calls).toEqual(expect.arrayContaining(["POST /v1/pair", "POST /v1/session", "GET /v1/board/stream"]))

  /* New station… lands on Settings › Stations, honest about adding; ‹ returns Home. */
  fireEvent.click(within(home(view) as HTMLElement).getByRole("button", { name: "New station…" }))
  await waitFor(() => expect(view.container.querySelector("[data-settings-section='stations']")).not.toBeNull())
  expect((view.getByRole("button", { name: "New station…" }) as HTMLButtonElement).disabled).toBe(true)
  /* CB-01: the offer stands in its absent state — the shipped template is
     named, and the press waits for it. */
  const offer = view.container.querySelector("[data-new-station]") as HTMLElement
  expect(offer.dataset.newStation).toBe("absent")
  fireEvent.click(within(view.container.querySelector("[data-page-header]") as HTMLElement).getByRole("button", { name: "Back" }))
  await waitFor(() => expect(home(view)).not.toBeNull())

  /* A context arrives, then leaves again: the pairing rides both. */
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

  /* The Mac revokes the device: the stream ends, the ladder's first rung
     reopens it, the arm answers 401 device-unpaired, and the phone forgets
     the credential and returns to the QR scan screen. */
  arm.revoke()
  await act(async () => {
    arm.stream().end()
  })
  await waitFor(() => expect(view.container.querySelector("[data-pairing]")).not.toBeNull(), { timeout: REOPEN_LADDER_MS[0]! + 3_000 })
  expect(view.queryByRole("textbox", { name: "Pairing code" })).toBeNull()
  expect(store.held()).toBeNull()
  expect(view.getByText("This device is no longer paired.")).toBeDefined()
  expect(home(view)).toBeNull()
})

test("a phone whose Tend app is older than the daemon's proof is told to update it, keeps its pairing, and is never sent to pair again", async () => {
  setScreenWidth(390)
  installPairingScanner()
  const calls: string[] = []
  const fetch: FetchLike = async (path, init) => {
    calls.push(`${init?.method ?? "GET"} ${path}`)
    if (path === "/v1/session") {
      return new Response(JSON.stringify({ error: { code: SESSION_PROOF_OUTDATED_CODE, message: "Update Tend." } }), { status: 426, headers: { "content-type": "application/json" } })
    }
    /* No session: every other route would call the device a stranger. */
    return new Response(JSON.stringify({ error: { code: DEVICE_UNPAIRED_CODE, message: "This device is not paired with Tend." } }), { status: 401, headers: { "content-type": "application/json" } })
  }
  const store = memoryStore()
  const device: StoredDevice = { deviceId: "phone-1", credential: { kind: "secret", token: "s".repeat(48) } }
  store.write(device)
  const credential = createDeviceCredentialPort({ subtle: undefined, vault: createMemoryKeyVault(), store })
  const view = render(
    <PairedRoot credential={credential} fetch={fetch} hash="" replaceHash={() => {}} userAgent="iPhone" reload={() => {}} skewStore={window.sessionStorage} />,
  )
  await waitFor(() => expect(view.getByText(OUTDATED_SENTENCE)).toBeDefined())
  expect(view.container.querySelector("[data-app-outdated]")).not.toBeNull()
  expect(view.queryByRole("textbox", { name: "Pairing code" })).toBeNull()
  expect(view.queryByText(/pair/i)).toBeNull()
  expect(store.held()).toEqual(device)
  expect(calls).toEqual(["POST /v1/session"])
})

test("a ready paired home refreshes its machine destinations once per connection", async () => {
  const arm = networkArm()
  const store = memoryStore()
  store.write({ deviceId: "phone-1", credential: { kind: "secret", token: "s".repeat(48) } })
  const credential = createDeviceCredentialPort({ subtle: undefined, vault: createMemoryKeyVault(), store })
  const installation = "a".repeat(26), route = "b".repeat(26)
  let lineCalls = 0
  const fetch: FetchLike = async (path, init) => {
    if (path === "/v1/lines") {
      lineCalls += 1
      return Response.json({ fingerprint: "c".repeat(32), lines: [{ kind: "relay", url: `wss://relay.example/h/${installation}/pipe` }], machines: [{ machineId: "brian@devbox", routeId: route, fingerprint: "d".repeat(32), line: `wss://relay.example/i/${installation}/m/${route}/pipe` }] })
    }
    return arm.fetch(path, init)
  }
  render(<PairedRoot credential={credential} fetch={fetch} storage={window.localStorage} hash="" replaceHash={() => {}} userAgent="iPhone" />)
  await waitFor(() => expect(arm.calls).toContain("GET /v1/board/stream"))
  await act(async () => { arm.stream().snapshot([], 1) })
  await waitFor(() => expect(lineCalls).toBe(1))
  expect(JSON.parse(window.localStorage.getItem("tend.machine-lines")!)).toEqual([{ kind: "sealed", lines: [`wss://relay.example/i/${installation}/m/${route}/pipe`], fingerprint: "d".repeat(32) }])
  await act(async () => { arm.stream().snapshot([], 2) })
  expect(lineCalls).toBe(1)
})

test("a home outage asks the native catalog for a machine and a ready machine probes home", async () => {
  const arm = networkArm()
  const store = memoryStore()
  store.write({ deviceId: "phone-1", credential: { kind: "secret", token: "s".repeat(48) } })
  const credential = createDeviceCredentialPort({ subtle: undefined, vault: createMemoryKeyVault(), store })
  const switches: boolean[] = []
  let firstStream = true
  const fetch: FetchLike = (path, init) => {
    if (path === "/v1/board/stream") {
      if (!firstStream) return Promise.resolve(new Response("away", { status: 503 }))
      firstStream = false
    }
    return arm.fetch(path, init)
  }
  let reopens = 0
  const timers = {
    setTimeout: (callback: () => void, ms: number) => REOPEN_LADDER_MS.includes(ms) && ++reopens <= REOPEN_LADDER_MS.length + 1 ? setTimeout(callback, 1) : undefined,
    clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  }
  const view = render(<PairedRoot credential={credential} fetch={fetch} timers={timers} hash="" replaceHash={() => {}} userAgent="iPhone" switchNativeDestination={async toHome => { switches.push(toHome); return false }} />)
  await waitFor(() => expect(arm.calls).toContain("GET /v1/board/stream"))
  await act(async () => { arm.stream().snapshot([], 1) })
  expect(switches).toEqual([])
  await act(async () => { arm.stream().end() })
  await waitFor(() => expect(switches).toContain(false))
  view.unmount()

  const machineArm = networkArm()
  let machineLineCalls = 0, machineSyncCalls = 0
  const machineFetch: FetchLike = (path, init) => {
    if (path === "/v1/lines") {
      machineLineCalls += 1
      return Promise.resolve(Response.json({ fingerprint: "z".repeat(32), lines: [{ kind: "relay", url: `wss://relay.example/h/${"z".repeat(26)}/pipe` }], machines: [] }))
    }
    return machineArm.fetch(path, init)
  }
  const machineView = render(<PairedRoot credential={credential} fetch={machineFetch} storage={window.localStorage} hash="" replaceHash={() => {}} userAgent="iPhone" isolateMachineViews syncNativeDestinations={async () => { machineSyncCalls += 1 }} switchNativeDestination={async toHome => { switches.push(toHome); return false }} />)
  await waitFor(() => expect(machineArm.calls).toContain("GET /v1/board/stream"))
  await act(async () => { machineArm.stream().snapshot([], 1) })
  await waitFor(() => expect(switches).toContain(true))
  expect(machineLineCalls).toBe(0)
  expect(machineSyncCalls).toBe(0)
  expect(window.localStorage.getItem("tend.home-line")).toBeNull()
  machineView.unmount()
})

/**
 * The phone's real composition, driven end to end with fakes only at the
 * edges: PairedRoot → usePhoneCredential → the real page client and its
 * board-stream decoder → TendApp, over a fake `fetch` that plays the
 * daemon's network arm and a memory credential store. What it proves
 * (UX-04's empty phone Home): pairing into an empty world keeps the
 * credential and shows 'No stations yet'; New station… reaches Settings ›
 * Stations and ‹ returns Home; the last station leaving keeps the pairing;
 * only the daemon's own device-unpaired refusal clears it back to the code.
 */

import "../../../../packages/renderer/test-support/test-dom"
import { setScreenWidth } from "../../../../packages/renderer/test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "../../../../packages/renderer/test-support/render"

import { reloadBoardPreferences } from "../../../../packages/renderer/src/boards/board-preferences"
import { DEVICE_UNPAIRED_CODE, OUTDATED_SENTENCE, REOPEN_LADDER_MS, SESSION_PROOF_OUTDATED_CODE } from "../../../../packages/renderer/src/client/page-client"
import {
  createDeviceCredentialPort,
  createMemoryKeyVault,
  type DeviceStore,
  type StoredDevice,
} from "../../../../packages/renderer/src/shell/device-credential"
import type { FetchLike } from "../../../../packages/renderer/src/shell/pairing"
import { manualTimers } from "../../../../packages/renderer/src/shell/manual-timers.test-support"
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
const snapshotOf = (stations: readonly { id: string; title: string }[], revision: number) => ({
  revision,
  stations: stations.map((station) => ({ id: station.id, title: station.title, updatedRevision: revision, draw: null, view: null, pendingVersion: null, sessions: [], frame: null })),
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
    snapshot: (stations: readonly { id: string; title: string }[], revision: number) => line({ type: "snapshot", snapshot: snapshotOf(stations, revision) }),
    end: () => controller.close(),
  }
}

/** The daemon's network arm on plain http: pairing mints a secret, the
 *  session opens on that secret, the stream is whatever `streams` says. */
const networkArm = () => {
  const calls: string[] = []
  let revoked = false
  let opened: ReturnType<typeof liveStream> | null = null
  const fetch: FetchLike = async (path, init) => {
    calls.push(`${init?.method ?? "GET"} ${path}`)
    if (path === "/v1/pair") return Response.json({ deviceId: "phone-1", token: "s".repeat(48) })
    if (revoked) {
      return new Response(JSON.stringify({ error: { code: DEVICE_UNPAIRED_CODE, message: "This device is not paired with Tend." } }), { status: 401, headers: { "content-type": "application/json" } })
    }
    if (path === "/v1/session") return Response.json({ deviceId: "phone-1", expiresAt: new Date(3_600_000).toISOString() })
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

test("a phone pairs into an empty world and stays paired: 'No stations yet', New station… to Settings › Stations and back, the last station leaving, and only revocation clears the credential", async () => {
  setScreenWidth(390)
  installPairingScanner()
  const arm = networkArm()
  const clock = manualTimers()
  const store = memoryStore()
  const credential = createDeviceCredentialPort({ subtle: undefined, vault: createMemoryKeyVault(), store, now: () => 0 })
  const view = render(
    <PairedRoot credential={credential} fetch={arm.fetch} hash="" replaceHash={() => {}} userAgent="iPhone" reload={() => {}} skewStore={window.sessionStorage} timers={clock.timers} now={clock.now} leaseId={() => "lease"} />,
  )

  /* Nothing remembered: the pairing screen; a whole code pairs at once. */
  const field = await view.findByRole("textbox", { name: "Pairing code" })
  fireEvent.input(field, { target: { value: "7KQ4-M2XD" } })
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

  /* A station arrives, then leaves again: the pairing rides both. */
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
     the credential and returns to code entry. */
  arm.revoke()
  await act(async () => {
    arm.stream().end()
  })
  await waitFor(() => expect(clock.pending()).toContain(REOPEN_LADDER_MS[0]))
  await act(async () => {
    await clock.fire()
  })
  await waitFor(() => expect(view.queryByRole("textbox", { name: "Pairing code" })).not.toBeNull())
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
  const clock = manualTimers()
  const store = memoryStore()
  const device: StoredDevice = { deviceId: "phone-1", credential: { kind: "secret", token: "s".repeat(48) } }
  store.write(device)
  const credential = createDeviceCredentialPort({ subtle: undefined, vault: createMemoryKeyVault(), store, now: () => 0 })
  const view = render(
    <PairedRoot credential={credential} fetch={fetch} hash="" replaceHash={() => {}} userAgent="iPhone" reload={() => {}} skewStore={window.sessionStorage} timers={clock.timers} now={clock.now} leaseId={() => "lease"} />,
  )
  await waitFor(() => expect(view.getByText(OUTDATED_SENTENCE)).toBeDefined())
  expect(view.container.querySelector("[data-app-outdated]")).not.toBeNull()
  expect(view.queryByRole("textbox", { name: "Pairing code" })).toBeNull()
  expect(view.queryByText(/pair/i)).toBeNull()
  expect(store.held()).toEqual(device)
  expect(calls).toEqual(["POST /v1/session"])
})

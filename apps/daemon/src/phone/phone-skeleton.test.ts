import { testRandom } from "../test-support/ids"
import { testIds } from "../test-support/ids"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { sameVersion } from "../../../../packages/protocol/src/build-version"
import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { setScreenWidth } from "../../../../packages/renderer/test-support/test-dom"

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "../../../../packages/renderer/test-support/render"
import { mkdir, mkdtemp as createTemporaryDirectory, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createElement } from "react"

import { TendApp } from "../../../../packages/renderer/src/app/App"
import {
  createDeviceCredentialPort,
  createMemoryKeyVault,
  createSessionPort,
  type DeviceStore,
  type StoredDevice,
} from "../../../../packages/renderer/src/shell/device-credential"
import { manualTimers, type ManualTimers } from "../../../../packages/renderer/src/shell/manual-timers.test-support"
import {
  createPageTendClient,
  DEVICE_UNPAIRED_CODE,
  REOPEN_LADDER_MS,
} from "../../../../packages/renderer/src/client/page-client"
import { reloadBoardPreferences } from "../../../../packages/renderer/src/boards/board-preferences"
import { installScreenMark } from "../../../../packages/kit/src/screen"
import type { StationHost } from "../stations/station-hosting"
import type { DaemonServer } from "../transport/daemon-server"
import { createPhoneGateway, gatewayDocumentAt, type PhoneGateway } from "./phone-gateway"
import { openSealedLine, type SealedLine, type SealSocket } from "./seal-client"
import { realClock } from "../runtime/timers"
import { LINE_AUDIENCE_HEADER, pairingProofMessage } from "../../../../packages/protocol/src/phone-gateway-wire"
import type { SessionHost } from "../sessions/session-host"
import type { StateWriter } from "../state/state-writer"
import { bootTestHosting, serveTestDaemon, testProcedures } from "../test-support/test-daemon"


type World = {
  root: string
  writer: StateWriter
  sessions: SessionHost
  host: StationHost
  server: DaemonServer
  gateway: PhoneGateway
  socketPath: string
}

const running: World[] = []
const screenStops: Array<() => void> = []
const openLines: SealedLine[] = []
let restoreRendererEnvironment = () => {}

beforeEach(() => {
  const matchMedia = window.matchMedia
  const attributes = ["shell", "phone", "tablet", "appearance"].map((key) => [key, document.documentElement.dataset[key]] as const)
  const stored = Array.from({ length: window.localStorage.length }, (_, index) => {
    const key = window.localStorage.key(index)!
    return [key, window.localStorage.getItem(key)!] as const
  })
  restoreRendererEnvironment = () => {
    window.matchMedia = matchMedia
    for (const [key, value] of attributes) {
      if (value === undefined) delete document.documentElement.dataset[key]
      else document.documentElement.dataset[key] = value
    }
    window.localStorage.clear()
    for (const [key, value] of stored) window.localStorage.setItem(key, value)
    reloadBoardPreferences()
  }
})


afterEach(async () => {
  cleanup()
  for (const stop of screenStops.splice(0)) stop()
  for (const line of openLines.splice(0)) line.close()
  restoreRendererEnvironment()
  for (const world of running.splice(0)) {
    await Promise.all([world.server.stop(), world.sessions.stop(), world.gateway.stop()])
    await world.host.stop()
    await world.writer.close()
  }
})

const stationSource = (id: string, title: string) => `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(title)},
  machine: local({ terminal }),
})
`

const openWorld = async (): Promise<World> => {
  const root = await mkdtemp(join(tmpdir(), "tend-phone-skeleton-"))
  const stationsRoot = join(root, "stations")
  const stateDirectory = join(root, "state")
  const socketPath = join(root, "tend.sock")
  await mkdir(join(stationsRoot, "workers"), { recursive: true })
  await writeFile(join(stationsRoot, "workers", "tend.station.ts"), stationSource("workers", "Workers"))
  await mkdir(stateDirectory, { recursive: true, mode: 0o700 })
  await writeFile(join(stateDirectory, "gateway.json"), JSON.stringify({ enabled: false, port: 0 }))
  const hosting = await bootTestHosting({ runtime, stationsRoot, stateDirectory, socketPath })
  const { writer, sessions, host } = hosting
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: runtime.scope("services"),
    document: gatewayDocumentAt(stateDirectory),
    addresses: () => [{ kind: "lan", address: "127.0.0.1" }],
  })
  const server = await serveTestDaemon(runtime, hosting, socketPath, { procedures: testProcedures(hosting, { gateway }) })
  await gateway.open(server.arm)
  await host.tick()
  const world = { root, writer, sessions, host, server, gateway, socketPath }
  running.push(world)
  return world
}

const socketRpc = async (world: World, name: string, body: Record<string, unknown> = {}) => {
  const response = await fetch(`http://tend.local/v1/rpc/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    unix: world.socketPath,
  })
  return (await response.json()) as Record<string, unknown>
}

type PageNetworkCall = {
  readonly method: string
  readonly path: string
}

const pageNetwork = (line: SealedLine, stamp: string) => {
  let cookie: string | undefined
  let connected = true
  let connection = new AbortController()
  const calls: PageNetworkCall[] = []
  const doFetch = async (input: string, init?: RequestInit): Promise<Response> => {
    const url = new URL(input, "http://phone.local")
    calls.push({ method: init?.method ?? "GET", path: url.pathname })
    if (!connected) throw new TypeError("the phone's network is offline")
    const headers = new Headers(init?.headers)
    if (cookie !== undefined) headers.set("cookie", cookie)
    const response = await line.fetch(url.pathname + url.search, {
      method: init?.method ?? "GET",
      headers: Object.fromEntries(headers),
      ...(typeof init?.body === "string" ? { body: init.body } : {}),
      signal: connection.signal,
    })
    const set = response.headers.get("set-cookie")
    if (set !== null) cookie = set.split(";")[0]
    if (url.pathname === "/v1/session/nonce") {
      const stamped = new Headers(response.headers)
      stamped.set(LINE_AUDIENCE_HEADER, stamp)
      return new Response(response.body, { status: response.status, headers: stamped })
    }
    return response
  }
  return {
    calls,
    fetch: doFetch,
    disconnect: () => {
      connected = false
      connection.abort()
    },
    reconnect: () => {
      connected = true
      connection = new AbortController()
    },
  }
}

const memoryStore = (): DeviceStore => {
  let held: StoredDevice | null = null
  return {
    read: () => held,
    write: (device) => {
      held = device
    },
  }
}

const openPairedPhone = async (world: World, clock: ManualTimers) => {
  await socketRpc(world, "gateway.configure", { enabled: true })
  const status = await socketRpc(world, "gateway.status")
  const lan = (status.lines as Array<{ kind: string; url: string }>).find((candidate) => candidate.kind === "lan")!
  const fingerprint = status.fingerprint as string
  const socket = new WebSocket(lan.url) as unknown as SealSocket
  const line = await openSealedLine({ timers: realClock, socket, fingerprint })
  openLines.push(line)
  const network = pageNetwork(line, `home.${fingerprint}`)

  const minted = await socketRpc(world, "devices.pair")
  const code = (minted.code as { code: string }).code
  const credential = createDeviceCredentialPort({
    subtle: crypto.subtle,
    vault: createMemoryKeyVault(),
    store: memoryStore(),
    now: clock.now,
  })
  const enrolment = await credential.enrol()
  const paired = await network.fetch("/v1/pair", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, name: "the skeleton's phone", publicKey: enrolment.publicKey, proof: await enrolment.prove(pairingProofMessage(code, fingerprint)) }),
  })
  expect(paired.status).toBe(200)
  const answer = (await paired.json()) as { deviceId: string }
  const device = await enrolment.remember(answer.deviceId, { fingerprint: "a".repeat(32) })
  const client = createPageTendClient({ buildRule: sameVersion, isolatedViews: null,
    fetch: network.fetch,
    session: createSessionPort({ fetch: network.fetch, credential, device }),
    timers: clock.timers,
    now: clock.now,
    leaseId: () => "lease",
  })
  return { client, deviceId: answer.deviceId, network }
}

const postsTo = (
  calls: readonly PageNetworkCall[],
  path: string,
): readonly PageNetworkCall[] =>
  calls.filter((call) => call.method === "POST" && call.path === path)

const proofCalls = (calls: readonly PageNetworkCall[]): number =>
  calls.filter((call) => call.path === "/v1/session" || call.path === "/v1/session/nonce").length

describe("the phone's walking skeleton", () => {
  test("a station on disk renders on a paired phone through the real arm, a verb round-trips, a revoke lands on the pairing sentence", async () => {
    const world = await openWorld()
    const { client, deviceId } = await openPairedPhone(world, manualTimers({ startsAt: 0, settle: () => {} }))
    document.documentElement.dataset.shell = "mobile"
    setScreenWidth(390)
    screenStops.push(installScreenMark())
    render(createElement(TendApp, { client }))

    await waitFor(
      () => expect(document.body.textContent ?? "").toContain("Workers"),
      { timeout: 10_000 },
    )
    expect(document.querySelector("[data-phone]")).not.toBeNull()

    const spawned = await socketRpc(world, "sessions.spawn", {
      stationId: "workers",
      displayName: "worker one",
      launch: { executable: "pi" },
    })
    await client.sessions.rename(spawned.id as string, { displayName: "renamed from the phone", expectedIdentityRevision: 0 })
    await waitFor(() => {
      const state = client.getState()
      const session = state.snapshot?.stations
        .flatMap((station) => station.sessions)
        .find((candidate) => candidate.id === spawned.id)
      expect(session?.displayName).toBe("renamed from the phone")
    }, { timeout: 10_000 })

    await socketRpc(world, "devices.revoke", { id: deviceId })
    await client.sessions.rename(spawned.id as string, { displayName: "once more", expectedIdentityRevision: 1 }).catch(() => {})
    await waitFor(() => {
      const state = client.getState()
      expect(state.status === "unavailable" && state.issue.code).toBe(DEVICE_UNPAIRED_CODE)
    }, { timeout: 10_000 })
  }, 40_000)

  test("keeps the phone's last station visible and inert through an outage, then restores its actions after reconnect", async () => {
    const world = await openWorld()
    await socketRpc(world, "sessions.spawn", {
      stationId: "workers",
      displayName: "worker one",
      launch: { executable: "pi" },
    })
    const settle = () => new Promise<void>((resolve) => setImmediate(resolve))
    const clock = manualTimers({ startsAt: 0, settle })
    const { client, network } = await openPairedPhone(world, clock)

    document.documentElement.dataset.shell = "mobile"
    setScreenWidth(390)
    screenStops.push(installScreenMark())
    const view = render(createElement(TendApp, { client }))
    await waitFor(() => expect(view.getByRole("button", { name: "Workers" })).toBeDefined(), { timeout: 10_000 })
    fireEvent.click(view.getByRole("button", { name: "Workers" }))
    const main = view.getByRole("main")
    await waitFor(() => expect(main.textContent).toContain("worker one"))
    const row = view.getByText("worker one")
    expect(main.textContent).toContain("Workers")

    await act(async () => {
      network.disconnect()
      await settle()
    })
    await waitFor(() => expect(clock.pending()).toContain(REOPEN_LADDER_MS[0]))
    for (let step = 0; step < REOPEN_LADDER_MS.length; step += 1) {
      await act(async () => {
        await clock.next()
      })
    }

    await waitFor(() => expect(view.getByRole("alert").textContent).toContain("daemon lost"))
    expect(view.getByRole("alert").getAttribute("title")).toContain("Reconnecting")
    expect(main.getAttribute("aria-disabled")).toBe("true")
    expect(main.textContent).toContain("worker one")
    expect(row.closest("[inert]")).not.toBeNull()

    const retry = view.getByRole("button", { name: "Retry" })
    expect(retry.closest("[inert]")).toBeNull()
    expect((retry as HTMLButtonElement).disabled).toBe(false)

    const writesBefore = postsTo(network.calls, "/v1/rpc/sessions.archive").length
    fireEvent.click(row)
    expect(view.container.querySelector("[data-page-header] [aria-label='More']")).toBeNull()
    expect(postsTo(network.calls, "/v1/rpc/sessions.archive")).toHaveLength(writesBefore)

    const proofsBeforeRetry = proofCalls(network.calls)
    await act(async () => {
      fireEvent.click(retry)
    })
    await waitFor(() => {
      expect(proofCalls(network.calls)).toBe(proofsBeforeRetry + 1)
      expect(clock.pending()).toContain(REOPEN_LADDER_MS[0])
    })
    expect(main.getAttribute("aria-disabled")).toBe("true")
    expect(main.textContent).toContain("worker one")
    expect(view.getByRole("alert").textContent).toContain("daemon lost")

    const proofsBeforeReconnect = proofCalls(network.calls)
    network.reconnect()
    await act(async () => {
      await clock.next()
    })
    await waitFor(() => expect(client.getState().status).toBe("ready"), {
      timeout: 10_000,
    })
    expect(main.hasAttribute("aria-disabled")).toBe(false)
    expect(view.queryByRole("alert")).toBeNull()
    expect(main.textContent).toContain("worker one")
    expect(proofCalls(network.calls)).toBe(proofsBeforeReconnect)

    fireEvent.click(view.getByText("worker one"))
    const headerMore = () => view.container.querySelector("[data-page-header] [aria-label='More']") as HTMLElement | null
    await waitFor(() => expect(headerMore()).not.toBeNull())
    fireEvent.click(headerMore()!)
    await act(async () => {
      fireEvent.click(view.getByRole("menuitem", { name: "Archive" }))
    })
    await waitFor(() => expect(postsTo(network.calls, "/v1/rpc/sessions.archive")).toHaveLength(writesBefore + 1), { timeout: 10_000 })
    await waitFor(() => {
      const sessions = client.getState().snapshot?.stations.flatMap((station) => station.sessions) ?? []
      expect(sessions.some((candidate) => candidate.displayName === "worker one" && candidate.alive)).toBe(false)
    }, { timeout: 10_000 })
    expect(postsTo(network.calls, "/v1/pair")).toHaveLength(1)
  }, 40_000)
})

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})

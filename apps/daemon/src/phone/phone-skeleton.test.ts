import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { inProcessDiscoveryWorker } from "../test-support/in-process-discovery-worker"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { setScreenWidth } from "../../../../packages/renderer/test-support/test-dom"

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { mkdir, mkdtemp, writeFile } from "node:fs/promises"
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
import { manualTimers } from "../../../../packages/renderer/src/shell/manual-timers.test-support"
import {
  createPageTendClient,
  DEVICE_UNPAIRED_CODE,
  REOPEN_LADDER_MS,
  type StreamTimers,
} from "../../../../packages/renderer/src/client/page-client"
import { reloadBoardPreferences } from "../../../../packages/renderer/src/boards/board-preferences"
import { installScreenMark } from "../../../../packages/kit/src/screen"
import { startContextHosting, type ContextHost } from "../contexts/context-hosting"
import { startDaemonServer, type DaemonServer } from "../transport/daemon-server"
import { createPhoneGateway, gatewayDocumentAt, type PhoneGateway } from "./phone-gateway"
import { buildProcedures, makeActionProcedureResolver } from "../transport/procedures"
import { createSessionHost, type SessionHost } from "../sessions/session-host"
import { openStateWriter, type StateWriter } from "../state/state-writer"

/**
 * The phone's walking skeleton — the M2 gate the mobile plan names (§4):
 * the REAL network arm, the REAL page client, rendered React. A context
 * file on disk, the daemon with its phone gateway on 127.0.0.1, a phone
 * that pairs through the front door and rides a session cookie, and
 * `<TendApp>` drawing Home from what came over that wire — then one verb
 * round-trips, and a revoke lands the phone on "no longer paired". No
 * fakes between the file and the pixels' input; what this pins is that
 * the arm, the client and the app agree on the wire.
 */

type World = {
  root: string
  writer: StateWriter
  sessions: SessionHost
  host: ContextHost
  server: DaemonServer
  gateway: PhoneGateway
  socketPath: string
}

const running: World[] = []
const screenStops: Array<() => void> = []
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
  restoreRendererEnvironment()
  for (const world of running.splice(0)) {
    await Promise.all([world.server.stop(), world.sessions.stop(), world.gateway.stop()])
    await world.host.stop()
    await world.writer.close()
  }
})

const contextSource = (id: string, title: string) => `
import { defineContext, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineContext({
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(title)},
  machine: local({ terminal }),
})
`

const openWorld = async (): Promise<World> => {
  const root = await mkdtemp(join(tmpdir(), "tend-phone-skeleton-"))
  const contextsRoot = join(root, "contexts")
  const stateDirectory = join(root, "state")
  const socketPath = join(root, "tend.sock")
  await mkdir(join(contextsRoot, "workers"), { recursive: true })
  await writeFile(join(contextsRoot, "workers", "tend.context.ts"), contextSource("workers", "Workers"))
  await mkdir(stateDirectory, { recursive: true, mode: 0o700 })
  await writeFile(join(stateDirectory, "gateway.json"), JSON.stringify({ enabled: false, port: 0 }))
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
  const sessions = createSessionHost({ scope: runtime.scope("services"), writer, socketPath })
  const host = startContextHosting({ discoveryWorker: inProcessDiscoveryWorker, runtime, contextsRoot, stateDirectory, writer, pollIntervalMs: 0, sessions })
  sessions.wireHosting(host)
  const gateway = await createPhoneGateway({
    scope: runtime.scope("services"),
    document: gatewayDocumentAt(stateDirectory),
    addresses: () => [{ kind: "lan", address: "127.0.0.1" }],
  })
  const server = await startDaemonServer({
    scope: runtime.scope("services"),
    socketPath,
    writer,
    procedures: buildProcedures({
      sessions,
      drawContext: (contextId, view) => host.drawContext(contextId, view),
      actionTools: (audience) => host.actionTools(audience),
      releaseMachinePin: async () => {},
      reloadContext: (contextId, expectedFingerprint, retainedInvocationId) =>
        host.reload(contextId, expectedFingerprint, retainedInvocationId),
      gateway,
    }),
    views: host.views,
    resolveAgent: (token) => sessions.resolveAgent(token),
    resolveStartingAgent: (token) => sessions.resolveStartingAgent(token),
    resolveProcedure: makeActionProcedureResolver(host.invokeAction),
  })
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

/** The page's fetch as a browser would do it: same-origin paths resolved
 *  against the arm, and the session cookie the daemon set carried back —
 *  the one thing Bun's fetch does not do for a page. */
type PageNetworkCall = {
  readonly method: string
  readonly path: string
}

/** The browser edge around the real arm. It carries cookies like a browser,
 *  and can take only the phone's network away while leaving the daemon up. */
const pageNetwork = (base: string) => {
  let cookie: string | undefined
  let connected = true
  let connection = new AbortController()
  const calls: PageNetworkCall[] = []
  const doFetch = async (input: string, init?: RequestInit): Promise<Response> => {
    const url = new URL(input, base)
    calls.push({ method: init?.method ?? "GET", path: url.pathname })
    if (!connected) throw new TypeError("the phone's network is offline")
    const headers = new Headers(init?.headers)
    if (cookie !== undefined) headers.set("cookie", cookie)
    const response = await fetch(url.href, {
      ...init,
      headers,
      signal: connection.signal,
    })
    const set = response.headers.get("set-cookie")
    if (set !== null) cookie = set.split(";")[0]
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

const openPairedPhone = async (world: World, timers?: StreamTimers) => {
  const { url } = await socketRpc(world, "gateway.configure", { enabled: true })
  const network = pageNetwork(url as string)

  const minted = await socketRpc(world, "devices.pair")
  const code = (minted.code as { code: string }).code
  const credential = createDeviceCredentialPort({
    subtle: undefined,
    vault: createMemoryKeyVault(),
    store: memoryStore(),
  })
  const enrolment = await credential.enrol()
  const paired = await network.fetch("/v1/pair", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, name: "the skeleton's phone" }),
  })
  expect(paired.status).toBe(200)
  const answer = (await paired.json()) as { deviceId: string; token?: string }
  const device = await enrolment.remember(answer.deviceId, answer.token)
  const client = createPageTendClient({
    fetch: network.fetch,
    session: createSessionPort({ fetch: network.fetch, credential, device }),
    ...(timers === undefined ? {} : { timers }),
  })
  return { client, deviceId: answer.deviceId, network }
}

const postsTo = (
  calls: readonly PageNetworkCall[],
  path: string,
): readonly PageNetworkCall[] =>
  calls.filter((call) => call.method === "POST" && call.path === path)

describe("the phone's walking skeleton", () => {
  test("a context on disk renders on a paired phone through the real arm, a verb round-trips, a revoke lands on the pairing sentence", async () => {
    const world = await openWorld()
    const { client, deviceId } = await openPairedPhone(world)
    /* The phone entry's two marks: the shell, and the screen read stamped
       for the stylesheet. */
    document.documentElement.dataset.shell = "mobile"
    /* The phone's width (screen.ts: < 700) — the tests' world is a 1440
       desktop otherwise (slice 5, one code path). */
    setScreenWidth(390)
    screenStops.push(installScreenMark())
    render(createElement(TendApp, { client }))

    /* Home, drawn from the arm's own stream: the context's row. */
    await waitFor(
      () => expect(document.body.textContent ?? "").toContain("Workers"),
      { timeout: 10_000 },
    )
    expect(document.querySelector("[data-phone]")).not.toBeNull()

    /* One verb round-trips through the page client: a session spawned on
       the socket is renamed from the phone, and the snapshot says so. */
    const spawned = await socketRpc(world, "sessions.spawn", {
      contextId: "workers",
      displayName: "worker one",
      launch: { executable: "pi" },
    })
    await client.sessions.rename(spawned.id as string, { displayName: "renamed from the phone" })
    await waitFor(() => {
      const state = client.getState()
      const session = state.snapshot?.contexts
        .flatMap((context) => context.sessions)
        .find((candidate) => candidate.id === spawned.id)
      expect(session?.displayName).toBe("renamed from the phone")
    }, { timeout: 10_000 })

    /* Revoked on the desktop: the phone's next word meets 401 and the client
       says why — the pairing screen's cue. */
    await socketRpc(world, "devices.revoke", { id: deviceId })
    await client.sessions.rename(spawned.id as string, { displayName: "once more" }).catch(() => {})
    await waitFor(() => {
      const state = client.getState()
      expect(state.status === "unavailable" && state.issue.code).toBe(DEVICE_UNPAIRED_CODE)
    }, { timeout: 10_000 })
  }, 40_000)

  test("keeps the phone's last context visible and inert through an outage, then restores its actions after reconnect", async () => {
    const world = await openWorld()
    await socketRpc(world, "sessions.spawn", {
      contextId: "workers",
      displayName: "worker one",
      launch: { executable: "pi" },
    })
    const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
    const clock = manualTimers(settle)
    const { client, network } = await openPairedPhone(world, clock.timers)

    document.documentElement.dataset.shell = "mobile"
    /* The phone's width (screen.ts: < 700) — the tests' world is a 1440
       desktop otherwise (slice 5, one code path). */
    setScreenWidth(390)
    screenStops.push(installScreenMark())
    const view = render(createElement(TendApp, { client }))
    /* The phone's Home is the sidebar (page 3 M2, one code path): the
       context's title press opens its page. */
    await waitFor(() => expect(view.getByRole("button", { name: "Workers" })).toBeDefined(), { timeout: 10_000 })
    fireEvent.click(view.getByRole("button", { name: "Workers" }))
    const main = view.getByRole("main")
    await waitFor(() => expect(main.textContent).toContain("worker one"))
    /* The kit's default interior: the session is a row; its verbs live on
       the header's ⋯ once it is open. */
    const row = view.getByText("worker one")
    expect(main.textContent).toContain("Workers")

    await act(async () => {
      network.disconnect()
      await settle()
    })
    await waitFor(() => expect(clock.pending()).toContain(REOPEN_LADDER_MS[0]))
    for (let step = 0; step < REOPEN_LADDER_MS.length; step += 1) {
      await act(async () => {
        await clock.fire()
      })
    }

    /* h8: the last board stays, dimmed and inert, under one banner with
       Retry — the daemon's sentence is the banner's tooltip. */
    await waitFor(() => expect(view.getByRole("alert").textContent).toContain("daemon lost"))
    expect(view.getByRole("alert").getAttribute("title")).toContain("Reconnecting")
    expect(main.getAttribute("aria-disabled")).toBe("true")
    expect(main.textContent).toContain("worker one")
    expect(row.closest("[inert]")).not.toBeNull()

    const retry = view.getByRole("button", { name: "Retry" })
    expect(retry.closest("[inert]")).toBeNull()
    expect((retry as HTMLButtonElement).disabled).toBe(false)

    /* An inert stage takes no press: the row does not open a session pane. */
    const writesBefore = postsTo(network.calls, "/v1/rpc/sessions.kill").length
    fireEvent.click(row)
    expect(view.container.querySelector("[data-page-header] [aria-label='More']")).toBeNull()
    expect(postsTo(network.calls, "/v1/rpc/sessions.kill")).toHaveLength(writesBefore)

    /* A person's explicit Retry must be as safe as the quiet ladder: the
       remembered screen cannot blink away while that attempt is offline. */
    const proofsBeforeRetry = postsTo(network.calls, "/v1/session").length
    await act(async () => {
      fireEvent.click(retry)
    })
    await waitFor(() => {
      expect(postsTo(network.calls, "/v1/session")).toHaveLength(proofsBeforeRetry + 1)
      expect(clock.pending()).toContain(REOPEN_LADDER_MS[0])
    })
    expect(main.getAttribute("aria-disabled")).toBe("true")
    expect(main.textContent).toContain("worker one")
    expect(view.getByRole("alert").textContent).toContain("daemon lost")

    const proofsBeforeReconnect = postsTo(network.calls, "/v1/session").length
    network.reconnect()
    await act(async () => {
      await clock.fire()
    })
    await waitFor(() => expect(client.getState().status).toBe("ready"), {
      timeout: 10_000,
    })
    expect(main.hasAttribute("aria-disabled")).toBe(false)
    expect(view.queryByRole("alert")).toBeNull()
    expect(main.textContent).toContain("worker one")
    expect(postsTo(network.calls, "/v1/session")).toHaveLength(proofsBeforeReconnect)

    /* Back: the row opens, the header's ⋯ offers Kill, Kill asks first; the
       verb posts and the snapshot answers it. */
    fireEvent.click(view.getByText("worker one"))
    const headerMore = () => view.container.querySelector("[data-page-header] [aria-label='More']") as HTMLElement | null
    await waitFor(() => expect(headerMore()).not.toBeNull())
    fireEvent.click(headerMore()!)
    fireEvent.click(view.getByRole("menuitem", { name: "Kill…" }))
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Kill" }))
    })
    await waitFor(() => expect(postsTo(network.calls, "/v1/rpc/sessions.kill")).toHaveLength(writesBefore + 1), { timeout: 10_000 })
    await waitFor(() => {
      const sessions = client.getState().snapshot?.contexts.flatMap((context) => context.sessions) ?? []
      expect(sessions.some((candidate) => candidate.displayName === "worker one" && candidate.alive)).toBe(false)
    }, { timeout: 10_000 })
    expect(postsTo(network.calls, "/v1/pair")).toHaveLength(1)
  }, 40_000)
})

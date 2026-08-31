import "../ui/src/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render, waitFor } from "@testing-library/react"
import { mkdir, mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createElement } from "react"

import { TendApp } from "../ui/src/App"
import {
  createDeviceCredentialPort,
  createMemoryKeyVault,
  createSessionPort,
  type DeviceStore,
  type StoredDevice,
} from "../ui/src/device-credential"
import { createPageTendClient, DEVICE_UNPAIRED_CODE } from "../ui/src/page-client"
import { installScreenMark } from "../ui/src/screen"
import { startContextHosting, type ContextHost } from "./context-hosting"
import { startDaemonServer, type DaemonServer } from "./daemon-server"
import { createPhoneGateway, gatewayDocumentAt, type PhoneGateway } from "./phone-gateway"
import { buildProcedures, makeActionProcedureResolver } from "./procedures"
import { createSessionHost, type SessionHost } from "./session-host"
import { openStateWriter, type StateWriter } from "./state-writer"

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

afterEach(async () => {
  cleanup()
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
  const writer = await openStateWriter({ stateDirectory })
  const sessions = createSessionHost({ writer, socketPath })
  const host = startContextHosting({ contextsRoot, stateDirectory, writer, pollIntervalMs: 0, sessions })
  sessions.wireHosting(host)
  const gateway = await createPhoneGateway({
    document: gatewayDocumentAt(stateDirectory),
    addresses: () => [{ kind: "lan", address: "127.0.0.1" }],
  })
  const server = await startDaemonServer({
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
const pageFetch = (base: string) => {
  let cookie: string | undefined
  return async (input: string, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers)
    if (cookie !== undefined) headers.set("cookie", cookie)
    const response = await fetch(new URL(input, base).href, { ...init, headers })
    const set = response.headers.get("set-cookie")
    if (set !== null) cookie = set.split(";")[0]
    return response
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

describe("the phone's walking skeleton", () => {
  test("a context on disk renders on a paired phone through the real arm, a verb round-trips, a revoke lands on the pairing sentence", async () => {
    const world = await openWorld()
    const { url } = await socketRpc(world, "gateway.configure", { enabled: true })
    const base = url as string
    const doFetch = pageFetch(base)

    /* Pair through the front door: the code minted on the socket, exchanged
       on the arm by the page's own credential (the http path — a secret). */
    const minted = await socketRpc(world, "devices.pair")
    const code = (minted.code as { code: string }).code
    const credential = createDeviceCredentialPort({
      subtle: undefined,
      vault: createMemoryKeyVault(),
      store: memoryStore(),
    })
    const enrolment = await credential.enrol()
    const paired = await doFetch("/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, name: "the skeleton's phone" }),
    })
    expect(paired.status).toBe(200)
    const answer = (await paired.json()) as { deviceId: string; token?: string }
    const device = await enrolment.remember(answer.deviceId, answer.token)

    const client = createPageTendClient({
      fetch: doFetch,
      session: createSessionPort({ fetch: doFetch, credential, device }),
    })
    /* The phone entry's two marks: the shell, and the screen read stamped
       for the stylesheet. */
    document.documentElement.dataset.shell = "mobile"
    installScreenMark()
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
    await client.sessions.rename(spawned.id as string, "renamed from the phone")
    await waitFor(() => {
      const state = client.getState()
      const session = state.snapshot?.contexts
        .flatMap((context) => context.sessions)
        .find((candidate) => candidate.id === spawned.id)
      expect(session?.displayName).toBe("renamed from the phone")
    }, { timeout: 10_000 })

    /* Revoked on the desktop: the phone's next word meets 401 and the client
       says why — the pairing screen's cue. */
    await socketRpc(world, "devices.revoke", { id: answer.deviceId })
    await client.sessions.rename(spawned.id as string, "once more").catch(() => {})
    await waitFor(() => {
      const state = client.getState()
      expect(state.status === "unavailable" && state.issue.code).toBe(DEVICE_UNPAIRED_CODE)
    }, { timeout: 10_000 })
  }, 40_000)
})

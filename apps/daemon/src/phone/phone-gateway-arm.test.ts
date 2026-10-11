import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { realClock } from "../runtime/timers"
import { testRandom } from "../test-support/ids"
import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { afterEach, describe, expect, test } from "bun:test"
import { webcrypto } from "node:crypto"
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { startDaemonServer, type DaemonServer, type Procedure } from "../transport/daemon-server"
import { digestEncodedStationTransferFiles } from "../stations/station-transfer"
import {
  createPhoneGateway,
  gatewayDocumentAt,
  GATEWAY_RESPONSE_BOUND,
  PHONE_APP_MISSING_SENTENCE,
  PLAIN_REFUSED_SENTENCE,
  type ArmListen,
  type PhoneGateway,
} from "./phone-gateway"
import {
  LINE_AUDIENCE_HEADER,
  sessionProofMessage,
  type LineAudience,
} from "../../../../packages/protocol/src/phone-gateway-wire"
import { PHONE_PAGE_CSP, phoneAppFromDirectory } from "./phone-app"
import { LineClosed, openSealedLine, type SealedLine, type SealSocket } from "./seal-client"
import { mintSealKey, sealFingerprint } from "./seal"
import { SEAL_REFUSED_CODE } from "./sealed-door"
import { buildProcedures } from "../transport/procedures"
import type { RemoteHostingController } from "../machines/remote-hosting"
import { createSessionHost, type SessionHost } from "../sessions/session-host"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { NO_ATTACHMENTS, TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"

const running: Array<{
  server: DaemonServer
  writer: StateWriter
  sessions: SessionHost
  gateway: PhoneGateway
}> = []

const openLines: SealedLine[] = []

afterEach(async () => {
  for (const line of openLines.splice(0)) line.close()
  for (const { server, writer, sessions, gateway } of running.splice(0)) {
    await Promise.all([server.stop(), sessions.stop(), gateway.stop()])
    await runtime.dispose(); await writer.close()
  }
})

const world = async (
  options: {
    phoneApp?: boolean
    extra?: Record<string, Procedure>
    keepaliveMs?: number
    remoteHosting?: RemoteHostingController
    machineLines?: () => Promise<readonly { machineId: string; routeId: string; fingerprint: string; line: string }[]>
  } = {},
) => {
  const directory = await mkdtemp(join(tmpdir(), "tend-gateway-arm-"))
  const socketPath = join(directory, "tend.sock")
  const clock = testClock({ startsAt: 0 })
  await writeFile(join(directory, "gateway.json"), JSON.stringify({ enabled: false, port: 0 }))
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath })
  let phoneApp
  if (options.phoneApp === true) {
    const dist = join(directory, "dist-mobile")
    await mkdir(join(dist, "assets"), { recursive: true })
    await writeFile(join(dist, "index.html"), "<html><head><title>Tend</title></head><body><h1>Tend on a phone</h1></body></html>")
    await writeFile(join(dist, "assets", "app-1.js"), "export {}")
    phoneApp = phoneAppFromDirectory(dist)
  }
  const gateway = await createPhoneGateway({ lan: "on", now: clock.now, random: testRandom(0), randomId: testIds(0), timers: clock.timers,
    scope: runtime.scope("services"),
    document: gatewayDocumentAt(directory),
    addresses: () => [{ kind: "lan", address: "127.0.0.1" }],
    ...(options.machineLines === undefined ? {} : { machineLines: options.machineLines }),
    ...(phoneApp === undefined ? {} : { phoneApp }),
  })
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
    randomId: TEST_IDS,
    clock,
    scope: runtime.scope("services"),
    socketPath,
    writer,
    procedures: {
      ...buildProcedures({
        sessions,
        sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
        drawStation: async () => {},
        actionTools: () => [],
        releaseMachinePin: async () => {}, restartStation: async () => {},
        reloadStation: async () => ({ fingerprint: "unused", revision: 0 }),
        gateway,
        ...(options.remoteHosting === undefined
          ? {}
          : { remoteHosting: options.remoteHosting }),
      }),
      ...options.extra,
    },
    resolveAgent: (token) => sessions.resolveAgent(token),
    ...(options.keepaliveMs === undefined ? {} : { keepaliveMs: options.keepaliveMs }),
  })
  await gateway.open(server.arm)
  running.push({ server, writer, sessions, gateway })

  const socketRpc = async (name: string, body: Record<string, unknown> = {}) => {
    const response = await fetch(`http://tend.local/v1/rpc/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      unix: socketPath,
    })
    return { status: response.status, body: (await response.json()) as Record<string, unknown> }
  }
  const enable = async () => {
    const { body } = await socketRpc("gateway.configure", { enabled: true })
    return `http://${body.address}:${body.port}`
  }
  return { directory, socketPath, socketRpc, enable, gateway, writer, clock }
}

const plain = (base: string, pathname: string, init: RequestInit = {}) =>
  fetch(`${base}${pathname}`, init)

const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

const rpcOn = (line: SealedLine, name: string, body: object, headers: Record<string, string> = {}) =>
  line.fetch(`/v1/rpc/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })

const pairPhone = async (it: Awaited<ReturnType<typeof world>>) => {
  const { body: minted } = await it.socketRpc("devices.pair")
  const code = (minted.code as { code: string }).code
  const outcome = await it.gateway.pair(code, "Brian's phone")
  expect(outcome.kind).toBe("paired")
  if (outcome.kind !== "paired") throw new Error("The in-process pairing was refused.")
  return { token: outcome.token!, deviceId: outcome.deviceId }
}

const sealedArm = async (it: Awaited<ReturnType<typeof world>>): Promise<SealedLine> => {
  const status = it.gateway.status()
  const lan = status.lines.find((candidate) => candidate.kind === "lan")!
  const socket = new WebSocket(lan.url) as unknown as SealSocket
  const line = await openSealedLine({ timers: realClock, socket, fingerprint: status.fingerprint! })
  openLines.push(line)
  return line
}

describe("the gateway arm", () => {
  test("a secret-holding LAN phone is not handed machine routes", async () => {
    let catalogReads = 0
    const it = await world({ machineLines: async () => { catalogReads++; return [{ machineId: "brian@devbox", routeId: "c".repeat(26), fingerprint: "a".repeat(32), line: `wss://relay.example/i/${"b".repeat(26)}/m/${"c".repeat(26)}/pipe` }] } })
    await it.enable()
    const line = await sealedArm(it)
    const paired = await pairPhone(it)
    const lines = await line.fetch("/v1/lines", { headers: bearer(paired.token) })
    expect(lines.status).toBe(200)
    expect(await lines.json()).not.toHaveProperty("machines")
    expect(catalogReads).toBe(0)
  })

  test("off, nothing listens; on, the arm answers only through its sealed line", async () => {
    const it = await world()
    const { body: off } = await it.socketRpc("gateway.status")
    expect(off).toMatchObject({ enabled: false, listening: false, code: null })

    const base = await it.enable()
    expect(base).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    const { body: on } = await it.socketRpc("gateway.status")
    expect(on).toMatchObject({ enabled: true, listening: true, address: "127.0.0.1" })
    expect(on.port).not.toBe(0)
    expect((on.code as { url: string | null }).url).toBeNull()

    const refused = await plain(base, "/v1/health")
    expect(refused.status).toBe(426)
    expect(await refused.text()).toBe(PLAIN_REFUSED_SENTENCE)
    const line = await sealedArm(it)
    const health = await line.fetch("/v1/health")
    expect(health.status).toBe(200)
    expect(await health.json()).toMatchObject({ status: "ready", buildId: TEND_BUILD_ID, gateway: true })

    await it.socketRpc("gateway.configure", { enabled: false })
    await expect(plain(base, "/v1/health")).rejects.toThrow()
    await it.enable()
    const again = await sealedArm(it)
    expect((await again.fetch("/v1/health")).status).toBe(200)
  })

  test("no device, no answer: bare, agent bearers and unknown tokens all get 401", async () => {
    const it = await world()
    await it.enable()
    const line = await sealedArm(it)
    for (const headers of [
      {},
      bearer("0123456789abcdef0123456789abcdef"),
      bearer("0".repeat(48)),
      { authorization: "Basic nope" },
    ]) {
      const stream = await line.fetch("/v1/board/stream", { headers })
      expect(stream.status).toBe(401)
      expect(await stream.json()).toEqual({
        error: { code: "device-unpaired", message: "This phone is not paired with Tend." },
      })
      const rpc = await rpcOn(line, "tools", {}, headers)
      expect(rpc.status).toBe(401)
    }
    expect((await rpcOn(line, "sessions.archived", {})).status).toBe(401)
    expect((await line.fetch("/v1/views/prs/abc")).status).toBe(401)
  })

  test("pairing: the code from the socket buys a keyed device on the sealed arm, once", async () => {
    const it = await world()
    await it.enable()
    const line = await sealedArm(it)
    const { body: minted } = await it.socketRpc("devices.pair")
    const code = (minted.code as { code: string; url: string | null })
    expect(code.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    expect(code.url).toBeNull()

    const key = await deviceKey()
    const wrong = await line.fetch("/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "AAAA-AAAA", name: "someone", publicKey: key.publicKey }),
    })
    expect(wrong.status).toBe(403)
    expect(await wrong.json()).toEqual({
      error: { code: "pair-refused", message: "That code did not pair." },
    })

    const pairing = await line.fetch("/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: code.code, name: "Brian's phone", publicKey: key.publicKey }),
    })
    expect(pairing.status).toBe(200)
    const paired = (await pairing.json()) as { deviceId: string; token?: string }
    expect(paired.token).toBeUndefined()

    const { body: status } = await it.socketRpc("gateway.status")
    expect(status.code).toBeNull()
    expect(status.devices).toEqual([
      expect.objectContaining({ id: paired.deviceId, name: "Brian's phone" }),
    ])
    const replay = await line.fetch("/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: code.code, name: "again", publicKey: key.publicKey }),
    })
    expect(replay.status).toBe(403)
  })

  test("five wrong codes burn the desk: 429 until a new code is minted", async () => {
    const it = await world()
    await it.enable()
    const line = await sealedArm(it)
    await it.socketRpc("devices.pair")
    const key = await deviceKey()
    const guess = () =>
      line.fetch("/v1/pair", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: "AAAA-AAAA", name: "x", publicKey: key.publicKey }),
      })
    for (let attempt = 0; attempt < 4; attempt += 1) expect((await guess()).status).toBe(403)
    const burnt = await guess()
    expect(burnt.status).toBe(429)
    expect(await burnt.json()).toEqual({
      error: { code: "pair-burnt", message: "Too many wrong codes — make a new one on the desktop." },
    })
    expect((await guess()).status).toBe(429)
    await it.socketRpc("devices.pair")
    expect((await guess()).status).toBe(403)
  })

  test("a revoked phone is a stranger again", async () => {
    const it = await world()
    await it.enable()
    const line = await sealedArm(it)
    const paired = await pairPhone(it)
    expect((await rpcOn(line, "tools", {}, bearer(paired.token))).status).toBe(200)
    const stream = await line.fetch("/v1/board/stream", { headers: bearer(paired.token) })
    const reader = stream.body!.getReader()
    expect((await reader.read()).done).toBe(false)
    const { body: revoked } = await it.socketRpc("devices.revoke", { id: paired.deviceId })
    expect(revoked.devices).toEqual([])
    expect((await rpcOn(line, "tools", {}, bearer(paired.token))).status).toBe(401)
    await it.writer.write((document) => ({
      ...document,
      stations: [...document.stations],
    }))
    let ended = false
    while (!ended) ended = (await reader.read()).done
    expect(ended).toBe(true)
  })

  test("pairing without a JSON body is refused before the desk hears the code", async () => {
    const it = await world()
    await it.enable()
    const line = await sealedArm(it)
    await it.socketRpc("devices.pair")
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const notJson = await line.fetch("/v1/pair", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: JSON.stringify({ code: "AAAA-AAAA", name: "x" }),
      })
      expect(notJson.status).toBe(415)
    }
    const key = await deviceKey()
    const guess = await line.fetch("/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "AAAA-AAAA", name: "x", publicKey: key.publicKey }),
    })
    expect(guess.status).toBe(403)
  })

  test("a paired phone calls as itself: a device, named by its pairing", async () => {
    const it = await world({
      extra: {
        "probe.caller": async (_input, execution) => ({ caller: execution?.caller ?? null }),
      },
    })
    await it.enable()
    const line = await sealedArm(it)
    const paired = await pairPhone(it)
    const response = await rpcOn(line, "probe.caller", {}, bearer(paired.token))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      caller: { kind: "device", deviceId: paired.deviceId, name: "Brian's phone" },
    })
    const { body } = await it.socketRpc("probe.caller")
    expect(body).toEqual({ caller: null })
  })

  test("the gateway's own procedures never answer on the arm", async () => {
    const it = await world()
    await it.enable()
    const line = await sealedArm(it)
    const paired = await pairPhone(it)
    for (const name of ["gateway.status", "gateway.configure", "devices.pair", "devices.revoke"]) {
      const response = await rpcOn(line, name, {}, bearer(paired.token))
      expect(response.status).toBe(400)
      expect(((await response.json()) as { error: { message: string } }).error.message).toBe(
        "The phone gateway is the desktop's alone.",
      )
    }
  })

  test("remote deployment answers the desktop socket but never a paired phone", async () => {
    const hosted: Array<{ readonly name: string; readonly input: object }> = []
    const remoteHosting: RemoteHostingController = {
      ready: async () => {},
      source: async () => undefined,
      publishedGeneration: async () => undefined,
      syncCarry: async () => { throw new Error("This fixture holds no carry.") },
      activateCarry: async () => { throw new Error("This fixture holds no carry.") },
      sync: async (input) => {
        hosted.push({ name: "host.sync", input })
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint: null,
        }
      },
      activate: async (input) => {
        hosted.push({ name: "host.activate", input })
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          revision: 1,
        }
      },
      stop: async () => {},
    }
    const it = await world({ remoteHosting })
    await it.enable()
    const line = await sealedArm(it)
    const paired = await pairPhone(it)
    const files = [{ path: "tend.station.ts", contents: "c291cmNl" }]
    const sync = {
      machineId: "brian@dev.internal",
      stationId: "workers",
      fingerprint: "fp-1",
      transferDigest: digestEncodedStationTransferFiles(files),
      files,
    }
    const activate = {
      machineId: sync.machineId,
      stationId: sync.stationId,
      fingerprint: sync.fingerprint,
      transferDigest: sync.transferDigest,
    }

    expect((await rpcOn(line, "tools", {}, bearer(paired.token))).status).toBe(200)
    for (const [name, input] of [
      ["host.sync", sync],
      ["host.activate", activate],
    ] as const) {
      const response = await rpcOn(line, name, input, bearer(paired.token))
      expect(response.status).toBe(400)
      expect(((await response.json()) as { error: { message: string } }).error.message).toBe(
        "Remote station deployment is the desktop's alone.",
      )
    }
    expect(hosted).toEqual([])

    const synced = await it.socketRpc("host.sync", sync)
    expect(synced.status).toBe(200)
    expect(synced.body).toMatchObject({ fingerprint: "fp-1", activeFingerprint: null })
    const activated = await it.socketRpc("host.activate", activate)
    expect(activated.status).toBe(200)
    expect(activated.body).toMatchObject({ fingerprint: "fp-1", revision: 1 })
    expect(hosted.map(({ name }) => name)).toEqual(["host.sync", "host.activate"])
  })

  test("the phone app is served at /, hashed assets immutable, or a sentence without one", async () => {
    const without = await world()
    await without.enable()
    const bare = await sealedArm(without)
    const missing = await bare.fetch("/")
    expect(missing.status).toBe(503)
    expect(await missing.text()).toBe(PHONE_APP_MISSING_SENTENCE)

    const it = await world({ phoneApp: true })
    await it.enable()
    const line = await sealedArm(it)
    const index = await line.fetch("/")
    expect(index.status).toBe(200)
    expect(index.headers.get("content-type")).toBe("text/html; charset=utf-8")
    expect(index.headers.get("cache-control")).toBe("no-store")
    expect(index.headers.get("content-security-policy")).toBe(PHONE_PAGE_CSP)
    expect(await index.text()).toContain("<h1>Tend on a phone</h1>")
    const asset = await line.fetch("/assets/app-1.js")
    expect(asset.headers.get("content-security-policy")).toBeNull()
    expect(asset.headers.get("cache-control")).toBe("public, max-age=31536000, immutable")
    expect((await line.fetch("/nothing.js")).status).toBe(404)
    expect((await line.fetch("/", { method: "POST" })).status).toBe(405)
    expect((await line.fetch("/v1/board/stream")).status).toBe(401)
  })

  test("the arm's bounds: a 64 KiB body is refused, a 1 MiB answer is refused", async () => {
    const it = await world({
      extra: {
        big: async () => ({ text: "x".repeat(GATEWAY_RESPONSE_BOUND) }),
        small: async () => ({ ok: true }),
      },
    })
    await it.enable()
    const line = await sealedArm(it)
    const paired = await pairPhone(it)
    const oversized = await rpcOn(
      line,
      "small",
      { padding: "p".repeat(64 * 1024) },
      bearer(paired.token),
    )
    expect(oversized.ok).toBe(false)
    const big = await rpcOn(line, "big", {}, bearer(paired.token))
    expect(big.status).toBe(400)
    expect(await big.json()).toEqual({
      error: { message: "The answer is larger than the phone gateway carries." },
    })
    const small = await rpcOn(line, "small", {}, bearer(paired.token))
    expect(await small.json()).toEqual({ ok: true })
  })
  const deviceKey = async () => {
    const pair = await webcrypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign", "verify"],
    )
    const exported = await webcrypto.subtle.exportKey("jwk", pair.publicKey)
    const publicKey = { kty: "EC", crv: "P-256", x: exported.x, y: exported.y }
    const signOver = async (message: string) =>
      Buffer.from(
        await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(message)),
      ).toString("base64url")
    const sign = async (nonce: string, deviceId: string, ts: number, audience: LineAudience) => ({
      kind: "signature",
      version: 2,
      nonce,
      ts,
      route: audience.route,
      fingerprint: audience.fingerprint,
      signature: await signOver(sessionProofMessage(nonce, deviceId, ts, audience)),
    })
    const signFirstVersion = async (nonce: string, deviceId: string, ts: number) => ({
      kind: "signature",
      nonce,
      ts,
      signature: await signOver(`${nonce}.${deviceId}.${ts}`),
    })
    return { publicKey, sign, signFirstVersion }
  }

  const cookieOf = (response: Response): string => {
    const line = response.headers.get("set-cookie") ?? ""
    const match = /tend_session=([0-9a-f]{64})/.exec(line)
    expect(match).not.toBeNull()
    return `tend_session=${match![1]}`
  }

  test("a key-holding phone: pair with a public key, prove with a signature, ride a cookie", async () => {
    const machine = { machineId: "brian@devbox", routeId: "c".repeat(26), fingerprint: "a".repeat(32), line: `wss://relay.example/i/${"b".repeat(26)}/m/${"c".repeat(26)}/pipe` }
    const it = await world({ machineLines: async () => [machine] })
    await it.enable()
    const line = await sealedArm(it)
    const key = await deviceKey()
    const { body: minted } = await it.socketRpc("devices.pair")
    const code = (minted.code as { code: string }).code
    const pairing = await line.fetch("/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, name: "Brian's iPad", publicKey: key.publicKey }),
    })
    expect(pairing.status).toBe(200)
    const paired = (await pairing.json()) as { deviceId: string; token?: string }
    expect(paired.token).toBeUndefined()
    const onDisk = await readFile(join(it.directory, "gateway.json"), "utf8")
    expect(onDisk).toContain(String(key.publicKey.x))
    expect(onDisk).not.toContain("tokenDigest")

    const audience = { route: "home", fingerprint: it.gateway.status().fingerprint! }
    const challenge = async () => {
      const answer = await line.fetch("/v1/session/nonce")
      expect(answer.headers.get(LINE_AUDIENCE_HEADER)).toBeNull()
      return { nonce: ((await answer.json()) as { nonce: string }).nonce, audience }
    }
    const offer = (proof: object) => line.fetch("/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: paired.deviceId, proof }),
    })
    const codeOf = async (answer: Response) => ((await answer.json()) as { error: { code: string } }).error.code
    const first = await challenge()
    expect(first.audience).toEqual({ route: "home", fingerprint: it.gateway.status().fingerprint! })
    const wrongKey = await deviceKey()
    const forged = await offer(await wrongKey.sign(first.nonce, paired.deviceId, it.clock.now(), first.audience))
    expect(forged.status).toBe(403)
    expect(await codeOf(forged)).toBe("session-refused")
    const elsewhere = [
      { route: "cdefghijklmnopqrstuvwxyzab", fingerprint: first.audience.fingerprint },
      { route: "home", fingerprint: "a".repeat(32) === first.audience.fingerprint ? "b".repeat(32) : "a".repeat(32) },
    ]
    for (const audience of elsewhere) {
      const { nonce } = await challenge()
      const refused = await offer(await key.sign(nonce, paired.deviceId, it.clock.now(), audience))
      expect(refused.status).toBe(403)
      expect(await codeOf(refused)).toBe("session-refused")
    }
    const outdated = await offer(await key.signFirstVersion((await challenge()).nonce, paired.deviceId, it.clock.now()))
    expect(outdated.status).toBe(426)
    expect(await codeOf(outdated)).toBe("session-proof-outdated")

    const fresh = await challenge()
    const opened = await offer(await key.sign(fresh.nonce, paired.deviceId, it.clock.now(), fresh.audience))
    expect(opened.status).toBe(200)
    const setCookie = opened.headers.get("set-cookie") ?? ""
    expect(setCookie).toContain("HttpOnly")
    expect(setCookie).toContain("SameSite=Strict")
    expect(setCookie).toContain("Path=/v1")
    expect(setCookie).not.toContain("Secure")
    const cookie = cookieOf(opened)
    const lines = await line.fetch("/v1/lines", { headers: { cookie } })
    expect(await lines.json()).toMatchObject({ machines: [machine] })

    expect((await rpcOn(line, "tools", {}, { cookie })).status).toBe(200)
    const stream = await line.fetch("/v1/board/stream", { headers: { cookie } })
    expect(stream.status).toBe(200)
    const reader = stream.body!.getReader()
    expect((await reader.read()).done).toBe(false)
    await it.socketRpc("devices.revoke", { id: paired.deviceId })
    const after = await rpcOn(line, "tools", {}, { cookie })
    expect(after.status).toBe(401)
    expect(((await after.json()) as { error: { code: string } }).error.code).toBe("session-expired")
    const renew = await challenge()
    const refused = await offer(await key.sign(renew.nonce, paired.deviceId, it.clock.now(), renew.audience))
    expect(refused.status).toBe(401)
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe("device-unpaired")
    await reader.cancel()
  })

  test("a secret-holding phone proves with its secret; a stale cookie says session-expired", async () => {
    const it = await world()
    await it.enable()
    const line = await sealedArm(it)
    const paired = await pairPhone(it)
    const opened = await line.fetch("/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: paired.deviceId, proof: { kind: "secret", secret: paired.token } }),
    })
    expect(opened.status).toBe(200)
    expect(opened.headers.get("set-cookie")).not.toContain("Secure")
    const cookie = cookieOf(opened)
    expect((await rpcOn(line, "tools", {}, { cookie })).status).toBe(200)
    const stale = await rpcOn(line, "tools", {}, { cookie: `tend_session=${"0".repeat(64)}` })
    expect(stale.status).toBe(401)
    expect(((await stale.json()) as { error: { code: string } }).error.code).toBe("session-expired")
    const wrong = await line.fetch("/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: paired.deviceId, proof: { kind: "secret", secret: "1".repeat(48) } }),
    })
    expect(wrong.status).toBe(403)
    const stranger = await line.fetch("/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: "nobody", proof: { kind: "secret", secret: paired.token } }),
    })
    expect(stranger.status).toBe(401)
  })

  test("a request naming another origin never rides the cookie", async () => {
    const it = await world()
    await it.enable()
    const line = await sealedArm(it)
    const paired = await pairPhone(it)
    const opened = await line.fetch("/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: paired.deviceId, proof: { kind: "secret", secret: paired.token } }),
    })
    const cookie = cookieOf(opened)
    const elsewhere = await rpcOn(line, "tools", {}, { cookie, origin: "https://evil.example" })
    expect(elsewhere.status).toBe(403)
    expect(((await elsewhere.json()) as { error: { code: string } }).error.code).toBe("origin-refused")
    expect((await rpcOn(line, "tools", {}, { cookie, origin: "http://home" })).status).toBe(200)
    expect((await rpcOn(line, "tools", {}, { cookie })).status).toBe(200)
    const key = await deviceKey()
    const foreignPair = await line.fetch("/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://evil.example" },
      body: JSON.stringify({ code: "AAAA-AAAA", name: "x", publicKey: key.publicKey }),
    })
    expect(foreignPair.status).toBe(403)
  })

  test("a quiet stream on the arm stays alive without advancing object sequence", async () => {
    const it = await world({ keepaliveMs: 40 })
    await it.enable()
    const line = await sealedArm(it)
    const paired = await pairPhone(it)
    const stream = await line.fetch("/v1/board/stream", { headers: bearer(paired.token) })
    expect(stream.status).toBe(200)
    const reader = stream.body!.getReader()
    const decoder = new TextDecoder()
    let text = ""
    while (!text.includes("\n\n")) {
      const read = reader.read()
      await it.clock.advance(40)
      const { value, done } = await read
      if (done) break
      text += decoder.decode(value, { stream: true })
    }
    await reader.cancel()
    const lines = text.split("\n").filter((line) => line.length > 0).map((line) => JSON.parse(line) as Record<string, unknown>)
    expect(text).toContain("\n\n")
    expect(lines.map((line) => line.sequence)).toEqual(lines.map((_line, index) => index))
    expect(lines.map(line => line.type)).toEqual(["hello", "status", "snapshot"])
  })

  test("a sealed home refuses keyless pairing without spending the QR code", async () => {
    const it = await world()
    const base = await it.enable()
    const fingerprint = it.gateway.status().fingerprint!
    const socket = new WebSocket(`${base.replace(/^http/, "ws")}/pipe`) as unknown as SealSocket
    const line = await openSealedLine({ timers: realClock,  socket, fingerprint })
    const { body: minted } = await it.socketRpc("devices.pair")
    const code = (minted.code as { code: string }).code

    const keyless = await line.fetch("/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, name: "Unkeyed phone" }),
    })
    expect(keyless.status).toBe(403)
    expect(it.gateway.status().code?.code).toBe(code)
    expect(it.gateway.status().devices).toEqual([])

    const key = await deviceKey()
    const keyed = await line.fetch("/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, name: "Keyed phone", publicKey: key.publicKey }),
    })
    expect(keyed.status).toBe(200)
    expect(await keyed.json()).toEqual({ deviceId: expect.any(String) })
    const peerClosed = new Promise<void>((resolve) => (socket as unknown as WebSocket).addEventListener("close", () => resolve(), { once: true }))
    line.close()
    await peerClosed
  })

  test("the arm's own /pipe: a sealed line to the fingerprint the status names, the same door behind it", async () => {
    const it = await world({ phoneApp: true })
    const base = await it.enable()
    const status = it.gateway.status()
    expect(status.fingerprint).toMatch(/^[a-z2-7]{32}$/)
    expect(status.lines).toEqual([{ kind: "lan", url: `${base.replace(/^http/, "ws")}/pipe` }])
    expect((await plain(base, "/pipe")).status).toBe(426)

    const socket = new WebSocket(`${base.replace(/^http/, "ws")}/pipe`) as unknown as SealSocket
    const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers, socket, fingerprint: status.fingerprint! })
    const stranger = await line.fetch("/v1/rpc/tools", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
    expect(stranger.status).toBe(401)
    const challenge = await line.fetch("/v1/session/nonce")
    expect(challenge.status).toBe(200)
    expect(challenge.headers.get(LINE_AUDIENCE_HEADER)).toBeNull()
    const paired = await pairPhone(it)
    const tools = await line.fetch("/v1/rpc/tools", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${paired.token}` },
      body: "{}",
    })
    expect(tools.status).toBe(200)
    const lines = await line.fetch("/v1/lines", { headers: { authorization: `Bearer ${paired.token}` } })
    expect(lines.status).toBe(200)
    expect(await lines.json()).toEqual({ fingerprint: status.fingerprint, lines: status.lines })
    expect(it.gateway.status().devices[0]?.lastSeenVia).toBe("home")
    const stream = await line.fetch("/v1/board/stream", { headers: { authorization: `Bearer ${paired.token}` } })
    expect(stream.headers.get("content-type")).toContain("application/x-ndjson")
    const reader = stream.body!.getReader()
    const first = new TextDecoder().decode((await reader.read()).value)
    expect(first).toContain("hello")
    await reader.cancel()
    const peerClosed = new Promise<void>((resolve) => (socket as unknown as WebSocket).addEventListener("close", () => resolve(), { once: true }))
    line.close()
    await peerClosed
    await it.gateway.stop()
    expect((socket as unknown as WebSocket).readyState).toBe(WebSocket.CLOSED)
    await expect(plain(base, "/v1/health")).rejects.toThrow()
  })

  for (const kind of ["refused", "live"] as const) test(`a ${kind} sealed pipe retires its native listener and drains siblings`, async () => {
    const retiringRuntime = createDaemonRuntime()
    const clock = testClock({ startsAt: 0 })
    let siblingClosed = false
    retiringRuntime.scope("services").child(() => { siblingClosed = true })
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-refused-"))
    await writeFile(join(directory, "gateway.json"), JSON.stringify({ enabled: true, port: 0 }))
    const gateway = await createPhoneGateway({ lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
      scope: retiringRuntime.scope("services"),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "127.0.0.1" }],
    })
    await gateway.open({ health: () => Response.json({ status: "ready" }), wire: async () => new Response(null, { status: 404 }) })
    const live = gateway.status()
    const base = `http://${live.address}:${live.port}`
    const other = await mintSealKey(crypto.subtle)
    const wrong = new WebSocket(`${base.replace(/^http/, "ws")}/pipe`) as unknown as SealSocket
    const peerClosed = new Promise<void>((resolve) => (wrong as unknown as WebSocket).addEventListener("close", () => resolve(), { once: true }))
    try {
      const refused = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers, socket: wrong, fingerprint: kind === "refused" ? await sealFingerprint(crypto.subtle, other.publicJwk) : gateway.status().fingerprint! }).catch((error: unknown) => error)
      if (kind === "refused") expect((refused as LineClosed).code).toBe(SEAL_REFUSED_CODE)
      else expect((await (refused as Awaited<ReturnType<typeof openSealedLine>>).fetch("/v1/health")).status).toBe(200)
      await expect(retiringRuntime.dispose()).resolves.toBeUndefined()
      expect(siblingClosed).toBe(true)
      await peerClosed
      expect((wrong as unknown as WebSocket).readyState).toBe(WebSocket.CLOSED)
      await expect(plain(base, "/v1/health")).rejects.toThrow()
    } finally {
      await retiringRuntime.dispose().catch(() => undefined)
    }
  })

  for (const first of ["timeout", "sibling"] as const) test(`retirement retains listener failures and joins cleanup when ${first} finishes first`, async () => {
    const retiringRuntime = createDaemonRuntime()
    const clock = testClock({ startsAt: 0 })
    const sibling = Promise.withResolvers<void>()
    const siblingStarted = Promise.withResolvers<void>()
    const timeoutOutcome = Promise.withResolvers<void>()
    const timeoutStarted = Promise.withResolvers<void>()
    const failure = new Error("listener close failed")
    const timeout = new Error("The phone listener did not retire within its close bound.")
    let siblingClosed = false
    retiringRuntime.scope("services").own(async () => {
      siblingStarted.resolve()
      await sibling.promise
      siblingClosed = true
    })
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-failed-"))
    await writeFile(join(directory, "gateway.json"), JSON.stringify({ enabled: true, port: 0 }))
    const gateway = await createPhoneGateway({ lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
      scope: retiringRuntime.scope("services"),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.0.2.1" }],
      listen: ({ hostname }) => ({ port: 49152, stop: async () => {
        if (hostname !== "127.0.0.1") throw failure
        timeoutStarted.resolve()
        await timeoutOutcome.promise
      } }),
    })
    try {
      await gateway.open({ health: () => Response.json({ status: "ready" }), wire: async () => new Response(null, { status: 404 }) })
      let settled = false
      const stopping = retiringRuntime.dispose().then(
        () => { settled = true; return undefined },
        (error: unknown) => { settled = true; return error },
      )
      await Promise.all([siblingStarted.promise, timeoutStarted.promise])
      expect(settled).toBe(false)
      if (first === "timeout") timeoutOutcome.reject(timeout)
      else sibling.resolve()
      await Bun.sleep(0)
      expect(settled).toBe(false)
      if (first === "timeout") sibling.resolve()
      else timeoutOutcome.reject(timeout)
      const result = await stopping
      const errors = (error: unknown): unknown[] => error instanceof AggregateError
        ? error.errors.flatMap(errors) : [error]
      expect(result).toBeInstanceOf(AggregateError)
      expect(errors(result)).toEqual([failure, timeout])
      expect(siblingClosed).toBe(true)
      expect(gateway.status().listening).toBe(false)
      expect((await gateway.answerFromAway(new Request("http://home/v1/health"))).status).toBe(503)
    } finally {
      timeoutOutcome.resolve()
      sibling.resolve()
      await retiringRuntime.dispose().catch(() => undefined)
    }
  })

  test("every arm listener answers no plaintext, loopback included", async () => {
    const CANARY = "tend-canary-7f3a9c"
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-plain-"))
    await writeFile(join(directory, "gateway.json"), JSON.stringify({ enabled: true, port: 0 }))
    const bindings: Array<{ hostname: string; fetch: (request: Request) => Promise<Response>; pipe: unknown }> = []
    const listener: ArmListen = (binding) => {
      bindings.push({ hostname: binding.hostname, fetch: binding.fetch, pipe: binding.pipe })
      return { port: 49152, stop: async () => {} }
    }
    const gateway = await createPhoneGateway({ lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
      scope: runtime.scope("services"),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.0.2.1" }, { kind: "ipv6", address: "2001:db8::1" }],
      listen: listener,
    })
    await gateway.open({ health: () => Response.json({ canary: CANARY }), wire: async () => new Response(CANARY) })
    expect(bindings.map((binding) => binding.hostname)).toEqual(["192.0.2.1", "127.0.0.1", "2001:db8::1"])
    for (const binding of bindings) expect(typeof binding.pipe).toBe("function")
    const requests = [
      new Request("http://arm/"),
      new Request("http://arm/v1/health"),
      new Request("http://arm/v1/session/nonce"),
      new Request("http://arm/v1/pair", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: "AAAA-AAAA", name: "x" }),
      }),
      new Request("http://arm/v1/rpc/tools", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${"a".repeat(48)}` },
        body: JSON.stringify({ canary: CANARY }),
      }),
    ]
    for (const binding of bindings) {
      for (const request of requests) {
        const response = await binding.fetch(request.clone())
        expect(response.status).toBe(426)
        const text = await response.text()
        expect(text).toBe(PLAIN_REFUSED_SENTENCE)
        expect(text).not.toContain(CANARY)
      }
    }
    await gateway.stop()
  })

  test("a canary through the arm's sealed line never crosses in plaintext", async () => {
    const CANARY = "tend-canary-7f3a9c"
    const it = await world({ extra: { "canary.echo": async (input) => ({ echoed: input }) } })
    await it.enable()
    const status = it.gateway.status()
    const lan = status.lines.find((candidate) => candidate.kind === "lan")!
    const recorded: Uint8Array[] = []
    const bytesIn = (data: unknown): Uint8Array | undefined => {
      if (data instanceof Uint8Array) return data
      if (data instanceof ArrayBuffer) return new Uint8Array(data)
      return undefined
    }
    const real = new WebSocket(lan.url) as unknown as WebSocket
    const wrapper = {
      get binaryType() { return real.binaryType },
      set binaryType(value: BinaryType) { real.binaryType = value },
      send: (bytes: Uint8Array) => { recorded.push(bytes); real.send(bytes) },
      close: (code?: number, reason?: string) => real.close(code, reason),
      addEventListener: (type: string, listener: (event: unknown) => void) => {
        if (type === "message") {
          real.addEventListener("message", (event) => {
            const bytes = bytesIn((event as MessageEvent).data)
            if (bytes !== undefined) recorded.push(bytes)
            listener(event)
          })
          return
        }
        real.addEventListener(type as "open", listener as unknown as () => void)
      },
    } as unknown as SealSocket
    const line = await openSealedLine({ timers: realClock, socket: wrapper, fingerprint: status.fingerprint! })
    openLines.push(line)
    const paired = await pairPhone(it)
    const answer = await line.fetch("/v1/rpc/canary.echo", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${paired.token}` },
      body: JSON.stringify({ canary: CANARY }),
    })
    expect(answer.status).toBe(200)
    expect(JSON.stringify(await answer.json())).toContain(CANARY)
    const carried = recorded.map((chunk) => new TextDecoder().decode(chunk)).join("")
    expect(carried).not.toContain(CANARY)
    expect(carried).not.toContain("canary.echo")
    expect(carried).not.toContain(paired.token)
  })
})

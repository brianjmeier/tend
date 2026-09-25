import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
/**
 * The phone gateway on the wire: the same routes on a network address,
 * behind a device token — the socket's trust inverted (mobile-app-plan.md
 * §3.1–3.2). Everything here runs on 127.0.0.1 with an ephemeral port.
 */
import { afterEach, describe, expect, test } from "bun:test"
import { webcrypto } from "node:crypto"
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { startDaemonServer, type DaemonServer, type Procedure } from "../transport/daemon-server"
import { digestEncodedContextTransferFiles } from "../contexts/context-transfer"
import {
  createPhoneGateway,
  gatewayDocumentAt,
  GATEWAY_RESPONSE_BOUND,
  PHONE_APP_MISSING_SENTENCE,
  type PhoneGateway,
} from "./phone-gateway"
import {
  decodeLineAudience,
  LINE_AUDIENCE_HEADER,
  sessionProofMessage,
  type LineAudience,
} from "../../../../packages/protocol/src/phone-gateway-wire"
import { phoneAppFromDirectory } from "./phone-app"
import { LineClosed, openSealedLine, type SealSocket } from "./seal-client"
import { mintSealKey, sealFingerprint } from "./seal"
import { SEAL_REFUSED_CODE } from "./sealed-door"
import { buildProcedures } from "../transport/procedures"
import type { RemoteHostingController } from "../machines/remote-hosting"
import { createSessionHost, type SessionHost } from "../sessions/session-host"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"

const running: Array<{
  server: DaemonServer
  writer: StateWriter
  sessions: SessionHost
  gateway: PhoneGateway
}> = []

afterEach(async () => {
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
  /* Port 0: the arm binds an ephemeral port and the status names it. */
  await writeFile(join(directory, "gateway.json"), JSON.stringify({ enabled: false, port: 0 }))
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
  const sessions = createSessionHost({ scope: runtime.scope("services"), writer, socketPath })
  let phoneApp
  if (options.phoneApp === true) {
    const dist = join(directory, "dist-mobile")
    await mkdir(join(dist, "assets"), { recursive: true })
    await writeFile(join(dist, "index.html"), "<html><head><title>Tend</title></head><body><h1>Tend on a phone</h1></body></html>")
    await writeFile(join(dist, "assets", "app-1.js"), "export {}")
    phoneApp = phoneAppFromDirectory(dist)
  }
  const gateway = await createPhoneGateway({
    scope: runtime.scope("services"),
    document: gatewayDocumentAt(directory),
    addresses: () => [{ kind: "lan", address: "127.0.0.1" }],
    ...(options.machineLines === undefined ? {} : { machineLines: options.machineLines }),
    ...(phoneApp === undefined ? {} : { phoneApp }),
  })
  const server = await startDaemonServer({
    scope: runtime.scope("services"),
    socketPath,
    writer,
    procedures: {
      ...buildProcedures({
        sessions,
        drawContext: async () => {},
        actionTools: () => [],
        releaseMachinePin: async () => {},
        reloadContext: async () => ({ fingerprint: "unused", revision: 0 }),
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
    return body.url as string
  }
  return { directory, socketPath, socketRpc, enable, gateway, writer }
}

const arm = (base: string, pathname: string, init: RequestInit = {}) =>
  fetch(`${base}${pathname}`, init)

const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

const rpcOn = (base: string, name: string, body: object, headers: Record<string, string> = {}) =>
  arm(base, `/v1/rpc/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })

/** Pair a phone through the front door: mint on the socket, exchange on the arm. */
const pairPhone = async (it: Awaited<ReturnType<typeof world>>, base: string) => {
  const { body: minted } = await it.socketRpc("devices.pair")
  const code = (minted.code as { code: string }).code
  const response = await arm(base, "/v1/pair", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, name: "Brian's phone" }),
  })
  expect(response.status).toBe(200)
  return (await response.json()) as { token: string; deviceId: string }
}

describe("the gateway arm", () => {
  test("a secret-holding LAN phone is not handed machine routes", async () => {
    let catalogReads = 0
    const it = await world({ machineLines: async () => { catalogReads++; return [{ machineId: "brian@devbox", routeId: "c".repeat(26), fingerprint: "a".repeat(32), line: `wss://relay.example/i/${"b".repeat(26)}/m/${"c".repeat(26)}/pipe` }] } })
    const base = await it.enable()
    const paired = await pairPhone(it, base)
    const lines = await arm(base, "/v1/lines", { headers: bearer(paired.token) })
    expect(lines.status).toBe(200)
    expect(await lines.json()).not.toHaveProperty("machines")
    expect(catalogReads).toBe(0)
  })

  test("off, nothing listens; on, the status names the bound address", async () => {
    const it = await world()
    const { body: off } = await it.socketRpc("gateway.status")
    expect(off).toMatchObject({ enabled: false, listening: false, url: null, code: null })

    const base = await it.enable()
    expect(base).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    const { body: on } = await it.socketRpc("gateway.status")
    expect(on).toMatchObject({ enabled: true, listening: true, url: base, address: "127.0.0.1" })
    expect(on.port).not.toBe(0)
    /* The code is minted; its QR url waits for the home link — a phone is
       never handed the private address. */
    expect((on.code as { url: string | null }).url).toBeNull()

    const health = await arm(base, "/v1/health")
    expect(health.status).toBe(200)
    expect(await health.json()).toMatchObject({ status: "ready", buildId: TEND_BUILD_ID, gateway: true })

    await it.socketRpc("gateway.configure", { enabled: false })
    await expect(arm(base, "/v1/health")).rejects.toThrow()
    const again = await it.enable()
    expect((await arm(again, "/v1/health")).status).toBe(200)
  })

  test("no device, no answer: bare, agent bearers and unknown tokens all get 401", async () => {
    const it = await world()
    const base = await it.enable()
    for (const headers of [
      {},
      bearer("0123456789abcdef0123456789abcdef"),
      bearer("0".repeat(48)),
      { authorization: "Basic nope" },
    ]) {
      const stream = await arm(base, "/v1/board/stream", { headers })
      expect(stream.status).toBe(401)
      expect(await stream.json()).toEqual({
        error: { code: "device-unpaired", message: "This phone is not paired with Tend." },
      })
      const rpc = await rpcOn(base, "tools", {}, headers)
      expect(rpc.status).toBe(401)
    }
    /* The socket's open reads are not open here. */
    expect((await rpcOn(base, "sessions.archived", {})).status).toBe(401)
    expect((await arm(base, "/v1/views/prs/abc")).status).toBe(401)
  })

  test("pairing: the code from the socket buys a token on the arm, once", async () => {
    const it = await world()
    const base = await it.enable()
    const { body: minted } = await it.socketRpc("devices.pair")
    const code = (minted.code as { code: string; url: string | null })
    expect(code.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    expect(code.url).toBeNull()

    const wrong = await arm(base, "/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "AAAA-AAAA", name: "someone" }),
    })
    expect(wrong.status).toBe(403)
    expect(await wrong.json()).toEqual({
      error: { code: "pair-refused", message: "That code did not pair." },
    })

    const paired = await pairPhone(it, base)
    expect(paired.token).toMatch(/^[0-9a-f]{48}$/)

    /* The token reads the board stream — hello first, like the socket. */
    const stream = await arm(base, "/v1/board/stream", { headers: bearer(paired.token) })
    expect(stream.status).toBe(200)
    const reader = stream.body!.getReader()
    const first = new TextDecoder().decode((await reader.read()).value)
    expect(JSON.parse(first.split("\n")[0]!)).toMatchObject({ type: "hello", buildId: TEND_BUILD_ID })
    await reader.cancel()

    /* And the procedures, as the user. */
    const tools = await rpcOn(base, "tools", {}, bearer(paired.token))
    expect(tools.status).toBe(200)

    /* The code died on success; the device is listed without its token. */
    const { body: status } = await it.socketRpc("gateway.status")
    expect(status.code).toBeNull()
    expect(status.devices).toEqual([
      expect.objectContaining({ id: paired.deviceId, name: "Brian's phone" }),
    ])
    expect(JSON.stringify(status)).not.toContain(paired.token)
    const replay = await arm(base, "/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: code.code, name: "again" }),
    })
    expect(replay.status).toBe(403)
  })

  test("five wrong codes burn the desk: 429 until a new code is minted", async () => {
    const it = await world()
    const base = await it.enable()
    await it.socketRpc("devices.pair")
    const guess = () =>
      arm(base, "/v1/pair", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: "AAAA-AAAA", name: "x" }),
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
    const base = await it.enable()
    const paired = await pairPhone(it, base)
    expect((await rpcOn(base, "tools", {}, bearer(paired.token))).status).toBe(200)
    /* A stream the phone holds open ends with the revoke, on its next chunk. */
    const stream = await arm(base, "/v1/board/stream", { headers: bearer(paired.token) })
    const reader = stream.body!.getReader()
    expect((await reader.read()).done).toBe(false)
    const { body: revoked } = await it.socketRpc("devices.revoke", { id: paired.deviceId })
    expect(revoked.devices).toEqual([])
    expect((await rpcOn(base, "tools", {}, bearer(paired.token))).status).toBe(401)
    await it.writer.write((document) => ({
      ...document,
      contexts: [...document.contexts],
    }))
    expect((await reader.read()).done).toBe(true)
  })

  test("pairing without a JSON body is refused before the desk hears the code", async () => {
    const it = await world()
    const base = await it.enable()
    await it.socketRpc("devices.pair")
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const plain = await arm(base, "/v1/pair", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: JSON.stringify({ code: "AAAA-AAAA", name: "x" }),
      })
      expect(plain.status).toBe(415)
    }
    const guess = await arm(base, "/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "AAAA-AAAA", name: "x" }),
    })
    expect(guess.status).toBe(403)
  })

  test("a paired phone calls as itself: a device, named by its pairing", async () => {
    const it = await world({
      extra: {
        "probe.caller": async (_input, execution) => ({ caller: execution?.caller ?? null }),
      },
    })
    const base = await it.enable()
    const paired = await pairPhone(it, base)
    const response = await rpcOn(base, "probe.caller", {}, bearer(paired.token))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      caller: { kind: "device", deviceId: paired.deviceId, name: "Brian's phone" },
    })
    /* The same probe on the socket is the user: no caller rides along. */
    const { body } = await it.socketRpc("probe.caller")
    expect(body).toEqual({ caller: null })
  })

  test("the gateway's own procedures never answer on the arm", async () => {
    const it = await world()
    const base = await it.enable()
    const paired = await pairPhone(it, base)
    /* The arm routes to the same table — but a phone is not the desktop:
       these four refuse a device themselves. */
    for (const name of ["gateway.status", "gateway.configure", "devices.pair", "devices.revoke"]) {
      const response = await rpcOn(base, name, {}, bearer(paired.token))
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
    const base = await it.enable()
    const paired = await pairPhone(it, base)
    const files = [{ path: "tend.context.ts", contents: "c291cmNl" }]
    const sync = {
      machineId: "brian@dev.internal",
      contextId: "workers",
      fingerprint: "fp-1",
      transferDigest: digestEncodedContextTransferFiles(files),
      files,
    }
    const activate = {
      machineId: sync.machineId,
      contextId: sync.contextId,
      fingerprint: sync.fingerprint,
      transferDigest: sync.transferDigest,
    }

    /* A paired phone remains a person for its ordinary work. */
    expect((await rpcOn(base, "tools", {}, bearer(paired.token))).status).toBe(200)
    for (const [name, input] of [
      ["host.sync", sync],
      ["host.activate", activate],
    ] as const) {
      const response = await rpcOn(base, name, input, bearer(paired.token))
      expect(response.status).toBe(400)
      expect(((await response.json()) as { error: { message: string } }).error.message).toBe(
        "Remote context deployment is the desktop's alone.",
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
    const bare = await without.enable()
    const missing = await arm(bare, "/")
    expect(missing.status).toBe(503)
    expect(await missing.text()).toBe(PHONE_APP_MISSING_SENTENCE)

    const it = await world({ phoneApp: true })
    const base = await it.enable()
    const index = await arm(base, "/")
    expect(index.status).toBe(200)
    expect(index.headers.get("content-type")).toBe("text/html; charset=utf-8")
    expect(index.headers.get("cache-control")).toBe("no-store")
    expect(await index.text()).toContain("<h1>Tend on a phone</h1>")
    const asset = await arm(base, "/assets/app-1.js")
    expect(asset.headers.get("cache-control")).toBe("public, max-age=31536000, immutable")
    expect((await arm(base, "/nothing.js")).status).toBe(404)
    expect((await arm(base, "/", { method: "POST" })).status).toBe(405)
    /* Static is open; the wire is not. */
    expect((await arm(base, "/v1/board/stream")).status).toBe(401)
  })

  test("the arm's bounds: a 64 KiB body is refused, a 1 MiB answer is refused", async () => {
    const it = await world({
      extra: {
        big: async () => ({ text: "x".repeat(GATEWAY_RESPONSE_BOUND) }),
        small: async () => ({ ok: true }),
      },
    })
    const base = await it.enable()
    const paired = await pairPhone(it, base)
    const oversized = await rpcOn(
      base,
      "small",
      { padding: "p".repeat(64 * 1024) },
      bearer(paired.token),
    )
    expect(oversized.ok).toBe(false)
    const big = await rpcOn(base, "big", {}, bearer(paired.token))
    expect(big.status).toBe(400)
    expect(await big.json()).toEqual({
      error: { message: "The answer is larger than the phone gateway carries." },
    })
    const small = await rpcOn(base, "small", {}, bearer(paired.token))
    expect(await small.json()).toEqual({ ok: true })
  })
  /** A page's keypair and the proof it signs — the phone on https. */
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
    /* The first proof format: no version, no audience. */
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
    const base = await it.enable()
    const key = await deviceKey()
    const { body: minted } = await it.socketRpc("devices.pair")
    const code = (minted.code as { code: string }).code
    const pairing = await arm(base, "/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, name: "Brian's iPad", publicKey: key.publicKey }),
    })
    expect(pairing.status).toBe(200)
    const paired = (await pairing.json()) as { deviceId: string; token?: string }
    /* No secret ever leaves the daemon for a key device. */
    expect(paired.token).toBeUndefined()
    /* The daemon keeps only the public half. */
    const onDisk = await readFile(join(it.directory, "gateway.json"), "utf8")
    expect(onDisk).toContain(String(key.publicKey.x))
    expect(onDisk).not.toContain("tokenDigest")

    /* A page this arm serves directly lives on the arm's own origin, so the
       arm is that page's door: its nonce names the home and its own seal. */
    const challenge = async () => {
      const answer = await arm(base, "/v1/session/nonce")
      const audience = decodeLineAudience(answer.headers.get(LINE_AUDIENCE_HEADER))
      return { nonce: ((await answer.json()) as { nonce: string }).nonce, audience: audience! }
    }
    const offer = (proof: object) => arm(base, "/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: paired.deviceId, proof }),
    })
    const codeOf = async (answer: Response) => ((await answer.json()) as { error: { code: string } }).error.code
    const first = await challenge()
    expect(first.audience).toEqual({ route: "home", fingerprint: it.gateway.status().fingerprint! })
    const wrongKey = await deviceKey()
    const forged = await offer(await wrongKey.sign(first.nonce, paired.deviceId, Date.now(), first.audience))
    expect(forged.status).toBe(403)
    expect(await codeOf(forged)).toBe("session-refused")
    /* A proof naming a machine route, or another seal, is not this door's. */
    const elsewhere = [
      { route: "cdefghijklmnopqrstuvwxyzab", fingerprint: first.audience.fingerprint },
      { route: "home", fingerprint: "a".repeat(32) === first.audience.fingerprint ? "b".repeat(32) : "a".repeat(32) },
    ]
    for (const audience of elsewhere) {
      const { nonce } = await challenge()
      const refused = await offer(await key.sign(nonce, paired.deviceId, Date.now(), audience))
      expect(refused.status).toBe(403)
      expect(await codeOf(refused)).toBe("session-refused")
    }
    /* The first proof format is refused as outdated — never as unpaired. */
    const outdated = await offer(await key.signFirstVersion((await challenge()).nonce, paired.deviceId, Date.now()))
    expect(outdated.status).toBe(426)
    expect(await codeOf(outdated)).toBe("session-proof-outdated")

    const fresh = await challenge()
    const opened = await offer(await key.sign(fresh.nonce, paired.deviceId, Date.now(), fresh.audience))
    expect(opened.status).toBe(200)
    const line = opened.headers.get("set-cookie") ?? ""
    expect(line).toContain("HttpOnly")
    expect(line).toContain("SameSite=Strict")
    expect(line).toContain("Path=/v1")
    /* Plain http on the LAN: no Secure flag, or the browser would drop it. */
    expect(line).not.toContain("Secure")
    const cookie = cookieOf(opened)
    const lines = await arm(base, "/v1/lines", { headers: { cookie } })
    expect(await lines.json()).toMatchObject({ machines: [machine] })

    /* The cookie is the door now: a rpc and a stream, no bearer anywhere. */
    expect((await rpcOn(base, "tools", {}, { cookie })).status).toBe(200)
    const stream = await arm(base, "/v1/board/stream", { headers: { cookie } })
    expect(stream.status).toBe(200)
    const reader = stream.body!.getReader()
    expect((await reader.read()).done).toBe(false)
    /* The revoke ends the cookie's sessions with the device: the cookie is
       a session to renew as far as the door can tell, and the renewal is
       what tells the phone it is a stranger now. */
    await it.socketRpc("devices.revoke", { id: paired.deviceId })
    const after = await rpcOn(base, "tools", {}, { cookie })
    expect(after.status).toBe(401)
    expect(((await after.json()) as { error: { code: string } }).error.code).toBe("session-expired")
    const renew = await challenge()
    const refused = await offer(await key.sign(renew.nonce, paired.deviceId, Date.now(), renew.audience))
    expect(refused.status).toBe(401)
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe("device-unpaired")
    await reader.cancel()
  })

  test("a secret-holding phone proves with its secret; a stale cookie says session-expired", async () => {
    const it = await world()
    const base = await it.enable()
    const paired = await pairPhone(it, base)
    const opened = await arm(base, "/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-proto": "https" },
      body: JSON.stringify({ deviceId: paired.deviceId, proof: { kind: "secret", secret: paired.token } }),
    })
    expect(opened.status).toBe(200)
    /* Behind a TLS terminator the cookie is Secure. */
    expect(opened.headers.get("set-cookie")).toContain("Secure")
    const cookie = cookieOf(opened)
    expect((await rpcOn(base, "tools", {}, { cookie })).status).toBe(200)
    /* A cookie the daemon does not know (expired, or a daemon that restarted)
       is a session to renew — not a device to pair again. */
    const stale = await rpcOn(base, "tools", {}, { cookie: `tend_session=${"0".repeat(64)}` })
    expect(stale.status).toBe(401)
    expect(((await stale.json()) as { error: { code: string } }).error.code).toBe("session-expired")
    /* The wrong secret opens nothing. */
    const wrong = await arm(base, "/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: paired.deviceId, proof: { kind: "secret", secret: "1".repeat(48) } }),
    })
    expect(wrong.status).toBe(403)
    /* An unknown device is a stranger. */
    const stranger = await arm(base, "/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: "nobody", proof: { kind: "secret", secret: paired.token } }),
    })
    expect(stranger.status).toBe(401)
  })

  test("a request naming another origin never rides the cookie", async () => {
    const it = await world()
    const base = await it.enable()
    const paired = await pairPhone(it, base)
    const opened = await arm(base, "/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: paired.deviceId, proof: { kind: "secret", secret: paired.token } }),
    })
    const cookie = cookieOf(opened)
    const elsewhere = await rpcOn(base, "tools", {}, { cookie, origin: "https://evil.example" })
    expect(elsewhere.status).toBe(403)
    expect(((await elsewhere.json()) as { error: { code: string } }).error.code).toBe("origin-refused")
    /* The served origin itself passes; a bare script (no Origin) passes. */
    expect((await rpcOn(base, "tools", {}, { cookie, origin: base })).status).toBe(200)
    expect((await rpcOn(base, "tools", {}, { cookie })).status).toBe(200)
    /* The open doors are guarded too: a foreign page cannot spend a code. */
    const foreignPair = await arm(base, "/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://evil.example" },
      body: JSON.stringify({ code: "AAAA-AAAA", name: "x" }),
    })
    expect(foreignPair.status).toBe(403)
  })

  test("a quiet stream on the arm stays alive without advancing object sequence", async () => {
    const it = await world({ keepaliveMs: 40 })
    const base = await it.enable()
    const paired = await pairPhone(it, base)
    const stream = await arm(base, "/v1/board/stream", { headers: bearer(paired.token) })
    expect(stream.status).toBe(200)
    const reader = stream.body!.getReader()
    const decoder = new TextDecoder()
    let text = ""
    while (!text.includes("\n\n")) {
      const { value, done } = await reader.read()
      if (done) break
      text += decoder.decode(value, { stream: true })
    }
    await reader.cancel()
    const lines = text.split("\n").filter((line) => line.length > 0).map((line) => JSON.parse(line) as Record<string, unknown>)
    expect(text).toContain("\n\n")
    /* Transport heartbeats leave logical object sequence untouched. */
    expect(lines.map((line) => line.sequence)).toEqual(lines.map((_line, index) => index))
    expect(lines.map(line => line.type)).toEqual(["hello", "status", "snapshot"])
  })

  test("behind a TLS terminator the forwarded host is the served origin and the cookie is Secure", async () => {
    const it = await world()
    const base = await it.enable()
    const paired = await pairPhone(it, base)
    /* What a tunnel hands the arm: the public Host, https said by the edge,
       and the page's Origin naming that public host. */
    const edge = {
      host: "tend.example.dev",
      "x-forwarded-host": "tend.example.dev",
      "x-forwarded-proto": "https",
      origin: "https://tend.example.dev",
    }
    const opened = await arm(base, "/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json", ...edge },
      body: JSON.stringify({ deviceId: paired.deviceId, proof: { kind: "secret", secret: paired.token } }),
    })
    expect(opened.status).toBe(200)
    expect(opened.headers.get("set-cookie")).toContain("Secure")
    const cookie = cookieOf(opened)
    expect((await rpcOn(base, "tools", {}, { cookie, ...edge })).status).toBe(200)
    /* The door it came through is remembered. */
    expect(
      ((await it.socketRpc("gateway.status")).body.devices as Array<{ lastSeenVia?: string }>)[0]?.lastSeenVia,
    ).toBe("away")
    /* A page from elsewhere, even over the same edge, is refused. */
    const foreign = await rpcOn(base, "tools", {}, { cookie, ...edge, origin: "https://evil.example" })
    expect(foreign.status).toBe(403)
  })

  test("obsolete relay base headers cannot rewrite the LAN or launcher page and cookie", async () => {
    const it = await world({ phoneApp: true })
    const base = await it.enable()
    const carried = { "x-tend-base": "/h/abcdefghijklmnopqrstuvwxyz", "x-forwarded-proto": "https", host: "relay.test" }
    const index = await arm(base, "/", { headers: carried })
    expect(index.status).toBe(200)
    const page = await index.text()
    expect(page).not.toContain("<base")
    expect(await (await arm(base, "/")).text()).toBe(page)
    const paired = await pairPhone(it, base)
    const opened = await arm(base, "/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json", ...carried },
      body: JSON.stringify({ deviceId: paired.deviceId, proof: { kind: "secret", secret: paired.token } }),
    })
    expect(opened.headers.get("set-cookie")).toContain("Path=/v1;")
    expect(opened.headers.get("set-cookie")).not.toContain("/h/")
    /* No old base spelling is interpreted. */
    const odd = await arm(base, "/", { headers: { "x-tend-base": "/../etc" } })
    expect(await odd.text()).not.toContain("<base")
  })

  test("a sealed home refuses keyless pairing without spending the QR code", async () => {
    const it = await world()
    const base = await it.enable()
    const fingerprint = it.gateway.status().fingerprint!
    const socket = new WebSocket(`${base.replace(/^http/, "ws")}/pipe`) as unknown as SealSocket
    const line = await openSealedLine({ socket, fingerprint })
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
    /* The pipe is a WebSocket; a plain GET is told so. */
    expect((await arm(base, "/pipe")).status).toBe(426)

    const socket = new WebSocket(`${base.replace(/^http/, "ws")}/pipe`) as unknown as SealSocket
    const line = await openSealedLine({ socket, fingerprint: status.fingerprint! })
    /* The door is the arm's: no device, no answer — then the front door pairs. */
    const stranger = await line.fetch("/v1/rpc/tools", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
    expect(stranger.status).toBe(401)
    /* On a sealed line the native door names the audience, never the
       gateway answering on it: the gateway's nonce carries none. */
    const challenge = await line.fetch("/v1/session/nonce")
    expect(challenge.status).toBe(200)
    expect(challenge.headers.get(LINE_AUDIENCE_HEADER)).toBeNull()
    const { body: minted } = await it.socketRpc("devices.pair")
    /* Plain HTTP LAN pairing still issues a bearer; an existing LAN phone can
       carry that credential over this sealed home line as before. */
    const paired = await arm(base, "/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: (minted.code as { code: string }).code, name: "Sealed phone" }),
    })
    expect(paired.status).toBe(200)
    const { token } = (await paired.json()) as { token: string }
    const tools = await line.fetch("/v1/rpc/tools", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: "{}",
    })
    expect(tools.status).toBe(200)
    /* Today's doors, for next time. */
    const lines = await line.fetch("/v1/lines", { headers: { authorization: `Bearer ${token}` } })
    expect(lines.status).toBe(200)
    expect(await lines.json()).toEqual({ fingerprint: status.fingerprint, lines: status.lines })
    /* The phone came through the home door — nothing forwarded it. */
    expect(it.gateway.status().devices[0]?.lastSeenVia).toBe("home")
    /* The board stream rides the seal like any other answer. */
    const stream = await line.fetch("/v1/board/stream", { headers: { authorization: `Bearer ${token}` } })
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
    await expect(arm(base, "/v1/health")).rejects.toThrow()
  })

  for (const kind of ["refused", "live"] as const) test(`a ${kind} sealed pipe retires its native listener and drains siblings`, async () => {
    const retiringRuntime = createDaemonRuntime()
    let siblingClosed = false
    retiringRuntime.scope("services").child(() => { siblingClosed = true })
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-refused-"))
    await writeFile(join(directory, "gateway.json"), JSON.stringify({ enabled: true, port: 0 }))
    const gateway = await createPhoneGateway({
      scope: retiringRuntime.scope("services"),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "127.0.0.1" }],
    })
    await gateway.open({ health: () => Response.json({ status: "ready" }), wire: async () => new Response(null, { status: 404 }) })
    const base = gateway.status().url!
    const other = await mintSealKey(crypto.subtle)
    const wrong = new WebSocket(`${base.replace(/^http/, "ws")}/pipe`) as unknown as SealSocket
    try {
      const refused = await openSealedLine({ socket: wrong, fingerprint: kind === "refused" ? await sealFingerprint(crypto.subtle, other.publicJwk) : gateway.status().fingerprint! }).catch((error: unknown) => error)
      if (kind === "refused") expect((refused as LineClosed).code).toBe(SEAL_REFUSED_CODE)
      else expect((await (refused as Awaited<ReturnType<typeof openSealedLine>>).fetch("/v1/health")).status).toBe(200)
      await expect(retiringRuntime.dispose()).resolves.toBeUndefined()
      expect(siblingClosed).toBe(true)
      expect((wrong as unknown as WebSocket).readyState).toBe(WebSocket.CLOSED)
      await expect(arm(base, "/v1/health")).rejects.toThrow()
    } finally {
      // Join cleanup even if a socket assertion fails.
      await retiringRuntime.dispose().catch(() => undefined)
    }
  })

  for (const first of ["timeout", "sibling"] as const) test(`retirement retains listener failures and joins cleanup when ${first} finishes first`, async () => {
    const retiringRuntime = createDaemonRuntime()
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
    const gateway = await createPhoneGateway({
      scope: retiringRuntime.scope("services"),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.0.2.1" }],
      // The listener boundary reports deterministic failure outcomes, independent of Bun's shutdown behavior.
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
})

/**
 * Phone-home placement through real processes and the real relay. These tests
 * deliberately observe the public relay boundary: constructing (or not
 * constructing) a gateway is an implementation detail; which home a phone can
 * reach is the product behavior.
 */
import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { startRelay } from "../../../relay/relay"
import { createMemoryHomeFenceStore } from "../../../relay/home-fence"
import { createMemoryMachineFenceRegistry } from "../../../relay/machine-fence"
import { sha256Hex } from "../../../../packages/protocol/src/frames"
import { digestEncodedContextTransferFiles } from "../contexts/context-transfer"
import { mintSealKey } from "./seal"
import { digestSecret } from "./device-sessions"
import { sessionProofMessage, type LineAudience } from "../../../../packages/protocol/src/phone-gateway-wire"
import { openSealedLine, type SealedLine, type SealSocket } from "./seal-client"
import { createDaemonChannelClient } from "../transport/daemon-channel-client"
import { machineEndpointCredentialPath } from "../machines/machine-endpoint-credential"

const MAC_HOME = "abcdefghijklmnopqrstuvwxyz"
const REMOTE_HOME = "bcdefghijklmnopqrstuvwxyza"
const REMOTE_MACHINE = "brian@dev.internal"
const REMOTE_ROUTE = "cdefghijklmnopqrstuvwxyzab"
const REMOTE_SECRET = "2".repeat(64)
const PHONE_TOKEN = "ab".repeat(24)

type Sidecar = {
  readonly process: ReturnType<typeof Bun.spawn>
  readonly socketPath: string
  readonly stdout: Promise<string>
  readonly stderr: Promise<string>
}

const eventually = async (
  assertion: () => void | Promise<void>,
): Promise<void> => {
  for (;;) {
    try {
      await assertion()
      return
    } catch {
      await Bun.sleep(10)
    }
  }
}

const waitForSidecar = async (sidecar: Sidecar): Promise<void> => {
  await eventually(async () => {
    const response = await fetch("http://tend.local/v1/health", {
      unix: sidecar.socketPath,
    }).catch(() => undefined)
    if (response?.ok) return
    const exitCode = await Promise.race([
      sidecar.process.exited,
      Bun.sleep(0).then(() => undefined),
    ])
    if (exitCode !== undefined) {
      throw new Error(
        `The Tend sidecar exited ${exitCode}.\nstdout:\n${await sidecar.stdout}\nstderr:\n${await sidecar.stderr}`,
      )
    }
    throw new Error("The Tend sidecar is not ready yet.")
  })
}

const stopSidecar = async (
  sidecar: Sidecar | undefined,
): Promise<{ readonly exitCode: number; readonly forced: boolean } | undefined> => {
  if (sidecar === undefined) return undefined
  const exited = await Promise.race([
    sidecar.process.exited.then(() => true),
    Bun.sleep(0).then(() => false),
  ])
  if (!exited) sidecar.process.kill("SIGTERM")
  const stopped = await Promise.race([
    sidecar.process.exited.then(() => true),
    Bun.sleep(2_000).then(() => false),
  ])
  let forced = false
  if (!stopped) {
    forced = true
    sidecar.process.kill("SIGKILL")
  }
  return { exitCode: await sidecar.process.exited, forced }
}

const spawnSidecar = async (options: {
  readonly root: string
  readonly relayUrl: string
  readonly machineId?: string
  readonly phoneHomeMachineId?: string
  readonly gatewayBind?: string
  readonly gatewayDocument?: object
  readonly machineCredential?: object
}): Promise<Sidecar> => {
  const stateDirectory = join(options.root, "state")
  const contextsDirectory = join(options.root, "contexts")
  const socketPath = join(stateDirectory, "tend.sock")
  await Promise.all([
    mkdir(stateDirectory, { recursive: true, mode: 0o700 }),
    mkdir(contextsDirectory, { recursive: true, mode: 0o700 }),
  ])
  if (options.gatewayDocument !== undefined) {
    await writeFile(
      join(stateDirectory, "gateway.json"),
      `${JSON.stringify(options.gatewayDocument)}\n`,
      { mode: 0o600 },
    )
  }
  if (options.machineCredential !== undefined) {
    await writeFile(
      machineEndpointCredentialPath(stateDirectory),
      `${JSON.stringify(options.machineCredential)}\n`,
      { mode: 0o600 },
    )
  }

  const remote = options.machineId !== undefined
  const argumentsForRole = remote
    ? await (async () => {
        const activeDirectory = join(options.root, "active")
        const manifestPath = join(activeDirectory, "manifest")
        await mkdir(activeDirectory, { recursive: true, mode: 0o700 })
        await writeFile(
          manifestPath,
          `runtime ${"a".repeat(64)}\ndaemon ${"b".repeat(64)}\n`,
          { mode: 0o600 },
        )
        return [
          "--machine-id",
          options.machineId!,
          "--artifact-manifest-path",
          manifestPath,
        ]
      })()
    : [
        "--linux-runtime-path",
        join(options.root, "unused-linux-runtime.gz"),
        "--linux-daemon-bundle-path",
        join(options.root, "unused-linux-daemon.mjs"),
        "--linux-artifact-descriptor-path",
        join(options.root, "unused-linux-artifact.json"),
      ]

  const child = Bun.spawn(
    [
      process.execPath,
      new URL("../bootstrap/daemon-sidecar.ts", import.meta.url).pathname,
      "--socket-path",
      socketPath,
      "--contexts-directory",
      contextsDirectory,
      ...(options.phoneHomeMachineId === undefined
        ? []
        : ["--phone-home-machine-id", options.phoneHomeMachineId]),
      ...argumentsForRole,
    ],
    {
      env: {
        ...process.env,
        TEND_GATEWAY_BIND: options.gatewayBind ?? "127.0.0.1",
        TEND_RELAY_URL: options.relayUrl,
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  )
  const sidecar = {
    process: child,
    socketPath,
    stdout: new Response(child.stdout).text(),
    stderr: new Response(child.stderr).text(),
  }
  await waitForSidecar(sidecar)
  return sidecar
}

const rpc = (
  sidecar: Sidecar,
  name: string,
  body: Record<string, unknown>,
): Promise<Response> =>
  fetch(`http://tend.local/v1/rpc/${name}`, {
    unix: sidecar.socketPath,
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })

const phoneRpc = (
  line: SealedLine,
  name: string,
  body: Record<string, unknown>,
): Promise<Response> =>
  line.fetch(`/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${PHONE_TOKEN}`,
      "content-type": "application/json",
      "sec-fetch-site": "same-origin",
    },
    body: JSON.stringify(body),
  })

const homeLine = async (sidecar: Sidecar, relayPort: number, home: string): Promise<SealedLine> => {
  const status = await rpc(sidecar, "gateway.status", {})
  const { fingerprint } = await status.json() as { fingerprint: string }
  expect(fingerprint).toMatch(/^[a-z2-7]{32}$/)
  return openSealedLine({
    socket: new WebSocket(`ws://127.0.0.1:${relayPort}/h/${home}/pipe`) as unknown as SealSocket,
    fingerprint,
  })
}

const readBoardSnapshot = async (response: Response): Promise<{
  readonly contexts: ReadonlyArray<{
    readonly id?: unknown
    readonly sessions?: ReadonlyArray<{ readonly id?: unknown }>
  }>
}> => {
  const reader = response.body?.getReader()
  if (reader === undefined) throw new Error("The phone board stream has no body.")
  const decoder = new TextDecoder()
  let buffered = ""
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) throw new Error("The phone board stream closed before its snapshot.")
      buffered += decoder.decode(next.value, { stream: true })
      for (;;) {
        const newline = buffered.indexOf("\n")
        if (newline === -1) break
        const line = JSON.parse(buffered.slice(0, newline)) as {
          readonly type?: unknown
          readonly snapshot?: {
            readonly contexts?: ReadonlyArray<{
              readonly id?: unknown
              readonly sessions?: ReadonlyArray<{ readonly id?: unknown }>
            }>
          }
        }
        buffered = buffered.slice(newline + 1)
        if (line.type === "snapshot" && Array.isArray(line.snapshot?.contexts)) {
          return { contexts: line.snapshot.contexts }
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

const remoteContext = (contextId = "workers") => {
  const source = `
import { defineContext, ssh, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("remote-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake", "attach"] }),
}
export default defineContext({
  id: ${JSON.stringify(contextId)},
  title: ${JSON.stringify(`Remote ${contextId}`)},
  machine: ssh({ host: "dev-brian", terminal }),
})
`
  const files = [
    {
      path: "tend.context.ts",
      contents: Buffer.from(source).toString("base64"),
    },
  ]
  const identity = {
    machineId: REMOTE_MACHINE,
    contextId,
    fingerprint: "fp-phone-home-characterization",
    transferDigest: digestEncodedContextTransferFiles(files),
  }
  return { ...identity, files }
}

test("without an explicit remote selection, the Mac remains the only phone home", async () => {
  /* Unix-domain socket paths are short on macOS; /tmp is intentionally used
     instead of the much longer per-user tmpdir. */
  const root = await mkdtemp("/tmp/tph-")
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    publicUrl: "https://relay.test",
  })
  let local: Sidecar | undefined
  let remote: Sidecar | undefined

  try {
    local = await spawnSidecar({
      root: join(root, "local"),
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      gatewayDocument: {
        enabled: true,
        port: 0,
        devices: [],
        home: { id: MAC_HOME, secret: "0".repeat(64) },
      },
    })
    remote = await spawnSidecar({
      root: join(root, "remote"),
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      machineId: REMOTE_MACHINE,
      /* Even enabled latent state cannot turn a hosted context into B. */
      gatewayDocument: {
        enabled: true,
        port: 0,
        devices: [],
        home: { id: REMOTE_HOME, secret: "1".repeat(64) },
      },
    })

    const context = remoteContext()
    const synced = await rpc(remote, "host.sync", context)
    expect(synced.status).toBe(200)
    const activated = await rpc(remote, "host.activate", {
      machineId: context.machineId,
      contextId: context.contextId,
      fingerprint: context.fingerprint,
      transferDigest: context.transferDigest,
    })
    expect(activated.status).toBe(200)

    await eventually(() => {
      expect(relay.connectedHomes()).toEqual([MAC_HOME])
    })
    const line = await homeLine(local, relay.port, MAC_HOME)
    const health = await line.fetch("/v1/health")
    expect(health.status).toBe(200)
    expect(await health.json()).toMatchObject({
      status: "ready",
      gateway: true,
    })
    expect((await rpc(remote, "gateway.status", {})).status).toBe(400)
  } finally {
    await stopSidecar(remote)
    await stopSidecar(local)
    await relay.stop()
    await rm(root, { recursive: true, force: true })
  }
}, 20_000)

test("an explicitly selected devbox is reachable straight through the relay with no inbound listener", async () => {
  const root = await mkdtemp("/tmp/tph-")
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    publicUrl: "https://relay.test",
  })
  let remote: Sidecar | undefined

  try {
    remote = await spawnSidecar({
      root: join(root, "remote"),
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      machineId: REMOTE_MACHINE,
      phoneHomeMachineId: REMOTE_MACHINE,
      /* Listening here would fail; relay-only must never try. */
      gatewayBind: "203.0.113.1",
      gatewayDocument: {
        enabled: true,
        port: 7420,
        devices: [
          {
            id: "phone-1",
            name: "Brian's phone",
            credential: { kind: "secret", digest: digestSecret(PHONE_TOKEN) },
            pairedAt: "2026-09-01T00:00:00.000Z",
          },
        ],
        home: { id: MAC_HOME, secret: "0".repeat(64) },
      },
    })

    const context = remoteContext()
    await eventually(() => {
      expect(relay.connectedHomes()).toEqual([MAC_HOME])
    })
    const line = await homeLine(remote, relay.port, MAC_HOME)
    for (const [name, input] of [
      ["host.sync", context],
      [
        "host.activate",
        {
          machineId: context.machineId,
          contextId: context.contextId,
          fingerprint: context.fingerprint,
          transferDigest: context.transferDigest,
        },
      ],
    ] as const) {
      const refused = await phoneRpc(line, name, input)
      expect(refused.status, name).toBe(400)
      expect(await refused.json(), name).toEqual({
        error: {
          message: "Remote context deployment is the desktop's alone.",
        },
      })
    }

    expect((await rpc(remote, "host.sync", context)).status).toBe(200)
    expect(
      (
        await rpc(remote, "host.activate", {
          machineId: context.machineId,
          contextId: context.contextId,
          fingerprint: context.fingerprint,
          transferDigest: context.transferDigest,
        })
      ).status,
    ).toBe(200)

    const gatewayStatus = await rpc(remote, "gateway.status", {})
    expect(await gatewayStatus.json()).toMatchObject({
      enabled: true,
      listening: false,
      url: null,
      away: { state: "connected" },
    })
    expect((await phoneRpc(line, "tools", {})).status).toBe(200)
    const spawned = await phoneRpc(
      line,
      "sessions.spawn",
      {
        contextId: "workers",
        displayName: "From the phone",
        launch: { executable: "sh" },
      },
    )
    expect(spawned.status).toBe(200)
    const spawnedSession = (await spawned.json()) as { readonly id?: unknown }
    expect(spawnedSession.id).toEqual(expect.any(String))

    const stream = await line.fetch("/v1/board/stream", {
      headers: {
        authorization: `Bearer ${PHONE_TOKEN}`,
        "sec-fetch-site": "same-origin",
      },
    })
    expect(stream.status).toBe(200)
    expect((await readBoardSnapshot(stream)).contexts).toContainEqual(
      expect.objectContaining({
        id: "workers",
        sessions: expect.arrayContaining([
          expect.objectContaining({ id: spawnedSession.id }),
        ]),
      }),
    )

    expect(await stopSidecar(remote)).toEqual({ exitCode: 0, forced: false })
    remote = undefined
    await eventually(() => {
      expect(relay.connectedHomes()).toEqual([])
    })
  } finally {
    await stopSidecar(remote)
    await relay.stop()
    await rm(root, { recursive: true, force: true })
  }
}, 20_000)

test("a paired phone reaches a credentialed devbox directly with the Mac absent", async () => {
  const root = await mkdtemp("/tmp/tph-")
  const phoneKeys = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"],
  )
  const phonePublicKey = await crypto.subtle.exportKey(
    "jwk",
    phoneKeys.publicKey,
  )
  const machineFences = createMemoryMachineFenceRegistry()
  await machineFences.enroll({
    installationId: MAC_HOME,
    machineRouteId: REMOTE_ROUTE,
    generation: 0,
    secretDigest: await sha256Hex(REMOTE_SECRET),
  })
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    publicUrl: "https://relay.test",
    homeFences: createMemoryHomeFenceStore(),
    machineFences,
    machineEnrollment: machineFences,
  })
  let remote: Sidecar | undefined
  const credential = {
    version: 1,
    machineId: REMOTE_MACHINE,
    installationId: MAC_HOME,
    machineRouteId: REMOTE_ROUTE,
    generation: 0,
    secret: REMOTE_SECRET,
  }
  let line: SealedLine | undefined
  let pinnedFingerprint: string | undefined
  const cachedLine = (fingerprint = pinnedFingerprint!, route = REMOTE_ROUTE) => openSealedLine({
    socket: new WebSocket(`ws://127.0.0.1:${relay.port}/i/${MAC_HOME}/m/${route}/pipe`) as unknown as SealSocket,
    fingerprint, handshakeTimeoutMs: 1_000,
  })
  /* What the phone's door names on this line: the machine's own route and
     the seal it pinned (LD-10a). */
  const machineAudience = (): LineAudience => ({ route: REMOTE_ROUTE, fingerprint: pinnedFingerprint! })
  const signedProof = async (nonce: string, audience: LineAudience) => {
    const ts = Date.now()
    const signature = Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, phoneKeys.privateKey,
      new TextEncoder().encode(sessionProofMessage(nonce, "phone-key", ts, audience)))).toString("base64url")
    return { kind: "signature", version: 2, nonce, ts, route: audience.route, fingerprint: audience.fingerprint, signature }
  }
  const authenticate = async (target: SealedLine): Promise<string> => {
    const challenge = await target.fetch("/v1/session/nonce")
    const { nonce } = await challenge.json() as { nonce: string }
    const response = await target.fetch("/v1/session", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: "phone-key", proof: await signedProof(nonce, machineAudience()) }) })
    expect(response.status).toBe(200)
    return response.headers.get("set-cookie")!
  }
  const connect = async (sidecar: Sidecar): Promise<SealedLine> => {
    const client = createDaemonChannelClient({ socketPath: sidecar.socketPath, machineId: REMOTE_MACHINE })
    const binding = await client.readMachineSealBinding!({ version: 1, machineId: REMOTE_MACHINE, installationId: MAC_HOME, machineRouteId: REMOTE_ROUTE })
    if (pinnedFingerprint !== undefined) expect(binding.fingerprint).toBe(pinnedFingerprint)
    pinnedFingerprint = binding.fingerprint
    const health = await fetch("http://tend.local/v1/health", { unix: sidecar.socketPath })
    expect((await health.json()).daemonInstanceId).toBe(binding.daemonInstanceId)
    return cachedLine()
  }

  try {
    remote = await spawnSidecar({
      root,
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      machineId: REMOTE_MACHINE,
      machineCredential: credential,
      gatewayBind: "203.0.113.1",
      gatewayDocument: {
        enabled: true,
        port: 7420,
        devices: [
          {
            id: "phone-key",
            name: "Brian's phone",
            credential: { kind: "publicKey", jwk: phonePublicKey },
            pairedAt: "2026-09-01T00:00:00.000Z",
          },
        ],
      },
    })
    await eventually(async () => { line = await connect(remote!) })
    await eventually(async () => {
      const response = await line!.fetch("/v1/health", {
        headers: { "sec-fetch-site": "same-origin" },
      })
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({
        status: "ready",
        gateway: true,
      })
    })
    expect(relay.connectedHomes()).toEqual([])
    await expect(cachedLine("z".repeat(32))).rejects.toThrow()
    await expect(cachedLine(pinnedFingerprint!, "z".repeat(26))).rejects.toThrow()
    expect((await rpc(remote!, "gateway.status", {})).status).toBe(400)
    const unpaired = await line!.fetch(`/v1/board/stream`, {
      headers: { "sec-fetch-site": "same-origin" },
    })
    expect(unpaired.status).toBe(401)
    expect(await unpaired.json()).toMatchObject({
      error: { code: "device-unpaired" },
    })
    expect(
      (
        await line!.fetch(`/v1/pair`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "sec-fetch-site": "same-origin",
          },
          body: JSON.stringify({ code: "AAAA-AAAA", name: "Not here" }),
        })
      ).status,
    ).toBe(404)
    const nonceOn = async () => {
      const challenge = await line!.fetch(`/v1/session/nonce`, {
        headers: { "sec-fetch-site": "same-origin" },
      })
      expect(challenge.status).toBe(200)
      return ((await challenge.json()) as { nonce: string }).nonce
    }
    const offer = async (proof: object) => line!.fetch(`/v1/session`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "sec-fetch-site": "same-origin",
      },
      body: JSON.stringify({ deviceId: "phone-key", proof }),
    })
    /* A proof made for the home opens nothing on this machine's route, even
       over this machine's own seal (LD-10a). */
    const homeProof = await offer(await signedProof(await nonceOn(), { route: "home", fingerprint: pinnedFingerprint! }))
    expect(homeProof.status).toBe(403)
    expect(await homeProof.json()).toMatchObject({ error: { code: "session-refused" } })
    const session = await offer(await signedProof(await nonceOn(), machineAudience()))
    expect(session.status).toBe(200)
    const cookie = session.headers.get("set-cookie")
    expect(cookie).toContain(
      "Path=/v1",
    )
    expect(
      (
        await line!.fetch(`/v1/rpc/tools`, {
          method: "POST",
          headers: {
            cookie: cookie!,
            "content-type": "application/json",
            "sec-fetch-site": "same-origin",
          },
          body: "{}",
        })
      ).status,
    ).toBe(200)
    const board = await line!.fetch(`/v1/board/stream`, {
      headers: {
        cookie: cookie!,
        "sec-fetch-site": "same-origin",
      },
    })
    expect(board.status).toBe(200)
    expect((await readBoardSnapshot(board)).contexts).toEqual([])
    expect((await line!.fetch("/v1/machines/seal-binding", { method: "POST", headers: { cookie: cookie!, "content-type": "application/json" }, body: JSON.stringify({ version: 1, machineId: REMOTE_MACHINE, installationId: MAC_HOME, machineRouteId: REMOTE_ROUTE }) })).status).toBe(403)

    expect(await stopSidecar(remote)).toEqual({ exitCode: 0, forced: false })
    remote = undefined
    await line!.closed
    line = undefined

    remote = await spawnSidecar({
      root,
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      machineId: REMOTE_MACHINE,
    })
    await eventually(async () => { line = await cachedLine() })
    await eventually(async () => {
      expect(
        (
          await line!.fetch("/v1/health", {
            headers: { "sec-fetch-site": "same-origin" },
          })
        ).status,
      ).toBe(200)
    })
    const reopenedCookie = await authenticate(line!)
    const reopenedBoard = await line!.fetch("/v1/board/stream", { headers: { cookie: reopenedCookie } })
    expect(reopenedBoard.status).toBe(200)
    expect((await readBoardSnapshot(reopenedBoard)).contexts).toEqual([])

    // A durable rekey invalidates the cached pin. A new trusted handoff is required.
    expect(await stopSidecar(remote)).toEqual({ exitCode: 0, forced: false })
    remote = undefined
    await line!.closed
    line = undefined
    const gatewayPath = join(root, "state", "gateway.json")
    const gateway = JSON.parse(await readFile(gatewayPath, "utf8"))
    await writeFile(gatewayPath, JSON.stringify({ ...gateway, seal: await mintSealKey(crypto.subtle), devices: [] }), { mode: 0o600 })
    remote = await spawnSidecar({ root, relayUrl: `ws://127.0.0.1:${relay.port}/hosts`, machineId: REMOTE_MACHINE })
    await expect(cachedLine()).rejects.toThrow()
    const oldPin = pinnedFingerprint
    pinnedFingerprint = undefined
    await eventually(async () => { line = await connect(remote!) })
    expect(pinnedFingerprint).not.toBe(oldPin)
    expect((await line!.fetch("/v1/health")).status).toBe(200)
    expect((await line!.fetch("/v1/board/stream")).status).toBe(401)
  } finally {
    line?.close()
    await stopSidecar(remote)
    await relay.stop()
    await rm(root, { recursive: true, force: true })
  }
}, 20_000)

test("two installations sharing one relay and route id keep phone grants, cookies, nonces and context bytes apart", async () => {
  const root = await mkdtemp("/tmp/tph-tenants-")
  const sharedRoute = REMOTE_ROUTE
  const tenants = [
    { home: MAC_HOME, secret: "4".repeat(64), context: "alpha" },
    { home: REMOTE_HOME, secret: "5".repeat(64), context: "beta" },
  ] as const
  const keys = await Promise.all(tenants.map(() => crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"],
  )))
  const fences = createMemoryMachineFenceRegistry()
  for (const tenant of tenants) await fences.enroll({
    installationId: tenant.home,
    machineRouteId: sharedRoute,
    generation: 0,
    secretDigest: await sha256Hex(tenant.secret),
  })
  const relay = startRelay({ hostname: "127.0.0.1", port: 0, publicUrl: "https://relay.test",
    homeFences: createMemoryHomeFenceStore(), machineFences: fences, machineEnrollment: fences })
  const sidecars: Sidecar[] = []
  const lines: SealedLine[] = []
  try {
    for (const [index, tenant] of tenants.entries()) {
      const publicKey = await crypto.subtle.exportKey("jwk", keys[index]!.publicKey)
      const sidecar = await spawnSidecar({
        root: join(root, tenant.context),
        relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
        machineId: REMOTE_MACHINE,
        machineCredential: {
          version: 1, machineId: REMOTE_MACHINE,
          installationId: tenant.home, machineRouteId: sharedRoute,
          generation: 0, secret: tenant.secret,
        },
        gatewayDocument: {
          enabled: true, port: 7420,
          devices: [{ id: "phone-key", name: `Phone ${index}`, pairedAt: "2026-09-25T00:00:00.000Z",
            credential: { kind: "publicKey", jwk: publicKey } }],
        },
      })
      sidecars.push(sidecar)
      const context = remoteContext(tenant.context)
      expect((await rpc(sidecar, "host.sync", context)).status).toBe(200)
      expect((await rpc(sidecar, "host.activate", {
        machineId: context.machineId, contextId: context.contextId,
        fingerprint: context.fingerprint, transferDigest: context.transferDigest,
      })).status).toBe(200)
      const client = createDaemonChannelClient({ socketPath: sidecar.socketPath, machineId: REMOTE_MACHINE })
      const binding = await client.readMachineSealBinding!({
        version: 1, machineId: REMOTE_MACHINE, installationId: tenant.home, machineRouteId: sharedRoute,
      })
      let lastConnectionError: unknown
      for (let attempt = 0; attempt < 8 && lines[index] === undefined; attempt++) {
        try {
          lines[index] = await openSealedLine({
            socket: new WebSocket(`ws://127.0.0.1:${relay.port}/i/${tenant.home}/m/${sharedRoute}/pipe`) as unknown as SealSocket,
            fingerprint: binding.fingerprint, handshakeTimeoutMs: 1_000,
          })
        } catch (error) {
          lastConnectionError = error
          await Bun.sleep(20)
        }
      }
      if (lines[index] === undefined) throw lastConnectionError ?? new Error("The tenant machine line did not open.")
    }

    const audience = await Promise.all(sidecars.map(async (sidecar) => {
      const binding = await createDaemonChannelClient({ socketPath: sidecar.socketPath, machineId: REMOTE_MACHINE }).readMachineSealBinding!({
        version: 1, machineId: REMOTE_MACHINE,
        installationId: tenants[sidecars.indexOf(sidecar)]!.home, machineRouteId: sharedRoute,
      })
      return { route: sharedRoute, fingerprint: binding.fingerprint } satisfies LineAudience
    }))
    const nonceOn = async (line: SealedLine): Promise<string> => {
      const challenge = await line.fetch("/v1/session/nonce")
      expect(challenge.status).toBe(200)
      return ((await challenge.json()) as { nonce: string }).nonce
    }
    const proof = async (index: number, nonce: string, forLine: LineAudience) => {
      const ts = Date.now()
      const signature = Buffer.from(await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" }, keys[index]!.privateKey,
        new TextEncoder().encode(sessionProofMessage(nonce, "phone-key", ts, forLine)),
      )).toString("base64url")
      return { kind: "signature", version: 2, nonce, ts, route: forLine.route,
        fingerprint: forLine.fingerprint, signature }
    }
    const sessionOn = (line: SealedLine, signed: object) => line.fetch("/v1/session", {
      method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ deviceId: "phone-key", proof: signed }),
    })
    /* Even with the other tenant's route and seal named honestly, a foreign
       phone key and a nonce issued by the peer cannot create this session. */
    expect((await sessionOn(lines[1]!, await proof(0, await nonceOn(lines[1]!), audience[1]!))).status).toBe(403)
    expect((await sessionOn(lines[1]!, await proof(1, await nonceOn(lines[0]!), audience[1]!))).status).toBe(403)

    const cookies: string[] = []
    for (const index of [0, 1]) {
      const response = await sessionOn(lines[index]!, await proof(index, await nonceOn(lines[index]!), audience[index]!))
      expect(response.status).toBe(200)
      cookies[index] = response.headers.get("set-cookie")!
      const board = await lines[index]!.fetch("/v1/board/stream", { headers: { cookie: cookies[index]! } })
      expect(board.status).toBe(200)
      expect((await readBoardSnapshot(board)).contexts.map(context => context.id)).toEqual([tenants[index]!.context])
    }
    for (const index of [0, 1]) {
      const other = 1 - index
      expect((await lines[index]!.fetch("/v1/rpc/tools", {
        method: "POST", headers: { cookie: cookies[other]!, "content-type": "application/json" }, body: "{}",
      })).status).not.toBe(200)
      expect((await lines[index]!.fetch("/v1/board/stream", { headers: { cookie: cookies[other]! } })).status).not.toBe(200)
    }
  } finally {
    for (const line of lines) { line.close(); await line.closed }
    for (const sidecar of sidecars.reverse()) await stopSidecar(sidecar)
    await relay.stop()
    await rm(root, { recursive: true, force: true })
  }
}, 30_000)

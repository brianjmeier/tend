import { realClock } from "../runtime/timers"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { startRelay } from "../../../relay/relay"
import { digestEncodedStationTransferFiles } from "../stations/station-transfer"
import { mintSealKey } from "./seal"
import { mintRelayKey, routeIdOf } from "../../../../packages/protocol/src/route-relay-wire"
import { sessionProofMessage, type LineAudience } from "../../../../packages/protocol/src/phone-gateway-wire"
import { openSealedLine, type SealedLine, type SealSocket } from "./seal-client"
import { createDaemonChannelClient } from "../transport/daemon-channel-client"
import { encodeMachineEndpointKey, machineEndpointKeyPath, type MachineEndpointKey } from "../machines/machine-endpoint-key"
import { encodeMachineGrantAuthority, machineGrantAuthorityPath } from "../machines/machine-grant-authority"
import { machineGrantProjectionOf } from "../machines/machine-device-grants"
import type { GatewayDocument } from "./phone-gateway"
import { daemonLogPathFor } from "../runtime/daemon-log"

const MAC_HOME = "abcdefghijklmnopqrstuvwxyz"
const REMOTE_HOME = "bcdefghijklmnopqrstuvwxyza"
const REMOTE_MACHINE = "brian@dev.internal"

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
  readonly gatewayDocument?: GatewayDocument
  readonly gatewayText?: string
  readonly machineEndpointKey?: MachineEndpointKey
}): Promise<Sidecar> => {
  const stateDirectory = join(options.root, "state")
  const stationsDirectory = join(options.root, "stations")
  const socketPath = join(stateDirectory, "tend.sock")
  await mkdir(options.root, { recursive: true, mode: 0o700 })
  await Promise.all([
    mkdir(stateDirectory, { recursive: true, mode: 0o700 }),
    mkdir(stationsDirectory, { recursive: true, mode: 0o700 }),
  ])
  if (options.gatewayDocument !== undefined) {
    await writeFile(
      join(stateDirectory, "gateway.json"),
      `${JSON.stringify(options.gatewayDocument)}\n`,
      { mode: 0o600 },
    )
  }
  if (options.gatewayText !== undefined) {
    await writeFile(join(stateDirectory, "gateway.json"), options.gatewayText, { mode: 0o600 })
  }
  if (options.machineEndpointKey !== undefined) {
    await writeFile(
      machineEndpointKeyPath(stateDirectory),
      encodeMachineEndpointKey(options.machineEndpointKey),
      { mode: 0o600 },
    )
    await writeFile(
      machineGrantAuthorityPath(options.root),
      encodeMachineGrantAuthority({
        version: 1,
        machineId: options.machineEndpointKey.machineId,
        installationId: options.machineEndpointKey.installationId,
        capabilityDigest: "a".repeat(64),
      }),
      { mode: 0o600 },
    )
    const gateway = options.gatewayDocument
    if (gateway !== undefined) {
      const devices = gateway.devices.map(device => ({
        ...device,
        credential: {
          kind: "publicKey" as const,
          jwk: {
            kty: device.credential.jwk.kty,
            crv: device.credential.jwk.crv,
            x: device.credential.jwk.x,
            y: device.credential.jwk.y,
          },
        },
      }))
      const projection = machineGrantProjectionOf(
        { grantRevision: gateway.grantRevision, devices },
        options.machineEndpointKey.machineId,
        options.machineEndpointKey.installationId,
      )
      await writeFile(join(stateDirectory, "machine-device-grants-v1.json"), `${JSON.stringify(projection)}\n`, { mode: 0o600 })
    }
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
      "--stations-directory",
      stationsDirectory,
      ...(options.phoneHomeMachineId === undefined
        ? []
        : ["--phone-home-machine-id", options.phoneHomeMachineId]),
      ...argumentsForRole,
    ],
    {
      env: {
        ...process.env,
        CLOUDSDK_CONFIG: options.root,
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
  cookie: string,
): Promise<Response> =>
  line.fetch(`/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      cookie,
      "content-type": "application/json",
      "sec-fetch-site": "same-origin",
    },
    body: JSON.stringify(body),
  })

const phoneSession = async (
  line: SealedLine,
  fingerprint: string,
  deviceId: string,
  keys: CryptoKeyPair,
): Promise<string> => {
  const challenge = await line.fetch("/v1/session/nonce")
  const { nonce } = (await challenge.json()) as { nonce: string }
  const ts = realClock.now()
  const audience: LineAudience = { route: "home", fingerprint }
  const signature = Buffer.from(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, new TextEncoder().encode(sessionProofMessage(nonce, deviceId, ts, audience))),
  ).toString("base64url")
  const response = await line.fetch("/v1/session", {
    method: "POST",
    headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
    body: JSON.stringify({ deviceId, proof: { kind: "signature", version: 2, nonce, ts, route: "home", fingerprint, signature } }),
  })
  expect(response.status).toBe(200)
  return response.headers.get("set-cookie")!
}

const homeLine = async (sidecar: Sidecar, relayPort: number): Promise<{ line: SealedLine; fingerprint: string }> => {
  const status = await rpc(sidecar, "gateway.status", {})
  const { fingerprint, lines } = await status.json() as { fingerprint: string; lines: ReadonlyArray<{ kind: string; url: string }> }
  expect(fingerprint).toMatch(/^[a-z2-7]{32}$/)
  const route = new URL(lines.find((entry) => entry.kind === "relay")!.url).pathname.split("/")[2]!
  const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers,
    socket: new WebSocket(`ws://127.0.0.1:${relayPort}/r/${route}/pipe`) as unknown as SealSocket,
    fingerprint,
  })
  return { line, fingerprint }
}

const readBoardSnapshot = async (response: Response): Promise<{
  readonly stations: ReadonlyArray<{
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
            readonly stations?: ReadonlyArray<{
              readonly id?: unknown
              readonly sessions?: ReadonlyArray<{ readonly id?: unknown }>
            }>
          }
        }
        buffered = buffered.slice(newline + 1)
        if (line.type === "snapshot" && Array.isArray(line.snapshot?.stations)) {
          return { stations: line.snapshot.stations }
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

const remoteStation = (stationId = "workers") => {
  const source = `
import { defineStation, ssh, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("remote-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake", "attach"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: ${JSON.stringify(stationId)},
  title: ${JSON.stringify(`Remote ${stationId}`)},
  machine: ssh({ host: "dev-brian", terminal }),
})
`
  const files = [
    {
      path: "tend.station.ts",
      contents: Buffer.from(source).toString("base64"),
    },
  ]
  const identity = {
    machineId: REMOTE_MACHINE,
    stationId,
    fingerprint: "fp-phone-home-characterization",
    transferDigest: digestEncodedStationTransferFiles(files),
  }
  return { ...identity, files }
}

test("without an explicit remote selection, the Mac remains the only phone home", async () => {
  const root = await mkdtemp("/tmp/tph-")
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    clock: realClock,
    random: (count) => crypto.getRandomValues(new Uint8Array(count)),
    subtle: crypto.subtle,
    build: "test",
    publicUrl: null,
    wait: Bun.sleep,
    report: () => {},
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
        home: { id: MAC_HOME },
      },
    })
    remote = await spawnSidecar({
      root: join(root, "remote"),
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      machineId: REMOTE_MACHINE,
      gatewayDocument: {
        enabled: true,
        port: 0,
        devices: [],
        home: { id: REMOTE_HOME },
      },
    })

    const station = remoteStation()
    const synced = await rpc(remote, "host.sync", station)
    expect(synced.status).toBe(200)
    const activated = await rpc(remote, "host.activate", {
      machineId: station.machineId,
      stationId: station.stationId,
      fingerprint: station.fingerprint,
      transferDigest: station.transferDigest,
    })
    expect(activated.status).toBe(200)

    await eventually(async () => {
      const status = await (await rpc(local!, "gateway.status", {})).json() as { away?: { state?: string } }
      expect(status.away?.state).toBe("connected")
    })
    const { line } = await homeLine(local!, relay.port)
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
    clock: realClock,
    random: (count) => crypto.getRandomValues(new Uint8Array(count)),
    subtle: crypto.subtle,
    build: "test",
    publicUrl: null,
    wait: Bun.sleep,
    report: () => {},
  })
  let remote: Sidecar | undefined
  const phoneKeys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"])
  const phonePublicKey = await crypto.subtle.exportKey("jwk", phoneKeys.publicKey)

  try {
    remote = await spawnSidecar({
      root: join(root, "remote"),
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      machineId: REMOTE_MACHINE,
      phoneHomeMachineId: REMOTE_MACHINE,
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
        home: { id: MAC_HOME },
        relayKey: await mintRelayKey(crypto.subtle),
      },
    })

    const station = remoteStation()
    await eventually(async () => {
      const status = await (await rpc(remote!, "gateway.status", {})).json() as { away?: { state?: string } }
      expect(status.away?.state).toBe("connected")
    })
    const { line, fingerprint } = await homeLine(remote!, relay.port)
    const cookie = await phoneSession(line, fingerprint, "phone-key", phoneKeys)
    for (const [name, input] of [
      ["host.sync", station],
      [
        "host.activate",
        {
          machineId: station.machineId,
          stationId: station.stationId,
          fingerprint: station.fingerprint,
          transferDigest: station.transferDigest,
        },
      ],
    ] as const) {
      const refused = await phoneRpc(line, name, input, cookie)
      expect(refused.status, name).toBe(400)
      expect(await refused.json(), name).toEqual({
        error: {
          message: "Remote station deployment is the desktop's alone.",
        },
      })
    }

    expect((await rpc(remote, "host.sync", station)).status).toBe(200)
    expect(
      (
        await rpc(remote, "host.activate", {
          machineId: station.machineId,
          stationId: station.stationId,
          fingerprint: station.fingerprint,
          transferDigest: station.transferDigest,
        })
      ).status,
    ).toBe(200)

    const gatewayStatus = await rpc(remote, "gateway.status", {})
    expect(await gatewayStatus.json()).toMatchObject({
      enabled: true,
      listening: false,
      away: { state: "connected" },
    })
    expect((await phoneRpc(line, "tools", {}, cookie)).status).toBe(200)
    const spawned = await phoneRpc(
      line,
      "sessions.spawn",
      {
        stationId: "workers",
        displayName: "From the phone",
        launch: { executable: "sh" },
      },
      cookie,
    )
    expect(spawned.status).toBe(200)
    const spawnedSession = (await spawned.json()) as { readonly id?: unknown }
    expect(spawnedSession.id).toEqual(expect.any(String))

    const stream = await line.fetch("/v1/board/stream", {
      headers: {
        cookie,
        "sec-fetch-site": "same-origin",
      },
    })
    expect(stream.status).toBe(200)
    expect((await readBoardSnapshot(stream)).stations).toContainEqual(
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
      expect(relay.liveRoutes()).toEqual([])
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
  const relayKey = await mintRelayKey(crypto.subtle)
  const route = await routeIdOf(crypto.subtle, relayKey.publicJwk)
  const machineEndpointKey: MachineEndpointKey = { version: 2, machineId: REMOTE_MACHINE, installationId: MAC_HOME, relayKey }
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    clock: realClock,
    random: (count) => crypto.getRandomValues(new Uint8Array(count)),
    subtle: crypto.subtle,
    build: "test",
    publicUrl: null,
    wait: Bun.sleep,
    report: () => {},
  })
  let remote: Sidecar | undefined
  let line: SealedLine | undefined
  let pinnedFingerprint: string | undefined
  const cachedLine = (fingerprint = pinnedFingerprint!, lineRoute = route) => openSealedLine({ timers: testClock({ startsAt: 0 }).timers,
    socket: new WebSocket(`ws://127.0.0.1:${relay.port}/r/${lineRoute}/pipe`) as unknown as SealSocket,
    fingerprint, handshakeTimeoutMs: 1_000,
  })
  const machineAudience = (): LineAudience => ({ route, fingerprint: pinnedFingerprint! })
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
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: sidecar.socketPath, machineId: REMOTE_MACHINE })
    const binding = await client.readMachineSealBinding!({ version: 1, machineId: REMOTE_MACHINE, installationId: MAC_HOME, machineRouteId: route })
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
      machineEndpointKey,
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
    expect(relay.liveRoutes()).toEqual([route])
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
    expect((await readBoardSnapshot(board)).stations).toEqual([])
    expect((await line!.fetch("/v1/machines/seal-binding", { method: "POST", headers: { cookie: cookie!, "content-type": "application/json" }, body: JSON.stringify({ version: 1, machineId: REMOTE_MACHINE, installationId: MAC_HOME, machineRouteId: route }) })).status).toBe(403)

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
    expect((await readBoardSnapshot(reopenedBoard)).stations).toEqual([])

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

test("two installations on one relay keep phone grants, cookies, nonces and station bytes apart", async () => {
  const root = await mkdtemp("/tmp/tph-tenants-")
  const tenants = [
    { home: MAC_HOME, station: "alpha" },
    { home: REMOTE_HOME, station: "beta" },
  ] as const
  const keys = await Promise.all(tenants.map(() => crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"],
  )))
  const machineKeys = await Promise.all(tenants.map(() => mintRelayKey(crypto.subtle)))
  const routes = await Promise.all(machineKeys.map(key => routeIdOf(crypto.subtle, key.publicJwk)))
  const relay = startRelay({ hostname: "127.0.0.1", port: 0, clock: realClock, random: (count) => crypto.getRandomValues(new Uint8Array(count)), subtle: crypto.subtle, build: "test", publicUrl: null, wait: Bun.sleep, report: () => {} })
  const sidecars: Sidecar[] = []
  const lines: SealedLine[] = []
  try {
    for (const [index, tenant] of tenants.entries()) {
      const publicKey = await crypto.subtle.exportKey("jwk", keys[index]!.publicKey)
      const sidecar = await spawnSidecar({
        root: join(root, tenant.station),
        relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
        machineId: REMOTE_MACHINE,
        machineEndpointKey: {
          version: 2, machineId: REMOTE_MACHINE,
          installationId: tenant.home, relayKey: machineKeys[index]!,
        },
        gatewayDocument: {
          enabled: true, port: 7420,
          devices: [{ id: "phone-key", name: `Phone ${index}`, pairedAt: "2026-09-25T00:00:00.000Z",
            credential: { kind: "publicKey", jwk: publicKey } }],
        },
      })
      sidecars.push(sidecar)
      const station = remoteStation(tenant.station)
      expect((await rpc(sidecar, "host.sync", station)).status).toBe(200)
      expect((await rpc(sidecar, "host.activate", {
        machineId: station.machineId, stationId: station.stationId,
        fingerprint: station.fingerprint, transferDigest: station.transferDigest,
      })).status).toBe(200)
      const client = createDaemonChannelClient({ timers: realClock, now: realClock.now,  socketPath: sidecar.socketPath, machineId: REMOTE_MACHINE })
      const binding = await client.readMachineSealBinding!({
        version: 1, machineId: REMOTE_MACHINE, installationId: tenant.home, machineRouteId: routes[index]!,
      })
      let lastConnectionError: unknown
      for (let attempt = 0; attempt < 8 && lines[index] === undefined; attempt++) {
        try {
          lines[index] = await openSealedLine({ timers: realClock,
            socket: new WebSocket(`ws://127.0.0.1:${relay.port}/r/${routes[index]}/pipe`) as unknown as SealSocket,
            fingerprint: binding.fingerprint, handshakeTimeoutMs: 1_000,
          })
        } catch (error) {
          lastConnectionError = error
          await Bun.sleep(20)
        }
      }
      if (lines[index] === undefined) throw lastConnectionError ?? new Error("The tenant machine line did not open.")
    }

    const audience = await Promise.all(sidecars.map(async (sidecar, index) => {
      const binding = await createDaemonChannelClient({ timers: realClock, now: realClock.now,  socketPath: sidecar.socketPath, machineId: REMOTE_MACHINE }).readMachineSealBinding!({
        version: 1, machineId: REMOTE_MACHINE,
        installationId: tenants[index]!.home, machineRouteId: routes[index]!,
      })
      return { route: routes[index]!, fingerprint: binding.fingerprint } satisfies LineAudience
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
    expect((await sessionOn(lines[1]!, await proof(1, await nonceOn(lines[0]!), audience[1]!))).status).toBe(409)

    const cookies: string[] = []
    for (const index of [0, 1]) {
      const response = await sessionOn(lines[index]!, await proof(index, await nonceOn(lines[index]!), audience[index]!))
      expect(response.status).toBe(200)
      cookies[index] = response.headers.get("set-cookie")!
      const board = await lines[index]!.fetch("/v1/board/stream", { headers: { cookie: cookies[index]! } })
      expect(board.status).toBe(200)
      expect((await readBoardSnapshot(board)).stations.map(station => station.id)).toEqual([tenants[index]!.station])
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

test("a gateway.json that is not a gateway document and a malformed relay environment leave the daemon serving without a phone gateway", async () => {
  const root = await mkdtemp("/tmp/tph-")
  let local: Sidecar | undefined
  try {
    local = await spawnSidecar({ root: join(root, "local"), relayUrl: "not a relay", gatewayText: "{ not json\n" })
    expect((await fetch("http://tend.local/v1/health", { unix: local.socketPath })).ok).toBe(true)
    expect((await rpc(local, "gateway.status", {})).status).toBe(400)
    expect(await readFile(join(root, "local", "state", "gateway.json"), "utf8")).toBe("{ not json\n")
    const log = await readFile(daemonLogPathFor(join(root, "local", "state")), "utf8")
    expect(log).toContain("gateway.json is not a gateway document; Tend left it in place and will not start the phone gateway over it.")
    expect(log).toContain('TEND_RELAY_URL "not a relay" is not a relay Tend can use')
  } finally {
    await stopSidecar(local)
    await rm(root, { recursive: true, force: true })
  }
}, 20_000)

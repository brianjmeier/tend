/**
 * Phone-home placement through real processes and the real relay. These tests
 * deliberately observe the public relay boundary: constructing (or not
 * constructing) a gateway is an implementation detail; which home a phone can
 * reach is the product behavior.
 */
import { expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { startRelay } from "../relay/relay"
import { digestEncodedContextTransferFiles } from "./context-transfer"

const MAC_HOME = "abcdefghijklmnopqrstuvwxyz"
const REMOTE_MACHINE = "brian@dev.internal"

type Sidecar = {
  readonly process: ReturnType<typeof Bun.spawn>
  readonly socketPath: string
  readonly stdout: Promise<string>
  readonly stderr: Promise<string>
}

const eventually = async (
  assertion: () => void | Promise<void>,
  timeoutMs = 5_000,
): Promise<void> => {
  const deadline = Date.now() + timeoutMs
  let failure: unknown
  while (Date.now() < deadline) {
    try {
      await assertion()
      return
    } catch (error) {
      failure = error
      await Bun.sleep(10)
    }
  }
  throw failure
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

const stopSidecar = async (sidecar: Sidecar | undefined): Promise<void> => {
  if (sidecar === undefined) return
  const exited = await Promise.race([
    sidecar.process.exited.then(() => true),
    Bun.sleep(0).then(() => false),
  ])
  if (!exited) sidecar.process.kill("SIGTERM")
  const stopped = await Promise.race([
    sidecar.process.exited.then(() => true),
    Bun.sleep(2_000).then(() => false),
  ])
  if (!stopped) {
    sidecar.process.kill("SIGKILL")
    await sidecar.process.exited
  }
}

const spawnSidecar = async (options: {
  readonly root: string
  readonly relayUrl: string
  readonly machineId?: string
  readonly gatewayDocument?: object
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
      new URL("./daemon-sidecar.ts", import.meta.url).pathname,
      "--socket-path",
      socketPath,
      "--contexts-directory",
      contextsDirectory,
      ...argumentsForRole,
    ],
    {
      env: {
        ...process.env,
        TEND_GATEWAY_BIND: "127.0.0.1",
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

const remoteContext = () => {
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
  id: "workers",
  title: "Remote workers",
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
    contextId: "workers",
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
    const health = await fetch(`${relay.url}/h/${MAC_HOME}/v1/health`, {
      headers: { "sec-fetch-site": "same-origin" },
    })
    expect(health.status).toBe(200)
    expect(await health.json()).toMatchObject({
      status: "ready",
      gateway: true,
    })
  } finally {
    await stopSidecar(remote)
    await stopSidecar(local)
    await relay.stop()
    await rm(root, { recursive: true, force: true })
  }
}, 20_000)

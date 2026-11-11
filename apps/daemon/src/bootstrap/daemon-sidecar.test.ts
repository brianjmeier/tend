import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { afterEach, beforeEach, expect, test } from "bun:test"
import {
  chmod,
  lstat,
  link,
  unlink,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises"
import { join } from "node:path"

import { EventEmitter } from "node:events"
import { openSync, closeSync } from "node:fs"
import { createConnection } from "node:net"

import {
  bootDaemonWithRollback,
  createDaemonShutdown,
  createPublishedEndpointOwner,
  installFatalHandlers,
  probeDaemonSocketInactive,
  isDaemonStartupInterrupted,
} from "./daemon-sidecar-lifecycle"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { PHASE_BUDGET_MS, SHUTDOWN_GRACE_MS } from "../runtime/shutdown-budget"
import { daemonLogPathFor } from "../runtime/daemon-log"
import { STATE_DOCUMENT_FILENAME } from "../state/state-writer"
import { readJoinedStateDocument } from "../state/state-document-store"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { encodeMachineEndpointKey, machineEndpointKeyPath } from "../machines/machine-endpoint-key"
import { encodeMachineGrantAuthority, machineGrantAuthorityPath } from "../machines/machine-grant-authority"
import { mintRelayKey, routeIdOf } from "../../../../packages/protocol/src/route-relay-wire"
import { managedPhoneActivationIntentPath } from "../machines/managed-phone-activation-intent"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
let expectsCleanupFailure = false
afterEach(async () => {
  if (expectsCleanupFailure) {
    expectsCleanupFailure = false
    await expect(runtime.dispose()).rejects.toThrow("cleanup")
  } else await runtime.dispose()
})

test("a directly launched daemon creates its missing state root privately", async () => {
  const root = await temporary.create("tend-direct-state-root-")
  const stateDirectory = join(root, "state")
  const stationsDirectory = join(root, "stations")
  const socketPath = join(stateDirectory, "tend.sock")
  await mkdir(stationsDirectory)
  const child = Bun.spawn(
    [
      process.execPath,
      new URL("./daemon-sidecar.ts", import.meta.url).pathname,
      "--socket-path",
      socketPath,
      "--stations-directory",
      stationsDirectory,
      "--linux-runtime-path",
      join(root, "unused-linux-runtime.gz"),
      "--linux-daemon-bundle-path",
      join(root, "unused-linux-daemon.mjs"),
      "--linux-artifact-descriptor-path",
      join(root, "unused-linux-artifact.json"),
    ],
    { env: { ...process.env, CLOUDSDK_CONFIG: root }, stdout: "pipe", stderr: "pipe" },
  )
  const stderr = new Response(child.stderr).text()
  const unixFetch = fetch as typeof fetch &
    ((
      url: string,
      init: RequestInit & { readonly unix: string },
    ) => Promise<Response>)

  try {
    let health: Response | undefined
    for (;;) {
      health = await unixFetch("http://tend.local/v1/health", {
        unix: socketPath,
      }).catch(() => undefined)
      if (health?.ok) break
      if (child.exitCode !== null) {
        throw new Error(
          `The directly launched daemon exited ${child.exitCode}: ${await stderr}`,
        )
      }
      await Bun.sleep(20)
    }

    expect(health?.ok).toBe(true)
    expect(await health?.json()).not.toHaveProperty("artifactGeneration")
    expect((await lstat(stateDirectory)).mode & 0o777).toBe(0o700)
    expect((await lstat(join(stateDirectory, "source-publication-authority.json"))).mode & 0o777).toBe(0o600)
    const forced = await unixFetch("http://tend.local/v1/update/force-hold", { unix: socketPath })
    expect(forced.status).toBe(200)
    const forcedReader = forced.body!.getReader()
    expect(new TextDecoder().decode((await forcedReader.read()).value)).toMatch(/^ready [0-9a-f-]{36}\n$/)
    await forcedReader.cancel()
    const finalSocket = createConnection(socketPath)
    let finalAnswer = ""
    await new Promise<void>((resolve, reject) => {
      finalSocket.on("error", reject)
      finalSocket.on("data", chunk => {
        finalAnswer += chunk.toString()
        if (/ready [0-9a-f-]{36}\n/.test(finalAnswer)) resolve()
      })
      finalSocket.on("connect", () => finalSocket.write("GET /v1/update/hold-when-idle HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n"))
    })
    const lease = /ready ([0-9a-f-]{36})\n/.exec(finalAnswer)?.[1]
    expect(lease).toBeDefined()
    const committed = await unixFetch("http://tend.local/v1/rpc/updates.commit", {
      unix: socketPath,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lease }),
    })
    expect(committed.status).toBe(200)
    finalSocket.destroy()
    await child.exited
    expect(child.exitCode).toBe(0)
    expect(await readFile(daemonLogPathFor(stateDirectory), "utf8")).toContain("draining the old daemon with conversations 0, remote operations 0, deploy none.")
  } finally {
    child.kill("SIGTERM")
    await child.exited
    await rm(root, { recursive: true, force: true })
  }
})

test("a remote daemon keeps durable state separate from its stable runtime socket", async () => {
  const root = await temporary.create("tend-remote-durable-state-")
  const runtimeDirectory = join(root, "runtime")
  const stateDirectory = join(root, "durable-state")
  const stationsDirectory = join(root, "stations")
  const activeDirectory = join(root, "active")
  const manifestPath = join(activeDirectory, "manifest")
  const socketPath = join(runtimeDirectory, "tend.sock")
  await Promise.all([
    mkdir(runtimeDirectory, { mode: 0o700 }),
    mkdir(stationsDirectory, { mode: 0o700 }),
    mkdir(activeDirectory, { mode: 0o700 }),
  ])
  await writeFile(
    manifestPath,
    `runtime ${"a".repeat(64)}\ndaemon ${"b".repeat(64)}\n`,
    { mode: 0o600 },
  )
  const child = Bun.spawn(
    [
      process.execPath,
      new URL("./daemon-sidecar.ts", import.meta.url).pathname,
      "--socket-path",
      socketPath,
      "--state-directory",
      stateDirectory,
      "--stations-directory",
      stationsDirectory,
      "--machine-id",
      "brian@dev.internal",
      "--artifact-manifest-path",
      manifestPath,
    ],
    { stdout: "pipe", stderr: "pipe" },
  )
  const stderr = new Response(child.stderr).text()
  const unixFetch = fetch as typeof fetch &
    ((url: string, init: RequestInit & { readonly unix: string }) => Promise<Response>)

  try {
    let health: Response | undefined
    for (;;) {
      health = await unixFetch("http://tend.local/v1/health", {
        unix: socketPath,
      }).catch(() => undefined)
      if (health?.ok) break
      if (child.exitCode !== null) {
        throw new Error(`The remote daemon exited ${child.exitCode}: ${await stderr}`)
      }
      await Bun.sleep(20)
    }

    expect(health?.ok).toBe(true)
    expect((await lstat(stateDirectory)).mode & 0o777).toBe(0o700)
    expect((await lstat(join(stateDirectory, "source-publication-authority.json"))).mode & 0o777).toBe(0o600)
    expect((await lstat(join(stateDirectory, "source-publications"))).mode & 0o777).toBe(0o700)
    expect(
      await Bun.file(join(stateDirectory, "program-adapters-v1", "pi-extension.ts")).exists(),
    ).toBe(true)
    expect(
      await Bun.file(join(runtimeDirectory, "program-adapters-v1", "pi-extension.ts")).exists(),
    ).toBe(false)
    const held = await unixFetch("http://tend.local/v1/update/force-hold", { unix: socketPath })
    expect(held.status).toBe(200)
    const reader = held.body!.getReader()
    expect(new TextDecoder().decode((await reader.read()).value)).toMatch(/^ready [0-9a-f-]{36}\n$/)
    expect((await unixFetch("http://tend.local/v1/update/force-hold", { unix: socketPath })).status).toBe(409)
    await reader.cancel()
    reader.releaseLock()
    expect((await unixFetch("http://tend.local/v1/health", { unix: socketPath })).status).toBe(200)
    const stopped = await unixFetch("http://tend.local/v1/update/force-hold", { unix: socketPath })
    expect(stopped.status).toBe(200)
    child.kill("SIGTERM")
    await child.exited
    expect(child.exitCode).toBe(0)
    await stopped.body?.cancel().catch(() => undefined)
    expect(await Bun.file(socketPath).exists()).toBe(false)
  } finally {
    child.kill("SIGTERM")
    await child.exited
    await rm(root, { recursive: true, force: true })
  }
})

test("a normal machine daemon restart with an unfinished phone activation never admits the saved credential", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-machine-phone-restart-"))
  const stateDirectory = join(root, "state")
  const stationsDirectory = join(root, "stations")
  const activeDirectory = join(root, "active")
  const socketPath = join(root, "runtime", "tend.sock")
  const machineId = "brian@dev.internal"
  const installationId = "abcdefghijklmnopqrstuvwxyz"
  const relayKey = await mintRelayKey(crypto.subtle)
  const machineRouteId = await routeIdOf(crypto.subtle, relayKey.publicJwk)
  const binding = { version: 1, machineId, installationId, machineRouteId }
  const marker = managedPhoneActivationIntentPath(stateDirectory)
  await Promise.all([
    mkdir(stateDirectory, { mode: 0o700 }),
    mkdir(stationsDirectory, { mode: 0o700 }),
    mkdir(activeDirectory, { mode: 0o700 }),
    mkdir(join(root, "runtime"), { mode: 0o700 }),
  ])
  const manifestPath = join(activeDirectory, "manifest")
  await writeFile(manifestPath, activeManifest("a".repeat(64), "b".repeat(64)), { mode: 0o600 })
  await writeFile(machineGrantAuthorityPath(root), encodeMachineGrantAuthority({ version: 1, machineId, installationId, capabilityDigest: "a".repeat(64) }), { mode: 0o600 })
  await writeFile(machineEndpointKeyPath(stateDirectory), encodeMachineEndpointKey({ version: 2, machineId, installationId, relayKey }), { mode: 0o600 })
  await writeFile(join(stateDirectory, "gateway.json"), '{"enabled":true,"port":7420,"devices":[]}\n', { mode: 0o600 })

  const launch = (selected = false) => Bun.spawn([
    process.execPath,
    new URL("./daemon-sidecar.ts", import.meta.url).pathname,
    "--socket-path", socketPath,
    "--state-directory", stateDirectory,
    "--contexts-directory", stationsDirectory,
    "--machine-id", machineId,
    "--artifact-manifest-path", manifestPath,
    ...(selected ? ["--phone-home-machine-id", machineId] : []),
  ], { env: { ...process.env, TEND_RELAY_URL: "ws://127.0.0.1:1/hosts" }, stdout: "ignore", stderr: "ignore" })
  const readyLines = async () =>
    (await readFile(daemonLogPathFor(stateDirectory), "utf8").catch(() => "")).split("\n").filter(line => line.endsWith("Tend daemon ready.")).length
  const bootedSince = async (child: ReturnType<typeof Bun.spawn>, before: number) => {
    for (;;) {
      if (await readyLines() > before) return
      if (child.exitCode !== null) throw new Error(`The machine daemon exited ${child.exitCode} before finishing its boot.`)
      await Bun.sleep(20)
    }
  }
  const bindingStatus = async () => (await fetch("http://tend.local/v1/machines/seal-binding", {
    unix: socketPath,
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(binding),
  })).status
  let child: ReturnType<typeof Bun.spawn> | undefined
  let booted: number
  try {
    booted = await readyLines()
    child = launch()
    await bootedSince(child, booted)
    expect(await bindingStatus()).toBe(200)
    child.kill("SIGKILL")
    await child.exited
    child = undefined

    /* The service's Restart=always path can observe a published credential
       while the activation commit marker still stands. Invalid bytes are no
       excuse to use that credential. */
    await writeFile(marker, "{unfinished", { mode: 0o600 })
    booted = await readyLines()
    child = launch()
    await bootedSince(child, booted)
    expect(await bindingStatus()).toBe(503)
    child.kill("SIGTERM")
    await child.exited
    child = undefined

    /* Even an explicit remote-home selection must not open its gateway while
       this installation has an unfinished activation intent. */
    booted = await readyLines()
    child = launch(true)
    await bootedSince(child, booted)
    expect(await bindingStatus()).toBe(503)
    expect((await fetch("http://tend.local/v1/rpc/gateway.status", {
      unix: socketPath, method: "POST", headers: { "content-type": "application/json" }, body: "{}",
    })).status).toBe(400)
  } finally {
    child?.kill("SIGKILL")
    await child?.exited
    await rm(root, { recursive: true, force: true })
  }
}, 30_000)

const activeManifest = (runtime: string, daemon: string): string =>
  `runtime ${runtime}\ndaemon ${daemon}\n`

const readFirstLine = async (response: Response): Promise<unknown> => {
  const reader = response.body?.getReader()
  if (reader === undefined) throw new Error("The daemon stream has no body.")
  const decoder = new TextDecoder()
  let buffered = ""
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) throw new Error("The daemon stream closed before hello.")
      buffered += decoder.decode(next.value, { stream: true })
      const newline = buffered.indexOf("\n")
      if (newline !== -1) return JSON.parse(buffered.slice(0, newline))
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

test("a remote daemon captures its private active generation before serving", async () => {
  const root = await temporary.create("tend-remote-generation-")
  const stateDirectory = join(root, "state")
  const stationsDirectory = join(root, "stations")
  const activeDirectory = join(root, "active")
  const manifestPath = join(activeDirectory, "manifest")
  const replacement = join(root, "replacement")
  const socketPath = join(stateDirectory, "tend.sock")
  await Promise.all([
    mkdir(stationsDirectory, { mode: 0o700 }),
    mkdir(activeDirectory, { mode: 0o700 }),
  ])
  await writeFile(
    manifestPath,
    activeManifest("a".repeat(64), "b".repeat(64)),
    { mode: 0o600 },
  )
  const child = Bun.spawn(
    [
      process.execPath,
      new URL("./daemon-sidecar.ts", import.meta.url).pathname,
      "--socket-path",
      socketPath,
      "--stations-directory",
      stationsDirectory,
      "--machine-id",
      "brian@dev.internal",
      "--artifact-manifest-path",
      manifestPath,
    ],
    { stdout: "pipe", stderr: "pipe" },
  )
  const stderr = new Response(child.stderr).text()
  const unixFetch = fetch as typeof fetch &
    ((url: string, init: RequestInit & { readonly unix: string }) => Promise<Response>)
  const expected =
    "f350d42541caada8bddfe459eb61a206f8c3a412992492d22be5c028598023dc"

  try {
    let health: Response | undefined
    for (;;) {
      health = await unixFetch("http://tend.local/v1/health", {
        unix: socketPath,
      }).catch(() => undefined)
      if (health?.ok) break
      if (child.exitCode !== null) {
        throw new Error(`The remote daemon exited ${child.exitCode}: ${await stderr}`)
      }
      await Bun.sleep(20)
    }

    expect(await health?.json()).toMatchObject({ artifactGeneration: expected })
    const hello = await readFirstLine(
      await unixFetch("http://tend.local/v1/board/stream", {
        unix: socketPath,
      }),
    )
    expect(hello).toMatchObject({ type: "hello", artifactGeneration: expected })

    await writeFile(
      replacement,
      activeManifest("c".repeat(64), "d".repeat(64)),
      { mode: 0o600 },
    )
    await rename(replacement, manifestPath)
    expect(
      await unixFetch("http://tend.local/v1/health", { unix: socketPath }).then(
        (response) => response.json(),
      ),
    ).toMatchObject({ artifactGeneration: expected })
    expect(
      await readFirstLine(
        await unixFetch("http://tend.local/v1/board/stream", {
          unix: socketPath,
        }),
      ),
    ).toMatchObject({ type: "hello", artifactGeneration: expected })
  } finally {
    child.kill("SIGTERM")
    await child.exited
    await rm(root, { recursive: true, force: true })
  }
})

test("a remote daemon serves before its first station pass, like the Mac's", async () => {
  const root = await temporary.create("tend-remote-serves-first-")
  const activeDirectory = join(root, "active")
  const manifestPath = join(activeDirectory, "manifest")
  await Promise.all([
    mkdir(join(root, "stations"), { mode: 0o700 }),
    mkdir(join(root, "state"), { mode: 0o700 }),
    mkdir(activeDirectory, { mode: 0o700 }),
  ])
  await writeFile(manifestPath, activeManifest("a".repeat(64), "b".repeat(64)), { mode: 0o600 })
  const daemon = spawnLoggedDaemon(root, ["--machine-id", "brian@dev.internal", "--artifact-manifest-path", manifestPath])
  try {
    const stamps = bootStamps(await logWithin(daemon, "Boot: local hosting pass done", 15_000))
    expect(stamps.indexOf("Boot: server listening")).toBeGreaterThan(stamps.indexOf("Boot: source reservations restored"))
    expect(stamps.indexOf("Boot: local hosting pass done")).toBeGreaterThan(stamps.indexOf("Boot: server listening"))
  } finally {
    daemon.child.kill("SIGTERM")
    await daemon.child.exited
  }
})

test("remote manifest startup failures happen before server publication", async () => {
  const scenarios = [
    "missing flag",
    "relative path",
    "malformed file",
  ] as const

  await Promise.all(scenarios.map(async (scenario) => {
    const root = await temporary.create("tend-remote-generation-refusal-")
    const stateDirectory = join(root, "state")
    const stationsDirectory = join(root, "stations")
    const activeDirectory = join(root, "active")
    const manifestPath = join(activeDirectory, "manifest")
    const socketPath = join(stateDirectory, "tend.sock")
    const diagnosticPath = join(root, "daemon.stderr")
    await Promise.all([
      mkdir(stationsDirectory, { mode: 0o700 }),
      mkdir(activeDirectory, { mode: 0o700 }),
    ])
    if (scenario === "malformed file") {
      await writeFile(manifestPath, "runtime malformed\n", { mode: 0o600 })
    }
    const manifestArguments =
      scenario === "missing flag"
        ? []
        : [
            "--artifact-manifest-path",
            scenario === "relative path" ? "active/manifest" : manifestPath,
          ]
    const child = Bun.spawn(
      [
        process.execPath,
        new URL("./daemon-sidecar.ts", import.meta.url).pathname,
        "--socket-path",
        socketPath,
        "--stations-directory",
        stationsDirectory,
        "--machine-id",
        "brian@dev.internal",
        ...manifestArguments,
      ],
      { stdout: "ignore", stderr: Bun.file(diagnosticPath) },
    )

    try {
      const exitCode = await child.exited
      expect(exitCode, scenario).not.toBe(0)
      expect(await readFile(diagnosticPath, "utf8"), scenario).toContain(
        scenario === "missing flag" || scenario === "relative path"
          ? "The remote Tend daemon needs an absolute --artifact-manifest-path."
          : "The remote Tend artifact manifest is invalid.",
      )
      expect(await Bun.file(socketPath).exists(), scenario).toBe(false)
    } finally {
      child.kill("SIGTERM")
      await child.exited
      await rm(root, { recursive: true, force: true })
    }
  }))
})

test("failed startup drains every constructed owner before removing lock and socket", async () => {
  const failure = new Error("server startup failed")
  const events: string[] = []
  let releaseFirstOwner!: () => void
  const secondOwnerStarted = new Promise<void>((resolve) => {
    releaseFirstOwner = resolve
  })

  await expect(
    bootDaemonWithRollback({ runtime,
      start: async () => {
        runtime.own(async () => {
          events.push("first-owner-stopping")
          await secondOwnerStarted
          events.push("first-owner-stopped")
        })
        runtime.own(async () => {
          events.push("second-owner-stopping")
          releaseFirstOwner()
          events.push("second-owner-stopped")
        })
        runtime.own(async () => {
          events.push("writer-closed")
        }, "writer")
        throw failure
      },
      removeLock: async () => {
        events.push("lock-removed")
      },
      removeSocket: async () => {
        events.push("socket-removed")
      },
    }),
  ).rejects.toBe(failure)

  expect(events.slice(0, 2)).toEqual([
    "first-owner-stopping",
    "second-owner-stopping",
  ])
  expect(events.indexOf("first-owner-stopped")).toBeLessThan(
    events.indexOf("writer-closed"),
  )
  expect(events.indexOf("second-owner-stopped")).toBeLessThan(
    events.indexOf("writer-closed"),
  )
  expect(events.slice(-2).sort()).toEqual(["lock-removed", "socket-removed"])
})

test("SIGTERM and SIGINT share one shutdown that joins both cleanup outcomes before exit", async () => {
  let releaseOwners!: () => void
  const ownersReleased = new Promise<void>((resolve) => {
    releaseOwners = resolve
  })
  let releaseSocket!: () => void
  const socketReleased = new Promise<void>((resolve) => {
    releaseSocket = resolve
  })
  const lockFailure = new Error("lock cleanup failed")
  const reports: unknown[] = []
  const exits: number[] = []
  let stopCalls = 0
  let lockCalls = 0
  let socketCalls = 0
  const shutdown = createDaemonShutdown({
    graceMs: SHUTDOWN_GRACE_MS,
    timers: testClock({ startsAt: 0 }).timers,
    stopOwners: async () => {
      stopCalls += 1
      await ownersReleased
    },
    removeLock: async () => {
      lockCalls += 1
      throw lockFailure
    },
    removeSocket: async () => {
      socketCalls += 1
      await socketReleased
    },
    report: (error) => reports.push(error),
    exit: (code) => exits.push(code),
    drainProgress: () => ({ draining: [], waiting: [] }),
  })

  const fromTerm = shutdown()
  const fromInt = shutdown()
  expect(fromInt).toBe(fromTerm)
  expect(stopCalls).toBe(1)
  expect(lockCalls).toBe(0)
  expect(socketCalls).toBe(0)

  releaseOwners()
  await Bun.sleep(0)
  expect(lockCalls).toBe(1)
  expect(socketCalls).toBe(1)
  expect(exits).toEqual([])

  releaseSocket()
  await fromTerm
  expect(reports).toEqual([lockFailure])
  expect(exits).toEqual([1])
})

test("an owner drain that never settles is abandoned at the grace, and the endpoints still go", async () => {
  const reports: unknown[] = []
  const exits: number[] = []
  let lockCalls = 0
  let socketCalls = 0
  const clock = testClock({ startsAt: 0 })
  const shutdown = createDaemonShutdown({
    timers: clock.timers,
    stopOwners: () => new Promise<never>(() => {}),
    drainProgress: () => ({ draining: ["hosting"], waiting: ["sessions", "merger", "writer"] }),
    removeLock: async () => {
      lockCalls += 1
    },
    removeSocket: async () => {
      socketCalls += 1
    },
    report: (error) => reports.push(error),
    exit: (code) => exits.push(code),
    graceMs: 20,
  })

  const stopping = shutdown()
  await clock.advance(20)
  await stopping

  expect(lockCalls).toBe(1)
  expect(socketCalls).toBe(1)
  expect(String(reports[0])).toContain("abandoned the owner drain")
  expect(String(reports[0])).toContain("the hosting phase never settled; sessions, merger and writer never began draining")
  expect(exits).toEqual([1])
})

const shutdownOver = (runtime: DaemonRuntime, clock: ReturnType<typeof testClock>) => {
  const reports: unknown[] = []
  const exits: number[] = []
  const shutdown = createDaemonShutdown({
    timers: clock.timers,
    graceMs: SHUTDOWN_GRACE_MS,
    stopOwners: () => runtime.shutdown(clock.timers),
    drainProgress: runtime.drainProgress,
    removeLock: async () => {},
    removeSocket: async () => {},
    report: (error) => reports.push(error),
    exit: (code) => exits.push(code),
  })
  return { shutdown, reports, exits }
}

test("a planned stop whose owners end within their phases exits 0", async () => {
  const stopped = createDaemonRuntime()
  const clock = testClock({ startsAt: 0 })
  const events: string[] = []
  const loop = Promise.withResolvers<void>()
  stopped.own(() => { loop.resolve(); return loop.promise.then(() => { events.push("hosting") }) }, "hosting")
  stopped.own(() => { events.push("writer") }, "writer")
  const { shutdown, reports, exits } = shutdownOver(stopped, clock)

  await shutdown()

  expect(events).toEqual(["hosting", "writer"])
  expect(reports).toEqual([])
  expect(exits).toEqual([0])
})

test("a phase that never settles exits 1 naming that phase, and the writer still drains so durable writes land", async () => {
  const stopped = createDaemonRuntime()
  const clock = testClock({ startsAt: 0 })
  const landed: string[] = []
  stopped.own(() => new Promise<never>(() => {}), "hosting")
  stopped.own(() => { landed.push("the last durable write") }, "writer")
  const { shutdown, reports, exits } = shutdownOver(stopped, clock)

  const stopping = shutdown()
  await Bun.sleep(0)
  await clock.advance(PHASE_BUDGET_MS.services + PHASE_BUDGET_MS.hosting)
  await stopping

  expect(landed).toEqual(["the last durable write"])
  expect(exits).toEqual([1])
  expect(reports).toHaveLength(1)
  expect(String(reports[0])).toContain("in the hosting phase")
  expect(((reports[0] as AggregateError).errors[0] as Error).message).toContain("The hosting phase did not drain by its deadline")
})

test("a boot-time signal drains every constructed owner before deciding the process outcome", async () => {
  const events: string[] = []
  const exits: number[] = []
  let releaseBoot!: () => void
  const bootReleased = new Promise<void>((resolve) => {
    releaseBoot = resolve
  })
  const once = (event: string) => {
    let removal: Promise<void> | undefined
    return () =>
      (removal ??= Promise.resolve().then(() => {
        events.push(event)
      }))
  }
  const removeLock = once("lock-removed")
  const removeSocket = once("socket-removed")

  let boot!: ReturnType<typeof bootDaemonWithRollback<string>>
  const shutdown = createDaemonShutdown({
    graceMs: SHUTDOWN_GRACE_MS,
    timers: testClock({ startsAt: 0 }).timers,
    stopOwners: async () => {
      void runtime.dispose()
      try {
        await boot
      } catch (error) {
        if (!isDaemonStartupInterrupted(error)) throw error
      }
    },
    removeLock,
    removeSocket,
    report: (error) => events.push(`reported:${String(error)}`),
    exit: (code) => exits.push(code),
    drainProgress: runtime.drainProgress,
  })

  boot = bootDaemonWithRollback({ runtime,
    removeLock,
    removeSocket,
    start: async () => {
      runtime.own(async () => {
        events.push("first-owner-stopped")
      })
      await bootReleased
      runtime.own(async () => {
        events.push("second-owner-stopped")
      })
      runtime.checkpoint()
      return "ready"
    },
  })

  const fromTerm = shutdown()
  const fromInt = shutdown()
  expect(fromInt).toBe(fromTerm)
  await Bun.sleep(0)
  expect(events).toEqual(["first-owner-stopped"])
  expect(exits).toEqual([])

  releaseBoot()
  await fromTerm
  expect(events).toEqual([
    "first-owner-stopped",
    "second-owner-stopped",
    "lock-removed",
    "socket-removed",
  ])
  expect(exits).toEqual([0])
})

test("private program adapters materialize before session process admission", async () => {
  const source = await Bun.file(
    new URL("./daemon-sidecar.ts", import.meta.url),
  ).text()
  const materialized = source.indexOf("await materializeProgramAdapters({")
  const sessions = source.indexOf("createSessionHost({")

  expect(materialized).toBeGreaterThanOrEqual(0)
  expect(sessions).toBeGreaterThan(materialized)
  expect(source).toContain(
    "programAdapterBinDirectory: programAdapters.binDirectory",
  )
  expect(source).toContain(
    "resolveStartingAgent: (token) => sessions.resolveStartingAgent(token)",
  )
})

test("startup rollback preserves lock and socket endpoints replaced by a successor owner", async () => {
  const root = await temporary.create("tend-sidecar-endpoints-")
  const lockPath = join(root, "tend.sock.lock")
  const socketPath = join(root, "tend.sock")
  const successorLock = join(root, "successor.lock")
  const successorSocket = join(root, "successor.sock")
  await Promise.all([
    writeFile(lockPath, "first-lock"),
    writeFile(socketPath, "first-socket"),
    writeFile(successorLock, "successor-lock"),
    writeFile(successorSocket, "successor-socket"),
  ])
  const lockOwner = createPublishedEndpointOwner(lockPath)
  const socketOwner = createPublishedEndpointOwner(socketPath)
  await Promise.all([lockOwner.capture(), socketOwner.capture()])
  const primary = new Error("first boot failed")

  await expect(
    bootDaemonWithRollback({ runtime,
      removeLock: lockOwner.removeIfOwned,
      removeSocket: socketOwner.removeIfOwned,
      start: async () => {
        runtime.own(async () => {
          await Promise.all([
            rename(successorLock, lockPath),
            rename(successorSocket, socketPath),
          ])
        })
        throw primary
      },
    }),
  ).rejects.toBe(primary)

  expect(await Bun.file(lockPath).text()).toBe("successor-lock")
  expect(await Bun.file(socketPath).text()).toBe("successor-socket")

  const production = await Bun.file(
    new URL("./daemon-sidecar.ts", import.meta.url),
  ).text()
  expect(production.match(/removeLock: lockEndpoint\.removeIfOwned/g)).toHaveLength(
    2,
  )
  expect(
    production.match(/removeSocket: socketEndpoint\.removeIfOwned/g),
  ).toHaveLength(2)
  expect(production).toContain("await socketEndpoint.capture()")
  expect(production).toContain("await lockEndpoint.capture()")
})

test("source reservations gate serving and the local station pass runs after the server listens", async () => {
  const source = await Bun.file(
    new URL("./daemon-sidecar.ts", import.meta.url),
  ).text()
  const reservations = source.indexOf('await mainThread.phase("the source reservation restore", () => restoreDaemonBeforeServing({')
  const building = source.indexOf("await hosting.markStationsBuilding()")
  const serverStart = source.indexOf("await startDaemonServer(")
  const afterServing = source.indexOf("reconcileStationsAfterServing(")
  const socketCapture = source.indexOf("await socketEndpoint.capture()")
  const pollingStart = source.indexOf("hosting.startPolling()")

  expect(reservations).toBeGreaterThanOrEqual(0)
  expect(building).toBeGreaterThan(reservations)
  expect(serverStart).toBeGreaterThan(building)
  expect(afterServing).toBeGreaterThan(serverStart)
  expect(socketCapture).toBeGreaterThan(serverStart)
  expect(pollingStart).toBeGreaterThan(socketCapture)
})

test("the local daemon requires every shell-carried linux artifact path", async () => {
  const source = await Bun.file(
    new URL("./daemon-sidecar.ts", import.meta.url),
  ).text()

  expect(source).toContain('argumentValue("--linux-runtime-path")')
  expect(source).toContain(
    'throw new Error("The Tend daemon needs an absolute --linux-runtime-path.")',
  )
  expect(source).toContain('argumentValue("--linux-daemon-bundle-path")')
  expect(source).toContain(
    '"The Tend daemon needs an absolute --linux-daemon-bundle-path."',
  )
  expect(source).toContain('argumentValue("--linux-artifact-descriptor-path")')
  expect(source).toContain(
    '"The Tend daemon needs an absolute --linux-artifact-descriptor-path."',
  )
})

test("shutdown aborts never-settling remote sync before draining in-flight hosting work", async () => {
  const events: string[] = []
  const remoteAbort = new AbortController()
  const remoteSync = new Promise<void>((resolve) => {
    remoteAbort.signal.addEventListener("abort", () => resolve(), {
      once: true,
    })
  })

  const stopping = stopDaemonLifecycle({
    server: {
      stop: async () => {
        events.push("server-admission-closed")
      },
    },
    remoteStations: {
      stop: () => {
        events.push("remote-admission-closed")
        remoteAbort.abort()
        return remoteSync.then(() => {
          events.push("remote-joined")
        })
      },
    },
    hosting: {
      stop: async () => {
        events.push("hosting-drain-started")
        await remoteSync
        events.push("hosting-drained")
      },
    },
    sessions: {
      stop: async () => {
        events.push("sessions-stopped")
      },
    },
    mergedSnapshots: {
      stop: () => events.push("snapshot-merge-stopped"),
    },
    writer: {
      close: async () => {
        events.push("writer-closed")
      },
    },
  })

  expect(events.slice(0, 2)).toEqual([
    "server-admission-closed",
    "remote-admission-closed",
  ])
  await stopping
  expect(events.indexOf("remote-admission-closed")).toBeLessThan(
    events.indexOf("hosting-drain-started"),
  )
  expect(events.indexOf("hosting-drained")).toBeLessThan(
    events.indexOf("writer-closed"),
  )
  expect(events.indexOf("sessions-stopped")).toBeLessThan(
    events.indexOf("writer-closed"),
  )
  expect(events.indexOf("snapshot-merge-stopped")).toBeLessThan(
    events.indexOf("writer-closed"),
  )
})

test("shutdown drains remote hosting before stopping its hosting and writer dependencies", async () => {
  const events: string[] = []
  let releaseRemoteHosting!: () => void
  const remoteHostingReleased = new Promise<void>((resolve) => {
    releaseRemoteHosting = resolve
  })
  const stopping = stopDaemonLifecycle({
    server: {
      stop: async () => {
        events.push("server-admission-closed")
        await remoteHostingReleased
        events.push("server-handlers-drained")
      },
    },
    remoteHosting: {
      stop: async () => {
        events.push("remote-hosting-admission-closed")
        await remoteHostingReleased
        events.push("remote-hosting-drained")
      },
    },
    hosting: {
      stop: async () => {
        events.push("hosting-stopped")
      },
    },
    sessions: {
      stop: async () => {
        events.push("sessions-stopped")
      },
    },
    writer: {
      close: async () => {
        events.push("writer-closed")
      },
    },
  })

  expect(events).toEqual([
    "server-admission-closed",
    "remote-hosting-admission-closed",
  ])
  await Bun.sleep(0)
  expect(events).not.toContain("hosting-stopped")
  expect(events).not.toContain("writer-closed")
  releaseRemoteHosting()
  await stopping
  expect(events.indexOf("remote-hosting-drained")).toBeLessThan(
    events.indexOf("hosting-stopped"),
  )
  expect(events.indexOf("server-handlers-drained")).toBeLessThan(
    events.indexOf("writer-closed"),
  )
  expect(events.at(-1)).toBe("writer-closed")
})

test("shutdown closes and drains the phone gateway before its writer", async () => {
  const events: string[] = []
  let releaseGateway!: () => void
  const gatewayReleased = new Promise<void>((resolve) => {
    releaseGateway = resolve
  })
  const stopping = stopDaemonLifecycle({
    server: {
      stop: async () => {
        events.push("server-stopped")
      },
    },
    gateway: {
      stop: async () => {
        events.push("gateway-stopping")
        await gatewayReleased
        events.push("gateway-stopped")
      },
    },
    hosting: {
      stop: async () => {
        events.push("hosting-stopped")
      },
    },
    sessions: {
      stop: async () => {
        events.push("sessions-stopped")
      },
    },
    writer: {
      close: async () => {
        events.push("writer-closed")
      },
    },
  })

  expect(events).toEqual([
    "server-stopped",
    "gateway-stopping",
    "hosting-stopped",
    "sessions-stopped",
  ])
  await Bun.sleep(0)
  expect(events).not.toContain("writer-closed")
  releaseGateway()
  await stopping
  expect(events.slice(-2)).toEqual(["gateway-stopped", "writer-closed"])
})

test("shutdown closes every component admission before awaiting the server drain", async () => {
  const stopped: string[] = []
  let hostingStarted!: () => void
  let sessionsStarted!: () => void
  const hostingAdmissionClosed = new Promise<void>((resolve) => {
    hostingStarted = resolve
  })
  const sessionsAdmissionClosed = new Promise<void>((resolve) => {
    sessionsStarted = resolve
  })
  const stopping = stopDaemonLifecycle({
    server: {
      stop: async () => {
        stopped.push("server")
        await Promise.all([hostingAdmissionClosed, sessionsAdmissionClosed])
      },
    },
    remoteStations: {
      stop: async () => {
        stopped.push("remote")
      },
    },
    hosting: {
      stop: async () => {
        stopped.push("hosting")
        hostingStarted()
      },
    },
    sessions: {
      stop: async () => {
        stopped.push("sessions")
        sessionsStarted()
      },
    },
    writer: { close: async () => {} },
  })

  expect(stopped).toEqual(["server", "remote", "hosting", "sessions"])
  await stopping
})

test("shutdown drains every owner before reporting an earlier stop failure", async () => {
  expectsCleanupFailure = true
  const events: string[] = []
  let releaseRemote!: () => void
  const remoteReleased = new Promise<void>((resolve) => {
    releaseRemote = resolve
  })
  const stopping = stopDaemonLifecycle({
    server: {
      stop: async () => {
        events.push("server-stopped")
        throw new Error("server stop failed")
      },
    },
    remoteStations: {
      stop: async () => {
        events.push("remote-stopping")
        await remoteReleased
        events.push("remote-stopped")
      },
    },
    hosting: {
      stop: async () => {
        events.push("hosting-stopped")
      },
    },
    sessions: {
      stop: async () => {
        events.push("sessions-stopped")
      },
    },
    mergedSnapshots: {
      stop: () => events.push("snapshots-stopped"),
    },
    writer: {
      close: async () => {
        events.push("writer-closed")
      },
    },
  })
  const outcome = stopping.catch((error: unknown) => error)
  await Bun.sleep(0)

  expect(events).toContain("hosting-stopped")
  expect(events).toContain("sessions-stopped")
  expect(events).not.toContain("writer-closed")
  releaseRemote()
  expect(((await outcome) as AggregateError).errors).toEqual([new Error("server stop failed")])
  expect(events.slice(-3)).toEqual([
    "remote-stopped",
    "snapshots-stopped",
    "writer-closed",
  ])
})

function stopDaemonLifecycle(services: {
  server: { stop(): Promise<void> }
  gateway?: { stop(): Promise<void> }
  machineEndpoint?: { stop(): Promise<void> }
  remoteStations?: { stop(): Promise<void> }
  remoteHosting?: { stop(): Promise<void> }
  hosting: { stop(): Promise<void> }
  sessions: { stop(): Promise<void> }
  conversations?: { stop(): Promise<void> }
  mergedSnapshots?: { stop(): void }
  writer: { close(): Promise<void> }
}) {
  runtime.own(() => services.writer.close(), "writer")
  if (services.mergedSnapshots) runtime.own(() => services.mergedSnapshots!.stop(), "merger")
  for (const owner of [services.server, services.gateway, services.machineEndpoint,
    services.conversations, services.remoteStations, services.remoteHosting]) {
    if (owner) runtime.own(() => owner.stop())
  }
  runtime.own(() => services.hosting.stop(), services.remoteHosting ? "hosting" : "services")
  runtime.own(() => services.sessions.stop(), services.remoteHosting ? "sessions" : "services")
  return runtime.dispose()
}

test("startup and cleanup failures are both visible after all resources drain", async () => {
  expectsCleanupFailure = true
  const primary = new Error("boot failed")
  const cleanup = new Error("cleanup failed")
  let writerClosed = false
  const failure = await bootDaemonWithRollback({ runtime,
    removeLock: async () => {}, removeSocket: async () => {},
    start: async () => {
      runtime.own(() => { writerClosed = true }, "writer")
      runtime.own(() => { throw cleanup })
      throw primary
    },
  }).then(() => undefined, (error: unknown) => error)
  expect(writerClosed).toBe(true)
  expect((failure as AggregateError).errors).toEqual([primary, cleanup])
})

test("a fatal cause exits 1 even when the drain and the endpoints settle cleanly", async () => {
  const exits: number[] = []
  const reports: unknown[] = []
  const shutdown = createDaemonShutdown({
    graceMs: SHUTDOWN_GRACE_MS,
    timers: testClock({ startsAt: 0 }).timers,
    stopOwners: async () => {},
    removeLock: async () => {},
    removeSocket: async () => {},
    report: (error) => reports.push(error),
    exit: (code) => exits.push(code),
    drainProgress: () => ({ draining: [], waiting: [] }),
  })
  await shutdown({ reason: new Error("injected"), origin: "unhandled rejection" })
  expect(reports).toEqual([])
  expect(exits).toEqual([1])
})

test("one handler owns unhandled rejections and uncaught exceptions: log, drain once, exit 1", async () => {
  const emitter = new EventEmitter()
  const lines: Array<{ message: string; detail: unknown }> = []
  const causes: unknown[] = []
  const exits: number[] = []
  let drained = 0
  const shutdown = createDaemonShutdown({
    graceMs: SHUTDOWN_GRACE_MS,
    timers: testClock({ startsAt: 0 }).timers,
    stopOwners: async () => { drained += 1 },
    removeLock: async () => {},
    removeSocket: async () => {},
    report: () => {},
    exit: (code) => exits.push(code),
    drainProgress: () => ({ draining: [], waiting: [] }),
  })
  const fatal = installFatalHandlers({
    process: emitter as unknown as Pick<NodeJS.Process, "on">,
    log: (message, detail) => lines.push({ message, detail }),
    shutdown: () => (cause) => {
      causes.push(cause)
      return shutdown(cause)
    },
    contain: () => false,
    exit: (code) => exits.push(code),
  })

  const rejection = new Error("injected rejection")
  emitter.emit("unhandledRejection", rejection, Promise.resolve())
  const exception = new Error("late throw")
  emitter.emit("uncaughtException", exception, "uncaughtException")
  fatal(new Error("writer defect"), "state publication defect")
  await Bun.sleep(0)
  await Bun.sleep(0)

  expect(lines[0]).toEqual({ message: "Fatal unhandled rejection; draining the daemon and exiting 1.", detail: rejection })
  expect(lines[1]?.message).toContain("Another uncaught exception arrived while the daemon was already draining")
  expect(lines[2]?.message).toContain("Another state publication defect arrived")
  expect(causes).toEqual([{ reason: rejection, origin: "unhandled rejection" }])
  expect(drained).toBe(1)
  expect(exits).toEqual([1])
})

test("a failure a station's code leaked is contained by its station; one the daemon leaked still drains and exits", () => {
  const emitter = new EventEmitter()
  const lines: string[] = []
  const exits: number[] = []
  const contained: unknown[] = []
  const stationFailure = new Error("a station timer rejected")
  installFatalHandlers({
    process: emitter as unknown as Pick<NodeJS.Process, "on">,
    log: (message) => lines.push(message),
    shutdown: () => undefined,
    contain: (reason) => {
      if (reason !== stationFailure) return false
      contained.push(reason)
      return true
    },
    exit: (code) => exits.push(code),
  })
  emitter.emit("unhandledRejection", stationFailure, Promise.resolve())
  emitter.emit("uncaughtException", stationFailure, "uncaughtException")
  expect(contained).toEqual([stationFailure, stationFailure])
  expect(lines).toEqual([])
  expect(exits).toEqual([])
  emitter.emit("unhandledRejection", new Error("a daemon defect"), Promise.resolve())
  expect(lines).toEqual(["Fatal unhandled rejection before the daemon could drain; exiting 1."])
  expect(exits).toEqual([1])
})

test("a fatal before bootstrap built the shutdown logs and exits 1 on its own", () => {
  const emitter = new EventEmitter()
  const lines: string[] = []
  const exits: number[] = []
  installFatalHandlers({
    process: emitter as unknown as Pick<NodeJS.Process, "on">,
    log: (message) => lines.push(message),
    shutdown: () => undefined,
    contain: () => false,
    exit: (code) => exits.push(code),
  })
  emitter.emit("uncaughtException", new Error("argv"), "uncaughtException")
  expect(lines).toEqual(["Fatal uncaught exception before the daemon could drain; exiting 1."])
  expect(exits).toEqual([1])
})

const spawnLoggedDaemon = (root: string, extra: string[] = [], env: Record<string, string | undefined> = process.env) => {
  const stateDirectory = join(root, "state")
  const stationsDirectory = join(root, "stations")
  const socketPath = join(stateDirectory, "tend.sock")
  const logPath = daemonLogPathFor(stateDirectory)
  const logFd = openSync(logPath, "a")
  const child = Bun.spawn(
    [
      process.execPath,
      new URL("./daemon-sidecar.ts", import.meta.url).pathname,
      "--socket-path",
      socketPath,
      "--stations-directory",
      stationsDirectory,
      "--linux-runtime-path",
      join(root, "unused-linux-runtime.gz"),
      "--linux-daemon-bundle-path",
      join(root, "unused-linux-daemon.mjs"),
      "--linux-artifact-descriptor-path",
      join(root, "unused-linux-artifact.json"),
      ...extra,
    ],
    { stdin: "ignore", stdout: logFd, stderr: logFd, env: { ...env, CLOUDSDK_CONFIG: root } },
  )
  closeSync(logFd)
  return { child, stateDirectory, stationsDirectory, socketPath, logPath, lockPath: `${socketPath}.lock` }
}

test("a rejection no station's code can be traced to drains the daemon, removes its endpoints and leaves a log line", async () => {
  const root = await temporary.create("tend-daemon-fatal-")
  await mkdir(join(root, "state"), { mode: 0o700 })
  const stationDirectory = join(root, "stations", "faulty")
  await mkdir(stationDirectory, { recursive: true })
  await writeFile(
    join(stationDirectory, "tend.station.ts"),
    `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("unused"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "faulty",
  title: "Faulty",
  machine: local({ terminal }),
  loop: {
    every: "1m",
    async run(tend) {
      await tend.draw({ phase: "about-to-fail" })
      void Promise.reject("injected fatal rejection")
      await new Promise((resolve) => setTimeout(resolve, 50))
    },
  },
})
`,
  )
  const brokenDirectory = join(root, "stations", "broken")
  await mkdir(brokenDirectory, { recursive: true })
  await writeFile(join(brokenDirectory, "tend.station.ts"), "export default defineStation({ starterBoard: \"blank\", childRoles: [], this is not a module")
  const daemon = spawnLoggedDaemon(root)
  try {
    const exitCode = await daemon.child.exited
    const log = await readFile(daemon.logPath, "utf8")
    expect(exitCode, log).toBe(1)
    expect(log).toContain("[tend] station discovery worker: ")
    expect(log).toContain("Fatal unhandled rejection; draining the daemon and exiting 1.")
    expect(log).toContain("injected fatal rejection")
    expect(log).toContain("Tend daemon exiting 1.")
    expect(await Bun.file(daemon.socketPath).exists()).toBe(false)
    expect(await Bun.file(daemon.lockPath).exists()).toBe(false)
    const document = await readJoinedStateDocument(daemon.stateDirectory, 0) as {
      stations: Array<{ id: string; draw: unknown }>
    }
    expect(document.stations.find((station) => station.id === "faulty")?.draw).toEqual({ phase: "about-to-fail" })
  } finally {
    daemon.child.kill("SIGKILL")
    await daemon.child.exited.catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
}, 20_000)

test("a corrupt state document is set aside and the daemon boots empty, with the refusal and both file names in the log", async () => {
  const root = await temporary.create("tend-daemon-corrupt-boot-")
  await mkdir(join(root, "state"), { mode: 0o700 })
  await mkdir(join(root, "stations"))
  const statePath = join(root, "state", STATE_DOCUMENT_FILENAME)
  await writeFile(statePath, "{ this is not json", { mode: 0o600 })
  const daemon = spawnLoggedDaemon(root)
  try {
    let log = ""
    for (;;) {
      log = await readFile(daemon.logPath, "utf8")
      if (log.includes("Tend daemon ready.")) break
      if (daemon.child.exitCode !== null) throw new Error(`The daemon exited ${daemon.child.exitCode}: ${log}`)
      await Bun.sleep(50)
    }
    expect(log).toContain(`Tend daemon ${TEND_BUILD_ID} starting`)
    expect(log).toContain("Tend daemon ready.")
    const rejected = (await readdir(join(root, "state"))).filter((name) => name.startsWith(`${STATE_DOCUMENT_FILENAME}.rejected-`))
    expect(rejected).toHaveLength(1)
    expect(await readFile(join(root, "state", rejected[0]!), "utf8")).toBe("{ this is not json")
    expect(log).toContain(`error The state document at ${statePath} was refused and set aside as ${join(root, "state", rejected[0]!)}.`)
    expect(log).toContain(`The state document at ${statePath} is not valid JSON.`)
    expect(log).toContain("starting empty")
    expect(JSON.parse(await readFile(statePath, "utf8"))).toMatchObject({ buildId: TEND_BUILD_ID, stations: [] })
  } finally {
    daemon.child.kill("SIGTERM")
    await daemon.child.exited.catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
}, 20_000)

test("a state document a newer build wrote refuses boot, naming both versions, and is left in place", async () => {
  const root = await temporary.create("tend-daemon-newer-boot-")
  await mkdir(join(root, "state"), { mode: 0o700 })
  await mkdir(join(root, "stations"))
  const statePath = join(root, "state", STATE_DOCUMENT_FILENAME)
  const newer = JSON.stringify({ schemaVersion: 9_999, buildId: "9.9.9", revision: 0, stations: [], archived: [], invocations: {}, retainedInvocations: [] })
  await writeFile(statePath, newer, { mode: 0o600 })
  const daemon = spawnLoggedDaemon(root)
  try {
    const exitCode = await daemon.child.exited
    const log = await readFile(daemon.logPath, "utf8")
    expect(exitCode, log).toBe(1)
    expect(log).toContain("Fatal startup failure; draining the daemon and exiting 1.")
    expect(log).toContain(`schema version 9999, written by build 9.9.9; this build (${TEND_BUILD_ID}) understands schema version`)
    expect(await readFile(statePath, "utf8")).toBe(newer)
    expect((await readdir(join(root, "state"))).filter((name) => name.includes("rejected"))).toEqual([])
    expect(await Bun.file(daemon.socketPath).exists()).toBe(false)
    expect(await Bun.file(daemon.lockPath).exists()).toBe(false)
  } finally {
    daemon.child.kill("SIGKILL")
    await daemon.child.exited.catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
}, 20_000)

test("a startup the daemon lock refuses leaves the state document untouched: no migration, no generation, nothing set aside", async () => {
  const root = await temporary.create("tend-daemon-locked-boot-")
  await mkdir(join(root, "state"), { mode: 0o700 })
  await mkdir(join(root, "stations"))
  const statePath = join(root, "state", STATE_DOCUMENT_FILENAME)
  const legacy = `${JSON.stringify({ revision: 42, stations: [], archived: [], invocations: {}, retainedInvocations: [] }, null, 2)}\n`
  await writeFile(statePath, legacy, { mode: 0o600 })
  const lockPath = join(root, "state", "tend.sock.lock")
  const lock = JSON.stringify({ version: 1, pid: process.pid, uid: process.getuid?.() ?? 0 })
  await writeFile(lockPath, lock, { mode: 0o600 })
  const daemon = spawnLoggedDaemon(root)
  try {
    const exitCode = await daemon.child.exited
    const log = await readFile(daemon.logPath, "utf8")
    expect(exitCode, log).toBe(1)
    expect(log).toContain("Another Tend daemon is already starting.")
    expect(log).not.toContain("Migrated the state document")
    expect(await readFile(statePath, "utf8")).toBe(legacy)
    expect(await readFile(lockPath, "utf8")).toBe(lock)
    expect((await readdir(join(root, "state"))).sort()).toEqual(["daemon.log", STATE_DOCUMENT_FILENAME, "tend.sock.lock"])
  } finally {
    daemon.child.kill("SIGKILL")
    await daemon.child.exited.catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
}, 20_000)


const bootWithOneRemoteMachine = async (prefix: string, sshScript: string) => {
  const root = await temporary.create(prefix)
  await mkdir(join(root, "state"), { mode: 0o700 })
  await mkdir(join(root, "stations"))
  const bin = join(root, "bin")
  await mkdir(bin)
  await writeFile(join(bin, "ssh"), `#!/bin/sh\necho $$ >> "${join(root, "ssh-pids")}"\n${sshScript}\n`, { mode: 0o755 })
  await writeFile(join(root, "state", "remote-station-ownership-v1.json"), JSON.stringify({ version: 1, stations: [{
    stationId: "far", machineId: "tester@unreachable.invalid", host: "tester@unreachable.invalid",
    sourceDirectory: join(root, "stations", "far"), sourceName: "far", fingerprint: "f1",
    title: "Far", terminalId: "main", confirmed: true, suspended: true,
  }] }), { mode: 0o600 })
  return { root, daemon: spawnLoggedDaemon(root, [], { ...process.env, PATH: `${bin}:${process.env.PATH}` }) }
}

const sshPidsOf = async (root: string, withinMs: number): Promise<number[]> => {
  const deadline = performance.now() + withinMs
  for (;;) {
    const pids = (await readFile(join(root, "ssh-pids"), "utf8").catch(() => "")).split("\n").filter((line) => line !== "").map(Number)
    if (pids.length > 0) return pids
    if (performance.now() > deadline) throw new Error(`The daemon ran no ssh within ${withinMs} ms.`)
    await Bun.sleep(50)
  }
}

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const logWithin = async (daemon: ReturnType<typeof spawnLoggedDaemon>, marker: string, withinMs: number): Promise<string> => {
  const deadline = performance.now() + withinMs
  for (;;) {
    const log = await readFile(daemon.logPath, "utf8")
    if (log.includes(marker)) return log
    if (daemon.child.exitCode !== null) throw new Error(`The daemon exited ${daemon.child.exitCode}: ${log}`)
    if (performance.now() > deadline) throw new Error(`The daemon did not log "${marker}" within ${withinMs} ms: ${log}`)
    await Bun.sleep(50)
  }
}

const bootStamps = (text: string) =>
  text.match(/Boot: [a-z -]+ in [0-9]+ ms\./g)?.map((line) => line.replace(/ in [0-9]+ ms\.$/, "")) ?? []

test.each([
  ["never answers", "exec sleep 600", [true]],
  ["refuses at once", "exit 255", [true, false]],
] as const)("a remote machine whose SSH %s does not hold the socket: /v1/health answers, ready is logged, and SIGTERM leaves no ssh behind", async (_, sshScript, runningBeforeSigterm) => {
  const { root, daemon } = await bootWithOneRemoteMachine("tend-daemon-unreachable-", sshScript)
  try {
    const log = await logWithin(daemon, "Tend daemon ready.", 15_000)
    expect(log).not.toContain("Fatal")
    const listening = bootStamps(log).indexOf("Boot: server listening")
    expect(bootStamps(log).slice(0, listening + 1)).toEqual([
      "Boot: artifact generation captured",
      "Boot: lock claimed",
      "Boot: pre-rename layout migrated",
      "Boot: agent accounts opened",
      "Boot: state writer opened",
      "Boot: program adapters materialized",
      "Boot: grants opened",
      "Boot: machine files started",
      "Boot: conversations reconciled",
      "Boot: publication authority opened",
      "Boot: source reservations restored",
      "Boot: server listening",
    ])
    const passDone = bootStamps(await logWithin(daemon, "Boot: local hosting pass done", 15_000))
    expect(passDone.indexOf("Boot: local hosting pass done")).toBeGreaterThan(passDone.indexOf("Boot: server listening"))
    const health = await fetch("http://tend.local/v1/health", { unix: daemon.socketPath })
    expect(health.status).toBe(200)
    expect(((await health.json()) as { status: string }).status).toBe("ready")
    const ssh = await sshPidsOf(root, 15_000)
    expect(runningBeforeSigterm).toContain(ssh.some(isAlive))
    daemon.child.kill("SIGTERM")
    expect(await daemon.child.exited).toBe(0)
    expect(ssh.filter(isAlive)).toEqual([])
  } finally {
    daemon.child.kill("SIGKILL")
    await daemon.child.exited.catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
}, 30_000)

test("the bootstrap-owned socket probe distinguishes live and stale aliases and drains its child", async () => {
  const root = await temporary.create("tend-stale-socket-probe-")
  const birth = join(root, "birth.sock")
  const path = join(root, "tend.sock")
  const scope = runtime.scope("services")
  const clock = testClock({ startsAt: 0 })
  const server = Bun.serve({ unix: birth, fetch: () => new Response("live") })
  try {
    await link(birth, path)
    await unlink(birth)
    await expect(probeDaemonSocketInactive({ scope, timers: clock.timers, path })).resolves.toBe(false)
    expect(scope.activeChildren).toBe(0)
    expect(clock.armed()).toBe(0)
    server.stop(true)
    await expect(probeDaemonSocketInactive({ scope, timers: clock.timers, path })).resolves.toBe(true)
    expect(scope.activeChildren).toBe(0)
    expect(clock.armed()).toBe(0)
    await expect(probeDaemonSocketInactive({ scope, timers: clock.timers, path: join(root, "missing.sock") })).rejects.toThrow()
    expect(scope.activeChildren).toBe(0)
    expect(clock.armed()).toBe(0)
  } finally { server.stop(true) }
})

test("normal bootstrap reclaims its killed private socket through the dead-owner lock and publishes0600", async () => {
  const root = await temporary.create("tend-stale-bootstrap-")
  const stateDirectory = join(root, "state")
  const stationsDirectory = join(root, "stations")
  const socketPath = join(stateDirectory, "tend.sock")
  await mkdir(stationsDirectory)
  const launch = () => {
    const child = Bun.spawn([process.execPath, new URL("./daemon-sidecar.ts", import.meta.url).pathname,
      "--socket-path", socketPath, "--stations-directory", stationsDirectory,
      "--linux-runtime-path", join(root, "unused-linux-runtime.gz"),
      "--linux-daemon-bundle-path", join(root, "unused-linux-daemon.mjs"),
      "--linux-artifact-descriptor-path", join(root, "unused-linux-artifact.json")],
      { env: { ...process.env, CLOUDSDK_CONFIG: root }, stdout: "ignore", stderr: "pipe" })
    const stderr = new Response(child.stderr).text()
    return { child, stderr }
  }
  const ready = async (running: ReturnType<typeof launch>) => {
    const until = Date.now() + 10_000
    while (Date.now() < until) {
      const response = await fetch("http://tend.local/v1/health", { unix: socketPath }).catch(() => undefined)
      if (response?.ok) return await response.json() as { daemonInstanceId: string }
      if (running.child.exitCode !== null) throw new Error(`Fixture daemon exited:${await running.stderr}`)
      await Bun.sleep(20)
    }
    throw new Error("Fixture daemon did not become ready.")
  }
  let running = launch()
  try {
    const first = await ready(running)
    const previousSocket = await lstat(socketPath)
    running.child.kill("SIGKILL")
    await running.child.exited
    expect((await lstat(socketPath)).ino).toBe(previousSocket.ino)
    expect(JSON.parse(await readFile(`${socketPath}.lock`, "utf8")).pid).toBe(running.child.pid)
    running = launch()
    const second = await ready(running)
    expect(second.daemonInstanceId).not.toBe(first.daemonInstanceId)
    const publishedBy = Date.now() + 5_000
    while ((await lstat(socketPath)).nlink !== 1 && Date.now() < publishedBy) await Bun.sleep(10)
    const replacement = await lstat(socketPath)
    expect(replacement.mode & 0o777).toBe(0o600)
    expect(replacement.nlink).toBe(1)
    expect(replacement.uid).toBe(process.getuid!())
    expect(JSON.parse(await readFile(`${socketPath}.lock`, "utf8")).pid).toBe(running.child.pid)
    running.child.kill("SIGTERM")
    await running.child.exited
    expect(running.child.exitCode).toBe(0)
    expect(await lstat(socketPath).catch(() => undefined)).toBeUndefined()
    expect(await lstat(`${socketPath}.lock`).catch(() => undefined)).toBeUndefined()
  } finally { running.child.kill("SIGTERM"); await running.child.exited }
}, 15_000)


test("closing the bootstrap socket probe scope cancels and joins its native connection", async () => {
  const root = await temporary.create("tend-stale-probe-cancel-")
  const path = join(root, "tend.sock")
  const scope = runtime.scope("services")
  const clock = testClock({ startsAt: 0 })
  const server = Bun.serve({ unix: path, fetch: () => new Response("live") })
  try {
    const checking = probeDaemonSocketInactive({ scope, timers: clock.timers, path })
    const closing = scope.close()
    await expect(checking).rejects.toThrow("interrupted")
    await closing
    expect(scope.activeChildren).toBe(0)
    expect(clock.armed()).toBe(0)
  } finally { server.stop(true) }
})

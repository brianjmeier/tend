import { expect, test } from "bun:test"
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  bootDaemonWithRollback,
  createDaemonShutdown,
  createPublishedEndpointOwner,
  isDaemonStartupInterrupted,
  stopDaemonLifecycle,
} from "./daemon-sidecar-lifecycle"
import { STATE_DOCUMENT_FILENAME } from "../state/state-writer"

test("a directly launched daemon creates its missing state root privately", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-direct-state-root-"))
  const stateDirectory = join(root, "state")
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(stateDirectory, "tend.sock")
  await mkdir(contextsDirectory)
  const child = Bun.spawn(
    [
      process.execPath,
      new URL("./daemon-sidecar.ts", import.meta.url).pathname,
      "--socket-path",
      socketPath,
      "--contexts-directory",
      contextsDirectory,
      "--linux-runtime-path",
      join(root, "unused-linux-runtime.gz"),
      "--linux-daemon-bundle-path",
      join(root, "unused-linux-daemon.mjs"),
      "--linux-artifact-descriptor-path",
      join(root, "unused-linux-artifact.json"),
    ],
    { stdout: "pipe", stderr: "pipe" },
  )
  const stderr = new Response(child.stderr).text()
  const unixFetch = fetch as typeof fetch &
    ((
      url: string,
      init: RequestInit & { readonly unix: string },
    ) => Promise<Response>)

  try {
    let health: Response | undefined
    for (let attempt = 0; attempt < 100; attempt += 1) {
      health = await unixFetch("http://tend.local/v1/health", {
        unix: socketPath,
      }).catch(() => undefined)
      if (health?.ok) break
      const exitCode = await Promise.race([
        child.exited,
        Bun.sleep(20).then(() => undefined),
      ])
      if (exitCode !== undefined) {
        throw new Error(
          `The directly launched daemon exited ${exitCode}: ${await stderr}`,
        )
      }
    }

    expect(health?.ok).toBe(true)
    expect(await health?.json()).not.toHaveProperty("artifactGeneration")
    expect((await lstat(stateDirectory)).mode & 0o777).toBe(0o700)
  } finally {
    child.kill("SIGTERM")
    await child.exited
    await rm(root, { recursive: true, force: true })
  }
})

test("a remote daemon keeps durable state separate from its stable runtime socket", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-remote-durable-state-"))
  const runtimeDirectory = join(root, "runtime")
  const stateDirectory = join(root, "durable-state")
  const contextsDirectory = join(root, "contexts")
  const activeDirectory = join(root, "active")
  const manifestPath = join(activeDirectory, "manifest")
  const socketPath = join(runtimeDirectory, "tend.sock")
  await Promise.all([
    mkdir(runtimeDirectory, { mode: 0o700 }),
    mkdir(contextsDirectory, { mode: 0o700 }),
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
      "--contexts-directory",
      contextsDirectory,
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
    for (let attempt = 0; attempt < 100; attempt += 1) {
      health = await unixFetch("http://tend.local/v1/health", {
        unix: socketPath,
      }).catch(() => undefined)
      if (health?.ok) break
      const exitCode = await Promise.race([
        child.exited,
        Bun.sleep(20).then(() => undefined),
      ])
      if (exitCode !== undefined) {
        throw new Error(`The remote daemon exited ${exitCode}: ${await stderr}`)
      }
    }

    expect(health?.ok).toBe(true)
    expect((await lstat(stateDirectory)).mode & 0o777).toBe(0o700)
    expect(
      await Bun.file(join(stateDirectory, "program-adapters-v1", "pi-extension.ts")).exists(),
    ).toBe(true)
    expect(
      await Bun.file(join(runtimeDirectory, "program-adapters-v1", "pi-extension.ts")).exists(),
    ).toBe(false)
  } finally {
    child.kill("SIGTERM")
    await child.exited
    await rm(root, { recursive: true, force: true })
  }
})

test("SIGTERM bounds a real daemon even when admitted context code never settles", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-term-bound-"))
  const stateDirectory = join(root, "state")
  const contextsDirectory = join(root, "contexts")
  const contextDirectory = join(contextsDirectory, "blocked")
  const socketPath = join(stateDirectory, "tend.sock")
  const lockPath = `${socketPath}.lock`
  await mkdir(contextDirectory, { recursive: true })
  await writeFile(
    join(contextDirectory, "tend.context.ts"),
    `
import { defineContext, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("unused"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineContext({
  id: "blocked",
  title: "Blocked",
  machine: local({ terminal }),
  loop: {
    every: "1m",
    async run(tend) {
      await tend.draw({ phase: "blocking" })
      await new Promise(() => {
        setInterval(() => {}, 60_000)
      })
    },
  },
})
`,
  )
  const child = Bun.spawn(
    [
      process.execPath,
      new URL("./daemon-sidecar.ts", import.meta.url).pathname,
      "--socket-path",
      socketPath,
      "--contexts-directory",
      contextsDirectory,
      "--linux-runtime-path",
      join(root, "unused-linux-runtime.gz"),
      "--linux-daemon-bundle-path",
      join(root, "unused-linux-daemon.mjs"),
      "--linux-artifact-descriptor-path",
      join(root, "unused-linux-artifact.json"),
    ],
    { stdout: "pipe", stderr: "pipe" },
  )
  const stderr = new Response(child.stderr).text()
  const statePath = join(stateDirectory, STATE_DOCUMENT_FILENAME)
  let exited = false
  void child.exited.then(() => {
    exited = true
  })

  try {
    let contextRunStarted = false
    for (let attempt = 0; attempt < 300; attempt += 1) {
      const document = await readFile(statePath, "utf8")
        .then((source) => JSON.parse(source) as {
          contexts?: Array<{ id?: unknown; draw?: unknown }>
        })
        .catch(() => undefined)
      contextRunStarted =
        document?.contexts?.some(
          (context) =>
            context.id === "blocked" &&
            (context.draw as { phase?: unknown } | null)?.phase === "blocking",
        ) === true
      if (contextRunStarted) break
      const exitCode = await Promise.race([
        child.exited,
        Bun.sleep(10).then(() => undefined),
      ])
      if (exitCode !== undefined) {
        throw new Error(
          `The daemon exited ${exitCode} before its context run began: ${await stderr}`,
        )
      }
    }
    expect(contextRunStarted).toBe(true)

    const lock = JSON.parse(await readFile(lockPath, "utf8")) as {
      pid?: unknown
    }
    expect(lock.pid).toBe(child.pid)
    process.kill(child.pid, "SIGTERM")

    let timeout: ReturnType<typeof setTimeout> | undefined
    const outcome = await Promise.race([
      child.exited.then(() => ({ kind: "exited" as const })),
      new Promise<{ kind: "timed-out" }>((resolve) => {
        timeout = setTimeout(() => resolve({ kind: "timed-out" }), 7_000)
      }),
    ]).finally(() => clearTimeout(timeout))
    const endpoints = {
      socket: await Bun.file(socketPath).exists(),
      lock: await Bun.file(lockPath).exists(),
    }
    expect({ outcome, endpoints }).toEqual({
      outcome: { kind: "exited" },
      endpoints: { socket: false, lock: false },
    })
  } finally {
    if (!exited) {
      child.kill("SIGKILL")
      await child.exited.catch(() => undefined)
    }
    await rm(root, { recursive: true, force: true })
  }
}, 12_000)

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
  const root = await mkdtemp(join(tmpdir(), "tend-remote-generation-"))
  const stateDirectory = join(root, "state")
  const contextsDirectory = join(root, "contexts")
  const activeDirectory = join(root, "active")
  const manifestPath = join(activeDirectory, "manifest")
  const replacement = join(root, "replacement")
  const socketPath = join(stateDirectory, "tend.sock")
  await Promise.all([
    mkdir(contextsDirectory, { mode: 0o700 }),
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
      "--contexts-directory",
      contextsDirectory,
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
    for (let attempt = 0; attempt < 100; attempt += 1) {
      health = await unixFetch("http://tend.local/v1/health", {
        unix: socketPath,
      }).catch(() => undefined)
      if (health?.ok) break
      const exitCode = await Promise.race([
        child.exited,
        Bun.sleep(20).then(() => undefined),
      ])
      if (exitCode !== undefined) {
        throw new Error(`The remote daemon exited ${exitCode}: ${await stderr}`)
      }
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

test("remote manifest startup failures happen before server publication", async () => {
  const scenarios = [
    "missing flag",
    "relative path",
    "missing file",
    "empty file",
    "null file",
    "malformed file",
    "public mode",
    "symlink",
  ] as const

  for (const scenario of scenarios) {
    const root = await mkdtemp(join(tmpdir(), "tend-remote-generation-refusal-"))
    const stateDirectory = join(root, "state")
    const contextsDirectory = join(root, "contexts")
    const activeDirectory = join(root, "active")
    const manifestPath = join(activeDirectory, "manifest")
    const targetPath = join(root, "manifest-target")
    const socketPath = join(stateDirectory, "tend.sock")
    const diagnosticPath = join(root, "daemon.stderr")
    await Promise.all([
      mkdir(contextsDirectory, { mode: 0o700 }),
      mkdir(activeDirectory, { mode: 0o700 }),
    ])
    if (scenario === "empty file") {
      await writeFile(manifestPath, "", { mode: 0o600 })
    } else if (scenario === "null file") {
      await writeFile(manifestPath, "null\n", { mode: 0o600 })
    } else if (scenario === "malformed file") {
      await writeFile(manifestPath, "runtime malformed\n", { mode: 0o600 })
    } else if (scenario === "public mode") {
      await writeFile(
        manifestPath,
        activeManifest("a".repeat(64), "b".repeat(64)),
        { mode: 0o600 },
      )
      await chmod(manifestPath, 0o644)
    } else if (scenario === "symlink") {
      await writeFile(
        targetPath,
        activeManifest("a".repeat(64), "b".repeat(64)),
        { mode: 0o600 },
      )
      await symlink(targetPath, manifestPath)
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
        "--contexts-directory",
        contextsDirectory,
        "--machine-id",
        "brian@dev.internal",
        ...manifestArguments,
      ],
      { stdout: "ignore", stderr: Bun.file(diagnosticPath) },
    )

    try {
      const exitCode = await Promise.race([
        child.exited,
        Bun.sleep(1_000).then(() => undefined),
      ])
      expect(exitCode, scenario).not.toBeUndefined()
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
  }
})

test("failed startup drains every constructed owner before removing lock and socket", async () => {
  const failure = new Error("server startup failed")
  const events: string[] = []
  let releaseFirstOwner!: () => void
  const secondOwnerStarted = new Promise<void>((resolve) => {
    releaseFirstOwner = resolve
  })

  await expect(
    bootDaemonWithRollback({
      start: async (custody) => {
        custody.addOwner(async () => {
          events.push("first-owner-stopping")
          await secondOwnerStarted
          events.push("first-owner-stopped")
        })
        custody.addOwner(async () => {
          events.push("second-owner-stopping")
          releaseFirstOwner()
          events.push("second-owner-stopped")
        })
        custody.addFinalOwner(async () => {
          events.push("writer-closed")
        })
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

  const production = await Bun.file(
    new URL("./daemon-sidecar.ts", import.meta.url),
  ).text()
  expect(production).toContain("const boot = bootDaemonWithRollback({")
  expect(production.indexOf("await claimDaemonLock({")).toBeLessThan(
    production.indexOf("await materializeProgramAdapters({"),
  )
  expect(production).toContain("custody.addFinalOwner(() => writer.close())")
  expect(production).toContain("custody.addOwner(() => sessions.stop())")
  expect(production).toContain("custody.addOwner(() => hosting.stop())")
  expect(production).toContain("custody.addOwner(() => server.stop())")
  expect(production).toContain(
    "stopRemoteHostingStack({ remoteHosting, hosting, sessions })",
  )
  expect(production).toContain("remoteHosting: booted.remoteHosting")
  expect(production).toContain("removeLock: lockEndpoint.removeIfOwned")
  expect(production).toContain("removeSocket: socketEndpoint.removeIfOwned")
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
  const shutdown = createDaemonShutdown({
    /* Admitted context code blocking forever: the drain never resolves. */
    stopOwners: () => new Promise<never>(() => {}),
    removeLock: async () => {
      lockCalls += 1
    },
    removeSocket: async () => {
      socketCalls += 1
    },
    report: (error) => reports.push(error),
    exit: (code) => exits.push(code),
    ownerGraceMs: 20,
  })

  await shutdown()

  expect(lockCalls).toBe(1)
  expect(socketCalls).toBe(1)
  expect(String(reports[0])).toContain("abandoned the owner drain")
  expect(exits).toEqual([1])
})

test("a boot-time signal drains every constructed owner before deciding the process outcome", async () => {
  const events: string[] = []
  const exits: number[] = []
  const startup = new AbortController()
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
    stopOwners: async () => {
      startup.abort()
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
  })

  boot = bootDaemonWithRollback({
    signal: startup.signal,
    removeLock,
    removeSocket,
    start: async (custody) => {
      custody.addOwner(async () => {
        events.push("first-owner-stopped")
      })
      await bootReleased
      custody.addOwner(async () => {
        events.push("second-owner-stopped")
      })
      custody.checkpoint()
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

test("production installs the one signal owner before slow boot begins", async () => {
  const source = await Bun.file(
    new URL("./daemon-sidecar.ts", import.meta.url),
  ).text()
  const signalOwner = source.indexOf("const startupShutdown = new AbortController()")
  const shutdownOwner = source.indexOf("const shutdown = createDaemonShutdown({")
  const termHandler = source.indexOf('process.once("SIGTERM"')
  const intHandler = source.indexOf('process.once("SIGINT"')
  const boot = source.indexOf("const boot = bootDaemonWithRollback({")
  const generationCapture = source.indexOf(
    "await captureRemoteArtifactGeneration(artifactManifestPath)",
  )

  expect(signalOwner).toBeGreaterThanOrEqual(0)
  expect(shutdownOwner).toBeGreaterThan(signalOwner)
  expect(termHandler).toBeGreaterThan(shutdownOwner)
  expect(intHandler).toBeGreaterThan(shutdownOwner)
  expect(boot).toBeGreaterThan(intHandler)
  expect(generationCapture).toBeGreaterThan(boot)
  expect(source).toContain("signal: startupShutdown.signal")
  expect(source).toContain("startupShutdown.abort()")
  expect(source).toContain("custody.checkpoint()")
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
  const root = await mkdtemp(join(tmpdir(), "tend-sidecar-endpoints-"))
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
    bootDaemonWithRollback({
      removeLock: lockOwner.removeIfOwned,
      removeSocket: socketOwner.removeIfOwned,
      start: async (custody) => {
        custody.addOwner(async () => {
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

test("local recovery gates serving and remote polling starts only after endpoint capture", async () => {
  const source = await Bun.file(
    new URL("./daemon-sidecar.ts", import.meta.url),
  ).text()
  const recoveryBarrier = source.indexOf("await reconcileDaemonBeforeServing({")
  const serverStart = source.indexOf("await startDaemonServer(")
  const socketCapture = source.indexOf("await socketEndpoint.capture()")
  const pollingStart = source.indexOf("hosting.startPolling()")

  expect(recoveryBarrier).toBeGreaterThanOrEqual(0)
  expect(serverStart).toBeGreaterThan(recoveryBarrier)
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

test("the production remote coordinator consumes one immutable transfer snapshot", async () => {
  const source = await Bun.file(
    new URL("./daemon-sidecar.ts", import.meta.url),
  ).text()

  expect(source).toContain(
    "collectSnapshot: collectContextTransferSnapshot",
  )
  expect(source).not.toContain("collectFiles:")
  expect(source).not.toContain("fingerprintDirectory:")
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
    remoteContexts: {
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
  await Promise.race([
    stopping,
    Bun.sleep(100).then(() => {
      throw new Error("shutdown remained blocked on remote sync")
    }),
  ])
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
    remoteContexts: {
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
  await Promise.race([
    stopping,
    Bun.sleep(100).then(() => {
      throw new Error("component admission deadlocked behind the server drain")
    }),
  ])
})

test("shutdown drains every owner before reporting an earlier stop failure", async () => {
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
    remoteContexts: {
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
  await expect(outcome).resolves.toEqual(new Error("server stop failed"))
  expect(events.slice(-3)).toEqual([
    "remote-stopped",
    "snapshots-stopped",
    "writer-closed",
  ])
})

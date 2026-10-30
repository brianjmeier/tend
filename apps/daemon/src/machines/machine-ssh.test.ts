import { realClock } from "../runtime/timers"
import { sequentialIds } from "./test-support/sequential-ids"
import { beforeEach, afterEach, describe, expect, test } from "bun:test"
import {
  createDaemonRuntime,
  type DaemonRuntime,
  type DaemonScope,
} from "../runtime/daemon-runtime"
const fixtureDirectories: string[] = []
let poolRuntime: DaemonRuntime
let poolScope: DaemonScope
let expectedPoolRuntimeFailure: unknown
beforeEach(() => {
  poolRuntime = createDaemonRuntime()
  poolScope = poolRuntime.scope("services")
  expectedPoolRuntimeFailure = undefined
})
afterEach(async () => {
  try {
    if (expectedPoolRuntimeFailure === undefined) await poolRuntime.dispose()
    else {
      const failure = await poolRuntime.dispose().catch(error => error)
      expect(failure).toBeInstanceOf(AggregateError)
      expect(failure.errors).toEqual([expectedPoolRuntimeFailure])
    }
  } finally {
    for (const directory of fixtureDirectories.splice(0)) {
      await rm(directory, { recursive: true, force: true })
    }
  }
})
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises"
import { join } from "node:path"

import {
  createSshConnectionPool,
  createBunSshProcessRunner,
  createSshProcessRetirer,
  classifySshMasterFailure,
  resolveSshIdentity,
  SSH_LIVENESS_OPTIONS,
  BULK_IDLE_CLOSE_MS,
  type SshCommandResult,
  type SshCommandRunner,
  type SshProcess,
  type SshProcessRunner,
} from "./machine-ssh"
import { createRemoteDaemonProvisioner } from "./machine-provisioner"
import { MachineUnavailable } from "./machine-failures"
import { createDaemonChannelClient } from "../transport/daemon-channel-client"
import { describeLinuxArtifact } from "./artifact-generation"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const privateRuntimeDirectory = async (): Promise<string> => {
  const directory = await mkdtemp("/tmp/tend-ssh-fixture-")
  fixtureDirectories.push(directory)
  return directory
}

const waitUntil = async (condition: () => boolean): Promise<void> => {
  while (!condition()) await Bun.sleep(1)
}

const fixturePool = async (
  options: Omit<Parameters<typeof createSshConnectionPool>[0], "uid" | "runtimeDirectory">,
): Promise<{ pool: ReturnType<typeof createSshConnectionPool>; runtimeDirectory: string }> => {
  const runtimeDirectory = await privateRuntimeDirectory()
  return {
    pool: createSshConnectionPool({
      ...options,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    }),
    runtimeDirectory,
  }
}

test("rejected SSH exit observation remains a custody failure after TERM and KILL", async () => {
  const kills: string[] = []
  const observationFailure = new Error("exit observation failed")
  const retire = createSshProcessRetirer(async () => {})
  const process: SshProcess = {
    exited: Promise.reject(observationFailure),
    kill: (signal = "SIGTERM") => {
      kills.push(signal)
    },
  }

  const retirement = retire(process)
  await expect(retirement).rejects.toThrow(
    "An SSH process could not be stopped.",
  )
  const failure = await retirement.catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(AggregateError)
  expect((failure as AggregateError).errors).toEqual([observationFailure])
  expect(kills).toEqual(["SIGTERM", "SIGKILL"])
})

test("a custody-input release failure cannot prevent forceful process retirement", async () => {
  const kills: string[] = []
  let finish!: (exitCode: number) => void
  const retire = createSshProcessRetirer(async () => {})
  const process: SshProcess = {
    exited: new Promise<number>((resolve) => {
      finish = resolve
    }),
    releaseStdin: () => {
      throw new Error("stdin release failed")
    },
    kill: (signal = "SIGTERM") => {
      kills.push(signal)
      finish(143)
    },
  }

  await expect(retire(process)).resolves.toBeUndefined()
  expect(kills).toEqual(["SIGTERM"])
})

test("the production runner carries stdin as bytes and exposes supervised process exit", async () => {
  const production = createBunSshProcessRunner()
  const answer = await production.run(["/bin/cat"], {
    stdin: new Uint8Array([0, 1, 2, 127]),
  })
  expect(answer.exitCode).toBe(0)
  expect(Buffer.from(answer.stdout, "latin1")).toEqual(
    Buffer.from([0, 1, 2, 127]),
  )
  expect(answer.stderr).toBe("")

  const process = production.spawn(["/usr/bin/true"])
  await expect(process.exited).resolves.toBe(0)
  expect(process.stderr).toBeUndefined()
  const diagnosed = production.spawn(
    ["/bin/sh", "-c", "printf 'diagnostic' >&2"],
    { captureStderr: true },
  )
  if (diagnosed.stderr === undefined) throw new Error("captured SSH stderr stream missing")
  await expect(diagnosed.exited).resolves.toBe(0)
  await expect(new Response(diagnosed.stderr).text()).resolves.toBe("diagnostic")
})

test("the SSH master classifier names gcloud's own refusal to refresh, and nothing that only resembles it", () => {
  const signature = "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem refreshing your current auth tokens: Reauthentication failed. cannot prompt during non-interactive execution."
  expect(classifySshMasterFailure(signature)).toBe("auth-required")
  expect(classifySshMasterFailure("Permission denied (publickey).")).toBeUndefined()
  expect(classifySshMasterFailure("gcloud.compute.start-iap-tunnel: network unavailable")).toBeUndefined()
  expect(classifySshMasterFailure("Reauthentication failed; cannot prompt during non-interactive execution")).toBeUndefined()
  expect(classifySshMasterFailure("ERROR: (gcloud.compute.start-iap-tunnel) Other refresh failure: Reauthentication failed. cannot prompt during non-interactive execution.")).toBeUndefined()
  expect(classifySshMasterFailure("ERROR: (gcloud.compute.start-iap-tunnel) tunnel unavailable\nReauthentication failed.\ncannot prompt during non-interactive execution.")).toBeUndefined()
  expect(classifySshMasterFailure("ERROR: (gcloud.compute.start-iap-tunnel) Error while connecting [4003: 'failed to connect to backend']. (Failed to connect to backend.)")).toBeUndefined()
  expect(classifySshMasterFailure("ERROR: (gcloud.compute.start-iap-tunnel) Please run:\n\n  $ gcloud components update\n")).toBeUndefined()
  expect(classifySshMasterFailure("client_loop: send disconnect: Broken pipe\r\nConnection to UNKNOWN port 65535 closed by remote host.\r\n")).toBeUndefined()
})

test.each([
  ["an invalid grant", "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem refreshing your current auth tokens: ('invalid_grant: Bad Request', {'error': 'invalid_grant', 'error_description': 'Bad Request'})"],
  ["an expired or revoked token", "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem refreshing your current auth tokens: ('invalid_grant: Token has been expired or revoked.', {'error': 'invalid_grant', 'error_description': 'Token has been expired or revoked.'})"],
  ["a reauthentication gcloud requires", "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem refreshing your current auth tokens: Reauthentication required."],
  ["a reauthentication gcloud needs", "ERROR: (gcloud.compute.ssh) There was a problem refreshing your current auth tokens: Reauthentication is needed. Please run `gcloud auth login --update-adc` to reauthenticate."],
  ["a refresh gcloud names the account for", "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem refreshing auth tokens for account brian@example.com: ('invalid_grant: Bad Request', {'error': 'invalid_grant'})"],
  ["a reauthentication that could not prompt", "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem reauthenticating while refreshing your current auth tokens: Reauthentication failed. cannot prompt during non-interactive execution.\nPlease retry your command or run:\n\n  $ gcloud auth login\n"],
  ["a browser sign-in reauthentication needs", "ERROR: (gcloud.compute.start-iap-tunnel) Please run:\n\n  $ gcloud auth login\n\nto complete reauthentication."],
  ["no active account", "ERROR: (gcloud.compute.start-iap-tunnel) You do not currently have an active account selected.\nPlease run:\n\n  $ gcloud auth login\n"],
])("the SSH master classifier names %s as a sign-in the person must give", (_case, stderr) => {
  expect(classifySshMasterFailure(stderr)).toBe("auth-required")
})

const SLOW_PROXY_STDERR = [
  "Connection timed out during banner exchange\r\nConnection to UNKNOWN port 65535 timed out\r\n",
  "kex_exchange_identification: Connection closed by remote host\r\nConnection closed by UNKNOWN port 65535\r\n",
  "kex_exchange_identification: read: Connection reset by peer\r\nConnection reset by UNKNOWN port 65535\r\n",
]

test("the SSH master classifier names a proxy that timed out before the banner as slow-proxy", () => {
  for (const stderr of SLOW_PROXY_STDERR) expect(classifySshMasterFailure(stderr)).toBe("slow-proxy")
  expect(classifySshMasterFailure("ssh: connect to host dev.internal port 22: Connection refused")).toBeUndefined()
  expect(classifySshMasterFailure("Banner exchange went fine; kex_exchange_identification is a word in this sentence.")).toBeUndefined()
})

test("an IAP reauthentication refusal outranks the banner timeout it causes", () => {
  const signature = "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem refreshing your current auth tokens: Reauthentication failed. cannot prompt during non-interactive execution."
  expect(classifySshMasterFailure(`${signature}\n${SLOW_PROXY_STDERR[0]}`)).toBe("auth-required")
})

test.each([
  ["an SSH master IAP reauthentication refusal", "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem refreshing your current auth tokens: Reauthentication failed. cannot prompt during non-interactive execution.", "auth-required"],
  ["an SSH master whose IAP proxy timed out before the banner", SLOW_PROXY_STDERR[0]!, "slow-proxy"],
] as const)("%s becomes a typed machine failure without retaining stderr", async (_case, signature, reason) => {
  const stderr = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(signature))
    },
    cancel: () => new Promise<void>(() => {}),
  })
  const runtimeDirectory = await privateRuntimeDirectory()
  const clock = testClock({ startsAt: 0 })
  const pool = createSshConnectionPool({ now: () => 0,
    timers: clock.timers,
    scope: poolScope,
    runtimeDirectory,
    uid: process.getuid?.() ?? 0,
    runner: {
      run: async (argv) => argv[1] === "-G"
        ? { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        : { exitCode: 1, stdout: "", stderr: "" },
      spawn: () => ({ exited: Promise.resolve(255), stderr, kill: () => {} }),
    },
  })
  const connection = await pool.connection("dev-brian")
  const starting = connection.ensureMaster().catch(error => error)
  while (!clock.pending().includes(50)) await new Promise<void>(resolve => setImmediate(resolve))
  await clock.advance(50)
  const failure = await starting
  await pool.stop()
  expect(failure).toBeInstanceOf(Error)
  expect(failure).toMatchObject({ reason })
  expect((failure as Error).message).not.toContain("gcloud")
  expect((failure as Error).message).not.toContain("Reauthentication")
  expect((failure as Error).message).not.toContain("banner")
  expect(failure).not.toHaveProperty("cause")
})

test("an SSH master stderr read failure before startup cleanup stays generic and handled", async () => {
  const stderr = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.error(new Error("stderr-secret-marker"))
    },
  })
  const runtimeDirectory = await privateRuntimeDirectory()
  const pool = createSshConnectionPool({
    timers: testClock({ startsAt: 0 }).timers, now: () => 0,
    scope: poolScope,
    runtimeDirectory,
    uid: process.getuid?.() ?? 0,
    runner: {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        }
        await Bun.sleep(0)
        return { exitCode: 1, stdout: "", stderr: "" }
      },
      spawn: () => ({ exited: Promise.resolve(255), stderr, kill: () => {} }),
    },
  })
  const connection = await pool.connection("dev-brian")
  const failure = await connection.ensureMaster().catch(error => error)
  await pool.stop()
  expect(failure).toBeInstanceOf(Error)
  expect(Reflect.get(failure, "reason")).toBeUndefined()
  expect((failure as Error).message).not.toContain("stderr-secret-marker")
  expect(failure).not.toHaveProperty("cause")
})

test("owned SSH production acquisition observes an abort raised by spawn", async () => {
  const abort = new AbortController()
  const closedStream = () => new ReadableStream<Uint8Array>({ start(controller) { controller.close() } })
  const runner = createBunSshProcessRunner({
    spawnCommand: () => {
      abort.abort()
      return { stdout: closedStream(), stderr: closedStream(), exited: Promise.resolve(0), kill: () => {} }
    },
  })
  await expect(runner.run(["ssh"], { signal: abort.signal })).rejects.toThrow("The SSH command was aborted.")
})

test("owned SSH aborted command joins cancellation of both output readers", async () => {
  const cancellation = Promise.withResolvers<void>()
  const exited = Promise.withResolvers<number>()
  const cancelled: string[] = []
  const stream = (name: string) => new ReadableStream<Uint8Array>({
    cancel: () => { cancelled.push(name); return cancellation.promise },
  })
  const stdout = stream("stdout")
  const stderr = stream("stderr")
  const abort = new AbortController()
  const runner = createBunSshProcessRunner({
    spawnCommand: () => ({ stdout, stderr, exited: exited.promise, kill: () => exited.resolve(0) }),
  })
  const command = runner.run(["ssh"], { signal: abort.signal })
  let finished = false
  void command.then(() => { finished = true }, () => { finished = true })
  abort.abort()
  await Bun.sleep(0)
  const beforeRelease = { cancelled: [...cancelled], finished }
  cancellation.resolve()
  await expect(command).rejects.toThrow("The SSH command was aborted.")
  expect(beforeRelease).toEqual({ cancelled: ["stdout", "stderr"], finished: false })
  expect(stdout.locked).toBe(false)
  expect(stderr.locked).toBe(false)
})

test("owned SSH production command releases both completed output readers", async () => {
  const stdout = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode("answer")); controller.close() } })
  const stderr = new ReadableStream<Uint8Array>({ start(controller) { controller.close() } })
  const production = createBunSshProcessRunner({
    spawnCommand: () => ({ stdout, stderr, exited: Promise.resolve(0), kill: () => {} }),
  })
  expect(await production.run(["command"])).toEqual({ exitCode: 0, stdout: "answer", stderr: "" })
  expect(stdout.locked).toBe(false)
  expect(stderr.locked).toBe(false)
})

test("the production runner holds custody input until explicit release", async () => {
  const production = createBunSshProcessRunner()
  const ignored = production.spawn(["/bin/sh", "-c", "IFS= read -r _"])
  await ignored.exited

  const held = production.spawn(
    ["/bin/sh", "-c", "trap '' TERM; IFS= read -r _"],
    { holdStdinOpen: true },
  )
  let exited = false
  const joined = held.exited.then(() => {
    exited = true
  })

  try {
    Bun.gc(true)
    await Bun.sleep(20)
    expect(exited).toBe(false)

    const releaseStdin = (
      held as SshProcess & { releaseStdin?: () => void }
    ).releaseStdin
    expect(releaseStdin).toBeFunction()
    releaseStdin?.()
    await joined
    expect(exited).toBe(true)
  } finally {
    held.kill("SIGKILL")
    await held.exited.catch(() => undefined)
  }
})

test("signaling a custodied child does not silently release its input", async () => {
  const production = createBunSshProcessRunner()
  const directory = await temporary.create("tend-stdin-signal-")
  const ready = join(directory, "ready")
  const held = production.spawn(
    [
      "/bin/sh",
      "-c",
      "trap '' TERM; : > \"$1\"; IFS= read -r _; exit 7",
      "tend-stdin-signal",
      ready,
    ],
    { holdStdinOpen: true },
  )
  let exited = false
  const joined = held.exited.then((exitCode) => {
    exited = true
    return exitCode
  })

  try {
    while (!(await Bun.file(ready).exists())) await Bun.sleep(5)
    held.kill("SIGTERM")
    await Bun.sleep(50)
    expect(exited).toBe(false)

    const releaseStdin = (
      held as SshProcess & { releaseStdin?: () => void }
    ).releaseStdin
    expect(releaseStdin).toBeFunction()
    releaseStdin?.()
    await expect(joined).resolves.toBe(7)
  } finally {
    ;(held as SshProcess & { releaseStdin?: () => void }).releaseStdin?.()
    held.kill("SIGKILL")
    await held.exited.catch(() => undefined)
    await rm(directory, { recursive: true, force: true })
  }
})

test("the production runner kills and joins a TERM-ignoring output overflow", async () => {
  const production = createBunSshProcessRunner({ maximumOutputBytes: 16 })

  await expect(
    production.run([
      "/bin/sh",
      "-c",
      "trap '' TERM; while :; do printf 'overflow'; done",
    ]),
  ).rejects.toThrow("The SSH command produced too much output.")
})

test("the production runner rejects after a bounded post-KILL wait when exit never settles", async () => {
  const kills: string[] = []
  const neverExits = new Promise<number>(() => {})
  const production = createBunSshProcessRunner({
    maximumOutputBytes: 16,
    sleep: async () => {},
    spawnCommand: () => ({
      stdout: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(17))
          controller.close()
        },
      }),
      stderr: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.close()
        },
      }),
      exited: neverExits,
      kill: (signal = "SIGTERM") => {
        kills.push(signal)
      },
    }),
  })

  await expect(production.run(["ssh", "held"])).rejects.toThrow(
    "An SSH process could not be stopped.",
  )
  expect(kills).toEqual(["SIGTERM", "SIGKILL"])
})

test("the production runner reports actual spawned-process exit after SIGKILL", async () => {
  const directory = await temporary.create("tend-ssh-process-")
  const readyPath = join(directory, "ready")
  const production = createBunSshProcessRunner()
  const child = production.spawn([
    "/bin/sh",
    "-c",
    `trap '' TERM
: > "$1"
while :; do sleep 1; done`,
    "tend-ssh-process",
    readyPath,
  ])
  let didExit = false
  const joined = child.exited.then((exitCode) => {
    didExit = true
    return exitCode
  })

  try {
    while (!(await Bun.file(readyPath).exists())) await Bun.sleep(2)

    child.kill("SIGTERM")
    await Bun.sleep(20)
    expect(didExit).toBe(false)

    child.kill("SIGKILL")
    await joined
    expect(didExit).toBe(true)
  } finally {
    child.kill("SIGKILL")
    await child.exited.catch(() => undefined)
    await unlink(readyPath).catch(() => undefined)
    await rmdir(directory)
  }
})

const runner = (
  answer: SshCommandResult = {
    exitCode: 0,
    stdout: "host dev-brian\nuser brian\nhostname 10.0.0.8\nport 22\n",
    stderr: "",
  },
) => {
  const calls: string[][] = []
  const commandRunner: SshCommandRunner = {
    run: async (argv) => {
      calls.push([...argv])
      return answer
    },
  }
  return { calls, runner: commandRunner }
}

const leaveRefusingUnixSocket = async (path: string) => {
  const listenerPath = `${path}.listener`
  const server = Bun.serve({
    unix: listenerPath,
    fetch: () => new Response("unused"),
  })
  try {
    await rename(listenerPath, path)
  } finally {
    await server.stop(true)
  }
  const socket = await lstat(path)
  expect(socket.isSocket()).toBe(true)
  await expect(fetch("http://tend.local/", { unix: path })).rejects.toBeDefined()
  return socket
}

const forwardedLocalPath = (argv: readonly string[]): string => {
  const mapping = argv[argv.indexOf("-L") + 1]
  if (mapping === undefined) throw new Error("missing forward mapping")
  const separator = mapping.indexOf(":")
  if (separator < 1) throw new Error("invalid forward mapping")
  return mapping.slice(0, separator)
}

describe("SSH machine identity", () => {
  test("identity is canonical user@hostname from ssh -G, never the alias", async () => {
    const first = runner()
    const second = runner({
      exitCode: 0,
      stdout: "user brian\nhostname 10.0.0.8\n",
      stderr: "",
    })

    expect(await resolveSshIdentity("dev-brian", first.runner)).toBe(
      "brian@10.0.0.8",
    )
    expect(await resolveSshIdentity("devbox-alias", second.runner)).toBe(
      "brian@10.0.0.8",
    )
    expect(first.calls).toEqual([["ssh", "-G", "--", "dev-brian"]])
    expect(second.calls).toEqual([["ssh", "-G", "--", "devbox-alias"]])
  })

  test("legitimate mixed-case OpenSSH directives do not block identity resolution", async () => {
    const fake = runner({
      exitCode: 0,
      stdout:
        "canonicalizePermittedcnames none\nuser brian\nhostname Dev.Internal\n",
      stderr: "",
    })

    await expect(resolveSshIdentity("dev-brian", fake.runner)).resolves.toBe(
      "brian@dev.internal",
    )
  })

  test("recognized OpenSSH directive names are case-insensitive", async () => {
    const fake = runner({
      exitCode: 0,
      stdout: "User brian\nHostName Dev.Internal\n",
      stderr: "",
    })

    await expect(resolveSshIdentity("dev-brian", fake.runner)).resolves.toBe(
      "brian@dev.internal",
    )
  })

  test.each([
    ["-oProxyCommand=oops", "option-shaped"],
    ["dev box", "whitespace"],
    ["dev\nbox", "control"],
    ["dev/box", "path"],
  ])("hostile host %s is refused before ssh (%s)", async (host) => {
    const fake = runner()
    await expect(resolveSshIdentity(host, fake.runner)).rejects.toThrow(
      "The SSH host could not be resolved.",
    )
    expect(fake.calls).toEqual([])
  })

  test.each([
    "hostname one\nhostname two\nuser brian\n",
    "hostname one\nHostName two\nuser brian\n",
    "hostname one\nuser brian\nuser root\n",
    "hostname one\nUser brian\nuser root\n",
    "hostname one\n",
    "user brian\n",
    "hostname one\nuser brian\nnot-a-setting\n",
    "hostname one\nuser bri\u0000an\n",
  ])("ambiguous or hostile ssh -G output is refused", async (stdout) => {
    const fake = runner({ exitCode: 0, stdout, stderr: "" })
    await expect(resolveSshIdentity("dev-brian", fake.runner)).rejects.toThrow(
      "The SSH host could not be resolved.",
    )
  })

  test("ssh failure is sanitized instead of reflecting hostile stderr", async () => {
    const fake = runner({
      exitCode: 255,
      stdout: "",
      stderr: "password=do-not-reflect\n/secret/private/path",
    })
    let error: Error | undefined
    try {
      await resolveSshIdentity("dev-brian", fake.runner)
    } catch (caught) {
      error = caught as Error
    }
    expect(error).toBeDefined()
    if (error === undefined) throw new Error("expected resolution to fail")
    expect(error.message).toBe("The SSH host could not be resolved.")
    expect(error.message).not.toContain("do-not-reflect")
    expect(error.message).not.toContain("/secret/private/path")
  })
})

describe("one supervised SSH master per machine", () => {
  test.each(["stale", "live", "file"] as const)("master startup handles a %s control path without adopting another owner's endpoint", async kind => {
    const runtimeDirectory = await mkdtemp("/tmp/tend-control-recovery-")
    const masterExit = Promise.withResolvers<number>()
    let spawns = 0
    let live: ReturnType<typeof Bun.serve> | undefined
    const pool = createSshConnectionPool({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, scope: poolScope, runtimeDirectory,
      runner: {
        run: async argv => ({ exitCode: 0, stdout: argv[1] === "-G" ? "hostname dev.internal\nuser brian\n" : "", stderr: "" }),
        spawn: () => {
          spawns++
          return { exited: masterExit.promise, kill: () => masterExit.resolve(0) }
        },
      },
    })
    const connection = await pool.connection("dev-brian")
    try {
      if (kind === "stale") await leaveRefusingUnixSocket(connection.controlPath)
      else if (kind === "live") live = Bun.serve({ unix: connection.controlPath, fetch: () => new Response("other owner") })
      else await writeFile(connection.controlPath, "other owner")
      if (kind === "stale") {
        await connection.ensureMaster()
        await expect(lstat(connection.controlPath)).rejects.toMatchObject({ code: "ENOENT" })
        expect(spawns).toBe(1)
      } else {
        const before = await lstat(connection.controlPath)
        await expect(connection.ensureMaster()).rejects.toThrow("unreachable")
        expect(spawns).toBe(0)
        expect((await lstat(connection.controlPath)).ino).toBe(before.ino)
      }
    } finally {
      await pool.stop()
      await live?.stop(true)
      await rm(runtimeDirectory, { recursive: true, force: true })
    }
  })

  test("owned SSH command clears its deadline when the runner throws synchronously", async () => {
    const clock = testClock({ startsAt: 0 })
    let signal: AbortSignal | undefined
    const masterExit = Promise.withResolvers<number>()
    const failure = new Error("runner refused before returning a promise")
    const { pool } = await fixturePool({ now: () => 0,
      timers: clock.timers,
      scope: poolScope,
      remoteCommandTimeoutMs: 10,
      runner: {
        run: (argv, options) => {
          if (argv[1] === "-G") return Promise.resolve({ exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" })
          if ((argv.at(-1) ?? "").includes("'throw-command'")) {
            signal = options?.signal
            throw failure
          }
          return Promise.resolve({ exitCode: 0, stdout: "", stderr: "" })
        },
        spawn: () => ({ exited: masterExit.promise, kill: () => masterExit.resolve(0) }),
      },
    })
    try {
      const connection = await pool.connection("dev-brian")
      await expect(connection.runRemote(["throw-command"])).rejects.toBe(failure)
      await clock.advance(25)
      expect(signal).toBeDefined()
      expect(signal!.aborted).toBe(false)
    } finally { await pool.stop() }
  })

  test.each([
    ["mux_client_request_session: session request failed: Session open refused by peer\n", "The SSH server refused another session on the shared connection."],
    ["Control socket connect(/tmp/tend-ssh-501/a.ct): No such file or directory\n", "The shared SSH connection was gone."],
    ["mux_client_request_session: read from master failed: Broken pipe\n", "The shared SSH connection dropped mid-command."],
    ["password=do-not-reflect\n/secret/private/path\n", "SSH failed without a recognised reason."],
  ])("a command SSH could not carry names why without reflecting its stderr: %s", async (stderr, why) => {
    const masterExit = Promise.withResolvers<number>()
    const { pool } = await fixturePool({ now: () => 0,
      timers: realClock,
      scope: poolScope,
      runner: {
        run: argv => {
          if (argv[1] === "-G") return Promise.resolve({ exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" })
          if ((argv.at(-1) ?? "").includes("'carried'")) return Promise.resolve({ exitCode: 255, stdout: "", stderr })
          return Promise.resolve({ exitCode: 0, stdout: "", stderr: "" })
        },
        spawn: () => ({ exited: masterExit.promise, kill: () => masterExit.resolve(0) }),
      },
    })
    try {
      const connection = await pool.connection("dev-brian")
      const failure = await connection.runRemote(["carried"]).catch(error => error)
      expect(failure).toBeInstanceOf(MachineUnavailable)
      expect((failure as MachineUnavailable).cause).toEqual(new Error(why))
      expect(String((failure as MachineUnavailable).cause)).not.toContain("do-not-reflect")
    } finally { await pool.stop() }
  })

  const handoffRefusedPool = async (directExit: number) => {
    const masterExit = Promise.withResolvers<number>()
    let masters = 0
    const carried: string[][] = []
    const { pool } = await fixturePool({ now: () => 0,
      timers: realClock,
      scope: poolScope,
      runner: {
        run: argv => {
          if (argv[1] === "-G") return Promise.resolve({ exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" })
          if (!(argv.at(-1) ?? "").includes("'carried'")) return Promise.resolve({ exitCode: 0, stdout: "", stderr: "" })
          carried.push([...argv])
          if (argv.includes("-S")) return Promise.resolve({ exitCode: 255, stdout: "", stderr: "mm_send_fd: sendmsg(0): Message too long\nmux_client_request_session: send fds failed\n" })
          return Promise.resolve(directExit === 0 ? { exitCode: 0, stdout: "ran\n", stderr: "" } : { exitCode: 255, stdout: "", stderr: "ssh: connect to host dev.internal port 22: Connection refused\n" })
        },
        spawn: () => { masters += 1; return { exited: masterExit.promise, kill: () => masterExit.resolve(0) } },
      },
    })
    return { pool, masters: () => masters, carried }
  }

  test("a command the shared connection could not take runs over its own connection, and the master stays", async () => {
    const world = await handoffRefusedPool(0)
    try {
      const connection = await world.pool.connection("dev-brian")
      expect(await connection.runRemote(["carried"])).toEqual({ exitCode: 0, stdout: "ran\n", stderr: "" })
      expect(world.carried).toHaveLength(2)
      expect(world.carried[1]).toContain("ControlPath=none")
      expect(world.carried[1]).not.toContain("-S")
      expect(world.masters()).toBe(1)
    } finally { await world.pool.stop() }
  })

  test("a command neither the shared nor its own connection could carry names the last refusal", async () => {
    const world = await handoffRefusedPool(255)
    try {
      const connection = await world.pool.connection("dev-brian")
      const failure = await connection.runRemote(["carried"]).catch(error => error)
      expect(failure).toBeInstanceOf(MachineUnavailable)
      expect((failure as MachineUnavailable).cause).toEqual(new Error("SSH failed without a recognised reason."))
      expect(world.masters()).toBe(1)
    } finally { await world.pool.stop() }
  })

  test("owned SSH remote spawn returned during reentrant stop is retired without granting custody", async () => {
    const masterExit = Promise.withResolvers<number>()
    const remoteExit = Promise.withResolvers<number>()
    const retiring = Promise.withResolvers<void>()
    let stopping: Promise<void> | undefined
    let stopped = false
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: {
        run: async argv => argv[1] === "-G"
          ? { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
          : { exitCode: 0, stdout: "", stderr: "" },
        spawn: argv => {
          if (argv.includes("-M")) return { exited: masterExit.promise, kill: () => masterExit.resolve(0) }
          stopping = pool.stop().then(() => { stopped = true })
          return { exited: remoteExit.promise, releaseStdin: () => {}, kill: () => retiring.resolve() }
        },
      },
    })
    const connection = await pool.connection("dev-brian")
    const opening = connection.spawnRemote(["holder"]).then(value => ({ value }), error => ({ error }))
    try {
      await retiring.promise
      expect(stopped).toBe(false)
      remoteExit.resolve(0)
      const outcome = await opening
      expect("error" in outcome).toBe(true)
      await stopping
      expect(stopped).toBe(true)
    } finally {
      remoteExit.resolve(0)
      await opening
      await pool.stop()
    }
  })

  test("owned SSH failed startup retirement stays latched before another master can start", async () => {
    const failure = new Error("master retirement has uncertain custody")
    let spawns = 0
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: {
        run: async argv => {
          if (argv[1] === "-G") return { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
          if (argv.includes("check")) throw new Error("startup check failed")
          return { exitCode: 0, stdout: "", stderr: "" }
        },
        spawn: () => { spawns++; return { exited: new Promise<number>(() => {}), kill: () => { throw failure } } },
      },
    })
    try {
      const connection = await pool.connection("dev-brian")
      await expect(connection.ensureMaster()).rejects.toBe(failure)
      await expect(connection.ensureMaster()).rejects.toThrow()
      expect(spawns).toBe(1)
      await expect(pool.stop()).rejects.toBe(failure)
    } finally { await pool.stop().catch(() => undefined) }
  })

  test("canonical identity resolution is bounded before pool ownership", async () => {
    const clock = testClock({ startsAt: 0 })
    const entered = Promise.withResolvers<void>()
    let resolutionSignal: AbortSignal | undefined
    let releaseResolution!: () => void
    const heldResolution = new Promise<void>((resolve) => {
      releaseResolution = resolve
    })
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          resolutionSignal = options?.signal
          entered.resolve()
          options?.signal?.addEventListener("abort", releaseResolution, {
            once: true,
          })
          await heldResolution
          return { exitCode: 255, stdout: "", stderr: "" }
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: Promise.resolve(0),
        kill: () => {},
      }),
    }
    const pool = createSshConnectionPool({ now: () => 0,
      timers: clock.timers,
      scope: poolScope,
      runner: transport,
      uid: 501,
      remoteCommandTimeoutMs: 5,
    })

    const resolving = pool.connection("dev-brian")
    const refused = resolving.catch(error => error)
    try {
      await entered.promise
      expect(resolutionSignal).toBeDefined()
      await clock.advance(5)
      expect(await refused).toMatchObject({ message: "The SSH host could not be resolved." })
      expect(resolutionSignal?.aborted).toBe(true)
    } finally {
      releaseResolution()
      await resolving.catch(() => undefined)
    }
    await pool.stop()
  })

  test("default options name a short ControlPath under the runtime owner's root", async () => {
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (): SshProcess => {
        throw new Error("unexpected spawn")
      },
    }
    const pool = createSshConnectionPool({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")
    const uid = process.getuid?.() ?? 0
    const digest = new Bun.CryptoHasher("sha256").update("brian@dev.internal").digest("hex").slice(0, 32)

    expect(connection.controlPath).toBe(`/tmp/tend-ssh-${uid}/${digest}.ctl`)
    expect(new TextEncoder().encode(connection.controlPath).byteLength).toBeLessThan(87)
    await pool.stop()
  })

  test("each installation's state directory names its own short control directory", async () => {
    const transport: SshProcessRunner = {
      run: async (argv) => argv[1] === "-G"
        ? { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (): SshProcess => {
        throw new Error("unexpected spawn")
      },
    }
    const controlPathFor = async (stateDirectory: string, uid: number): Promise<string> => {
      const pool = createSshConnectionPool({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, scope: poolScope, runner: transport, stateDirectory, uid })
      try { return (await pool.connection("dev-brian")).controlPath } finally { await pool.stop() }
    }
    const digest = new Bun.CryptoHasher("sha256").update("brian@dev.internal").digest("hex").slice(0, 32)
    const installed = await controlPathFor("/Users/brian/Library/Application Support/Tend", 501)
    const development = await controlPathFor("/Users/brian/dev/tend/.cache/state", 501)

    expect(installed).not.toBe(development)
    expect(await controlPathFor("/Users/brian/Library/Application Support/Tend", 501)).toBe(installed)
    expect(installed).toMatch(new RegExp(`^/tmp/tend-ssh-501-[0-9a-f]{12}/${digest}\\.ctl$`))
    const longest = (await controlPathFor("/".padEnd(900, "s"), 4_294_967_294)).replace(/\.ctl$/, ".bulk.sock")
    expect(new TextEncoder().encode(longest).byteLength).toBeLessThan(87)
  })

  test("aliases resolving to one identity share one master and one short ControlPath", async () => {
    let finishMaster!: (exitCode: number) => void
    let ready = false
    const calls: string[][] = []
    const spawns: string[][] = []
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          return { exitCode: ready ? 0 : 255, stdout: "", stderr: "" }
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (argv): SshProcess => {
        spawns.push([...argv])
        return {
          exited: new Promise((resolve) => {
            finishMaster = resolve
          }),
          kill: () => finishMaster(0),
        }
      },
    }
    const { pool, runtimeDirectory } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async () => {
        ready = true
      },
    })

    const [first, second] = await Promise.all([
      pool.connection("dev-brian"),
      pool.connection("another-alias"),
    ])
    expect(first).toBe(second)
    await Promise.all([first.ensureMaster(), second.ensureMaster()])

    expect(spawns).toHaveLength(1)
    expect(spawns[0]).toContain("ControlMaster=yes")
    const controlPath = spawns[0][spawns[0].indexOf("-S") + 1]!
    const digest = new Bun.CryptoHasher("sha256").update("brian@dev.internal").digest("hex").slice(0, 32)
    expect(controlPath).toBe(first.controlPath)
    expect(controlPath).toBe(`${runtimeDirectory}/${digest}.ctl`)
    expect(controlPath.length).toBeLessThan(100)

    await pool.stop()
    expect(calls.some((argv) => argv.includes("exit"))).toBe(true)
  })

  test.each(["ascii", "multibyte"] as const)(
    "a ControlPath exceeding the portable encoded-byte limit is refused before spawn (%s)",
    async (kind) => {
      const byteLength = (value: string): number =>
        new TextEncoder().encode(value).byteLength
      const prefix = `/tmp/tcp-${process.pid}-`
      const remainingBytes = 50 - byteLength(prefix)
      const suffix =
        kind === "ascii"
          ? "a".repeat(remainingBytes)
          : `${"é".repeat(Math.floor(remainingBytes / 2))}${
              remainingBytes % 2 === 0 ? "" : "a"
            }`
      const runtimeDirectory = `${prefix}${suffix}`
      let spawns = 0
      let finishMaster!: (exitCode: number) => void
      const transport: SshProcessRunner = {
        run: async (argv) =>
          argv[1] === "-G"
            ? {
                exitCode: 0,
                stdout: "hostname dev.internal\nuser brian\n",
                stderr: "",
              }
            : { exitCode: 0, stdout: "", stderr: "" },
        spawn: (): SshProcess => {
          spawns += 1
          return {
            exited: new Promise((resolve) => {
              finishMaster = resolve
            }),
            kill: () => finishMaster(0),
          }
        },
      }
      const pool = createSshConnectionPool({
        timers: testClock({ startsAt: 0 }).timers, now: () => 0,
        scope: poolScope,
        runner: transport,
        uid: process.getuid?.() ?? 0,
        runtimeDirectory,
      })
      const connection = await pool.connection("dev-brian")

      expect(byteLength(connection.controlPath)).toBe(87)
      if (kind === "multibyte") {
        expect(connection.controlPath.length).toBeLessThan(87)
      }
      try {
        let failure: unknown
        await connection.ensureMaster().catch((error: unknown) => {
          failure = error
        })
        expect(failure).toBeInstanceOf(Error)
        expect((failure as Error).message).toBe(
          'The machine "brian@dev.internal" is unreachable.',
        )
        expect((failure as Error).message).not.toContain(runtimeDirectory)
        expect(spawns).toBe(0)
      } finally {
        await pool.stop()
        await rmdir(runtimeDirectory).catch(() => undefined)
      }
    },
  )

  test("a master that exits before readiness fails promptly with joined custody", async () => {
    let finishMaster!: (exitCode: number) => void
    let masterExitJoined = false
    let checkAbortObserved = false
    let checkDrainSettled = false
    let checks = 0
    let startupWaitedMilliseconds = 0
    const signals: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        checks += 1
        finishMaster(255)
        await new Promise<void>((resolve) => {
          const aborted = () => {
            checkAbortObserved = true
            resolve()
          }
          if (options?.signal?.aborted) {
            aborted()
          } else {
            options?.signal?.addEventListener("abort", aborted, { once: true })
          }
        })
        checkDrainSettled = true
        return {
          exitCode: 255,
          stdout: "",
          stderr: "secret startup diagnostics",
        }
      },
      spawn: (): SshProcess => ({
        exited: new Promise<number>((resolve) => {
          finishMaster = resolve
        }).then((exitCode) => {
          masterExitJoined = true
          return exitCode
        }),
        kill: (signal = "SIGTERM") => {
          signals.push(signal)
        },
      }),
    }
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async (milliseconds) => {
        if (signals.length === 0) startupWaitedMilliseconds += milliseconds
      },
    })
    const connection = await pool.connection("dev-brian")

    try {
      let failure: unknown
      await connection.ensureMaster().catch((error: unknown) => {
        failure = error
      })

      expect(failure).toBeInstanceOf(Error)
      expect((failure as Error).message).toBe(
        'The machine "brian@dev.internal" is unreachable.',
      )
      expect((failure as Error).message).not.toContain(
        "secret startup diagnostics",
      )
      expect(checks).toBe(1)
      expect(startupWaitedMilliseconds).toBe(0)
      expect(checkAbortObserved).toBe(true)
      expect(checkDrainSettled).toBe(true)
      expect(signals).toEqual([])
      expect(masterExitJoined).toBe(true)
    } finally {
      await pool.stop()
    }
  })

  test("a master ready after twenty seconds is admitted within the bounded startup budget", async () => {
    let finishMaster!: (exitCode: number) => void
    let waitedMilliseconds = 0
    let checks = 0
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          checks += 1
          return {
            exitCode: waitedMilliseconds >= 20_000 ? 0 : 255,
            stdout: "",
            stderr: "",
          }
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async (milliseconds) => {
        waitedMilliseconds += milliseconds
      },
    })
    const connection = await pool.connection("dev-brian")

    await connection.ensureMaster()

    expect(checks).toBeGreaterThan(8)
    expect(waitedMilliseconds).toBeGreaterThanOrEqual(20_000)
    expect(waitedMilliseconds).toBeLessThan(30_000)
    await pool.stop()
  })

  test("standalone root disposal closes an idle pool without an explicit stop sender", async () => {
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: {
        run: async () => ({ exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }),
        spawn: () => { throw new Error("unexpected spawn") },
      },
    })
    await poolRuntime.dispose()
    await expect(pool.connection("dev-brian")).rejects.toThrow()
    await pool.stop()
  })

  test("standalone root disposal joins an admitted identity lookup that ignores abort", async () => {
    const entered = Promise.withResolvers<void>()
    const released = Promise.withResolvers<void>()
    let signal: AbortSignal | undefined
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: {
        run: async (_argv, options) => {
          signal = options?.signal
          entered.resolve()
          await released.promise
          return { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        },
        spawn: () => { throw new Error("unexpected spawn") },
      },
    })
    const lookup = pool.connection("dev-brian").catch(error => error)
    await entered.promise
    let disposed = false
    const stopping = poolRuntime.dispose().then(() => { disposed = true })
    try {
      await Bun.sleep(0)
      expect(signal?.aborted).toBe(true)
      expect(disposed).toBe(false)
    } finally {
      released.resolve()
      await lookup
      await pool.stop()
      await stopping
    }
  })

  test("pool stop memoization precedes identity abort callback reentry", async () => {
    const entered = Promise.withResolvers<void>()
    const released = Promise.withResolvers<void>()
    let reentered: Promise<void> | undefined
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: {
        run: async (_argv, options) => {
          options?.signal?.addEventListener("abort", () => { reentered = pool.stop() }, { once: true })
          entered.resolve()
          await released.promise
          return { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        },
        spawn: () => { throw new Error("unexpected spawn") },
      },
    })
    const lookup = pool.connection("dev-brian").catch(error => error)
    await entered.promise
    const stopping = pool.stop()
    try { expect(reentered).toBe(stopping) }
    finally {
      released.resolve()
      await lookup
      await stopping
    }
  })

  const heldShutdownPool = async (beforeStop?: () => Promise<void>, retirementFailure?: Error) => {
    const entered = Promise.withResolvers<void>()
    const released = Promise.withResolvers<void>()
    const aborted = Promise.withResolvers<void>()
    let commandSignal: AbortSignal | undefined
    let finishMaster!: (code: number) => void
    const runtimeDirectory = await privateRuntimeDirectory()
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      ...(beforeStop === undefined ? {} : { beforeStop }),
      runner: {
        run: async (argv, options) => {
          if (argv[1] === "-G") {
            return { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
          }
          if ((argv.at(-1) ?? "").includes("'held-command'")) {
            commandSignal = options?.signal
            commandSignal?.addEventListener("abort", () => aborted.resolve(), { once: true })
            entered.resolve()
            await released.promise
          }
          return { exitCode: 0, stdout: "", stderr: "" }
        },
        spawn: argv => argv.includes("-M") ? {
          exited: new Promise<number>(resolve => { finishMaster = resolve }),
          kill: () => finishMaster(0),
        } : {
          exited: new Promise<number>(() => {}),
          releaseStdin: () => {},
          kill: () => { throw retirementFailure },
        },
      },
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })
    return { pool, entered, released, aborted, commandSignal: () => commandSignal }
  }

  test("standalone caller finalizer reports the original cleanup failure after root joins real command custody", async () => {
    const retirementFailure = new Error("exact SSH retirement failure")
    const fixture = await heldShutdownPool(undefined, retirementFailure)
    poolScope.own(() => fixture.pool.stop())
    expectedPoolRuntimeFailure = retirementFailure
    const connection = await fixture.pool.connection("dev-brian")
    await connection.spawnRemote(["holder"])
    const command = connection.runRemote(["held-command"]).catch(error => error)
    await fixture.entered.promise
    let settled = false
    const stopping = poolRuntime.dispose().catch(error => error).finally(() => { settled = true })
    try {
      await fixture.aborted.promise
      await Bun.sleep(0)
      expect(settled).toBe(false)
      fixture.released.resolve()
      const failure = await stopping
      expect(failure).toBeInstanceOf(AggregateError)
      expect(failure.errors).toEqual([retirementFailure])
      expect(await fixture.pool.stop().catch(error => error)).toBe(retirementFailure)
      await command
    } finally {
      fixture.released.resolve()
      await stopping
    }
  })

  test("standalone maintenance root disposal waits for provisioner release and retains its existing suppression", async () => {
    const provisionerReleased = Promise.withResolvers<void>()
    let stops = 0
    const provisioner = { stop: () => { stops += 1; return provisionerReleased.promise } }
    const fixture = await heldShutdownPool(async () => { await provisioner.stop().catch(() => undefined) })
    poolScope.own(() => fixture.pool.stop())
    const connection = await fixture.pool.connection("dev-brian")
    await connection.ensureMaster()
    const command = connection.runRemote(["held-command"]).catch(error => error)
    await fixture.entered.promise
    const stopping = poolRuntime.dispose()
    try {
      await Bun.sleep(0)
      expect(stops).toBe(1)
      expect(fixture.commandSignal()?.aborted).toBe(false)
      await expect(connection.runRemote(["lease-release"])).resolves.toEqual({ exitCode: 0, stdout: "", stderr: "" })
      provisionerReleased.reject(new Error("already suppressed provisioner stop failure"))
      await fixture.aborted.promise
      fixture.released.resolve()
      await stopping
      await command
    } finally {
      provisionerReleased.resolve()
      fixture.released.resolve()
      await stopping
    }
  })

  test.each([false, true])("a failed dependency barrier drains command custody with cleanup failure=%s", async (cleanupFails) => {
    const barrier = Promise.withResolvers<void>()
    const barrierFailure = new Error("dependency shutdown failed")
    const retirementFailure = new Error("exact SSH retirement failure")
    const fixture = await heldShutdownPool(() => barrier.promise, retirementFailure)
    const connection = await fixture.pool.connection("dev-brian")
    await connection.ensureMaster()
    if (cleanupFails) await connection.spawnRemote(["holder"])
    const command = connection.runRemote(["held-command"]).catch(error => error)
    await fixture.entered.promise
    let settled = false
    const stopping = fixture.pool.stop().catch(error => error).finally(() => { settled = true })
    try {
      await expect(fixture.pool.connection("new-host")).rejects.toThrow()
      await expect(connection.runRemote(["lease-release"])).resolves.toEqual({ exitCode: 0, stdout: "", stderr: "" })
      expect(fixture.commandSignal()?.aborted).toBe(false)
      barrier.reject(barrierFailure)
      await fixture.aborted.promise
      await Bun.sleep(0)
      expect(settled).toBe(false)
      fixture.released.resolve()
      const failure = await stopping
      if (cleanupFails) {
        expect(failure).toBeInstanceOf(AggregateError)
        expect(failure.errors).toEqual([barrierFailure, retirementFailure])
      } else expect(failure).toBe(barrierFailure)
      await command
    } finally {
      barrier.resolve()
      fixture.released.resolve()
      await stopping
    }
  })

  test("standalone acquisition failure still retires its registered pool", async () => {
    const failure = new Error("identity acquisition failed")
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: {
        run: async () => { throw failure },
        spawn: () => { throw new Error("unexpected spawn") },
      },
    })
    poolScope.own(() => pool.stop())
    try {
      await expect(pool.connection("dev-brian")).rejects.toThrow()
    } finally { await poolRuntime.dispose() }
    await expect(pool.connection("dev-brian")).rejects.toThrow()
  })

  test("shutdown closes admission before draining the live master", async () => {
    let finishMaster!: (exitCode: number) => void
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const { pool } = await fixturePool({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()

    const stopping = pool.stop()
    await expect(connection.ensureMaster()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    await stopping
  })

  test("shutdown aborts and joins the underlying remote-command drain", async () => {
    let finishMaster!: (exitCode: number) => void
    let enteredRemote!: () => void
    const remoteEntered = new Promise<void>((resolve) => {
      enteredRemote = resolve
    })
    let remoteAborted!: () => void
    const abortObserved = new Promise<void>((resolve) => {
      remoteAborted = resolve
    })
    let releaseRemote!: () => void
    const remoteReleased = new Promise<void>((resolve) => {
      releaseRemote = resolve
    })
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if ((argv.at(-1) ?? "").includes("'never-settle'")) {
          enteredRemote()
          options?.signal?.addEventListener("abort", remoteAborted, {
            once: true,
          })
          await remoteReleased
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const { pool } = await fixturePool({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()

    let remoteSettled = false
    const remote = connection.runRemote(["never-settle"]).then(
      () => {
        remoteSettled = true
      },
      () => {
        remoteSettled = true
      },
    )
    await remoteEntered
    let stopped = false
    const stopping = pool.stop().then(() => {
      stopped = true
    })
    await abortObserved
    await Bun.sleep(0)

    expect(remoteSettled).toBe(true)
    expect(stopped).toBe(false)
    releaseRemote()
    await stopping
    await remote
  })

  test("an admitted remote command has a bounded deadline", async () => {
    const clock = testClock({ startsAt: 0 })
    const entered = Promise.withResolvers<void>()
    let finishMaster!: (exitCode: number) => void
    let remoteSignal: AbortSignal | undefined
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if ((argv.at(-1) ?? "").includes("'never-settle'")) {
          remoteSignal = options?.signal
          entered.resolve()
          await new Promise<void>((resolve) =>
            options?.signal?.addEventListener("abort", () => resolve(), {
              once: true,
            }),
          )
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const { pool } = await fixturePool({ now: () => 0,
      timers: clock.timers,
      scope: poolScope,
      runner: transport,
      remoteCommandTimeoutMs: 5,
    })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()

    const refused = connection.runRemote(["never-settle"]).catch(error => error)
    await entered.promise
    await clock.advance(5)
    expect(await refused).toMatchObject({ message: 'The machine "brian@dev.internal" is unreachable.' })
    expect(remoteSignal?.aborted).toBe(true)
    await pool.stop()
  })

  test("caller cancellation aborts and joins an admitted remote command", async () => {
    let finishMaster!: (exitCode: number) => void
    let enteredRemote!: () => void
    const remoteEntered = new Promise<void>((resolve) => {
      enteredRemote = resolve
    })
    let releaseRemote!: () => void
    const remoteReleased = new Promise<void>((resolve) => {
      releaseRemote = resolve
    })
    let remoteSignal: AbortSignal | undefined
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if ((argv.at(-1) ?? "").includes("'held-mutation'")) {
          remoteSignal = options?.signal
          enteredRemote()
          await remoteReleased
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const { pool } = await fixturePool({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()
    const caller = new AbortController()
    let settled = false
    const remote = connection
      .runRemote(["held-mutation"], {
        signal: caller.signal,
      })
      .finally(() => {
        settled = true
      })

    try {
      await remoteEntered
      caller.abort()
      await Bun.sleep(0)

      expect(remoteSignal?.aborted).toBe(true)
      expect(settled).toBe(false)
      releaseRemote()
      await expect(remote).rejects.toThrow(
        'The machine "brian@dev.internal" is unreachable.',
      )
    } finally {
      releaseRemote()
      await remote.catch(() => undefined)
      await pool.stop()
    }
  })

  test("provisioning joins a held mutation after its transaction lock is lost", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/t-l-")
    let finishMaster!: (exitCode: number) => void
    let finishLock!: (exitCode: number) => void
    let lockHeld = false
    let enteredMutation!: () => void
    const mutationEntered = new Promise<void>((resolve) => {
      enteredMutation = resolve
    })
    let releaseMutation!: () => void
    const mutationReleased = new Promise<void>((resolve) => {
      releaseMutation = resolve
    })
    let mutationSignal: AbortSignal | undefined
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check") || argv.includes("exit")) {
          return { exitCode: 0, stdout: "", stderr: "" }
        }
        const remote = argv.at(-1) ?? ""
        if (remote.includes("'uname' '-s'")) {
          return { exitCode: 0, stdout: "Linux\n", stderr: "" }
        }
        if (remote.includes("'uname' '-m'")) {
          return { exitCode: 0, stdout: "x86_64\n", stderr: "" }
        }
        if (remote.includes("'id' '-u'")) {
          return { exitCode: 0, stdout: "1000\n", stderr: "" }
        }
        if (remote.includes("'tend-user-environment-probe'")) {
          return {
            exitCode: 0,
            stdout: "tend-user-environment-ready\n",
            stderr: "",
          }
        }
        if (remote.includes("'tend-user-home-probe'")) {
          return {
            exitCode: 0,
            stdout: "brian:x:1000:1000:Brian:/home/brian:/bin/bash\n",
            stderr: "",
          }
        }
        if (remote.includes("'tend-remote-state-authority'")) {
          return { exitCode: 0, stdout: "legacy-v1\n", stderr: "" }
        }
        if (
          remote.includes("'tend-preflight'") ||
          remote.includes("'tend-prepare'") ||
          remote.includes("'tend-root-inspect'") ||
          remote.includes("'tend-gate-inspect'") ||
          remote.includes("'tend-recovery-mutation-check'")
        ) {
          return { exitCode: 0, stdout: "", stderr: "" }
        }
        if (remote.includes("'tend-lock-inspect'")) {
          return {
            exitCode: 0,
            stdout: lockHeld ? "mine\n" : "missing\n",
            stderr: "",
          }
        }
        if (remote.includes("'tend-recovery-previous-inspect'")) {
          return { exitCode: 0, stdout: "no-previous\n", stderr: "" }
        }
        if (remote.includes("'tend-recover'")) {
          mutationSignal = options?.signal
          enteredMutation()
          await mutationReleased
          return { exitCode: 0, stdout: "missing\n", stderr: "" }
        }
        throw new Error(`unexpected SSH command: ${argv.join(" ")}`)
      },
      spawn: (argv): SshProcess => {
        if ((argv.at(-1) ?? "").includes("'tend-lock-holder'")) {
          lockHeld = true
          return {
            exited: new Promise((resolve) => {
              finishLock = resolve
            }),
            releaseStdin: () => {
              lockHeld = false
              finishLock(0)
            },
            kill: () => {
              lockHeld = false
              finishLock(0)
            },
          }
        }
        return {
          exited: new Promise((resolve) => {
            finishMaster = resolve
          }),
          kill: () => finishMaster(0),
        }
      },
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })
    const connection = await pool.connection("dev-brian")
    const runtime = new Uint8Array([1])
    const runtimeArchive = Bun.gzipSync(runtime)
    const daemonBundle = new TextEncoder().encode("daemon")
    const daemonRuntime = createDaemonRuntime()
    const clock = testClock({ startsAt: 0 })
    const provisioner = createRemoteDaemonProvisioner({ converging: () => {}, leaseOpen: () => false, randomId: sequentialIds(),
      timers: clock.timers,
      now: clock.now,
      scope: daemonRuntime.scope("services"),
      connection,
      buildId: "0.1.8",
      cutoverFloor: "0.1.0",
      bunVersion: "1.3.5",
      localSocketPath: `${runtimeDirectory}/remote.sock`,
      readArtifactDescriptor: async () =>
        describeLinuxArtifact({ runtime, runtimeArchive, daemonBundle }),
      readRuntimeArchive: async () => runtimeArchive,
      readDaemonBundle: async () => daemonBundle,
      sleep: async () => {},
    })
    let deploymentSettled = false
    const deployment = provisioner.deploy().finally(() => {
      deploymentSettled = true
    })

    try {
      await mutationEntered
      lockHeld = false
      finishLock(70)
      await Bun.sleep(0)

      expect(mutationSignal?.aborted).toBe(true)
      expect(deploymentSettled).toBe(false)
      releaseMutation()
      await expect(deployment).rejects.toThrow(
        'The machine "brian@dev.internal" is unreachable.',
      )
    } finally {
      releaseMutation()
      await deployment.catch(() => undefined)
      await daemonRuntime.dispose()
      await pool.stop()
      await rmdir(runtimeDirectory)
    }
  })

  test("every ssh Tend spawns carries its own liveness, placed before the host", async () => {
    let finishMaster!: (exitCode: number) => void
    let finishRemote!: (exitCode: number) => void
    const spawnArgv: string[][] = []
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (argv): SshProcess => {
        spawnArgv.push([...argv])
        if (argv.includes("-M")) {
          return {
            exited: new Promise((resolve) => {
              finishMaster = resolve
            }),
            kill: () => finishMaster(0),
          }
        }
        return {
          exited: new Promise((resolve) => {
            finishRemote = resolve
          }),
          releaseStdin: () => {},
          kill: () => finishRemote(0),
        }
      },
    }
    const { pool } = await fixturePool({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")
    await connection.spawnRemote(["true"])
    await pool.stop()

    const liveness = [
      "-o",
      "ServerAliveInterval=5",
      "-o",
      "ServerAliveCountMax=4",
      "-o",
      "ConnectTimeout=30",
    ]
    expect(spawnArgv).toHaveLength(2)
    for (const argv of spawnArgv) {
      expect(argv[0]).toBe("ssh")
      const at = argv.indexOf("ServerAliveInterval=5") - 1
      expect(argv.slice(at, at + liveness.length)).toEqual(liveness)
      const host = argv.indexOf("dev-brian")
      expect(host).toBeGreaterThan(at + liveness.length - 1)
      const dashes = argv.indexOf("--")
      if (dashes !== -1) expect(dashes).toBeGreaterThan(at + liveness.length - 1)
    }
  })

  test("the real ssh accepts Tend's liveness options where Tend places them, over whatever ssh_config says", async () => {
    const printed = Bun.spawnSync(
      ["ssh", "-G", ...SSH_LIVENESS_OPTIONS, "--", "tend-liveness-probe.invalid"],
      { stdout: "pipe", stderr: "pipe" },
    )
    expect(printed.exitCode).toBe(0)
    const effective = new Map(
      printed.stdout
        .toString()
        .split("\n")
        .map((line) => line.split(" ", 2) as [string, string]),
    )
    expect(effective.get("serveraliveinterval")).toBe("5")
    expect(effective.get("serveralivecountmax")).toBe("4")
    expect(effective.get("connecttimeout")).toBe("30")
  })

  test("shutdown terminates and joins every admitted long-lived remote channel", async () => {
    let finishMaster!: (exitCode: number) => void
    let finishRemote!: (exitCode: number) => void
    const remoteKills: string[] = []
    const spawnModes: Array<
      { readonly holdStdinOpen?: true; readonly captureStderr?: true } | undefined
    > = []
    const spawnArgv: string[][] = []
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (argv, options): SshProcess => {
        spawnArgv.push([...argv])
        spawnModes.push(options)
        if (argv.includes("-M")) {
          return {
            exited: new Promise((resolve) => {
              finishMaster = resolve
            }),
            kill: () => finishMaster(0),
          }
        }
        return {
          exited: new Promise((resolve) => {
            finishRemote = resolve
          }),
          releaseStdin: () => {},
          kill: (signal = "SIGTERM") => {
            remoteKills.push(signal)
            finishRemote(0)
          },
        }
      },
    }
    const { pool } = await fixturePool({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")
    const remote = await connection.spawnRemote(["hold-open"])

    await pool.stop()

    expect(spawnModes).toEqual([{ captureStderr: true }, { holdStdinOpen: true }])
    expect(spawnArgv[1]).toEqual(
      expect.arrayContaining([
        "-o",
        "BatchMode=yes",
        "-o",
        "ControlMaster=no",
        "-o",
        "ControlPath=none",
      ]),
    )
    expect(spawnArgv[1]).not.toContain("-S")
    expect(remoteKills).toEqual(["SIGTERM"])
    await expect(remote.exited).resolves.toBe(0)
  })

  test("a rejected remote-channel exit observation remains shutdown-owned", async () => {
    const observationFailure = new Error("exit observation failed")
    let finishMaster!: (exitCode: number) => void
    let rejectRemote!: (error: unknown) => void
    const remoteSignals: string[] = []
    const spawns: string[][] = []
    const states: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (argv): SshProcess => {
        spawns.push([...argv])
        if (argv.includes("-M")) {
          return {
            exited: new Promise((resolve) => {
              finishMaster = resolve
            }),
            kill: () => finishMaster(0),
          }
        }
        return {
          exited: new Promise((_resolve, reject) => {
            rejectRemote = reject
          }),
          releaseStdin: () => {},
          kill: (signal = "SIGTERM") => {
            remoteSignals.push(signal)
          },
        }
      },
    }
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async () => {},
      onState: (_id, state) => states.push(state),
    })
    const connection = await pool.connection("dev-brian")
    await connection.spawnRemote(["hold-open"])

    rejectRemote(observationFailure)
    await Bun.sleep(0)

    const admissionFailure = await connection.ensureMaster().then(
      () => undefined,
      (error: unknown) => error,
    )
    const custodyFailure = await pool.stop().then(
      () => undefined,
      (error: unknown) => error,
    )

    expect(admissionFailure).toBeInstanceOf(Error)
    expect((admissionFailure as Error).message).toBe(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(spawns).toHaveLength(2)
    expect(states).toEqual(["reconnecting", "ready"])
    expect(custodyFailure).toBeInstanceOf(AggregateError)
    expect((custodyFailure as AggregateError).errors).toEqual([
      observationFailure,
    ])
    expect(remoteSignals).toEqual(["SIGTERM", "SIGKILL"])
  })

  test("shutdown fails boundedly when a remote channel survives SIGKILL", async () => {
    let finishMaster!: (exitCode: number) => void
    const remoteSignals: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (argv): SshProcess => {
        if (argv.includes("-M")) {
          return {
            exited: new Promise((resolve) => {
              finishMaster = resolve
            }),
            kill: () => finishMaster(0),
          }
        }
        return {
          exited: new Promise(() => {}),
          releaseStdin: () => {},
          kill: (signal = "SIGTERM") => remoteSignals.push(signal),
        }
      },
    }
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async () => {},
    })
    const connection = await pool.connection("dev-brian")
    await connection.spawnRemote(["survive-kill"])

    await expect(pool.stop()).rejects.toThrow(
      "An SSH process could not be stopped.",
    )
    expect(remoteSignals).toEqual(["SIGTERM", "SIGKILL"])
  })

  test("failed process retirement still joins registered drains for every stop caller", async () => {
    let finishMaster!: (exitCode: number) => void
    let enteredRemote!: () => void
    const remoteEntered = new Promise<void>((resolve) => {
      enteredRemote = resolve
    })
    let observedAbort!: () => void
    const abortObserved = new Promise<void>((resolve) => {
      observedAbort = resolve
    })
    let releaseRemote!: () => void
    const remoteReleased = new Promise<void>((resolve) => {
      releaseRemote = resolve
    })
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if ((argv.at(-1) ?? "").includes("'never-settle'")) {
          enteredRemote()
          options?.signal?.addEventListener("abort", observedAbort, {
            once: true,
          })
          await remoteReleased
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (argv): SshProcess =>
        argv.includes("-M")
          ? {
              exited: new Promise((resolve) => {
                finishMaster = resolve
              }),
              kill: () => finishMaster(0),
            }
          : {
              exited: new Promise(() => {}),
              releaseStdin: () => {},
              kill: () => {},
            },
    }
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async () => {},
    })
    const connection = await pool.connection("dev-brian")
    await connection.spawnRemote(["hold-open"])
    const remote = connection.runRemote(["never-settle"]).catch(() => undefined)
    await remoteEntered

    const firstStop = pool.stop()
    const secondStop = pool.stop()
    let stopSettled = false
    const stopOutcome = firstStop.then(
      () => ({ ok: true as const, error: undefined }),
      (error: unknown) => {
        stopSettled = true
        return { ok: false as const, error }
      },
    )
    await abortObserved
    await Bun.sleep(0)
    const settledBeforeDrain = stopSettled
    releaseRemote()
    await remote
    const outcome = await stopOutcome

    expect(firstStop).toBe(secondStop)
    expect(settledBeforeDrain).toBe(false)
    expect(outcome.ok).toBe(false)
    expect((outcome.error as Error).message).toBe(
      "An SSH process could not be stopped.",
    )
  })

  test("a failed connection retirement still joins drains owned by another connection", async () => {
    let releaseRemote!: () => void
    const remoteReleased = new Promise<void>((resolve) => {
      releaseRemote = resolve
    })
    let remoteEntered!: () => void
    const enteredRemote = new Promise<void>((resolve) => {
      remoteEntered = resolve
    })
    const masterExits: Array<(exitCode: number) => void> = []
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          const host = argv.at(-1)
          return {
            exitCode: 0,
            stdout: `hostname ${host}.internal\nuser brian\n`,
            stderr: "",
          }
        }
        if ((argv.at(-1) ?? "").includes("'never-settle'")) {
          remoteEntered()
          await remoteReleased
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (argv): SshProcess => {
        if (argv.includes("-M")) {
          return {
            exited: new Promise((resolve) => masterExits.push(resolve)),
            kill: () => masterExits.shift()?.(0),
          }
        }
        return {
          exited: new Promise(() => {}),
          releaseStdin: () => {},
          kill: () => {},
        }
      },
    }
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async () => {},
    })
    const failing = await pool.connection("one")
    const draining = await pool.connection("two")
    await failing.spawnRemote(["survive-kill"])
    const remote = draining.runRemote(["never-settle"]).catch(() => undefined)
    await enteredRemote

    let stopSettled = false
    const outcome = pool
      .stop()
      .then(
        () => ({ ok: true as const, error: undefined }),
        (error: unknown) => ({ ok: false as const, error }),
      )
      .finally(() => {
        stopSettled = true
      })
    await Bun.sleep(0)

    expect(stopSettled).toBe(false)
    releaseRemote()
    await remote
    const stopped = await outcome
    expect(stopped.ok).toBe(false)
    expect((stopped.error as Error).message).toBe(
      "An SSH process could not be stopped.",
    )
  })

  test("shutdown escalates a TERM-ignoring master and joins its actual exit", async () => {
    let finishMaster!: (exitCode: number) => void
    let masterExited = false
    const signals: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (): SshProcess => {
        const exited = new Promise<number>((resolve) => {
          finishMaster = resolve
        }).then((exitCode) => {
          masterExited = true
          return exitCode
        })
        return {
          exited,
          kill: (signal = "SIGTERM") => {
            signals.push(signal)
            if (signal === "SIGKILL") finishMaster(137)
          },
        }
      },
    }
    const slept: number[] = []
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async (milliseconds) => { slept.push(milliseconds) },
    })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()

    await pool.stop()

    expect(signals).toEqual(["SIGTERM", "SIGKILL"])
    expect(slept).toEqual([1_500, 500])
    expect(masterExited).toBe(true)
  })

  test("failed master startup escalates and joins the spawned process", async () => {
    let finishMaster!: (exitCode: number) => void
    let masterExited = false
    let checks = 0
    let spawns = 0
    let startupWaitedMilliseconds = 0
    const signals: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        checks += 1
        return { exitCode: 255, stdout: "", stderr: "not ready" }
      },
      spawn: (): SshProcess => {
        spawns += 1
        const exited = new Promise<number>((resolve) => {
          finishMaster = resolve
        }).then((exitCode) => {
          masterExited = true
          return exitCode
        })
        return {
          exited,
          kill: (signal = "SIGTERM") => {
            signals.push(signal)
            if (signal === "SIGKILL") finishMaster(137)
          },
        }
      },
    }
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async (milliseconds) => {
        if (signals.length === 0) startupWaitedMilliseconds += milliseconds
      },
    })
    const connection = await pool.connection("dev-brian")

    await expect(connection.ensureMaster()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(checks).toBeGreaterThan(8)
    expect(startupWaitedMilliseconds).toBeGreaterThan(29_000)
    expect(startupWaitedMilliseconds).toBeLessThan(30_000)
    await Bun.sleep(0)
    expect(spawns).toBe(1)
    expect(signals).toEqual(["SIGTERM", "SIGKILL"])
    expect(masterExited).toBe(true)
    await pool.stop()
    await expect(connection.ensureMaster()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    await Bun.sleep(0)
    expect(spawns).toBe(1)
  })

  test("shutdown refuses a master whose start was admitted but has not spawned", async () => {
    const spawns: string[][] = []
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (argv): SshProcess => {
        spawns.push([...argv])
        return { exited: Promise.resolve(0), kill: () => {} }
      },
    }
    const { pool } = await fixturePool({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")

    const starting = connection.ensureMaster()
    await pool.stop()

    await expect(starting).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(spawns).toEqual([])
  })

  test("shutdown aborts and joins an admitted master check", async () => {
    let finishMaster!: (exitCode: number) => void
    let enteredCheck!: () => void
    const checkStarted = new Promise<void>((resolve) => {
      enteredCheck = resolve
    })
    let checkSignal: AbortSignal | undefined
    const calls: string[][] = []
    const states: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        calls.push([...argv])
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          checkSignal = options?.signal
          enteredCheck()
          await new Promise<void>((resolve) =>
            options?.signal?.addEventListener("abort", () => resolve(), {
              once: true,
            }),
          )
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const slept: number[] = []
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      onState: (_id, state) => states.push(state),
      sleep: (milliseconds) => { slept.push(milliseconds); return new Promise<void>(() => {}) },
    })
    const connection = await pool.connection("dev-brian")
    const starting = connection.ensureMaster()
    await checkStarted

    await pool.stop()

    expect(slept).toEqual([])
    expect(checkSignal?.aborted).toBe(true)
    await expect(starting).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(calls.filter((argv) => argv.includes("forward"))).toEqual([])
    expect(states).toEqual(["reconnecting"])
  })

  test("every concurrent shutdown caller joins the admitted startup drain", async () => {
    let finishMaster!: (exitCode: number) => void
    let releaseCheck!: () => void
    let checkStarted!: () => void
    const checked = new Promise<void>((resolve) => {
      releaseCheck = resolve
    })
    const enteredCheck = new Promise<void>((resolve) => {
      checkStarted = resolve
    })
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          checkStarted()
          await checked
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const { pool } = await fixturePool({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")
    const starting = connection.ensureMaster()
    await enteredCheck

    const firstStop = pool.stop()
    let secondFinished = false
    const secondStop = pool.stop().then(() => {
      secondFinished = true
    })
    await Bun.sleep(0)

    expect(secondFinished).toBe(false)
    releaseCheck()
    await expect(starting).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    await Promise.all([firstStop, secondStop])
    expect(secondFinished).toBe(true)
  })

  test("a replacement master reinstalls a fresh forward without another caller", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/tend-forward-reconnect-")
    const local = join(runtimeDirectory, "channel.sock")
    const exits: Array<(exitCode: number) => void> = []
    const calls: string[][] = []
    const spawns: string[][] = []
    const states: string[] = []
    let installs = 0
    let readyPublications = 0
    const created = new Map<number, bigint>()
    const readyAgain = Promise.withResolvers<void>()
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("forward")) {
          installs += 1
          const socketPath = forwardedLocalPath(argv)
          const occupied = await lstat(socketPath).then(
            () => true,
            () => false,
          )
          if (!occupied) {
            await leaveRefusingUnixSocket(socketPath)
            created.set(installs, (await lstat(socketPath, { bigint: true })).ino)
          }
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (argv): SshProcess => {
        spawns.push([...argv])
        return {
          exited: new Promise((resolve) => exits.push(resolve)),
          kill: () => exits.at(-1)?.(0),
        }
      },
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
      sleep: async () => {},
      onState: (_id, state) => {
        states.push(state)
        if (state === "ready") readyPublications += 1
        if (readyPublications === 2) readyAgain.resolve()
      },
    })
    const connection = await pool.connection("dev-brian")
    try {
      await connection.ensureMaster()
      await connection.forward(local, "/tmp/tend-daemon-501/tend.sock")
      expect(created.has(1)).toBe(true)
      expect(calls.filter((argv) => argv.includes("forward"))).toHaveLength(1)

      exits[0]!(255)
      await readyAgain.promise
      expect(spawns).toHaveLength(2)
      expect(calls.filter((argv) => argv.includes("forward"))).toHaveLength(2)
      expect(created.has(2)).toBe(true)
      expect((await lstat(local, { bigint: true })).ino).toBe(created.get(2)!)
      expect(states).toEqual([
        "reconnecting",
        "ready",
        "reconnecting",
        "reconnecting",
        "ready",
      ])
    } finally {
      await pool.stop()
      await rm(runtimeDirectory, { recursive: true, force: true })
    }
  })

  test("a master that cannot come back until sign-in stops redialing, names sign-in, and returns when asked after sign-in", async () => {
    const reauthentication = "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem refreshing your current auth tokens: Reauthentication failed. cannot prompt during non-interactive execution."
    const saying = (words: string) => new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(words))
        controller.close()
      },
    })
    let signedIn = true
    const exits: Array<(exitCode: number) => void> = []
    const spawns: string[][] = []
    const transport: SshProcessRunner = {
      run: async (argv) => argv[1] === "-G"
        ? { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (argv): SshProcess => {
        spawns.push([...argv])
        if (!signedIn) return { exited: Promise.resolve(255), stderr: saying(reauthentication), kill: () => {} }
        return { exited: new Promise((resolve) => exits.push(resolve)), stderr: saying(""), kill: () => exits.at(-1)?.(0) }
      },
    }
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async () => {},
    })
    const connection = await pool.connection("dev-brian")
    try {
      await connection.ensureMaster()
      expect(connection.transportRecovery!.failure()).toBeUndefined()

      signedIn = false
      exits[0]!(255)
      await waitUntil(() => connection.transportRecovery!.failure() === "auth-required")
      for (let turn = 0; turn < 10; turn += 1) await Bun.sleep(5)
      expect(spawns).toHaveLength(2)

      signedIn = true
      await connection.ensureMaster()
      expect(spawns).toHaveLength(3)
      expect(connection.transportRecovery!.failure()).toBeUndefined()
    } finally {
      await pool.stop()
    }
  })

  test("a rejected master exit observation fails closed without assuming exit", async () => {
    const observationFailure = new Error("exit observation failed")
    let rejectMaster!: (error: unknown) => void
    const kills: string[] = []
    const spawns: string[][] = []
    const states: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (argv): SshProcess => {
        spawns.push([...argv])
        return {
          exited: new Promise((_resolve, reject) => {
            rejectMaster = reject
          }),
          kill: (signal = "SIGTERM") => {
            kills.push(signal)
          },
        }
      },
    }
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async () => {},
      onState: (_id, state) => states.push(state),
    })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()

    rejectMaster(observationFailure)
    await Bun.sleep(0)

    await expect(connection.ensureMaster()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(spawns).toHaveLength(1)
    expect(states).toEqual(["reconnecting", "ready", "reconnecting"])

    const stopped = pool.stop()
    await expect(stopped).rejects.toThrow(
      "An SSH process could not be stopped.",
    )
    expect(kills).toEqual(["SIGTERM", "SIGKILL"])
  })

  test("a symlink-substituted ControlPath directory is refused before ssh starts", async () => {
    const parent = await temporary.create("tend-ssh-hostile-")
    const target = join(parent, "outside")
    const runtimeDirectory = join(parent, "runtime")
    await mkdir(target, { mode: 0o700 })
    await symlink(target, runtimeDirectory)
    let spawned = false
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (): SshProcess => {
        spawned = true
        return { exited: Promise.resolve(0), kill: () => {} }
      },
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })
    const connection = await pool.connection("dev-brian")

    await expect(connection.ensureMaster()).rejects.toThrow(/unreachable/i)
    expect(spawned).toBe(false)

    await pool.stop()
    await unlink(runtimeDirectory)
    await rmdir(target)
    await rmdir(parent)
  })

  test("remote commands and attach argv join the master with exact shell-safe transport", async () => {
    const calls: string[][] = []
    let finishMaster!: (exitCode: number) => void
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        return argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "ok", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const { pool } = await fixturePool({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")
    const hostile = `$(touch /tmp/never) ' " ;`

    await connection.runRemote(["printf", "%s", hostile])
    const remote = calls.at(-1)!
    expect(remote.slice(0, 4)).toEqual([
      "ssh",
      "-S",
      connection.controlPath,
      "--",
    ])
    expect(remote[4]).toBe("dev-brian")
    expect(remote).toHaveLength(6)
    expect(remote[5]).toContain(`'$(touch /tmp/never) '"'"' " ;'`)

    const attach = connection.wrapAttach({
      argv: ["zellij", "attach", hostile],
      env: { ZELLIJ_SOCKET_DIR: "/tmp/tend-zellij-501" },
    })
    expect(attach.env).toBeUndefined()
    expect(attach.argv.slice(0, 6)).toEqual([
      "ssh",
      "-S",
      connection.controlPath,
      "-tt",
      "--",
      "dev-brian",
    ])
    expect(attach.argv).toHaveLength(7)
    expect(attach.argv[6]).toContain("ZELLIJ_SOCKET_DIR")
    expect(attach.argv[6]).toContain(`'$(touch /tmp/never) '"'"' " ;'`)
    await pool.stop()
  })

  test("remote attach uses the user's existing login environment without changing it", async () => {
    const directory = await temporary.create("tend-attach-env-")
    const home = join(directory, "home")
    const bin = join(home, ".local", "bin")
    const configDirectory = join(home, ".config", "zellij")
    const profile = join(home, ".profile")
    const zellij = join(bin, "zellij")
    const config = join(configDirectory, "config.kdl")
    const sideEffect = join(directory, "never-created")
    const hostileSession = `tend-12345678-1234; touch ${sideEffect}`
    const profileContents = `export PATH="$HOME/.local/bin:$PATH"\nexport ZELLIJ_CONFIG_FILE="$HOME/.config/zellij/config.kdl"\n`
    const zellijContents = `#!/bin/sh
set -eu
printf '%s|%s|%s\n' "$ZELLIJ_SOCKET_DIR" "$(cat "$ZELLIJ_CONFIG_FILE")" "$*"
`
    const configContents = "user-zellij-config\n"
    await Promise.all([
      mkdir(bin, { recursive: true }),
      mkdir(configDirectory, { recursive: true }),
    ])
    await Promise.all([
      writeFile(profile, profileContents, { mode: 0o600 }),
      writeFile(zellij, zellijContents, { mode: 0o700 }),
      writeFile(config, configContents, { mode: 0o600 }),
    ])
    const snapshotUserSetup = async () => ({
      directories: await Promise.all(
        [
          home,
          join(home, ".local"),
          bin,
          join(home, ".config"),
          configDirectory,
        ].map(async (path) => (await readdir(path)).sort()),
      ),
      files: await Promise.all(
        [profile, zellij, config].map(async (path) => ({
          contents: await readFile(path, "utf8"),
          mode: (await stat(path)).mode & 0o777,
        })),
      ),
    })
    const userSetupBefore = await snapshotUserSetup()
    let finishMaster!: (exitCode: number) => void
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const { pool } = await fixturePool({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, scope: poolScope, runner: transport })

    try {
      const connection = await pool.connection("dev-brian")
      const attach = connection.wrapAttach({
        argv: ["zellij", "attach", hostileSession],
        env: { ZELLIJ_SOCKET_DIR: "/tmp/tend-zellij-501" },
      })
      const child = Bun.spawn(["/bin/sh", "-c", attach.argv[6]!], {
        env: {
          HOME: home,
          LOGNAME: "tend-test",
          PATH: "/usr/bin:/bin",
          SHELL: "/bin/sh",
          USER: "tend-test",
        },
        stdout: "pipe",
        stderr: "pipe",
      })
      const [exitCode, stdout] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
      ])

      expect(exitCode).toBe(0)
      expect(stdout).toBe(
        `/tmp/tend-zellij-501|user-zellij-config|attach ${hostileSession}\n`,
      )
      expect(await Bun.file(sideEffect).exists()).toBe(false)
      expect(await snapshotUserSetup()).toEqual(userSetupBefore)
    } finally {
      await pool.stop()
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("all stations on a machine share one Unix-socket forward", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/tend-forward-shared-")
    const calls: string[][] = []
    let finishMaster!: (exitCode: number) => void
    let forwardServer: ReturnType<typeof Bun.serve> | undefined
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("forward")) {
          forwardServer = Bun.serve({
            unix: forwardedLocalPath(argv),
            fetch: () => new Response("forward-live"),
          })
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })
    const connection = await pool.connection("dev-brian")
    const local = join(runtimeDirectory, "channel.sock")
    const remote = "/tmp/tend-daemon-501/tend.sock"

    try {
      await Promise.all([
        connection.forward(local, remote),
        connection.forward(local, remote),
      ])
      await connection.forward(local, remote)

      const forwards = calls.filter((argv) => argv.includes("forward"))
      expect(forwards).toHaveLength(1)
      expect(forwards[0]).toContain(`${local}:${remote}`)
    } finally {
      await forwardServer?.stop(true)
      await pool.stop()
      await rm(runtimeDirectory, { recursive: true, force: true })
    }
  })

  test("a bulk lane holds its own master and forward to the same daemon, and neither lane's retirement ends the other", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/tend-bulk-lane-")
    const masters = new Map<string, { readonly argv: readonly string[]; readonly exit: ReturnType<typeof Promise.withResolvers<number>> }[]>()
    const forwards: Array<{ readonly controlPath: string; readonly mapping: string }> = []
    const servers = new Map<string, ReturnType<typeof Bun.serve>>()
    const states: string[] = []
    const controlPathOf = (argv: readonly string[]) => argv[argv.indexOf("-S") + 1]!
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") return { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        if (argv.includes("forward")) {
          forwards.push({ controlPath: controlPathOf(argv), mapping: argv[argv.indexOf("-L") + 1]! })
          servers.set(controlPathOf(argv), Bun.serve({ unix: forwardedLocalPath(argv), fetch: () => new Response("forward-live") }))
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (argv): SshProcess => {
        const exit = Promise.withResolvers<number>()
        const controlPath = controlPathOf(argv)
        masters.set(controlPath, [...(masters.get(controlPath) ?? []), { argv, exit }])
        return {
          exited: exit.promise,
          kill: () => {
            void servers.get(controlPath)?.stop(true)
            servers.delete(controlPath)
            exit.resolve(0)
          },
        }
      },
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
      sleep: async () => {},
      onState: (_id, state) => { states.push(state) },
    })
    const connection = await pool.connection("dev-brian")
    const bulk = connection.bulk!
    const bulkControlPath = connection.controlPath.replace(/\.ctl$/, ".bulk.ctl")
    const local = join(runtimeDirectory, "channel.sock")
    const remote = "/tmp/tend-daemon-501/tend.sock"
    const isSettled = async (exit: Promise<number>) =>
      Promise.race([exit.then(() => true), Bun.sleep(20).then(() => false)])

    try {
      await expect(bulk.open()).rejects.toThrow("unreachable")
      expect(masters.size).toBe(0)

      await connection.forward(local, remote)
      const interactiveStates = [...states]
      await bulk.open()
      await bulk.open()

      expect(bulk.socketPath).toBe(connection.controlPath.replace(/\.ctl$/, ".bulk.sock"))
      expect([...masters.keys()]).toEqual([connection.controlPath, bulkControlPath])
      expect(forwards).toEqual([
        { controlPath: connection.controlPath, mapping: `${local}:${remote}` },
        { controlPath: bulkControlPath, mapping: `${bulk.socketPath}:${remote}` },
      ])
      expect(states).toEqual(interactiveStates)

      const bulkGeneration = bulk.transportRecovery.snapshot()
      await connection.transportRecovery!.invalidate(connection.transportRecovery!.snapshot())
      expect(await isSettled(masters.get(connection.controlPath)![0]!.exit.promise)).toBe(true)
      expect(await isSettled(masters.get(bulkControlPath)![0]!.exit.promise)).toBe(false)
      expect(bulk.transportRecovery.snapshot()).toBe(bulkGeneration)

      await connection.ensureMaster()
      const interactiveGeneration = connection.transportRecovery!.snapshot()
      const interactiveMasters = masters.get(connection.controlPath)!.length
      await bulk.transportRecovery.invalidate(bulkGeneration)
      expect(await isSettled(masters.get(bulkControlPath)![0]!.exit.promise)).toBe(true)
      expect(await isSettled(masters.get(connection.controlPath)!.at(-1)!.exit.promise)).toBe(false)
      expect(masters.get(connection.controlPath)).toHaveLength(interactiveMasters)
      expect(connection.transportRecovery!.snapshot()).toBe(interactiveGeneration)
    } finally {
      for (const server of servers.values()) await server.stop(true)
      await pool.stop()
      await rm(runtimeDirectory, { recursive: true, force: true })
    }
  })

  test("an idle bulk lane closes its master after the idle period and reopens on the next call", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/tend-bulk-idle-")
    const clock = testClock({ startsAt: 0 })
    const masters: Array<{ readonly controlPath: string; killed: boolean }> = []
    const servers = new Map<string, ReturnType<typeof Bun.serve>>()
    const controlPathOf = (argv: readonly string[]) => argv[argv.indexOf("-S") + 1]!
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") return { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        if (argv.includes("forward")) servers.set(controlPathOf(argv), Bun.serve({ unix: forwardedLocalPath(argv), fetch: () => new Response("forward-live") }))
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (argv): SshProcess => {
        const exit = Promise.withResolvers<number>()
        const controlPath = controlPathOf(argv)
        const master = { controlPath, killed: false }
        masters.push(master)
        return {
          exited: exit.promise,
          kill: () => {
            master.killed = true
            void servers.get(controlPath)?.stop(true)
            servers.delete(controlPath)
            exit.resolve(0)
          },
        }
      },
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
      sleep: async () => {},
      idleWait: clock.wait,
    })
    const connection = await pool.connection("dev-brian")
    const bulk = connection.bulk!
    const bulkControlPath = connection.controlPath.replace(/\.ctl$/, ".bulk.ctl")
    const bulkMasters = () => masters.filter(master => master.controlPath === bulkControlPath)
    const isParked = async () => {
      await clock.advance(0)
      return bulkMasters().every(master => master.killed)
    }

    try {
      await connection.forward(join(runtimeDirectory, "channel.sock"), "/tmp/tend-daemon-501/tend.sock")
      const first = await bulk.open()
      const second = await bulk.open()
      first()
      await clock.advance(BULK_IDLE_CLOSE_MS)
      expect(await isParked()).toBe(false)

      second()
      await clock.advance(BULK_IDLE_CLOSE_MS - 1)
      expect(await isParked()).toBe(false)
      await clock.advance(1)
      while (!bulkMasters()[0]!.killed) await new Promise(resolve => setImmediate(resolve))
      expect(masters.filter(master => master.controlPath === connection.controlPath).map(master => master.killed)).toEqual([false])

      const reopened = await bulk.open()
      expect(bulkMasters().map(master => master.killed)).toEqual([true, false])
      reopened()
    } finally {
      for (const server of servers.values()) await server.stop(true)
      await pool.stop()
      await rm(runtimeDirectory, { recursive: true, force: true })
    }
  })

  const missingForwardFixture = async (masterAlive: () => boolean) => {
    const runtimeDirectory = await privateRuntimeDirectory()
    const local = join(runtimeDirectory, "channel.sock")
    const remote = "/tmp/tend-daemon-501/tend.sock"
    const counts = { installs: 0, masterKills: 0, masters: 0 }
    let finishMaster!: (exitCode: number) => void
    let liveForward: ReturnType<typeof Bun.serve> | undefined
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") return { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        if (argv.includes("check") && counts.installs > 0 && !masterAlive()) return { exitCode: 255, stdout: "", stderr: "Control socket connect: No such file or directory" }
        if (argv.includes("forward")) {
          counts.installs += 1
          liveForward = Bun.serve({ unix: forwardedLocalPath(argv), fetch: () => Response.json({ healthy: true }) })
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => {
        counts.masters += 1
        return {
          exited: new Promise((resolve) => { finishMaster = resolve }),
          kill: () => { counts.masterKills += 1; finishMaster(0) },
        }
      },
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope, runner: transport, sleep: async () => {},
      uid: process.getuid?.() ?? 0, runtimeDirectory,
    })
    const connection = await pool.connection("dev-brian")
    await connection.forward(local, remote)
    await liveForward?.stop(true)
    liveForward = undefined
    const recovery = connection.transportRecovery!
    const client = createDaemonChannelClient({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      socketPath: local, machineId: "dev-brian", report: () => {},
      transportFailure: {
        snapshot: recovery.snapshot, failure: recovery.failure,
        report: generation => { void recovery.invalidate(generation).catch(() => undefined) },
        restoreForward: recovery.restoreForward,
      },
    })
    return {
      counts, recovery, client,
      stop: async () => { await liveForward?.stop(true); await pool.stop() },
    }
  }

  test("a missing forward on a live master re-opens only the forward, and the request goes through", async () => {
    const fixture = await missingForwardFixture(() => true)
    try {
      const generation = fixture.recovery.snapshot()
      expect(await fixture.client.rpc("stations.health", {})).toEqual({ healthy: true })
      expect(fixture.counts.installs).toBe(2)
      expect(fixture.counts.masterKills).toBe(0)
      expect(fixture.counts.masters).toBe(1)
      expect(fixture.recovery.snapshot()).toBe(generation)
    } finally {
      await fixture.stop()
    }
  })

  test("concurrent missing-forward failures share one re-install", async () => {
    const fixture = await missingForwardFixture(() => true)
    try {
      const generation = fixture.recovery.snapshot()
      expect(await Promise.all([
        fixture.recovery.restoreForward(generation),
        fixture.recovery.restoreForward(generation),
      ])).toEqual([true, true])
      expect(fixture.counts.installs).toBe(2)
      expect(fixture.counts.masterKills).toBe(0)
    } finally {
      await fixture.stop()
    }
  })

  test("a missing forward whose master fails its check retires the master as before", async () => {
    const fixture = await missingForwardFixture(() => false)
    try {
      expect(await fixture.client.rpc("stations.health", {}).catch((error: unknown) => error)).toBeInstanceOf(MachineUnavailable)
      await waitUntil(() => fixture.counts.masterKills === 1)
      expect(fixture.counts.installs).toBe(1)
    } finally {
      await fixture.stop()
    }
  })

  test("a later forward grant repairs its captured endpoint when the listener is gone", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/tend-forward-repair-")
    const local = join(runtimeDirectory, "channel.sock")
    const remote = "/tmp/tend-daemon-501/tend.sock"
    let finishMaster!: (exitCode: number) => void
    let liveForward: ReturnType<typeof Bun.serve> | undefined
    let installs = 0
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("forward")) {
          installs += 1
          liveForward = Bun.serve({
            unix: forwardedLocalPath(argv),
            fetch: () => new Response("forward-live"),
          })
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })
    const connection = await pool.connection("dev-brian")

    try {
      await connection.forward(local, remote)
      await liveForward?.stop(true)
      liveForward = undefined
      await expect(
        fetch("http://tend.local/", { unix: local }),
      ).rejects.toBeDefined()

      await connection.forward(local, remote)

      expect(installs).toBe(2)
      expect(
        await fetch("http://tend.local/", { unix: local }).then((response) =>
          response.text(),
        ),
      ).toBe("forward-live")
    } finally {
      await liveForward?.stop(true)
      await pool.stop()
      await rm(runtimeDirectory, { recursive: true, force: true })
    }
  })

  test("a later forward grant refuses a live replacement at its captured path", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/tend-forward-replaced-")
    const local = join(runtimeDirectory, "channel.sock")
    const remote = "/tmp/tend-daemon-501/tend.sock"
    let finishMaster!: (exitCode: number) => void
    let ownedForward: ReturnType<typeof Bun.serve> | undefined
    let foreignForward: ReturnType<typeof Bun.serve> | undefined
    let installs = 0
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("forward")) {
          installs += 1
          ownedForward = Bun.serve({
            unix: forwardedLocalPath(argv),
            fetch: () => new Response("owned-forward"),
          })
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })
    const connection = await pool.connection("dev-brian")

    try {
      await connection.forward(local, remote)
      const ownedSocket = await lstat(local)
      await rename(local, join(runtimeDirectory, "retired.sock"))
      await ownedForward?.stop(true)
      ownedForward = undefined
      foreignForward = Bun.serve({
        unix: local,
        fetch: () => new Response("foreign-forward"),
      })
      const replacement = await lstat(local)
      expect(replacement.dev).toBe(ownedSocket.dev)
      expect(replacement.ino).not.toBe(ownedSocket.ino)

      await expect(connection.forward(local, remote)).rejects.toThrow(
        'The machine "brian@dev.internal" is unreachable.',
      )
      expect(installs).toBe(1)
      expect(
        await fetch("http://tend.local/", { unix: local }).then((response) =>
          response.text(),
        ),
      ).toBe("foreign-forward")
    } finally {
      await ownedForward?.stop(true)
      await foreignForward?.stop(true)
      await pool.stop()
      await rm(runtimeDirectory, { recursive: true, force: true })
    }
  })

  test("a lying mux cannot adopt a stale refusing Unix socket as its forward", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/tend-forward-custody-")
    const local = join(runtimeDirectory, "channel.sock")
    const remote = "/tmp/tend-daemon-501/tend.sock"
    await leaveRefusingUnixSocket(local)
    await expect(
      fetch("http://tend.local/", { unix: local }),
    ).rejects.toBeDefined()

    let finishMaster!: (exitCode: number) => void
    let releaseBackoff: (() => void) | undefined
    let enteredBackoff!: () => void
    const reconnectObserved = new Promise<void>((resolve) => {
      enteredBackoff = resolve
    })
    const kills: string[] = []
    const states: string[] = []
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: (signal = "SIGTERM") => {
          kills.push(signal)
          finishMaster(0)
        },
      }),
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
      sleep: async () => {
        enteredBackoff()
        await new Promise<void>((resolve) => {
          releaseBackoff = resolve
        })
      },
      onState: (_id, state) => states.push(state),
    })
    const connection = await pool.connection("dev-brian")

    try {
      await expect(connection.forward(local, remote)).rejects.toThrow(
        'The machine "brian@dev.internal" is unreachable.',
      )
      await reconnectObserved
      await expect(lstat(local)).rejects.toMatchObject({ code: "ENOENT" })
      expect(kills).toEqual(["SIGTERM"])
      expect(states).toEqual(["reconnecting"])
    } finally {
      const stopping = pool.stop()
      releaseBackoff?.()
      await stopping
      await rm(runtimeDirectory, { recursive: true, force: true })
    }
  })

  test.each(["file", "symlink", "directory"] as const)(
    "a foreign %s at the forward path fails closed and remains untouched",
    async (kind) => {
      const runtimeDirectory = await mkdtemp("/tmp/tend-forward-occupant-")
      const local = join(runtimeDirectory, "channel.sock")
      const target = join(runtimeDirectory, "target")
      if (kind === "file") await writeFile(local, "foreign file")
      if (kind === "symlink") {
        await writeFile(target, "foreign target")
        await symlink(target, local)
      }
      if (kind === "directory") await mkdir(local)
      const before = await lstat(local)

      let finishMaster!: (exitCode: number) => void
      const calls: string[][] = []
      const transport: SshProcessRunner = {
        run: async (argv) => {
          calls.push([...argv])
          return argv[1] === "-G"
            ? {
                exitCode: 0,
                stdout: "hostname dev.internal\nuser brian\n",
                stderr: "",
              }
            : { exitCode: 0, stdout: "", stderr: "" }
        },
        spawn: (): SshProcess => ({
          exited: new Promise((resolve) => {
            finishMaster = resolve
          }),
          kill: () => finishMaster(0),
        }),
      }
      const pool = createSshConnectionPool({
        timers: testClock({ startsAt: 0 }).timers, now: () => 0,
        scope: poolScope,
        runner: transport,
        uid: process.getuid?.() ?? 0,
        runtimeDirectory,
      })
      const connection = await pool.connection("dev-brian")

      try {
        await expect(
          connection.forward(local, "/tmp/tend-daemon-501/tend.sock"),
        ).rejects.toThrow(
          'The machine "brian@dev.internal" is unreachable.',
        )
        const after = await lstat(local)
        expect(after.ino).toBe(before.ino)
        expect(after.isFile()).toBe(kind === "file")
        expect(after.isSymbolicLink()).toBe(kind === "symlink")
        expect(after.isDirectory()).toBe(kind === "directory")
        expect(calls.filter((argv) => argv.includes("forward"))).toEqual([])
      } finally {
        await pool.stop()
        await rm(runtimeDirectory, { recursive: true, force: true })
      }
    },
  )

  test("a live same-user Unix socket is refused and left untouched", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/tend-forward-live-")
    const local = join(runtimeDirectory, "channel.sock")
    const occupant = Bun.serve({
      unix: local,
      fetch: () => new Response("foreign service"),
    })
    const before = await lstat(local)
    let finishMaster!: (exitCode: number) => void
    const calls: string[][] = []
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        return argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })
    const connection = await pool.connection("dev-brian")

    try {
      await expect(
        connection.forward(local, "/tmp/tend-daemon-501/tend.sock"),
      ).rejects.toThrow('The machine "brian@dev.internal" is unreachable.')
      expect((await lstat(local)).ino).toBe(before.ino)
      expect(calls.filter((argv) => argv.includes("forward"))).toEqual([])
    } finally {
      await pool.stop()
      await occupant.stop(true)
      await rm(runtimeDirectory, { recursive: true, force: true })
    }
  })

  test("shutdown removes its owned forward only after the master drains", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/tend-forward-close-")
    const local = join(runtimeDirectory, "channel.sock")
    let finishMaster!: (exitCode: number) => void
    let enteredExit!: () => void
    const exitStarted = new Promise<void>((resolve) => {
      enteredExit = resolve
    })
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("forward")) {
          await leaveRefusingUnixSocket(forwardedLocalPath(argv))
        }
        if (argv.includes("exit")) enteredExit()
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => {},
      }),
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })
    const connection = await pool.connection("dev-brian")

    try {
      await connection.forward(local, "/tmp/tend-daemon-501/tend.sock")
      const stopping = pool.stop()
      await exitStarted
      expect((await lstat(local)).isSocket()).toBe(true)
      finishMaster(0)
      await stopping
      await expect(lstat(local)).rejects.toMatchObject({ code: "ENOENT" })
    } finally {
      finishMaster?.(0)
      await pool.stop().catch(() => undefined)
      await rm(runtimeDirectory, { recursive: true, force: true })
    }
  })

  test("shutdown leaves a foreign replacement at the owned forward path", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/tend-forward-foreign-")
    const local = join(runtimeDirectory, "channel.sock")
    let finishMaster!: (exitCode: number) => void
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("forward")) {
          await leaveRefusingUnixSocket(forwardedLocalPath(argv))
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })
    const connection = await pool.connection("dev-brian")

    try {
      await connection.forward(local, "/tmp/tend-daemon-501/tend.sock")
      await unlink(local)
      await writeFile(local, "foreign replacement")
      await pool.stop()
      expect(await readFile(local, "utf8")).toBe("foreign replacement")
    } finally {
      finishMaster?.(0)
      await pool.stop().catch(() => undefined)
      await rm(runtimeDirectory, { recursive: true, force: true })
    }
  })

  test("registering a forward after the master is ready installs it exactly once", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/tend-forward-late-")
    const calls: string[][] = []
    let finishMaster!: (exitCode: number) => void
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("forward")) {
          await leaveRefusingUnixSocket(forwardedLocalPath(argv))
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })
    const connection = await pool.connection("dev-brian")
    const local = join(runtimeDirectory, "channel.sock")
    const remote = "/tmp/tend-daemon-501/tend.sock"

    try {
      await connection.ensureMaster()
      await Promise.all([
        connection.forward(local, remote),
        connection.forward(local, remote),
      ])

      const forwards = calls.filter((argv) => argv.includes("forward"))
      expect(forwards).toHaveLength(1)
      expect(forwards[0]).toContain(`${local}:${remote}`)
    } finally {
      await pool.stop()
      await rm(runtimeDirectory, { recursive: true, force: true })
    }
  })

  test("shutdown joins an admitted late forward before it can launch", async () => {
    const calls: string[][] = []
    let finishMaster!: (exitCode: number) => void
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        return argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const { pool, runtimeDirectory } = await fixturePool({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()

    const forwarding = connection.forward(
      join(runtimeDirectory, "channel.sock"),
      "/tmp/tend-daemon-501/tend.sock",
    )
    const stopping = pool.stop()

    await expect(forwarding).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    await stopping
    expect(calls.filter((argv) => argv.includes("forward"))).toEqual([])
  })

  test("shutdown aborts and joins an admitted forward command", async () => {
    let finishMaster!: (exitCode: number) => void
    let enteredForward!: () => void
    const forwardStarted = new Promise<void>((resolve) => {
      enteredForward = resolve
    })
    let forwardSignal: AbortSignal | undefined
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("forward")) {
          forwardSignal = options?.signal
          enteredForward()
          await new Promise<void>((resolve) =>
            options?.signal?.addEventListener("abort", () => resolve(), {
              once: true,
            }),
          )
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const slept: number[] = []
    const { pool, runtimeDirectory } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: (milliseconds) => { slept.push(milliseconds); return new Promise<void>(() => {}) },
    })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()
    const forwarding = connection.forward(
      join(runtimeDirectory, "channel.sock"),
      "/tmp/tend-daemon-501/tend.sock",
    )
    await forwardStarted

    await pool.stop()

    expect(slept).toEqual([])
    expect(forwardSignal?.aborted).toBe(true)
    await expect(forwarding).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
  })

  test("registration between the startup forward check and ready publication still installs", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/tend-forward-startup-")
    const calls: string[][] = []
    let finishMaster!: (exitCode: number) => void
    let forwardServer: ReturnType<typeof Bun.serve> | undefined
    let releaseCheck!: () => void
    const checked = new Promise<void>((resolve) => {
      releaseCheck = resolve
    })
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          await checked
        }
        if (argv.includes("forward")) {
          forwardServer = Bun.serve({
            unix: forwardedLocalPath(argv),
            fetch: () => new Response("forward-live"),
          })
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => finishMaster(0),
      }),
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })
    const connection = await pool.connection("dev-brian")
    const startup = connection.ensureMaster()

    try {
      releaseCheck()
      await Promise.resolve()
      const forward = connection.forward(
        join(runtimeDirectory, "channel.sock"),
        "/tmp/tend-daemon-501/tend.sock",
      )
      await Promise.all([startup, forward])

      expect(calls.filter((argv) => argv.includes("forward"))).toHaveLength(1)
    } finally {
      releaseCheck()
      await forwardServer?.stop(true)
      await pool.stop()
      await rm(runtimeDirectory, { recursive: true, force: true })
    }
  })

  test("a failed forward installation retires the master it just opened", async () => {
    let finishMaster!: (exitCode: number) => void
    let kills = 0
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          return { exitCode: 0, stdout: "", stderr: "" }
        }
        if (argv.includes("forward")) {
          return { exitCode: 1, stdout: "", stderr: "refused" }
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => ({
        exited: new Promise((resolve) => {
          finishMaster = resolve
        }),
        kill: () => {
          kills += 1
          finishMaster(0)
        },
      }),
    }
    const { pool, runtimeDirectory } = await fixturePool({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")

    await expect(
      connection.forward(
        join(runtimeDirectory, "channel.sock"),
        "/tmp/tend-daemon-501/tend.sock",
      ),
    ).rejects.toThrow('The machine "brian@dev.internal" is unreachable.')
    expect(kills).toBe(1)

    await pool.stop()
  })

  test("an exit-255 channel failure retires the stale master before reconnecting", async () => {
    const exits: Array<(exitCode: number) => void> = []
    const kills: string[] = []
    let remoteCalls = 0
    let liveMasters = 0
    let maximumLiveMasters = 0
    let releaseTermWait!: () => void
    const termWait = new Promise<void>((resolve) => {
      releaseTermWait = resolve
    })
    let termStarted!: () => void
    const termWasSent = new Promise<void>((resolve) => {
      termStarted = resolve
    })
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          return { exitCode: 0, stdout: "", stderr: "" }
        }
        remoteCalls += 1
        return { exitCode: 255, stdout: "", stderr: "lost" }
      },
      spawn: (): SshProcess => {
        liveMasters += 1
        maximumLiveMasters = Math.max(maximumLiveMasters, liveMasters)
        let finish!: (exitCode: number) => void
        const exited = new Promise<number>((resolve) => {
          finish = resolve
          exits.push(resolve)
        }).finally(() => {
          liveMasters -= 1
        })
        return {
          exited,
          kill: (signal = "SIGTERM") => {
            kills.push(signal)
            if (signal === "SIGTERM") termStarted()
            else finish(255)
          },
        }
      },
    }
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async (milliseconds) => {
        if (milliseconds === 1_500) await termWait
        else if (milliseconds === 500) await Bun.sleep(0)
      },
    })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()

    const failedCommand = connection.runRemote(["true"])
    await termWasSent
    const foregroundRetry = connection.ensureMaster()
    await Bun.sleep(20)
    expect(maximumLiveMasters).toBe(1)

    releaseTermWait()
    await expect(failedCommand).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    await foregroundRetry

    expect(remoteCalls).toBe(1)
    expect(kills).toContain("SIGTERM")
    expect(exits).toHaveLength(2)
    expect(maximumLiveMasters).toBe(1)
    await pool.stop()
  })

  test("a wedged forwarded data path retires its master before redialing", async () => {
    const exits: Array<(exitCode: number) => void> = []
    let liveMasters = 0
    let maximumLiveMasters = 0
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (): SshProcess => {
        liveMasters += 1
        maximumLiveMasters = Math.max(maximumLiveMasters, liveMasters)
        let finish!: (exitCode: number) => void
        const exited = new Promise<number>((resolve) => {
          finish = resolve
          exits.push(resolve)
        }).finally(() => {
          liveMasters -= 1
        })
        return {
          exited,
          kill: () => finish(0),
        }
      },
    }
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async () => {},
    })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()
    const recovery = connection.transportRecovery
    expect(recovery).toBeDefined()
    const failedGeneration = recovery!.snapshot()

    await recovery!.invalidate(failedGeneration)
    await connection.ensureMaster()
    await recovery!.invalidate(failedGeneration)

    expect(exits).toHaveLength(2)
    expect(maximumLiveMasters).toBe(1)
    await pool.stop()
  })

  test("a stale data-path report cannot retire a replacement still starting", async () => {
    const exits: Array<(exitCode: number) => void> = []
    let checks = 0
    let releaseReplacement!: () => void
    const replacementMayFinish = new Promise<void>((resolve) => {
      releaseReplacement = resolve
    })
    let replacementChecked!: () => void
    const replacementReachedCheck = new Promise<void>((resolve) => {
      replacementChecked = resolve
    })
    let liveMasters = 0
    let maximumLiveMasters = 0
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") {
          return {
            exitCode: 0,
            stdout: "hostname dev.internal\nuser brian\n",
            stderr: "",
          }
        }
        if (argv.includes("check")) {
          checks += 1
          if (checks === 2) {
            replacementChecked()
            await replacementMayFinish
          }
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: (): SshProcess => {
        liveMasters += 1
        maximumLiveMasters = Math.max(maximumLiveMasters, liveMasters)
        let finish!: (exitCode: number) => void
        const exited = new Promise<number>((resolve) => {
          finish = resolve
          exits.push(resolve)
        }).finally(() => {
          liveMasters -= 1
        })
        return { exited, kill: () => finish(0) }
      },
    }
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async () => {},
    })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()
    const recovery = connection.transportRecovery!
    const failedGeneration = recovery.snapshot()
    await recovery.invalidate(failedGeneration)

    const replacement = connection.ensureMaster()
    await replacementReachedCheck
    await recovery.invalidate(failedGeneration)
    expect(exits).toHaveLength(2)
    expect(maximumLiveMasters).toBe(1)

    releaseReplacement()
    await replacement
    expect(exits).toHaveLength(2)
    await pool.stop()
  })

  test("a failed master retirement stays latched and cannot admit a successor", async () => {
    let spawns = 0
    const transport: SshProcessRunner = {
      run: async (argv) =>
        argv[1] === "-G"
          ? {
              exitCode: 0,
              stdout: "hostname dev.internal\nuser brian\n",
              stderr: "",
            }
          : { exitCode: 0, stdout: "", stderr: "" },
      spawn: (): SshProcess => {
        spawns += 1
        return {
          exited: new Promise(() => {}),
          kill: () => {},
        }
      },
    }
    const { pool } = await fixturePool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: poolScope,
      runner: transport,
      sleep: async () => {},
    })
    const connection = await pool.connection("dev-brian")
    await connection.ensureMaster()
    const recovery = connection.transportRecovery!
    const failedGeneration = recovery.snapshot()

    await expect(recovery.invalidate(failedGeneration)).rejects.toThrow(
      "An SSH process could not be stopped.",
    )
    await expect(recovery.invalidate(failedGeneration)).rejects.toThrow(
      "An SSH process could not be stopped.",
    )
    await Bun.sleep(0)

    expect(spawns).toBe(1)
    await expect(pool.stop()).rejects.toThrow(
      "An SSH process could not be stopped.",
    )
  })
})

test("a lease abort during master startup cannot launch a late held remote process", async () => {
    const checkStarted = Promise.withResolvers<void>()
    const finishCheck = Promise.withResolvers<void>()
    const masterExit = Promise.withResolvers<number>()
    let remoteSpawns = 0
    const transport: SshProcessRunner = {
      run: async argv => {
        if (argv[1] === "-G") return { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        if (argv.includes("check")) { checkStarted.resolve(); await finishCheck.promise }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: argv => {
        if (argv.includes("-M")) return { exited: masterExit.promise, kill: () => masterExit.resolve(0) }
        remoteSpawns++
        return { exited: Promise.resolve(0), releaseStdin: () => {}, kill: () => {} }
      },
    }
    const { pool } = await fixturePool({ now: () => 0, timers: realClock,  scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")
    const lease = new AbortController()
    try {
      const opening = connection.spawnRemote(["systemd-run", "--wait"], { signal: lease.signal })
      await checkStarted.promise
      lease.abort()
      finishCheck.resolve()
      await expect(opening).rejects.toThrow(/unreachable/)
      expect(remoteSpawns).toBe(0)
      await connection.ensureMaster()
      expect(remoteSpawns).toBe(0)
    } finally { finishCheck.resolve(); await pool.stop() }
  });

test("a lease abort inside held-process spawn retires and joins that exact SSH child before refusing custody", async () => {
    const masterExit = Promise.withResolvers<number>()
    const remoteExit = Promise.withResolvers<number>()
    const killStarted = Promise.withResolvers<void>()
    const lease = new AbortController()
    let remoteSpawns = 0, settled = false
    const transport: SshProcessRunner = {
      run: async argv => argv[1] === "-G"
        ? { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        : { exitCode: 0, stdout: "", stderr: "" },
      spawn: argv => {
        if (argv.includes("-M")) return { exited: masterExit.promise, kill: () => masterExit.resolve(0) }
        remoteSpawns++
        lease.abort()
        return { exited: remoteExit.promise, releaseStdin: () => {}, kill: () => killStarted.resolve() }
      },
    }
    const { pool } = await fixturePool({ now: () => 0, timers: realClock,  scope: poolScope, runner: transport, sleep: async () => {} })
    const connection = await pool.connection("dev-brian")
    try {
      await connection.ensureMaster()
      const opening = connection.spawnRemote(["systemd-run", "--wait"], { signal: lease.signal })
        .finally(() => { settled = true })
      const first = await Promise.race([
        killStarted.promise.then(() => "retirement started"),
        opening.then(() => "custody returned", () => "custody returned"),
      ])
      const settledBeforeExit = settled
      remoteExit.resolve(0)
      await expect(opening).rejects.toThrow(/unreachable/)
      expect({ first, remoteSpawns, settledBeforeExit }).toEqual({ first: "retirement started", remoteSpawns: 1, settledBeforeExit: false })
    } finally { remoteExit.resolve(0); await pool.stop() }
  });

test("an aborted remote command joins master startup and never dispatches afterward", async () => {
    const checkStarted = Promise.withResolvers<void>()
    const releaseCheck = Promise.withResolvers<void>()
    const masterExit = Promise.withResolvers<number>()
    const dispatched: string[][] = []
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") return { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        if (argv.includes("check")) { checkStarted.resolve(); await releaseCheck.promise }
        if (argv.join(" ").includes("late-publication")) dispatched.push([...argv])
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: () => ({ exited: masterExit.promise, kill: () => masterExit.resolve(0) }),
    }
    const { pool } = await fixturePool({ now: () => 0, timers: realClock,  scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")
    const lease = new AbortController()
    try {
      const command = connection.runRemote(["/bin/true", "late-publication"], { signal: lease.signal })
      await checkStarted.promise
      lease.abort()
      releaseCheck.resolve()
      await expect(command).rejects.toThrow(/unreachable/)
      expect(dispatched).toEqual([])
      await connection.ensureMaster()
      expect(dispatched).toEqual([])
    } finally { releaseCheck.resolve(); await pool.stop() }
  });

test("an aborted forward during master startup leaves no delayed endpoint command", async () => {
    const checkStarted = Promise.withResolvers<void>()
    const releaseCheck = Promise.withResolvers<void>()
    const masterExit = Promise.withResolvers<number>()
    const forwards: string[][] = []
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") return { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        if (argv.includes("check")) { checkStarted.resolve(); await releaseCheck.promise }
        if (argv.includes("forward")) forwards.push([...argv])
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: () => ({ exited: masterExit.promise, kill: () => masterExit.resolve(0) }),
    }
    const { pool, runtimeDirectory } = await fixturePool({ now: () => 0, timers: realClock,  scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")
    const lease = new AbortController()
    try {
      const forwarding = connection.forward(join(runtimeDirectory, "late-phone.sock"), "/tmp/tend-daemon-501/tend.sock", { signal: lease.signal })
      await checkStarted.promise
      lease.abort()
      releaseCheck.resolve()
      await expect(forwarding).rejects.toThrow(/unreachable/)
      expect(forwards).toEqual([])
      await connection.ensureMaster()
      expect(forwards).toEqual([])
    } finally { releaseCheck.resolve(); await pool.stop() }
  });

test("an aborted forward command joins SSH cleanup and cannot be reinstalled on reconnect", async () => {
    const forwardStarted = Promise.withResolvers<void>()
    const forwardAborted = Promise.withResolvers<void>()
    const finishForward = Promise.withResolvers<void>()
    let forwardCalls = 0
    const transport: SshProcessRunner = {
      run: async (argv, options) => {
        if (argv[1] === "-G") return { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        if (argv.includes("forward")) {
          forwardCalls++
          forwardStarted.resolve()
          if (options?.signal === undefined) throw new Error("forward signal missing")
          await new Promise<void>((_, reject) => {
            const retire = () => { forwardAborted.resolve(); void finishForward.promise.then(() => reject(new Error("forward retired"))) }
            if (options.signal!.aborted) retire()
            else options.signal!.addEventListener("abort", retire, { once: true })
          })
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: () => {
        const exit = Promise.withResolvers<number>()
        return { exited: exit.promise, kill: () => exit.resolve(0) }
      },
    }
    const { pool, runtimeDirectory } = await fixturePool({ now: () => 0, timers: realClock,  scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")
    const lease = new AbortController()
    try {
      await connection.ensureMaster()
      let settled = false
      const forwarding = connection.forward(join(runtimeDirectory, "cancelled-phone.sock"), "/tmp/tend-daemon-501/tend.sock", { signal: lease.signal })
        .finally(() => { settled = true })
      await forwardStarted.promise
      lease.abort()
      await forwardAborted.promise
      const settledBeforeCleanup = settled
      finishForward.resolve()
      await expect(forwarding).rejects.toThrow(/unreachable/)
      expect(settledBeforeCleanup).toBe(false)
      await connection.ensureMaster()
      expect(forwardCalls).toBe(1)
    } finally { finishForward.resolve(); await pool.stop() }
  });

test("abort after SSH installed a forward retires its live listener before answering", async () => {
    let listener: ReturnType<typeof Bun.serve> | undefined
    let forwards = 0, retired = false
    const lease = new AbortController()
    const transport: SshProcessRunner = {
      run: async (argv) => {
        if (argv[1] === "-G") return { exitCode: 0, stdout: "hostname dev.internal\nuser brian\n", stderr: "" }
        if (argv.includes("forward")) {
          forwards++
          listener = Bun.serve({ unix: forwardedLocalPath(argv), fetch: () => new Response("active") })
          lease.abort()
        }
        return { exitCode: 0, stdout: "", stderr: "" }
      },
      spawn: () => {
        const exit = Promise.withResolvers<number>()
        return { exited: exit.promise, kill: () => {
          void Promise.resolve(listener?.stop(true)).then(() => {
            listener = undefined
            retired = true
            exit.resolve(0)
          })
        } }
      },
    }
    const { pool, runtimeDirectory } = await fixturePool({ now: () => 0, timers: realClock,  scope: poolScope, runner: transport })
    const connection = await pool.connection("dev-brian")
    const local = join(runtimeDirectory, "late-abort.sock")
    try {
      await connection.ensureMaster()
      await expect(connection.forward(local, "/tmp/tend-daemon-501/tend.sock", { signal: lease.signal })).rejects.toThrow(/unreachable/)
      expect({ forwards, retired, listener: listener === undefined }).toEqual({ forwards: 1, retired: true, listener: true })
      await expect(fetch("http://tend.local/", { unix: local })).rejects.toBeDefined()
      await connection.ensureMaster()
      expect(forwards).toBe(1)
    } finally { await listener?.stop(true); await pool.stop() }
  });

/**
 * The real-socket variant of the fault harness (CS-07): a real Tend daemon
 * (the sidecar, as a process, with a real context hosted) behind a real
 * forwarded Unix socket, read by the real channel client, supervisor and
 * merger. The master, the forward and the daemon are killed in turn, and
 * each time the `reconnecting` frame must appear and clear within the
 * redial schedule once the piece is back.
 *
 * Two tunnels: the Unix-socket stand-in (`forward-stand-in.ts`, what CI
 * runs — one process is the master, the listener it holds is the forward)
 * and a loopback OpenSSH master with a `-L` socket forward, which runs
 * only where an sshd answers on 127.0.0.1 without a prompt and otherwise
 * skips each of its cases with the reason printed. The smoke variant runs
 * one cycle; `TEND_FAULT_HARNESS_SOAK_MINUTES` repeats the cycle for that
 * long (PERF-04's long run).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { closeSync, existsSync, openSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createDaemonRuntime, type DaemonRuntime } from "../../../apps/daemon/src/runtime/daemon-runtime"
import { daemonLogPathFor } from "../../../apps/daemon/src/runtime/daemon-log"
import { createDaemonChannelClient } from "../../../apps/daemon/src/transport/daemon-channel-client"
import { createRemoteMachineSupervisor, type RemoteMachineSupervisor } from "../../../apps/daemon/src/machines/remote-machine-supervisor"
import { MachineUnavailable } from "../../../apps/daemon/src/machines/machine-failures"
import { createSnapshotMerger, type SnapshotMerger, type SnapshotSource } from "../../../apps/daemon/src/state/snapshot-merge"
import { CONVERGENCE_BACKOFF_CAP_MS } from "../../../apps/daemon/src/runtime/backoff-schedules"
import type { ConnectionState } from "../../../packages/protocol/src/connection-state"

const machineId = "brian@dev.internal"
const empty: SnapshotSource = { current: () => ({ revision: 0, contexts: [] }), subscribe: () => () => {} }
const sidecar = new URL("../../../apps/daemon/src/bootstrap/daemon-sidecar.ts", import.meta.url).pathname
const standIn = join(import.meta.dir, "forward-stand-in.ts")
const unixFetch = fetch as unknown as (url: string, init: RequestInit & { readonly unix: string }) => Promise<Response>

/** The ladder the supervisor climbs (100 ms doubling to 15 s): a piece
 *  that is back must be found within a few rungs. The bound here is the
 *  rungs it takes to pass the daemon's own boot, with room for a loaded
 *  machine; the elapsed time is recorded beside the assertion. */
const RECOVERY_BOUND_MS = 30_000

const until = async (condition: () => boolean, what: string, ms = RECOVERY_BOUND_MS): Promise<number> => {
  const started = Date.now()
  while (!condition() && Date.now() - started < ms) await Bun.sleep(20)
  if (!condition()) throw new Error(`timed out after ${ms} ms waiting for ${what}`)
  return Date.now() - started
}

/** A real remote daemon — the one Tend puts on a machine — with its
 *  durable state apart from its runtime socket, hosting nothing: the desk
 *  declares the context it expects there, and the merger narrates the
 *  machine's state on it, as it does for every declared context whose
 *  machine has not answered. (A hub daemon's merged stream carries its
 *  own `machinePins`, which the strict channel client rightly refuses.) */
const daemonProcess = (root: string) => {
  const runtimeDirectory = join(root, "runtime")
  const stateDirectory = join(root, "durable-state")
  const socketPath = join(runtimeDirectory, "tend.sock")
  const manifestPath = join(root, "active", "manifest")
  const logPath = daemonLogPathFor(stateDirectory)
  let child: Bun.Subprocess | undefined
  const start = async () => {
    for (const directory of [runtimeDirectory, stateDirectory, join(root, "contexts"), join(root, "active")]) {
      await mkdir(directory, { recursive: true, mode: 0o700 })
    }
    await writeFile(manifestPath, `runtime ${"a".repeat(64)}\ndaemon ${"b".repeat(64)}\n`, { mode: 0o600 })
    const logFd = openSync(logPath, "a")
    child = Bun.spawn([
      process.execPath, sidecar,
      "--socket-path", socketPath,
      "--state-directory", stateDirectory,
      "--contexts-directory", join(root, "contexts"),
      "--machine-id", machineId,
      "--artifact-manifest-path", manifestPath,
    ], { stdin: "ignore", stdout: logFd, stderr: logFd })
    closeSync(logFd)
    for (let attempt = 0; attempt < 400; attempt += 1) {
      const health = await unixFetch("http://tend.local/v1/health", { unix: socketPath }).catch(() => undefined)
      if (health?.ok) return
      if (child.exitCode !== null) throw new Error(`the daemon exited ${child.exitCode} at boot:\n${await readFile(logPath, "utf8")}`)
      await Bun.sleep(25)
    }
    throw new Error(`the daemon never answered its socket:\n${await readFile(logPath, "utf8")}`)
  }
  return {
    socketPath,
    logPath,
    start,
    /** The daemon dies without a drain: what a crash or an OOM kill does. */
    kill: async () => {
      child?.kill("SIGKILL")
      await child?.exited
      child = undefined
    },
    stop: async () => {
      child?.kill("SIGTERM")
      await child?.exited
      child = undefined
    },
  }
}

/** What the harness needs of a master and its forward. */
type Tunnel = {
  readonly name: string
  readonly forwardPath: string
  start(): Promise<void>
  killMaster(): Promise<void>
  startMaster(): Promise<void>
  cancelForward(): Promise<void>
  installForward(): Promise<void>
  stop(): Promise<void>
}

/** Lines a child prints, awaited one at a time. */
const lineReader = (stream: ReadableStream<Uint8Array>) => {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffered = ""
  return async (expected: string): Promise<void> => {
    for (;;) {
      const newline = buffered.indexOf("\n")
      if (newline !== -1) {
        const line = buffered.slice(0, newline)
        buffered = buffered.slice(newline + 1)
        if (line === expected) return
        continue
      }
      const { value, done } = await reader.read()
      if (done) throw new Error(`the child ended before printing ${expected}`)
      buffered += decoder.decode(value, { stream: true })
    }
  }
}

const standInTunnel = (root: string, daemonSocket: string): Tunnel => {
  const forwardPath = join(root, "forward.sock")
  let child: Bun.Subprocess<"pipe", "pipe", "inherit"> | undefined
  let read: ((expected: string) => Promise<void>) | undefined
  const startMaster = async () => {
    child = Bun.spawn([process.execPath, standIn, forwardPath, daemonSocket], { stdin: "pipe", stdout: "pipe", stderr: "inherit" })
    read = lineReader(child.stdout)
    await read("listening")
  }
  const killMaster = async () => {
    child?.kill("SIGKILL")
    await child?.exited
    child = undefined
    await rm(forwardPath, { force: true })
  }
  return {
    name: "unix-socket stand-in",
    forwardPath,
    start: startMaster,
    killMaster,
    startMaster,
    cancelForward: async () => { child?.stdin.write("cancel\n"); await read?.("cancelled") },
    installForward: async () => { child?.stdin.write("install\n"); await read?.("installed") },
    stop: killMaster,
  }
}

/** Whether an sshd on loopback lets this user in without a prompt. */
const probeLoopbackSsh = async (): Promise<{ ok: true } | { ok: false; reason: string }> => {
  const probe = Bun.spawn(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=3", "-o", "StrictHostKeyChecking=accept-new", "127.0.0.1", "true"], { stdout: "ignore", stderr: "pipe" })
  const [code, stderr] = await Promise.all([probe.exited, new Response(probe.stderr).text()])
  return code === 0 ? { ok: true } : { ok: false, reason: `ssh 127.0.0.1 exited ${code}: ${stderr.trim().split("\n")[0] ?? ""}` }
}

/** OpenSSH itself: a ControlMaster (`-M -S <control>`) holding a `-L`
 *  Unix-socket forward; the forward is cancelled and re-installed through
 *  the control socket, as Tend's own machine-ssh does. */
const sshTunnel = (root: string, daemonSocket: string): Tunnel => {
  const forwardPath = join(root, "ssh-forward.sock")
  const control = join(root, "ssh-control")
  const common = ["-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=accept-new", "-o", "ExitOnForwardFailure=yes", "-o", "StreamLocalBindUnlink=yes"]
  let master: Bun.Subprocess | undefined
  const forward = ["-L", `${forwardPath}:${daemonSocket}`]
  const run = async (args: string[]) => {
    const child = Bun.spawn(["ssh", ...common, ...args], { stdout: "ignore", stderr: "pipe" })
    const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()])
    if (code !== 0) throw new Error(`ssh ${args.join(" ")} exited ${code}: ${stderr}`)
  }
  const startMaster = async () => {
    master = Bun.spawn(["ssh", ...common, "-N", "-M", "-S", control, "-o", "ControlPersist=no", ...forward, "127.0.0.1"], { stdout: "ignore", stderr: "inherit" })
    await until(() => existsSync(forwardPath) && master?.exitCode === null, "the master's forward", 15_000)
    await run(["-S", control, "-O", "check", "127.0.0.1"])
  }
  const killMaster = async () => {
    master?.kill("SIGKILL")
    await master?.exited
    master = undefined
    await rm(forwardPath, { force: true })
    await rm(control, { force: true })
  }
  return {
    name: "loopback OpenSSH",
    forwardPath,
    start: startMaster,
    killMaster,
    startMaster,
    /* OpenSSH's cancel closes the listener only; channels already open
       stay up, so a stream in flight is dropped here by the master's
       own hand (`-O stop` refuses new sessions, the kill drops all). */
    cancelForward: async () => { await run(["-S", control, "-O", "cancel", ...forward, "127.0.0.1"]); await rm(forwardPath, { force: true }) },
    installForward: () => run(["-S", control, "-O", "forward", ...forward, "127.0.0.1"]),
    stop: killMaster,
  }
}

/** The reading daemon's pieces, wired to the forward. */
const readingSide = (runtime: DaemonRuntime, forwardPath: string) => {
  const merger: SnapshotMerger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerContext("workers", "Workers")
  const states: ConnectionState[] = []
  const frames: Array<{ at: number; frame: string }> = []
  merger.subscribe((current) => {
    const state = snapshots.connectionState()
    if (JSON.stringify(states.at(-1)) !== JSON.stringify(state)) states.push(state)
    const frame = current.contexts.find((context) => context.id === "workers")?.frame
    const word = frame === undefined ? "absent" : frame === null ? "clear" : `${frame.kind}: ${frame.detail}`
    if (frames.at(-1)?.frame !== word) frames.push({ at: Date.now(), frame: word })
  })
  const supervisor: RemoteMachineSupervisor = createRemoteMachineSupervisor({
    runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        try {
          const health = await unixFetch("http://tend.local/v1/health", { unix: forwardPath, signal: AbortSignal.timeout(2_000) })
          if (!health.ok) throw new Error(`health answered ${health.status}`)
        } catch (cause) {
          throw new MachineUnavailable({ machineId, reason: "transport", cause })
        }
        return createDaemonChannelClient({ socketPath: forwardPath, machineId, requestTimeoutMs: 2_000 })
      },
    },
    snapshots,
    prepareSnapshot: async () => {},
  })
  return {
    merger,
    supervisor,
    states,
    frames,
    frame: () => merger.current().contexts.find((context) => context.id === "workers")?.frame ?? null,
  }
}

const soakMinutes = Number(process.env.TEND_FAULT_HARNESS_SOAK_MINUTES ?? "0")

/** A variant that cannot run here is skipped by name, with the reason in
 *  the suite's title and printed once — never silently. */
const variant = (name: string, tunnelOf: (root: string, daemonSocket: string) => Tunnel, availability: { ok: true } | { ok: false; reason: string }) => {
  const label = availability.ok ? `fault harness over the ${name}` : `fault harness over the ${name} (skipped: ${availability.reason})`
  if (!availability.ok) console.log(`[fault harness] ${name}: skipped — ${availability.reason}`)
  describe.skipIf(!availability.ok)(label, () => {
    let root: string
    let daemon: ReturnType<typeof daemonProcess>
    let tunnel: Tunnel
    let runtime: DaemonRuntime
    let desk: ReturnType<typeof readingSide>

    beforeAll(async () => {
      root = await mkdtemp(join(tmpdir(), "tend-fault-harness-"))
      daemon = daemonProcess(root)
      await daemon.start()
      tunnel = tunnelOf(root, daemon.socketPath)
      await tunnel.start()
      runtime = createDaemonRuntime()
      desk = readingSide(runtime, tunnel.forwardPath)
      await desk.supervisor.connect()
      await until(() => desk.frames.at(-1)?.frame === "clear", "the first snapshot through the forward")
    }, 60_000)

    afterAll(async () => {
      await desk.supervisor.stop()
      await runtime.dispose()
      await tunnel.stop()
      await daemon.stop()
      await rm(root, { recursive: true, force: true })
    })

    /** Break one piece, see the frame, mend it, see the frame clear. */
    const cycle = async (piece: string, breakIt: () => Promise<void>, mendIt: () => Promise<void>) => {
      const before = desk.frames.length
      await breakIt()
      const appeared = await until(() => desk.frame()?.kind === "reconnecting", `the reconnecting frame after the ${piece} went`)
      const states = desk.states.length
      await mendIt()
      const cleared = await until(() => desk.frame() === null && desk.frames.length > before + 1, `the frame to clear after the ${piece} came back`)
      expect(desk.states.slice(states).some((state) => state.kind === "reconnecting" || state.kind === "reconnect-failed")).toBe(true)
      expect(desk.states.at(-1)).toEqual({ kind: "connected" })
      expect(cleared).toBeLessThan(RECOVERY_BOUND_MS)
      return { appeared, cleared }
    }

    test("the daemon's snapshot reaches the desk through the forward, frame clear", () => {
      expect(desk.frame()).toBeNull()
      expect(desk.states).toEqual([{ kind: "connected" }])
      expect(desk.merger.current().contexts.find((context) => context.id === "workers")).toMatchObject({ title: "Workers", sessions: [], frame: null })
    })

    test("killing the daemon shows reconnecting; a restarted daemon clears it within the schedule", async () => {
      const timing = await cycle("daemon", () => daemon.kill(), () => daemon.start())
      console.log(`[fault harness] ${name}: daemon killed — frame after ${timing.appeared} ms, clear ${timing.cleared} ms after restart`)
      expect(desk.frames.some(({ frame }) => frame.includes("the connection dropped"))).toBe(true)
    }, 90_000)

    test("killing the master shows reconnecting; a new master clears it within the schedule", async () => {
      const timing = await cycle("master", () => tunnel.killMaster(), () => tunnel.startMaster())
      console.log(`[fault harness] ${name}: master killed — frame after ${timing.appeared} ms, clear ${timing.cleared} ms after restart`)
    }, 90_000)

    test("cancelling the forward shows reconnecting; re-installing it clears within the schedule", async () => {
      const timing = await cycle("forward", async () => {
        await tunnel.cancelForward()
        /* OpenSSH leaves an open channel alive under a cancelled forward;
           the stream is dropped with the daemon so both tunnels show the
           forward's absence on the redial. */
        if (name === "loopback OpenSSH") { await daemon.kill(); await daemon.start() }
      }, () => tunnel.installForward())
      console.log(`[fault harness] ${name}: forward cancelled — frame after ${timing.appeared} ms, clear ${timing.cleared} ms after re-install`)
    }, 90_000)

    /* The long variant is skipped by name, never passed empty, when no
       duration is set. */
    if (!(soakMinutes > 0)) console.log(`[fault harness] ${name}: soak skipped — TEND_FAULT_HARNESS_SOAK_MINUTES is not set`)
    test.skipIf(!(soakMinutes > 0))(`soak: the three kills repeated for ${soakMinutes} minutes (TEND_FAULT_HARNESS_SOAK_MINUTES)`, async () => {
      const end = Date.now() + soakMinutes * 60_000
      let cycles = 0
      const worst = { appeared: 0, cleared: 0 }
      while (Date.now() < end) {
        for (const [piece, breakIt, mendIt] of [
          ["daemon", () => daemon.kill(), () => daemon.start()],
          ["master", () => tunnel.killMaster(), () => tunnel.startMaster()],
          ["forward", () => tunnel.cancelForward(), () => tunnel.installForward()],
        ] as const) {
          const timing = await cycle(piece, breakIt, mendIt)
          worst.appeared = Math.max(worst.appeared, timing.appeared)
          worst.cleared = Math.max(worst.cleared, timing.cleared)
          cycles += 1
        }
      }
      console.log(`[fault harness] ${name}: soak ${cycles} cycles, worst frame ${worst.appeared} ms, worst clear ${worst.cleared} ms`)
      expect(cycles).toBeGreaterThan(0)
      expect(worst.cleared).toBeLessThan(CONVERGENCE_BACKOFF_CAP_MS * 2)
    }, Math.max(60_000, (soakMinutes + 2) * 60_000))
  })
}

variant("unix-socket stand-in", standInTunnel, { ok: true })
variant("loopback OpenSSH", sshTunnel, await probeLoopbackSsh())

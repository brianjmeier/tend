import { testClock } from "../../packages/protocol/src/test-clock"
import { sequentialIds } from "../../apps/daemon/src/machines/test-support/sequential-ids"
import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createDaemonRuntime } from "../../apps/daemon/src/runtime/daemon-runtime"
import { createRemoteDaemonProvisioner } from "../../apps/daemon/src/machines/machine-provisioner"
import { deriveArtifactGeneration, describeLinuxArtifact } from "../../apps/daemon/src/machines/artifact-generation"
import type { SshConnection, SshCommandResult } from "../../apps/daemon/src/machines/machine-ssh"
import { createRemoteUserServicePlan, remoteUserServiceUnitIdentity } from "../../apps/daemon/src/machines/remote-user-service"
import { answerRemoteBatch, isRemoteBatch } from "../../apps/daemon/src/machines/test-support/remote-batch"

const linux = process.platform === "linux" ? test : test.skip
const answer = (exitCode: number, stdout = "", stderr = ""): SshCommandResult => ({ exitCode, stdout, stderr })
const digest = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex")
const text = (value: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(value)

const exercise = async (candidateHealth: "exact" | "wrong" | "hold-refused") => {
  const directory = await mkdtemp(join(tmpdir(), "tend-al07-gate-"))
  const home = join(directory, "home")
  const root = join(home, ".local/share/dev.michiadas.tend")
  const active = join(root, "active")
  const runtimeSocket = `/tmp/tend-daemon-${process.getuid?.() ?? 0}/tend.sock`
  const uid = String(process.getuid?.() ?? 0)
  const oldRuntime = text("#!/bin/sh\nexit 0\n")
  const oldBundle = text("old daemon\n")
  const nextRuntime = text("#!/bin/sh\nexit 0\n# N+1\n")
  const nextBundle = text("new daemon\n")
  const nextArchive = Bun.gzipSync(nextRuntime)
  const descriptor = describeLinuxArtifact({ runtime: nextRuntime, runtimeArchive: nextArchive, daemonBundle: nextBundle })
  const nextGeneration = deriveArtifactGeneration(descriptor.runtime.sha256, descriptor.daemonBundle.sha256)
  const oldGeneration = deriveArtifactGeneration(digest(oldRuntime), digest(oldBundle))
  const runtime = createDaemonRuntime()
  const events: string[] = []
  const uploads: Uint8Array[] = []
  let service: "old" | "candidate" | "stopped" = "old"
  let lockToken: string | undefined
  let unlock: (() => void) | undefined
  const wrongHealth = candidateHealth === "wrong"
  const serviceProof = () => [
    "UnitFileState=enabled", "LoadState=loaded",
    `FragmentPath=${home}/.config/systemd/user/dev.michiadas.tend.daemon.service`,
    "DropInPaths=", "NeedDaemonReload=no",
    `ActiveState=${service === "stopped" ? "inactive" : "active"}`,
    `SubState=${service === "stopped" ? "dead" : "running"}`,
    `MainPID=${service === "stopped" ? "0" : service === "old" ? "4242" : "4343"}`,
  ].join("\n") + "\n"
  const run = async (argv: readonly string[], stdin?: Uint8Array | string): Promise<SshCommandResult> => {
    const child = Bun.spawn([...argv], { stdin: stdin === undefined ? "ignore" : new Blob([typeof stdin === "string" ? stdin : Uint8Array.from(stdin)]), stdout: "pipe", stderr: "pipe" })
    const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    return answer(exitCode, stdout, stderr)
  }
  const connection: SshConnection = {
    id: "gate@linux.test", host: "linux.test", controlPath: join(directory, "master"),
    ensureMaster: async () => {},
    runRemote: async (argv, options) => {
      const command = argv[3] === "tend-transaction-command" ? argv.slice(10) : argv
      if (isRemoteBatch(command)) return answerRemoteBatch(command, (step, stdin) => connection.runRemote(step, { ...options, stdin }))
      const tag = command[3]
      if (command[0] === "uname") return answer(0, command[1] === "-s" ? "Linux\n" : "x86_64\n")
      if (command[0] === "id" && command[1] === "-u") return answer(0, `${uid}\n`)
      if (tag === "tend-preflight") return answer(0)
      if (tag === "tend-user-home-probe") return answer(0, `gate:x:${uid}:${uid}:Gate:${home}:/bin/sh\n`)
      if (tag === "tend-remote-state-authority") return answer(0, "persistent-v1\n")
      if (tag === "tend-gate-inspect") return answer(0)
      if (tag === "tend-lock-inspect") return answer(0, lockToken === command[7] ? "mine\n" : "missing\n")
      if (tag === "tend-lock-recover") return answer(0)
      if (tag === "tend-recovery-mutation-check") return answer(0)
      if (tag === "tend-recover") return answer(0, "valid\n")
      if (tag === "tend-gc") return answer(0)
      if (tag === "tend-user-service-runtime" || tag === "tend-user-service-retired-fence" || tag === "tend-daemon-process-receipt") return answer(0)
      if (tag === "tend-user-service-unit-proof") {
        const unit = remoteUserServiceUnitIdentity(createRemoteUserServicePlan({ remoteUid: uid, remoteHome: home, machineId: "gate@linux.test" }))
        return answer(0, `${unit.digest} ${unit.bytes}\n`)
      }
      if (command[0] === "loginctl") return answer(0, "yes\n")
      if (command.includes("show-environment")) return answer(0)
      if (command.includes("--property=UnitFileState,LoadState,FragmentPath,DropInPaths,NeedDaemonReload,ActiveState,SubState,MainPID")) return answer(0, serviceProof())
      if (command[0] === "curl") {
        if (service === "stopped") return answer(7)
        const buildId = service === "old" ? "0.1.7" : "0.1.8"
        const onDiskRuntime = await readFile(join(active, "runtime"))
        const onDiskBundle = await readFile(join(active, "daemon.mjs"))
        const onDiskGeneration = deriveArtifactGeneration(digest(onDiskRuntime), digest(onDiskBundle))
        const generation = service === "candidate" && wrongHealth ? oldGeneration : onDiskGeneration
        return answer(0, `${JSON.stringify({ protocolVersion: 1, daemonInstanceId: "al07-fixture", buildId, artifactGeneration: generation, status: "ready" })}\n200\n`)
      }
      if (command.includes("systemctl") && command.includes("stop")) { service = "stopped"; events.push("stop"); return answer(0) }
      if (command.includes("systemctl") && command.includes("start")) { service = "candidate"; events.push("start"); return answer(0) }
      if (command.includes("systemctl") && command.includes("restart")) { service = "candidate"; events.push("restart"); return answer(0) }
      if ((tag === "tend-upload-runtime" || tag === "tend-upload-bundle") && options?.stdin instanceof Uint8Array) uploads.push(Uint8Array.from(options.stdin))
      const result = await run(command, options?.stdin)
      if (result.exitCode !== 0) events.push(`failed:${tag ?? command[0]}:${result.stderr.slice(0, 180)}`)
      if (tag === "tend-active-promote" && result.exitCode === 0) events.push("promote")
      return result
    },
    spawnRemote: async argv => {
      lockToken = argv[7]
      const exited = new Promise<number>(resolve => { unlock = () => resolve(0) })
      return { exited, releaseStdin: () => { lockToken = undefined; unlock?.() }, kill: () => { lockToken = undefined; unlock?.() } }
    },
    forward: async (_local, remote) => { expect(remote).toBe(runtimeSocket); events.push("forward") },
    wrapAttach: command => command,
  }
  try {
    await mkdir(active, { recursive: true, mode: 0o700 })
    await writeFile(join(active, "runtime"), oldRuntime, { mode: 0o700 })
    await writeFile(join(active, "daemon.mjs"), oldBundle, { mode: 0o600 })
    await writeFile(join(active, "manifest"), `runtime ${digest(oldRuntime)}\ndaemon ${digest(oldBundle)}\n`, { mode: 0o600 })
    const provisioner = createRemoteDaemonProvisioner({ converging: () => {}, leaseOpen: () => false, randomId: sequentialIds(),
      timers: testClock({ startsAt: 0 }).timers,
      scope: runtime.scope("services"), connection, buildId: "0.1.8", cutoverFloor: "0.1.0", bunVersion: "1.4.2",
      localSocketPath: join(directory, "forward.sock"),
      readArtifactDescriptor: async () => descriptor,
      readRuntimeArchive: async () => nextArchive,
      readDaemonBundle: async () => nextBundle,
      openUpdateHold: async socket => {
        expect(socket).toBe(join(directory, "forward.sock"))
        events.push("force-hold")
        if (candidateHealth === "hold-refused") throw new Error("The selected machine refused its force hold.")
        return { alive: () => true, close: async () => { events.push("release-hold") } }
      },
      sleep: async () => {}, now: (() => { let now = 0; return () => (now += 20_000) })(),
      log: { info: () => {}, warn: () => {}, error: () => {} },
    })
    if (candidateHealth === "exact") {
      await expect(provisioner.deploy()).resolves.toEqual({ machineId: connection.id, socketPath: join(directory, "forward.sock") })
    } else {
      await expect(provisioner.deploy()).rejects.toThrow()
    }
    if (candidateHealth === "hold-refused") {
      expect(events).toContain("forward")
      expect(events).toContain("force-hold")
      expect(events.indexOf("forward")).toBeLessThan(events.indexOf("force-hold"))
      expect(events).not.toContain("stop")
      expect(events).not.toContain("promote")
      expect(events).not.toContain("start")
      expect(String(service)).toBe("old")
      expect(await readFile(join(active, "runtime"))).toEqual(Buffer.from(oldRuntime))
      expect(await readFile(join(active, "daemon.mjs"))).toEqual(Buffer.from(oldBundle))
      await provisioner.stop()
      return
    }
    for (const event of ["forward", "force-hold", "stop", "release-hold", "promote", "start"]) {
      expect(events).toContain(event)
    }
    expect(events.indexOf("forward")).toBeLessThan(events.indexOf("force-hold"))
    expect(events.indexOf("force-hold")).toBeLessThan(events.indexOf("stop"))
    expect(events.indexOf("stop")).toBeLessThan(events.indexOf("release-hold"))
    expect(events.indexOf("release-hold")).toBeLessThan(events.indexOf("promote"))
    expect(events.indexOf("stop")).toBeLessThan(events.indexOf("promote"))
    expect(events.indexOf("promote")).toBeLessThan(events.indexOf("start"))
    expect(await readFile(join(active, "runtime"))).toEqual(Buffer.from(nextRuntime))
    expect(await readFile(join(active, "daemon.mjs"))).toEqual(Buffer.from(nextBundle))
    expect(await readFile(join(active, "manifest"), "utf8")).toBe(`runtime ${descriptor.runtime.sha256}\ndaemon ${descriptor.daemonBundle.sha256}\n`)
    expect(uploads).toEqual([nextArchive, nextBundle])
    expect(await readFile(join(root, "artifacts", `bun-1.4.2-${descriptor.runtime.sha256}`, "runtime"))).toEqual(Buffer.from(nextRuntime))
    expect(await readFile(join(root, "artifacts", `daemon-0.1.8-${descriptor.daemonBundle.sha256}`, "daemon.mjs"))).toEqual(Buffer.from(nextBundle))
    if (candidateHealth === "wrong") {
      expect(String(service)).toBe("candidate")
      expect((await readdir(root)).filter(name => name.startsWith("active.previous-"))).toHaveLength(1)
      expect((await readFile(join(root, "active.start-intent"), "utf8"))).toContain(nextGeneration)
    } else {
      expect((await readdir(root)).filter(name => name.startsWith("active.previous-"))).toHaveLength(0)
    }
    await provisioner.stop()
  } finally {
    await runtime.dispose()
    await rm(directory, { recursive: true, force: true })
  }
}

linux("host N+1 stages exact Linux bytes and accepts only exact candidate health", async () => exercise("exact"), 30_000)
linux("a wrong candidate health generation refuses success and retains predecessor custody", async () => exercise("wrong"), 30_000)
linux("a machine-specific force hold refusal leaves the predecessor running", async () => exercise("hold-refused"), 30_000)
